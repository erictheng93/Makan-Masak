/**
 * Authentication Service
 * Business logic for authentication feature
 */

import { AUDIT_ACTIONS, auditLogs, recordAudit } from "@makanmasak/database";
import type { Env } from "../../../shared/types";
import { getDatabaseConnection } from "../../../core/database";
import { KVCacheService } from "../../../core/cache";
import {
  ephemeralStore,
  type D1EphemeralStore,
} from "../../../shared/utils/ephemeral-store";
import {
  ConsoleLogger,
  SimplePerformanceTracker,
} from "../../../core/monitoring";
import { CACHE_TTL } from "../../../shared/constants";
import type { UserRole } from "../../../shared/constants";
import {
  AuthService as DatabaseAuthService,
  VerificationService,
  and,
  count,
  eq,
  restaurants,
  sessions,
  sql,
  users,
} from "@makanmasak/database";
import { desc, gt, gte, inArray, lte } from "drizzle-orm";

// Import types
import type {
  AuthUser,
  AuthResult,
  LoginData,
  RegisterData,
  TokenValidation,
  UserProfile,
  SessionSummary,
  DeviceInfo,
  LocationInfo,
  TwoFactorBackupCodes,
  NewSecurityEvent,
  SecurityEvent,
  SecurityEventQuery,
  AccountSecurity,
  AuthStatistics,
  IAuthService,
  PasswordResetFailureReason,
} from "../types";

type DatabaseSessionSummary = Awaited<
  ReturnType<DatabaseAuthService["getUserSessions"]>
>[number];

const LOGIN_RATE_LIMIT_ERROR =
  "Account locked after repeated failures. Please try again later.";
const LOGIN_RATE_LIMIT_TTL_SECONDS = 15 * 60;
const LOGIN_IP_FAILURE_LIMIT = 10;
const LOGIN_USERNAME_FAILURE_LIMIT = 5;

function normalizedShop(shop?: string) {
  return shop?.trim().toLowerCase() ?? "";
}

/**
 * Pre-lookup throttles only (coarse, never an account lockout): per IP, and per
 * (shop, username, IP). The shop is part of the key so a burst against one
 * shop's "chef" cannot throttle another shop's "chef" from the same IP.
 */
function loginRateLimitKeys(
  username: string,
  ipAddress?: string,
  shop?: string,
) {
  const normalizedUsername = username.trim().toLowerCase();
  const normalizedIp = ipAddress?.trim() || null;

  return {
    normalizedUsername,
    usernameIpKey: `failed-login:${normalizedShop(shop)}:${normalizedUsername}:${normalizedIp || "unknown"}`,
    ipKey: normalizedIp ? `failed-login-ip:${normalizedIp}` : null,
  };
}

/** The account lockout counter: one per resolved users.id, shop-agnostic. */
const accountFailureKey = (userId: string) => `failed-login-user:${userId}`;

/** How each `audit_logs` action reads to whoever watches account security. */
const SECURITY_ACTIONS: Record<
  string,
  Pick<SecurityEvent, "type" | "severity">
> = {
  [AUDIT_ACTIONS.LOGIN]: { type: "LOGIN", severity: "LOW" },
  [AUDIT_ACTIONS.LOGIN_FAILED]: { type: "LOGIN_FAILED", severity: "MEDIUM" },
  [AUDIT_ACTIONS.LOGOUT]: { type: "LOGOUT", severity: "LOW" },
  [AUDIT_ACTIONS.ACCOUNT_LOCKED]: { type: "ACCOUNT_LOCKED", severity: "HIGH" },
  [AUDIT_ACTIONS.PASSWORD_CHANGE]: {
    type: "PASSWORD_CHANGED",
    severity: "MEDIUM",
  },
  [AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED]: {
    type: "PASSWORD_RESET_REQUESTED",
    severity: "MEDIUM",
  },
  [AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED]: {
    type: "PASSWORD_RESET_COMPLETED",
    severity: "MEDIUM",
  },
  [AUDIT_ACTIONS.EMAIL_VERIFIED]: { type: "EMAIL_VERIFIED", severity: "LOW" },
  [AUDIT_ACTIONS.OAUTH_IDENTITY_LINKED]: {
    type: "OAUTH_IDENTITY_LINKED",
    severity: "MEDIUM",
  },
  [AUDIT_ACTIONS.OAUTH_IDENTITY_UNLINKED]: {
    type: "OAUTH_IDENTITY_UNLINKED",
    severity: "MEDIUM",
  },
};

export class AuthService implements IAuthService {
  private db: ReturnType<typeof getDatabaseConnection>;
  private dbAuthService: DatabaseAuthService;
  private verificationService: VerificationService;
  private cache: KVCacheService;
  /** Failed-login counters. D1, because KV cannot count parallel attempts. */
  private counters: D1EphemeralStore;
  private logger: ConsoleLogger;
  private performance: SimplePerformanceTracker;
  private env: Env;
  private waitUntil?: (work: Promise<unknown>) => void;

  /**
   * @param waitUntil - Optional ExecutionContext.waitUntil. When supplied,
   *   bookkeeping the caller does not need to see the result of (session cache
   *   priming, security-event logging, clearing failed-login counters) is
   *   handed to the runtime instead of being awaited before the response. Left
   *   undefined, that work is awaited inline as before, so callers without a
   *   request context — tests included — keep their existing semantics.
   */
  constructor(env: Env, waitUntil?: (work: Promise<unknown>) => void) {
    this.env = env;
    this.db = getDatabaseConnection(env);
    this.dbAuthService = new DatabaseAuthService(env.DB, env);
    this.verificationService = new VerificationService(env.DB, env);
    this.cache = new KVCacheService(env.CACHE_KV);
    this.counters = ephemeralStore(env);
    this.logger = new ConsoleLogger("auth-service");
    this.performance = new SimplePerformanceTracker();
    this.waitUntil = waitUntil;
  }

  /**
   * Run post-response bookkeeping off the critical path when we have a runtime
   * to hand it to. Each of these already swallows and logs its own errors, so
   * the combined promise does not reject.
   */
  private async runInBackground(work: Promise<unknown>): Promise<void> {
    if (this.waitUntil) {
      this.waitUntil(work);
      return;
    }
    await work;
  }

  // Core Authentication Methods
  async login(data: LoginData): Promise<AuthResult> {
    const timer = this.performance.startTimer("auth.login");

    try {
      let lockedAccountId: string | undefined;
      // Rate limiting check
      const lockedOut = async (error: string): Promise<AuthResult> => {
        await this.logLockout(lockedAccountId, data.deviceInfo);
        this.performance.recordMetric("auth.login.rate_limited", 1);

        return { success: false, reason: "rate_limited", error };
      };

      // Pre-lookup throttle: IP-based only. The per-account lockout runs
      // inside the lookup, once the shop-scoped account is known.
      const rateLimitError = await this.checkRateLimit(
        data.username,
        data.deviceInfo?.ipAddress,
        data.shop,
      );
      if (rateLimitError) return lockedOut(rateLimitError);

      // Call the existing DatabaseAuthService
      let attemptReserved = false;
      const dbResult = await this.dbAuthService.login({
        ...data,
        // Runs right before bcrypt, so this is where the attempt is spent.
        isAccountLocked: async (userId) => {
          attemptReserved = await this.reservePasswordAttempt(
            userId,
            data.username,
            data.deviceInfo?.ipAddress,
            data.shop,
          );
          if (!attemptReserved) lockedAccountId = userId;
          return !attemptReserved;
        },
      });

      if (dbResult.reason === "rate_limited") {
        return lockedOut(LOGIN_RATE_LIMIT_ERROR);
      }

      // Not a credential failure: the caller only has to name its shop, so it
      // must not count toward the lockout or raise a LOGIN_FAILED event.
      if (dbResult.reason === "shop_required") {
        return {
          success: false,
          reason: "shop_required",
          error: dbResult.error,
        };
      }

      const result = this.toFeatureResult(dbResult);

      if (result.success && result.user && result.tokens) {
        // None of this gates the token we are about to return, and it used to
        // run as three sequential round trips before the response was written.
        // Fan it out and, when the runtime gives us a waitUntil, let it finish
        // after the client already has its answer.
        await this.runInBackground(
          Promise.all([
            this.logSecurityEvent({
              type: "LOGIN",
              userId: result.user.id,
              ipAddress: data.deviceInfo?.ipAddress,
              userAgent: data.deviceInfo?.userAgent,
            }),
            this.clearFailedLoginAttempts(
              result.user.username,
              data.deviceInfo?.ipAddress,
              data.shop,
              result.user.id,
            ),
          ]),
        );

        this.logger.info("User login successful", {
          userId: result.user.id,
          username: result.user.username,
          role: result.user.role,
        });

        this.performance.recordMetric("auth.login.success", 1);
      } else {
        // A wrong password was already counted before bcrypt. What is left
        // never reached a comparison, so counting it can wait.
        await this.runInBackground(
          Promise.all([
            attemptReserved
              ? Promise.resolve()
              : this.logFailedLoginAttempt(
                  data.username,
                  data.deviceInfo?.ipAddress,
                  data.shop,
                ),
            // An unknown username is left out: it may be a password typed in
            // that field.
            this.logSecurityEvent({
              type: "LOGIN_FAILED",
              userId: dbResult.failedAccountId,
              ipAddress: data.deviceInfo?.ipAddress,
              userAgent: data.deviceInfo?.userAgent,
            }),
          ]),
        );

        this.performance.recordMetric("auth.login.failed", 1);
      }

      return result;
    } catch (error) {
      this.logger.error("Login failed", error as Error, {
        username: data.username,
      });
      this.performance.recordMetric("auth.login.error", 1);

      // Log security event for system errors
      await this.logSecurityEvent({
        type: "LOGIN_FAILED",
        ipAddress: data.deviceInfo?.ipAddress,
        metadata: { reason: "system_error" },
      });

      throw error;
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric("auth.login.duration", duration, "ms");
    }
  }

  /** A blocked client can retry all day: one row per account, IP and window. */
  private async logLockout(
    userId: string | undefined,
    deviceInfo?: DeviceInfo,
  ): Promise<void> {
    const ipAddress = deviceInfo?.ipAddress;
    try {
      const first = await this.counters.increment(
        `lockout-logged:${userId ?? ""}:${ipAddress ?? "unknown"}`,
        { limit: 1, expirationTtl: LOGIN_RATE_LIMIT_TTL_SECONDS },
      );
      if (first === null) return;
    } catch (error) {
      this.logger.error("Failed to count lockout", error as Error);
      return;
    }
    await this.logSecurityEvent({
      type: "ACCOUNT_LOCKED",
      userId,
      ipAddress,
      userAgent: deviceInfo?.userAgent,
      metadata: { reason: "login_rate_limit" },
    });
  }

  /** Maps the database layer's login result onto this feature's shape. */
  private toFeatureResult(
    dbResult: Awaited<ReturnType<DatabaseAuthService["login"]>>,
  ): AuthResult {
    return {
      success: dbResult.success,
      reason: dbResult.reason,
      user: dbResult.user
        ? {
            ...dbResult.user,
            role: dbResult.user.role as UserRole,
            restaurantId: dbResult.user.restaurantId || undefined, // Keep as string
            isVerified: false, // Would need to be fetched from database
            twoFactorEnabled: false, // Would need to be fetched from database
            createdAt: new Date(), // Would need to be fetched from database
            updatedAt: new Date(), // Would need to be fetched from database
          }
        : undefined,
      tokens: dbResult.tokens
        ? {
            ...dbResult.tokens,
            expiresIn: Math.floor(
              (dbResult.tokens.expiresAt.getTime() - Date.now()) / 1000,
            ),
          }
        : undefined,
      error: dbResult.error,
    };
  }

  /**
   * Session for an account a provider already vouched for (staff OAuth). The
   * database layer re-applies the account gates; the bookkeeping matches
   * password login, tagged with the method so the two are tellable apart.
   */
  async loginWithOAuth(
    userId: string,
    provider: string,
    ctx: { deviceInfo?: DeviceInfo; location?: LocationInfo },
  ): Promise<AuthResult> {
    const dbResult = await this.dbAuthService.loginVerifiedUser(userId, ctx);
    const result = this.toFeatureResult(dbResult);
    if (result.success && result.user && result.tokens) {
      await this.runInBackground(
        Promise.all([
          this.logSecurityEvent({
            type: "LOGIN",
            userId: result.user.id,
            ipAddress: ctx.deviceInfo?.ipAddress,
            userAgent: ctx.deviceInfo?.userAgent,
            metadata: { method: "oauth", provider },
          }),
        ]),
      );
    } else {
      await this.runInBackground(
        this.logSecurityEvent({
          type: "LOGIN_FAILED",
          userId,
          ipAddress: ctx.deviceInfo?.ipAddress,
          userAgent: ctx.deviceInfo?.userAgent,
          metadata: { method: "oauth", provider },
        }),
      );
    }
    return result;
  }

  async register(data: RegisterData, createdBy?: string): Promise<AuthResult> {
    const timer = this.performance.startTimer("auth.register");

    try {
      // Validate role permissions
      if (createdBy) {
        await this.validateRoleCreationPermissions(createdBy, data.role);
      }

      // Call the existing DatabaseAuthService
      const dbRegisterData = {
        ...data,
        restaurantId: data.restaurantId || undefined,
      };
      const dbResult = await this.dbAuthService.register(dbRegisterData);

      // Transform database result to match our interface
      const result: AuthResult = {
        success: dbResult.success,
        reason: dbResult.reason,
        user: dbResult.user
          ? {
              ...dbResult.user,
              role: dbResult.user.role as UserRole,
              restaurantId: dbResult.user.restaurantId || undefined, // Keep as string
              email: data.email,
              phone: data.phone,
              isVerified: false,
              twoFactorEnabled: false,
              createdAt: new Date(),
              updatedAt: new Date(),
            }
          : undefined,
        tokens: dbResult.tokens
          ? {
              ...dbResult.tokens,
              expiresIn: Math.floor(
                (dbResult.tokens.expiresAt.getTime() - Date.now()) / 1000,
              ),
            }
          : undefined,
        error: dbResult.error,
      };

      if (result.success && result.user) {
        // Would log security event for user registration
        // Note: 'USER_REGISTERED' is not in the SecurityEvent type enum
        // This is a placeholder for future implementation

        // Clear registration cache
        await this.cache.delete(`user:${result.user.username}`);

        this.logger.info("User registration successful", {
          userId: result.user.id,
          username: result.user.username,
          role: result.user.role,
          createdBy,
        });

        this.performance.recordMetric("auth.register.success", 1);
      } else {
        this.performance.recordMetric("auth.register.failed", 1);
      }

      return result;
    } catch (error) {
      this.logger.error("Registration failed", error as Error, {
        username: data.username,
      });
      this.performance.recordMetric("auth.register.error", 1);
      throw error;
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric("auth.register.duration", duration, "ms");
    }
  }

  async refreshToken(refreshToken: string): Promise<AuthResult> {
    const timer = this.performance.startTimer("auth.refreshToken");

    try {
      // Call the existing DatabaseAuthService
      const dbResult = await this.dbAuthService.refreshToken(refreshToken);

      // Transform database result to match our interface
      const result: AuthResult = {
        success: dbResult.success,
        user: dbResult.user
          ? {
              ...dbResult.user,
              role: dbResult.user.role as UserRole,
              restaurantId: dbResult.user.restaurantId || undefined, // Keep as string
              isVerified: false,
              twoFactorEnabled: false,
              createdAt: new Date(),
              updatedAt: new Date(),
            }
          : undefined,
        tokens: dbResult.tokens
          ? {
              ...dbResult.tokens,
              expiresIn: Math.floor(
                (dbResult.tokens.expiresAt.getTime() - Date.now()) / 1000,
              ),
            }
          : undefined,
        error: dbResult.error,
      };

      if (result.success && result.user && result.tokens) {
        this.logger.debug("Token refresh successful", {
          userId: result.user.id,
        });
        this.performance.recordMetric("auth.refreshToken.success", 1);
      } else {
        this.performance.recordMetric("auth.refreshToken.failed", 1);
      }

      return result;
    } catch (error) {
      this.logger.error("Token refresh failed", error as Error);
      this.performance.recordMetric("auth.refreshToken.error", 1);
      throw error;
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric(
        "auth.refreshToken.duration",
        duration,
        "ms",
      );
    }
  }

  async logout(
    userId: string,
    token?: string,
    allSessions?: boolean,
  ): Promise<boolean> {
    const timer = this.performance.startTimer("auth.logout");

    try {
      // Call the existing DatabaseAuthService
      const success = await this.dbAuthService.logout(userId, token);

      if (success) {
        // Clear cached sessions
        if (allSessions) {
          await this.cache.clear(`user-session:${userId}`);
        } else if (token) {
          await this.cache.delete(`token:${token}`);
        }

        // POST /logout audits a single sign-out itself, with the caller's IP.
        if (allSessions) {
          await this.logSecurityEvent({
            type: "LOGOUT",
            userId,
            metadata: { allSessions },
          });
        }

        this.logger.info("User logout successful", { userId, allSessions });
        this.performance.recordMetric("auth.logout.success", 1);
      } else {
        this.performance.recordMetric("auth.logout.failed", 1);
      }

      return success;
    } catch (error) {
      this.logger.error("Logout failed", error as Error, { userId });
      this.performance.recordMetric("auth.logout.error", 1);
      return false;
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric("auth.logout.duration", duration, "ms");
    }
  }

  async validateToken(token: string): Promise<TokenValidation> {
    const timer = this.performance.startTimer("auth.validateToken");

    try {
      // Check cache first - handle cache errors gracefully
      const cacheKey = `token-validation:${token}`;
      let cached: TokenValidation | null = null;

      try {
        cached = await this.cache.get<TokenValidation>(cacheKey);
        if (cached) {
          this.logger.debug("Token validation retrieved from cache");
          return cached;
        }
      } catch (cacheError) {
        this.logger.warn("Cache retrieval failed, falling back to database", {
          error: (cacheError as Error).message,
        });
      }

      // Call the existing DatabaseAuthService
      const result = await this.dbAuthService.validateToken(token);

      // Transform result to match our interface
      const validation: TokenValidation = {
        valid: result.valid,
        user: result.user
          ? {
              id: result.user.id,
              username: result.user.username,
              fullName: result.user.fullName,
              role: result.user.role,
              restaurantId: result.user.restaurantId,
              isActive: result.user.isActive,
              isVerified: false, // Would need to be fetched from user record
              twoFactorEnabled: false, // Would need to be fetched from user record
              createdAt: new Date(),
              updatedAt: new Date(),
            }
          : undefined,
        error: result.error,
      };

      // Cache the result for a short time - handle cache errors gracefully
      if (validation.valid) {
        try {
          await this.cache.set(cacheKey, validation, CACHE_TTL.SHORT);
        } catch (cacheError) {
          this.logger.warn("Cache storage failed, but validation succeeded", {
            error: (cacheError as Error).message,
          });
        }
      }

      this.performance.recordMetric("auth.validateToken.success", 1);
      return validation;
    } catch (error) {
      this.logger.error("Token validation failed", error as Error);
      this.performance.recordMetric("auth.validateToken.error", 1);

      return {
        valid: false,
        error: "Token validation failed",
      };
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric(
        "auth.validateToken.duration",
        duration,
        "ms",
      );
    }
  }

  // User Management Methods
  async getUserProfile(userId: string): Promise<UserProfile | null> {
    const timer = this.performance.startTimer("auth.getUserProfile");

    try {
      // Try cache first
      const cacheKey = `user-profile:${userId}`;
      const cached = await this.cache.get<UserProfile>(cacheKey);

      if (cached) {
        this.logger.debug("User profile retrieved from cache", { userId });
        return cached;
      }

      const user = await this.db
        .select({
          id: users.id,
          username: users.username,
          fullName: users.fullName,
          email: users.email,
          phone: users.phone,
          role: users.role,
          restaurantId: users.restaurantId,
          adminTier: users.adminTier,
          isActive: users.isActive,
          isVerified: users.isVerified,
          lastLoginAt: users.lastLoginAt,
          passwordChangedAt: users.passwordChangedAt,
          emailVerifiedAt: users.emailVerifiedAt,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .get();

      if (!user) {
        return null;
      }

      const userSessions = await this.getUserSessions(userId);

      const profile: UserProfile = {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email || undefined,
        phone: user.phone || undefined,
        role: user.role as UserRole,
        restaurantId: user.restaurantId || undefined,
        adminTier: user.adminTier || undefined,
        isActive: user.isActive,
        isVerified: user.isVerified,
        lastLoginAt: user.lastLoginAt || undefined,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        twoFactorEnabled: false,
        sessions: userSessions,
      };

      // Cache the result
      await this.cache.set(cacheKey, profile, CACHE_TTL.MEDIUM);

      this.performance.recordMetric("auth.getUserProfile.success", 1);
      return profile;
    } catch (error) {
      this.logger.error("Failed to get user profile", error as Error, {
        userId,
      });
      this.performance.recordMetric("auth.getUserProfile.error", 1);
      return null;
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric(
        "auth.getUserProfile.duration",
        duration,
        "ms",
      );
    }
  }

  async updateUserProfile(
    userId: string,
    data: Partial<AuthUser>,
  ): Promise<AuthUser | null> {
    const timer = this.performance.startTimer("auth.updateUserProfile");

    try {
      const updates: Partial<typeof users.$inferInsert> = {};
      if (data.fullName !== undefined) updates.fullName = data.fullName;
      if (data.email !== undefined) updates.email = data.email;
      if (data.phone !== undefined) updates.phone = data.phone;

      if (Object.keys(updates).length === 0) {
        return null;
      }

      const [updatedUser] = await this.db
        .update(users)
        .set({
          ...updates,
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, userId), eq(users.isActive, true)))
        .returning({
          id: users.id,
          username: users.username,
          fullName: users.fullName,
          email: users.email,
          phone: users.phone,
          role: users.role,
          restaurantId: users.restaurantId,
          isActive: users.isActive,
          isVerified: users.isVerified,
          lastLoginAt: users.lastLoginAt,
          passwordChangedAt: users.passwordChangedAt,
          emailVerifiedAt: users.emailVerifiedAt,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });

      await this.cache.delete(`user-profile:${userId}`);
      await this.cache.delete(`user:${userId}`);

      if (!updatedUser) {
        return null;
      }

      return {
        ...updatedUser,
        role: updatedUser.role as UserRole,
        restaurantId: updatedUser.restaurantId || undefined,
        email: updatedUser.email || undefined,
        phone: updatedUser.phone || undefined,
        lastLoginAt: updatedUser.lastLoginAt || undefined,
        passwordChangedAt: updatedUser.passwordChangedAt || undefined,
        emailVerifiedAt: updatedUser.emailVerifiedAt || undefined,
        twoFactorEnabled: false,
      };
    } catch (error) {
      this.logger.error("Failed to update user profile", error as Error, {
        userId,
      });
      this.performance.recordMetric("auth.updateUserProfile.error", 1);
      return null;
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric(
        "auth.updateUserProfile.duration",
        duration,
        "ms",
      );
    }
  }

  async changePassword(
    userId: string,
    oldPassword: string,
    newPassword: string,
  ): Promise<{ success: boolean; error?: string }> {
    const timer = this.performance.startTimer("auth.changePassword");

    try {
      // Call the existing DatabaseAuthService
      const result = await this.dbAuthService.changePassword(
        userId,
        oldPassword,
        newPassword,
      );

      if (result.success) {
        // Clear user caches
        await this.cache.delete(`user-profile:${userId}`);
        await this.cache.clear(`user-session:${userId}`);

        this.logger.info("Password change successful", { userId });
        this.performance.recordMetric("auth.changePassword.success", 1);
      } else {
        this.performance.recordMetric("auth.changePassword.failed", 1);
      }

      return result;
    } catch (error) {
      this.logger.error("Password change failed", error as Error, { userId });
      this.performance.recordMetric("auth.changePassword.error", 1);
      return {
        success: false,
        error: "Failed to change password",
      };
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric(
        "auth.changePassword.duration",
        duration,
        "ms",
      );
    }
  }

  // Session Management Methods
  async getUserSessions(userId: string): Promise<SessionSummary[]> {
    const timer = this.performance.startTimer("auth.getUserSessions");

    try {
      // Call the existing DatabaseAuthService
      const sessions = await this.dbAuthService.getUserSessions(userId);

      // Transform to match our interface
      const parseJsonField = <T>(value: unknown): T | undefined => {
        if (!value) return undefined;
        if (typeof value !== "string") return value as T;
        try {
          return JSON.parse(value) as T;
        } catch {
          return undefined;
        }
      };

      const sessionSummaries: SessionSummary[] = sessions.map(
        (session: DatabaseSessionSummary) => ({
          id: String(session.id),
          deviceInfo: parseJsonField<DeviceInfo>(session.deviceInfo),
          location: parseJsonField<LocationInfo>(session.location),
          lastAccessedAt: session.lastAccessedAt
            ? new Date(session.lastAccessedAt)
            : undefined,
          expiresAt: new Date(session.expiresAt),
          isCurrent: false, // Would need to be determined based on current request
          createdAt: new Date(session.createdAt),
        }),
      );

      this.performance.recordMetric("auth.getUserSessions.success", 1);
      return sessionSummaries;
    } catch (error) {
      this.logger.error("Failed to get user sessions", error as Error, {
        userId,
      });
      this.performance.recordMetric("auth.getUserSessions.error", 1);
      return [];
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric(
        "auth.getUserSessions.duration",
        duration,
        "ms",
      );
    }
  }

  async terminateSession(userId: string, sessionId: string): Promise<boolean> {
    const timer = this.performance.startTimer("auth.terminateSession");

    try {
      const result = await this.db
        .update(sessions)
        .set({
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
        .returning({ id: sessions.id });

      if (result.length > 0) {
        await this.logSecurityEvent({
          type: "LOGOUT",
          userId,
          metadata: { sessionId, terminated: true },
        });
      }

      return result.length > 0;
    } catch (error) {
      this.logger.error("Failed to terminate session", error as Error, {
        userId,
        sessionId,
      });
      this.performance.recordMetric("auth.terminateSession.error", 1);
      return false;
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric(
        "auth.terminateSession.duration",
        duration,
        "ms",
      );
    }
  }

  async terminateAllSessions(userId: string): Promise<boolean> {
    const timer = this.performance.startTimer("auth.terminateAllSessions");

    try {
      // Call logout with no specific token to terminate all sessions
      const result = await this.logout(userId, undefined, true);

      this.performance.recordMetric("auth.terminateAllSessions.success", 1);
      return result;
    } catch (error) {
      this.logger.error("Failed to terminate all sessions", error as Error, {
        userId,
      });
      this.performance.recordMetric("auth.terminateAllSessions.error", 1);
      return false;
    } finally {
      const duration = this.performance.endTimer(timer);
      this.performance.recordMetric(
        "auth.terminateAllSessions.duration",
        duration,
        "ms",
      );
    }
  }

  // Two-Factor Authentication Methods (Placeholder implementations)
  async setupTwoFactor(
    userId: string,
    _password: string,
  ): Promise<{ secret: string; qrCode: string; backupCodes: string[] }> {
    this.logger.warn("setupTwoFactor not implemented", { userId });
    throw new Error("Two-factor authentication not yet implemented");
  }

  async verifyTwoFactor(
    userId: string,
    _token: string,
    _backupCode?: string,
  ): Promise<{ success: boolean; error?: string }> {
    this.logger.warn("verifyTwoFactor not implemented", { userId });
    return {
      success: false,
      error: "Two-factor authentication not yet implemented",
    };
  }

  async disableTwoFactor(
    userId: string,
    _password: string,
    _token?: string,
  ): Promise<{ success: boolean; error?: string }> {
    this.logger.warn("disableTwoFactor not implemented", { userId });
    return {
      success: false,
      error: "Two-factor authentication not yet implemented",
    };
  }

  async generateBackupCodes(userId: string): Promise<TwoFactorBackupCodes> {
    this.logger.warn("generateBackupCodes not implemented", { userId });
    throw new Error("Two-factor authentication not yet implemented");
  }

  // Password Reset Methods
  async requestPasswordReset(
    identifier: string,
    shop?: string,
  ): Promise<{
    success: boolean;
    reason?: PasswordResetFailureReason;
    error?: string;
  }> {
    const resetTarget = await this.resolvePasswordResetTarget(identifier, shop);
    if (!resetTarget) {
      // Do not reveal account existence.
      return { success: true };
    }

    const result = await this.verificationService.requestPasswordReset({
      identifier: resetTarget.identifier,
      method: resetTarget.method,
    });

    // No userId: no such account, so nothing was sent and nothing happened.
    if (result.success && result.userId) {
      await this.logSecurityEvent({
        type: "PASSWORD_RESET_REQUESTED",
        userId: result.userId,
      });
    }

    return {
      success: result.success,
      reason: result.reason,
      error: result.error,
    };
  }

  private async resolvePasswordResetTarget(
    identifier: string,
    shop?: string,
  ): Promise<{ identifier: string; method: "email" | "sms" } | null> {
    if (identifier.includes("@")) {
      return { identifier, method: "email" };
    }

    // Usernames repeat across shops: pin to the named shop, and with none
    // refuse to guess when several accounts match (same generic reply as an
    // unknown username, so nothing leaks).
    const matches = await this.db
      .select({
        email: users.email,
        phone: users.phone,
      })
      .from(users)
      .leftJoin(restaurants, eq(restaurants.id, users.restaurantId))
      .where(
        and(
          eq(users.username, identifier),
          shop
            ? eq(restaurants.loginSlug, shop.trim().toLowerCase())
            : undefined,
        ),
      )
      .limit(2)
      .all();
    if (matches.length > 1) return null;
    const user = matches[0];

    if (user?.email) {
      return { identifier: user.email, method: "email" };
    }

    if (user?.phone) {
      return { identifier: user.phone, method: "sms" };
    }

    if (/^[\d\s\-+()]+$/.test(identifier)) {
      return { identifier, method: "sms" };
    }

    return null;
  }

  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{
    success: boolean;
    reason?: PasswordResetFailureReason;
    error?: string;
  }> {
    const result = await this.verificationService.resetPassword({
      token,
      newPassword,
      ipAddress: "0.0.0.0",
    });

    if (result.success) {
      await this.logSecurityEvent({
        type: "PASSWORD_RESET_COMPLETED",
        userId: result.userId,
      });
    }

    return {
      success: result.success,
      reason: result.reason,
      error: result.error,
    };
  }

  // Email Verification Methods
  async requestEmailVerification(
    userId: string,
  ): Promise<{ success: boolean; error?: string }> {
    const user = await this.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .get();

    if (!user?.email) {
      return { success: false, error: "User email not found" };
    }

    const result = await this.verificationService.sendEmailVerification({
      userId,
      email: user.email,
    });

    return { success: result.success, error: result.error };
  }

  async verifyEmail(
    token: string,
  ): Promise<{ success: boolean; error?: string }> {
    const result = await this.verificationService.verifyEmail({ token });

    if (result.success) {
      await this.logSecurityEvent({
        type: "EMAIL_VERIFIED",
        userId: result.userId,
      });
    }

    return { success: result.success, error: result.error };
  }

  // Security and Monitoring Methods
  /** One `audit_logs` row; the weekly cron drops it at 90 days. */
  async logSecurityEvent(event: NewSecurityEvent): Promise<void> {
    try {
      const [action] = Object.entries(SECURITY_ACTIONS).find(
        ([, { type }]) => type === event.type,
      ) ?? [event.type.toLowerCase()];
      // The shop sees its own sign-ins; the rest is for platform staff.
      const shopSees =
        action === AUDIT_ACTIONS.LOGIN ||
        action === AUDIT_ACTIONS.LOGIN_FAILED ||
        action === AUDIT_ACTIONS.LOGOUT;
      const [account] =
        shopSees && event.userId
          ? await this.db
              .select({ restaurantId: users.restaurantId })
              .from(users)
              .where(eq(users.id, event.userId))
          : [];
      const success =
        event.type !== "LOGIN_FAILED" && event.type !== "ACCOUNT_LOCKED";
      await recordAudit(this.db, [
        {
          // Only a completed sign-in or sign-out proves who acted.
          userId: shopSees && success ? event.userId : null,
          restaurantId: account?.restaurantId ?? null,
          action,
          resource: "logins",
          resourceId: event.userId,
          description: event.type,
          changes: event.metadata ? { metadata: event.metadata } : undefined,
          ipAddress: event.ipAddress,
          userAgent: event.userAgent,
          success,
        },
      ]);
    } catch (error) {
      this.logger.error("Failed to log security event", error as Error, {
        type: event.type,
      });
    }
  }

  /** Newest first. */
  async getSecurityEvents({
    type,
    severity,
    startDate,
    endDate,
    page = 1,
    limit = 50,
  }: SecurityEventQuery = {}): Promise<SecurityEvent[]> {
    const actions = Object.entries(SECURITY_ACTIONS)
      .filter(
        ([, entry]) =>
          (!type || entry.type === type) &&
          (!severity || entry.severity === severity),
      )
      .map(([action]) => action);
    const rows = await this.db
      .select({
        action: auditLogs.action,
        accountId: auditLogs.resourceId,
        username: users.username,
        restaurantName: restaurants.name,
        ipAddress: auditLogs.ipAddress,
        userAgent: auditLogs.userAgent,
        changes: auditLogs.changes,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.resourceId))
      .leftJoin(restaurants, eq(restaurants.id, users.restaurantId))
      .where(
        and(
          inArray(auditLogs.action, actions),
          startDate ? gte(auditLogs.createdAt, new Date(startDate)) : undefined,
          endDate ? lte(auditLogs.createdAt, new Date(endDate)) : undefined,
        ),
      )
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit)
      .offset((page - 1) * limit);

    return rows.map((row) => ({
      ...SECURITY_ACTIONS[row.action],
      userId: row.accountId ?? undefined,
      username: row.username ?? undefined,
      restaurantName: row.restaurantName ?? undefined,
      ipAddress: row.ipAddress ?? undefined,
      userAgent: row.userAgent ?? undefined,
      metadata: row.changes?.metadata,
      timestamp: row.createdAt,
    }));
  }

  async checkAccountSecurity(userId: string): Promise<AccountSecurity> {
    const user = await this.db
      .select({
        passwordChangedAt: users.passwordChangedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .get();

    const failedLoginAttempts = Number(
      (await this.counters.get(accountFailureKey(userId))) ?? 0,
    );
    return {
      failedLoginAttempts,
      passwordStrength: "UNKNOWN",
      lastPasswordChangeAt: user?.passwordChangedAt || undefined,
      suspiciousActivity: failedLoginAttempts >= LOGIN_USERNAME_FAILURE_LIMIT,
    };
  }

  async getAuthStatistics(timeRange = "30d"): Promise<AuthStatistics> {
    const startDate = this.getStartDateForTimeRange(timeRange);
    const [totalUsersResult] = await this.db
      .select({ total: count() })
      .from(users);
    const [activeUsersResult] = await this.db
      .select({ total: count() })
      .from(users)
      .where(eq(users.isActive, true));
    const [dailyLoginsResult] = await this.db
      .select({ total: count() })
      .from(sessions)
      .where(gt(sessions.createdAt, startDate));
    const platformStats = await this.db
      .select({
        platform: sql<string>`json_extract(${sessions.deviceInfo}, '$.platform')`,
        total: count(),
      })
      .from(sessions)
      .where(gt(sessions.createdAt, startDate))
      .groupBy(sql`json_extract(${sessions.deviceInfo}, '$.platform')`);
    const [uniqueDevicesResult] = await this.db
      .select({
        total: sql<number>`COUNT(DISTINCT ${sessions.userAgent})`,
      })
      .from(sessions)
      .where(gt(sessions.createdAt, startDate));

    const platformDistribution: Record<string, number> = {};
    for (const row of platformStats) {
      if (row.platform) {
        platformDistribution[row.platform] = row.total;
      }
    }

    return {
      totalUsers: totalUsersResult?.total || 0,
      activeUsers: activeUsersResult?.total || 0,
      dailyLogins: dailyLoginsResult?.total || 0,
      uniqueDevices: uniqueDevicesResult?.total || 0,
      platformDistribution,
      recentSecurityEvents: await this.getSecurityEvents({ limit: 10 }),
    };
  }

  private getStartDateForTimeRange(timeRange: string): Date {
    const now = new Date();
    const daysByRange: Record<string, number> = {
      "24h": 1,
      "7d": 7,
      "30d": 30,
      "90d": 90,
      "1y": 365,
    };
    now.setDate(now.getDate() - (daysByRange[timeRange] || 30));
    return now;
  }

  // Private Helper Methods
  private async validateRoleCreationPermissions(
    creatorId: string,
    targetRole: number,
  ): Promise<void> {
    // Implementation would check if creator has permission to create users with target role
    // For now, just log the check
    this.logger.debug("Role creation permission check", {
      creatorId,
      targetRole,
    });
  }

  /**
   * Spend one password comparison from the IP, username+IP and account
   * budgets before bcrypt runs, so parallel guesses cannot all pass the same
   * count. A successful login deletes all three.
   */
  private async reservePasswordAttempt(
    userId: string,
    username: string,
    ipAddress?: string,
    shop?: string,
  ): Promise<boolean> {
    try {
      // Read first: a locked account must not use up the shared-IP budget.
      const failures = await this.counters.get(accountFailureKey(userId));
      if (Number(failures ?? 0) >= LOGIN_USERNAME_FAILURE_LIMIT) return false;

      // IP budgets first, so an IP over its limit cannot lock accounts.
      if (!(await this.countIpFailure(username, ipAddress, shop))) return false;

      const count = await this.counters.increment(accountFailureKey(userId), {
        limit: LOGIN_USERNAME_FAILURE_LIMIT,
        expirationTtl: LOGIN_RATE_LIMIT_TTL_SECONDS,
      });
      return count !== null;
    } catch (error) {
      this.logger.error("Failed to check account lockout", error as Error);
      return true;
    }
  }

  /** Counts one attempt per IP key; false when either is already at its limit. */
  private async countIpFailure(
    username: string,
    ipAddress?: string,
    shop?: string,
  ): Promise<boolean> {
    const { usernameIpKey, ipKey } = loginRateLimitKeys(
      username,
      ipAddress,
      shop,
    );
    const counts = await Promise.all(
      [usernameIpKey, ...(ipKey ? [ipKey] : [])].map((key) =>
        this.counters.increment(key, {
          limit: LOGIN_IP_FAILURE_LIMIT,
          expirationTtl: LOGIN_RATE_LIMIT_TTL_SECONDS,
        }),
      ),
    );
    return !counts.includes(null);
  }

  private async checkRateLimit(
    username: string,
    ipAddress?: string,
    shop?: string,
  ): Promise<string | null> {
    try {
      const { normalizedUsername, usernameIpKey, ipKey } = loginRateLimitKeys(
        username,
        ipAddress,
        shop,
      );

      const [usernameIpAttempts, ipAttempts] = await Promise.all([
        this.counters.get(usernameIpKey),
        ipKey ? this.counters.get(ipKey) : Promise.resolve(null),
      ]);

      const usernameIpCount = Number(usernameIpAttempts ?? 0);
      const ipCount = Number(ipAttempts ?? 0);
      const limited =
        usernameIpCount >= LOGIN_IP_FAILURE_LIMIT ||
        ipCount >= LOGIN_IP_FAILURE_LIMIT;

      this.logger.debug("Rate limit check", {
        username: normalizedUsername,
        ipAddress: ipAddress || "unknown",
        usernameIpCount,
        ipCount,
        limited,
      });

      return limited ? LOGIN_RATE_LIMIT_ERROR : null;
    } catch (error) {
      this.logger.error("Failed to check login rate limit", error as Error);
      return null;
    }
  }

  /**
   * Counts a failure that never reached bcrypt (unknown user or shop, retired
   * login): IP counters only, never an account.
   */
  private async logFailedLoginAttempt(
    username: string,
    ipAddress?: string,
    shop?: string,
  ): Promise<void> {
    try {
      await this.countIpFailure(username, ipAddress, shop);
    } catch (error) {
      this.logger.error("Failed to log failed login attempt", error as Error);
    }
  }

  private async clearFailedLoginAttempts(
    username: string,
    ipAddress: string | undefined,
    shop: string | undefined,
    userId: string,
  ): Promise<void> {
    try {
      const { usernameIpKey, ipKey } = loginRateLimitKeys(
        username,
        ipAddress,
        shop,
      );
      const clears = [
        this.counters.delete(accountFailureKey(userId)),
        this.counters.delete(usernameIpKey),
      ];

      if (ipKey) {
        clears.push(this.counters.delete(ipKey));
      }

      await Promise.all(clears);
    } catch (error) {
      this.logger.error(
        "Failed to clear failed login attempts",
        error as Error,
      );
    }
  }
}
