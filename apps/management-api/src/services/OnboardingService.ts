/**
 * Onboarding Service
 *
 * Handles self-service onboarding application management
 */

import type {
  ManagementEnv,
  OnboardingApplication,
  OnboardingStatus,
  OnboardingPlanId,
  CreateApplicationRequest,
} from "../types";
import { TenantService } from "./TenantService";
import { randomBase36, randomBase36Upper } from "../utils/random";
import { createSubdomainBase } from "../utils/subdomain";
import {
  auditLogs,
  DEFAULT_BILLING_CYCLE_MS,
  errorReports,
  marketJoinRequests,
  markets,
  orders,
  PLAN_TIERS,
  passwordResetTokens,
  planIdToTier,
  parseRegionPolicyLayer,
  regionPolicies,
  restaurants,
  shopSubscriptions,
  storageCounters,
  TRIAL_DURATION_MS,
  usageEvents,
  usageMeterBuckets,
  usageMeters,
  users,
  CloudflareEmailProvider,
  loginSlugFromId,
  randomLoginSlug,
  type PaidPlanTier,
} from "@makanmasak/database";
import { ApiError, conflict, generateUUID } from "@makanmasak/utils";
import {
  COUNTRY_PROFILES,
  normalizeCountryCode,
} from "@makanmasak/shared-types";
import bcrypt from "bcryptjs";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  onboardingApplicationAuditEvents,
  onboardingApplicationRateLimits,
  onboardingApplications,
  onboardingCredentialDeliveries,
  tenants,
} from "../db/onboarding-tables";
import { applicantEmails } from "./onboarding-applicant-emails";

/** Applications accepted per client IP per window. */
const APPLICATION_RATE_LIMIT = 5;
const APPLICATION_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const APPLICATION_RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000;

type CredentialDeliveryChannel = "email" | "manual";
type CredentialDeliveryStatus = "sent" | "pending" | "failed";

/**
 * A record of what was handed over, not the credential itself: the setup link
 * embeds a live reset token, so it is built on demand from the platform token
 * instead of being stored here.
 */
interface CredentialDelivery {
  id: string;
  channel: CredentialDeliveryChannel;
  status: CredentialDeliveryStatus;
  recipientEmail: string;
  recipientName: string;
  setupPasswordExpiresAt: string;
  errorMessage?: string;
}

interface ProvisionedOwnerAccount {
  restaurantId: string;
  userId: string;
  username: string;
  setupPasswordToken: string;
  setupPasswordLink: string;
  setupPasswordExpiresAt: string;
}

interface ProvisionedRestaurantInput {
  id: string;
  businessName: string;
  contactEmail: string;
  phone: string;
  address: string;
  district: string;
  countryCode: unknown;
  city: string | null | undefined;
}

interface PlatformEmailNotificationConfig {
  binding: SendEmail;
  recipient: string;
  sender: string;
}

export function buildProvisionedRestaurantValues(
  application: ProvisionedRestaurantInput,
) {
  const countryCode = normalizeCountryCode(application.countryCode);
  if (!countryCode) {
    throw new Error("Unsupported onboarding country");
  }
  const profile = COUNTRY_PROFILES[countryCode];

  return {
    id: application.id,
    name: application.businessName,
    type: "onboarding" as const,
    category: "restaurant" as const,
    description: null,
    address: application.address,
    district: application.district,
    city: application.city ?? profile.cities[0],
    countryCode: profile.countryCode,
    timezone: profile.timezone,
    settings: { currency: profile.currency, autoAcceptOrders: true },
    phone: application.phone,
    email: application.contactEmail,
    isAvailable: false,
    isActive: true,
  };
}

/**
 * A market selected during onboarding is only an application for membership.
 * Membership changes the market fee applied to orders and exposes the shop in
 * the market's shared checkout and discovery surfaces, so it requires a later
 * approval by a platform or market administrator.
 */
export function buildMarketJoinRequestWrites(input: {
  restaurantId: string;
  marketId: string | null | undefined;
  stallNumber: string | null | undefined;
  requestedAt: Date;
}) {
  if (!input.marketId) return [];

  return [
    {
      table: "market_join_requests" as const,
      values: {
        restaurantId: input.restaurantId,
        marketId: input.marketId,
        status: "pending" as const,
        message: input.stallNumber ? `攤位 ${input.stallNumber}` : null,
        requestedAt: input.requestedAt,
      },
    },
  ];
}

/** Minutes between two status-link emails for one application. */
const STATUS_LINK_COOLDOWN_MS = 15 * 60 * 1000;

const PENDING_EMAIL_INDEX = "idx_onboarding_applications_pending_email";

/** D1 and drizzle wrap the SQLite error, so look down the cause chain. */
function isPendingEmailConflict(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e.message.includes(PENDING_EMAIL_INDEX)) return true;
  }
  return false;
}

export class OnboardingService {
  private env: ManagementEnv;
  private tenantService: TenantService;

  constructor(env: ManagementEnv) {
    this.env = env;
    this.tenantService = new TenantService(env);
  }

  /**
   * Check if a subdomain is available
   * Checks both tenants and pending applications
   */
  async checkSubdomainAvailability(
    subdomain: string,
  ): Promise<{ available: boolean; suggestions?: string[] }> {
    const normalizedSubdomain = subdomain.toLowerCase().trim();

    // Check tenants table
    const existingTenant =
      await this.tenantService.getTenantBySubdomain(normalizedSubdomain);
    if (existingTenant) {
      return {
        available: false,
        suggestions: this.generateSubdomainSuggestions(normalizedSubdomain),
      };
    }

    // Check pending applications
    const existingApplication = await this.env.MANAGEMENT_DB.prepare(
      `SELECT id FROM onboarding_applications
       WHERE assigned_subdomain = ? AND status NOT IN ('rejected', 'completed')`,
    )
      .bind(normalizedSubdomain)
      .first();

    if (existingApplication) {
      return {
        available: false,
        suggestions: this.generateSubdomainSuggestions(normalizedSubdomain),
      };
    }

    return { available: true };
  }

  /**
   * Create a new onboarding application
   */
  async createApplication(
    data: CreateApplicationRequest,
    metadata?: { ipAddress?: string; userAgent?: string },
    // An operator-created application records who made it in the audit trail.
    submittedBy?: { id: string; email: string },
  ): Promise<OnboardingApplication> {
    const id = this.generateApplicationId();
    const now = new Date().toISOString();
    const applicationSecret = this.generateApplicationSecret();
    const applicationSecretHash =
      await this.hashApplicationSecret(applicationSecret);

    let assignedSubdomain = this.generateSubdomain(data.businessName);

    // Ensure generated subdomain is also available
    let attempts = 0;
    while (attempts < 5) {
      const check = await this.checkSubdomainAvailability(assignedSubdomain);
      if (check.available) break;
      assignedSubdomain = this.generateSubdomain(data.businessName);
      attempts++;
    }

    const finalAvailability =
      await this.checkSubdomainAvailability(assignedSubdomain);
    if (!finalAvailability.available) {
      throw new Error("Unable to generate an available subdomain");
    }

    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    // idx_onboarding_applications_pending_email (migration 0018) allows one
    // application in review per email. Without it a second application for
    // the same owner would only fail (or silently fork) at approval time.
    try {
      await managementDb.insert(onboardingApplications).values({
        id,
        businessName: data.businessName,
        contactName: data.contactName,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
        address: data.address ?? null,
        district: data.district ?? null,
        city: data.city,
        countryCode: data.countryCode,
        marketId: data.marketId ?? null,
        stallNumber: data.stallNumber ?? null,
        planId: data.planId ?? "trial",
        latitude: data.latitude,
        longitude: data.longitude,
        requestedSubdomain: null,
        assignedSubdomain,
        status: "submitted",
        applicationSecretHash,
        locale: data.locale ?? null,
        // A self-service applicant is mailed the status link right away, which
        // starts the cooldown; an operator-created one is mailed nothing.
        statusLinkSentAtMs: submittedBy ? null : Date.now(),
        ipAddress: metadata?.ipAddress || null,
        userAgent: metadata?.userAgent || null,
        createdAt: now,
        submittedAt: now,
        updatedAt: now,
      });
    } catch (error) {
      if (isPendingEmailConflict(error)) {
        throw conflict(
          "An application for this email is already pending",
          "APPLICATION_ALREADY_PENDING",
        );
      }
      throw error;
    }
    await this.writeApplicationAuditEvent(
      id,
      "submitted",
      submittedBy,
      submittedBy ? { source: "operator" } : {},
    );

    return {
      ...(await this.getApplication(id))!,
      applicationSecret,
    };
  }

  /**
   * Atomically consume one application submission slot for a Cloudflare IP.
   * D1's conditional UPSERT is used instead of KV so parallel Worker requests
   * cannot all observe the same stale count and exceed the limit.
   */
  async consumeApplicationRateLimit(clientIp: string): Promise<boolean> {
    const nowMs = Date.now();
    const windowStartedAtMs =
      nowMs - (nowMs % APPLICATION_RATE_LIMIT_WINDOW_MS);
    const managementDb = drizzle(this.env.MANAGEMENT_DB);

    // The conditional upsert both admits and counts in one statement, so
    // parallel Workers cannot all read the same stale count and overshoot.
    const admitted = await managementDb
      .insert(onboardingApplicationRateLimits)
      .values({ clientIp, windowStartedAtMs, requestCount: 1 })
      .onConflictDoUpdate({
        target: [
          onboardingApplicationRateLimits.clientIp,
          onboardingApplicationRateLimits.windowStartedAtMs,
        ],
        set: {
          requestCount: sql`${onboardingApplicationRateLimits.requestCount} + 1`,
        },
        setWhere: sql`${onboardingApplicationRateLimits.requestCount} < ${APPLICATION_RATE_LIMIT}`,
      })
      .returning({
        requestCount: onboardingApplicationRateLimits.requestCount,
      });

    // Best-effort retention; admission is still decided solely by the atomic
    // statement above if this cleanup is delayed or fails.
    try {
      await managementDb
        .delete(onboardingApplicationRateLimits)
        .where(
          lt(
            onboardingApplicationRateLimits.windowStartedAtMs,
            windowStartedAtMs - APPLICATION_RATE_LIMIT_RETENTION_MS,
          ),
        );
    } catch (error) {
      console.error("[OnboardingService] Rate-limit cleanup failed:", error);
    }

    return admitted.length > 0;
  }

  /**
   * Notify platform operators without making applicant submission depend on
   * either external notification provider. Slack remains the primary channel;
   * Cloudflare Email Service is an independent fallback for deployments where
   * a webhook is deliberately not configured.
   */
  async notifyPlatformOfNewApplication(
    application: OnboardingApplication,
  ): Promise<void> {
    const emailConfig = this.platformEmailNotificationConfig();
    const notifications: Promise<void>[] = [];

    if (this.env.SLACK_WEBHOOK_URL) {
      notifications.push(this.notifyPlatformBySlack(application));
    }
    if (emailConfig) {
      notifications.push(this.notifyPlatformByEmail(application, emailConfig));
    }

    if (notifications.length === 0) {
      if (this.env.NODE_ENV === "production") {
        console.error(
          "[OnboardingService] No platform onboarding notification channel is configured; notification skipped",
        );
      }
      return;
    }

    await Promise.all(notifications);
  }

  private async notifyPlatformBySlack(
    application: OnboardingApplication,
  ): Promise<void> {
    // notifyPlatformOfNewApplication verifies this before calling the helper.
    const webhookUrl = this.env.SLACK_WEBHOOK_URL!;

    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // The business name is applicant-supplied. Slack parses <!channel>
          // and <http://…|text> out of message text, so an unescaped name
          // could ping everyone or disguise a link.
          text: [
            "New MakanMasak onboarding application",
            `Business: ${this.escapeSlackText(application.businessName)}`,
            `Application ID: ${application.id}`,
            `Review: ${this.buildAdminOnboardingLink()}`,
          ].join("\n"),
        }),
      });
      if (!response.ok) {
        console.error(
          `[OnboardingService] Application notification returned ${response.status}`,
        );
      }
    } catch (error) {
      console.error(
        "[OnboardingService] Application notification failed:",
        error,
      );
    }
  }

  /**
   * Uses Cloudflare Email Service only when all of its account-specific
   * settings are present. The body deliberately contains no applicant email,
   * phone number, or contact name.
   */
  private async notifyPlatformByEmail(
    application: OnboardingApplication,
    config: PlatformEmailNotificationConfig,
  ): Promise<void> {
    const reviewUrl = this.buildAdminOnboardingLink();
    const text = [
      "New MakanMasak onboarding application",
      `Business: ${application.businessName}`,
      `Application ID: ${application.id}`,
      `Review: ${reviewUrl}`,
    ].join("\n");

    try {
      await config.binding.send({
        to: config.recipient,
        from: config.sender,
        subject: "New MakanMasak onboarding application",
        text,
        html: [
          "<h1>New MakanMasak onboarding application</h1>",
          `<p><strong>Business:</strong> ${this.escapeHtml(application.businessName)}</p>`,
          `<p><strong>Application ID:</strong> ${this.escapeHtml(application.id)}</p>`,
          `<p><a href="${this.escapeHtml(reviewUrl)}">Review application</a></p>`,
        ].join(""),
      });
    } catch (error) {
      console.error(
        "[OnboardingService] Application email notification failed:",
        error,
      );
    }
  }

  private platformEmailNotificationConfig(): PlatformEmailNotificationConfig | null {
    const recipient = this.env.PLATFORM_NOTIFICATION_EMAIL?.trim();
    const sender = this.env.PLATFORM_NOTIFICATION_EMAIL_FROM?.trim();
    const binding = this.env.ONBOARDING_NOTIFICATION_EMAIL;
    if (!recipient || !sender || !binding) return null;

    return { recipient, sender, binding };
  }

  /** Send the applicant a resumable status URL; the secret stays in its fragment. */
  async sendApplicationReceivedEmail(
    application: OnboardingApplication,
    applicationSecret: string,
  ): Promise<void> {
    if (this.env.ONBOARDING_EMAIL_ENABLED !== "true") return;

    const statusLink = this.buildApplicationStatusLink(
      application.id,
      applicationSecret,
    );
    const result = await this.sendApplicantEmail({
      to: application.contactEmail,
      ...applicantEmails(application.locale).received({
        contactName: application.contactName,
        businessName: application.businessName,
        statusLink,
      }),
    });
    if (!result.success) {
      console.error(
        "[OnboardingService] Application received email failed:",
        result.error,
      );
    }
  }

  /**
   * Mail a fresh status link to the newest non-rejected application for an
   * email, if there is one. The public routes call this for a duplicate
   * submit and for "resend my link", and answer the same 202 whether or not
   * anything was found, so the response never reveals that an email applied.
   *
   * Completed applications count: the status page is where a completed
   * applicant sees the shop is live and what to do next. Rejected ones do
   * not; the rejection email already said so and a new application is the
   * way forward.
   *
   * Only the secret's hash is stored, so a fresh link means a fresh secret,
   * which invalidates the previous link. That is acceptable because the new
   * link goes to the same inbox the old one did.
   */
  async sendStatusLinkEmail(
    email: string,
    kind: "alreadyPending" | "statusLink",
  ): Promise<void> {
    // Without email there is nothing to deliver, and rotating would only
    // break the link the applicant already has.
    if (this.env.ONBOARDING_EMAIL_ENABLED !== "true") return;

    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    const [application] = await managementDb
      .select({
        id: onboardingApplications.id,
        contactName: onboardingApplications.contactName,
        contactEmail: onboardingApplications.contactEmail,
        businessName: onboardingApplications.businessName,
        locale: onboardingApplications.locale,
      })
      .from(onboardingApplications)
      .where(
        and(
          sql`lower(${onboardingApplications.contactEmail}) = lower(${email.trim()})`,
          ne(onboardingApplications.status, "rejected"),
        ),
      )
      .orderBy(desc(onboardingApplications.createdAt))
      .limit(1);
    if (!application) return;

    const nowMs = Date.now();
    const applicationSecret = this.generateApplicationSecret();
    // Rotating and claiming the cooldown in one statement means two
    // concurrent requests cannot both send.
    const claimed = await managementDb
      .update(onboardingApplications)
      .set({
        applicationSecretHash:
          await this.hashApplicationSecret(applicationSecret),
        statusLinkSentAtMs: nowMs,
      })
      .where(
        and(
          eq(onboardingApplications.id, application.id),
          or(
            isNull(onboardingApplications.statusLinkSentAtMs),
            lte(
              onboardingApplications.statusLinkSentAtMs,
              nowMs - STATUS_LINK_COOLDOWN_MS,
            ),
          ),
        ),
      )
      .returning({ id: onboardingApplications.id });
    if (claimed.length === 0) return;

    const result = await this.sendApplicantEmail({
      to: application.contactEmail,
      ...applicantEmails(application.locale)[kind]({
        contactName: application.contactName,
        businessName: application.businessName,
        statusLink: this.buildApplicationStatusLink(
          application.id,
          applicationSecret,
        ),
      }),
    });
    if (!result.success) {
      console.error(
        `[OnboardingService] Status link email for ${application.id} failed:`,
        result.error,
      );
    }
  }

  /**
   * Applicant-facing mail goes through Cloudflare Email Service. Never throws:
   * callers record or log the failure instead.
   */
  private async sendApplicantEmail(message: {
    to: string;
    subject: string;
    text: string;
  }): Promise<{ success: boolean; error?: string }> {
    const from = this.env.ONBOARDING_EMAIL_FROM?.trim();
    if (!from) {
      return {
        success: false,
        error: "ONBOARDING_EMAIL_FROM is not configured",
      };
    }
    const binding = this.env.ONBOARDING_NOTIFICATION_EMAIL;
    if (!binding) {
      return {
        success: false,
        error: "ONBOARDING_NOTIFICATION_EMAIL binding is not configured",
      };
    }

    const result = await new CloudflareEmailProvider(binding, from).sendEmail({
      ...message,
      html: `<pre>${this.escapeHtml(message.text)}</pre>`,
    });
    // Callers log this, and provider errors can quote the recipient; the
    // public paths must not put an applicant's address in the logs.
    return {
      success: result.success,
      error: result.error?.replaceAll(message.to, "<recipient>"),
    };
  }

  /**
   * Get an application by ID
   */
  async getApplication(id: string): Promise<OnboardingApplication | null> {
    const result = await this.env.MANAGEMENT_DB.prepare(
      "SELECT * FROM onboarding_applications WHERE id = ?",
    )
      .bind(id)
      .first();

    if (!result) return null;

    return this.mapRowToApplication(result as Record<string, unknown>);
  }

  /**
   * Get an application by email
   */
  async getApplicationByEmail(
    email: string,
  ): Promise<OnboardingApplication | null> {
    const result = await this.env.MANAGEMENT_DB.prepare(
      `SELECT * FROM onboarding_applications
       WHERE contact_email = ?
       ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(email)
      .first();

    if (!result) return null;

    return this.mapRowToApplication(result as Record<string, unknown>);
  }

  async listApplications(input: {
    status?: OnboardingStatus;
    page?: number;
    limit?: number;
  }): Promise<{
    applications: OnboardingApplication[];
    total: number;
    page: number;
    limit: number;
  }> {
    const page = Math.max(input.page ?? 1, 1);
    const limit = Math.min(Math.max(input.limit ?? 25, 1), 100);
    const offset = (page - 1) * limit;
    const whereClause = input.status ? "WHERE status = ?" : "";
    const bindings = input.status ? [input.status] : [];

    const countResult = await this.env.MANAGEMENT_DB.prepare(
      `SELECT COUNT(*) AS count FROM onboarding_applications ${whereClause}`,
    )
      .bind(...bindings)
      .first<{ count: number }>();

    const result = await this.env.MANAGEMENT_DB.prepare(
      `SELECT * FROM onboarding_applications
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(...bindings, limit, offset)
      .all<Record<string, unknown>>();

    const applications = (result.results ?? []).map((row) =>
      this.mapRowToApplication(row),
    );
    const marketIds = [
      ...new Set(
        applications
          .map((application) => application.marketId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (marketIds.length && this.env.PLATFORM_DB) {
      const marketRows = await drizzle(this.env.PLATFORM_DB)
        .select({ id: markets.id, name: markets.name })
        .from(markets)
        .where(inArray(markets.id, marketIds))
        .all();
      const names = new Map(
        marketRows.map((market) => [market.id, market.name]),
      );
      for (const application of applications) {
        application.marketName = application.marketId
          ? names.get(application.marketId)
          : undefined;
      }
    }

    return {
      applications,
      total: Number(countResult?.count ?? 0),
      page,
      limit,
    };
  }

  async listApplicationAuditEvents(applicationId: string): Promise<{
    found: boolean;
    events: Array<{
      id: string;
      eventType: string;
      actorId: string | null;
      actorEmail: string | null;
      metadata: Record<string, string> | null;
      createdAtMs: number;
    }>;
  }> {
    const application = await this.getApplication(applicationId);
    if (!application) return { found: false, events: [] };

    const rows = await drizzle(this.env.MANAGEMENT_DB)
      .select()
      .from(onboardingApplicationAuditEvents)
      .where(eq(onboardingApplicationAuditEvents.applicationId, applicationId))
      .orderBy(
        asc(onboardingApplicationAuditEvents.createdAtMs),
        asc(onboardingApplicationAuditEvents.id),
      )
      .all();

    return {
      found: true,
      events: rows.map((row) => {
        let metadata: Record<string, string> | null = null;
        if (row.metadata) {
          try {
            const value: unknown = JSON.parse(row.metadata);
            if (
              value &&
              typeof value === "object" &&
              !Array.isArray(value) &&
              Object.values(value).every((item) => typeof item === "string")
            ) {
              metadata = value as Record<string, string>;
            }
          } catch {
            // Older/malformed metadata should not hide the rest of the audit.
          }
        }
        return { ...row, metadata };
      }),
    };
  }

  /**
   * Verify the one-time secret returned when an application is created.
   */
  async verifyApplicationSecret(
    applicationId: string,
    applicationSecret: string,
  ): Promise<boolean> {
    if (!applicationId || !applicationSecret) return false;

    const result = await this.env.MANAGEMENT_DB.prepare(
      "SELECT application_secret_hash FROM onboarding_applications WHERE id = ?",
    )
      .bind(applicationId)
      .first<{ application_secret_hash?: string | null }>();

    if (!result?.application_secret_hash) return false;

    const providedHash = await this.hashApplicationSecret(applicationSecret);
    return this.constantTimeEqual(result.application_secret_hash, providedHash);
  }

  /**
   * Activate an approved application and create the tenant.
   */
  private async activateApplication(
    applicationId: string,
    actor?: { id: string; email: string },
  ): Promise<{
    success: boolean;
    tenantId?: string;
    subdomain?: string;
    ownerAccount?: ProvisionedOwnerAccount;
    credentialDelivery?: CredentialDelivery;
    error?: string;
  }> {
    const application = await this.getApplication(applicationId);

    if (!application) {
      return { success: false, error: "Application not found" };
    }

    if (application.status !== "submitted") {
      return {
        success: false,
        error: `Cannot complete application with status: ${application.status}`,
      };
    }

    if (!application.assignedSubdomain) {
      return {
        success: false,
        error: "Assigned subdomain is missing",
      };
    }

    const countryCode = normalizeCountryCode(application.countryCode);
    if (!countryCode) {
      return { success: false, error: "Unsupported onboarding country" };
    }
    application.countryCode = countryCode;

    const planTier = planIdToTier(application.planId);
    if (planTier !== PLAN_TIERS.TRIAL) {
      let allowedPaidTiers: readonly PaidPlanTier[] | undefined;
      try {
        if (!this.env.PLATFORM_DB) throw new Error("Platform DB unavailable");
        // Approval has the country before a restaurant exists; read its policy directly.
        const rows = await drizzle(this.env.PLATFORM_DB)
          .select({
            policyKey: regionPolicies.policyKey,
            value: regionPolicies.value,
          })
          .from(regionPolicies)
          .where(
            and(
              eq(regionPolicies.scopeType, "country"),
              eq(regionPolicies.scopeId, countryCode),
              eq(regionPolicies.policyKey, "plans.allowed_tiers"),
            ),
          );
        const layer = parseRegionPolicyLayer("country", rows);
        if (layer.invalidKeys.length) throw new Error("Invalid plan policy");
        allowedPaidTiers = layer.values["plans.allowed_tiers"];
      } catch {
        throw new ApiError(
          "POLICY_UNAVAILABLE",
          "Regional policy is temporarily unavailable",
          503,
        );
      }
      if (allowedPaidTiers && !allowedPaidTiers.includes(planTier)) {
        throw new ApiError(
          "PLAN_NOT_AVAILABLE_IN_REGION",
          `The ${planTier} plan is not offered in this region`,
          400,
          { planTier },
        );
      }
    }

    const now = new Date().toISOString();
    const previousStatus = application.status;
    let tenantId: string | undefined;
    let ownerAccount: ProvisionedOwnerAccount | undefined;
    let credentialDelivery: CredentialDelivery | undefined;

    // Compare-and-set: of two concurrent approvals (or approve vs reject) only
    // one may claim the row. Outside the try so the loser never runs rollback,
    // which would reset the winner's status back to submitted.
    const claimed = await this.env.MANAGEMENT_DB.prepare(
      `UPDATE onboarding_applications SET status = 'provisioning', updated_at = ?
       WHERE id = ? AND status = 'submitted'`,
    )
      .bind(now, applicationId)
      .run();
    if (!claimed.meta?.changes) {
      return {
        success: false,
        error: "Application is already being processed",
      };
    }

    try {
      const tenant = await this.createTenantWithSubscription(application);
      tenantId = tenant.id;
      ownerAccount = await this.createPlatformOwnerAccount(
        application,
        tenant.id,
      );
      credentialDelivery = await this.createCredentialDelivery(
        application,
        tenant.id,
        ownerAccount,
      );

      // Mark application as completed
      await this.env.MANAGEMENT_DB.prepare(
        `UPDATE onboarding_applications
         SET status = ?, tenant_id = ?, completed_at = ?, updated_at = ?
         WHERE id = ?`,
      )
        .bind("completed", tenant.id, now, now, applicationId)
        .run();
      await this.writeApplicationAuditEvent(applicationId, "approved", actor, {
        tenantId: tenant.id,
      });
      try {
        credentialDelivery = await this.dispatchCredentialDelivery(
          application,
          ownerAccount,
          credentialDelivery,
        );
      } catch (error) {
        console.error("[OnboardingService] Credential delivery error:", error);
        credentialDelivery = {
          ...credentialDelivery,
          status: "failed",
          errorMessage:
            error instanceof Error
              ? error.message
              : "Failed to dispatch credential delivery",
        };
      }

      return {
        success: true,
        tenantId: tenant.id,
        subdomain: application.assignedSubdomain,
        ownerAccount,
        credentialDelivery,
      };
    } catch (error) {
      console.error("[OnboardingService] Complete error:", error);

      if (credentialDelivery) {
        const deliveryId = credentialDelivery.id;
        await this.runRollbackStep("credential delivery", () =>
          this.rollbackCredentialDelivery(deliveryId),
        );
      }
      if (ownerAccount) {
        const accountToRollback = ownerAccount;
        await this.runRollbackStep("platform owner account", () =>
          this.rollbackPlatformOwnerAccount(accountToRollback),
        );
      }
      if (tenantId) {
        const tenantIdToRollback = tenantId;
        await this.runRollbackStep("tenant provisioning", () =>
          this.rollbackTenantProvisioning(tenantIdToRollback),
        );
      }

      // Rollback status
      await this.runRollbackStep("application status", () =>
        this.updateApplicationStatus(applicationId, previousStatus),
      );

      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to complete application",
      };
    }
  }

  async approveApplication(
    applicationId: string,
    actor?: { id: string; email: string },
  ): Promise<{
    success: boolean;
    restaurantId?: string;
    marketId?: string;
    stallNumber?: string;
    tenantId?: string;
    subdomain?: string;
    ownerAccount?: ProvisionedOwnerAccount;
    credentialDelivery?: CredentialDelivery;
    status?: OnboardingStatus;
    error?: string;
  }> {
    const application = await this.getApplication(applicationId);
    if (!application) return { success: false, error: "Application not found" };
    if (application.status === "completed") {
      // Read the persistent restaurant link independently of the one-time setup
      // token: a market retry remains possible after the owner has signed in.
      const tenant = application.tenantId
        ? await drizzle(this.env.MANAGEMENT_DB)
            .select({ platformRestaurantId: tenants.platformRestaurantId })
            .from(tenants)
            .where(eq(tenants.id, application.tenantId))
            .get()
        : null;
      return {
        success: true,
        restaurantId: tenant?.platformRestaurantId ?? undefined,
        marketId: application.marketId,
        stallNumber: application.stallNumber,
        tenantId: application.tenantId,
        subdomain: application.assignedSubdomain,
        ownerAccount: await this.getProvisionedOwnerAccount(application),
        credentialDelivery: await this.getCredentialDelivery(application.id),
        status: "completed",
      };
    }
    if (application.status !== "submitted") {
      return {
        success: false,
        error: `Cannot approve application with status: ${application.status}`,
      };
    }

    const result = await this.activateApplication(applicationId, actor);
    return {
      ...result,
      restaurantId: result.ownerAccount?.restaurantId,
      marketId: application.marketId,
      stallNumber: application.stallNumber,
      status: result.success ? "completed" : undefined,
    };
  }

  async rejectApplication(
    applicationId: string,
    reason: string,
    actor?: { id: string; email: string },
  ): Promise<{
    success: boolean;
    status?: OnboardingStatus;
    rejectionReason?: string;
    rejectedAtMs?: number;
    error?: string;
  }> {
    const application = await this.getApplication(applicationId);
    if (!application) return { success: false, error: "Application not found" };
    if (
      ["completed", "provisioning", "rejected"].includes(application.status)
    ) {
      return {
        success: false,
        error: `Cannot reject application with status: ${application.status}`,
      };
    }

    const rejectedAtMs = Date.now();
    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    // Guarded like approval: a reject racing an approve must not overwrite a
    // row that is already provisioning.
    const rejected = await managementDb
      .update(onboardingApplications)
      .set({
        status: "rejected",
        rejectionReason: reason,
        rejectedAtMs,
        // updated_at predates the timestamp rule and is still TEXT on this
        // table; rejected_at_ms is the new column and carries the epoch.
        updatedAt: new Date(rejectedAtMs).toISOString(),
      })
      .where(
        and(
          eq(onboardingApplications.id, applicationId),
          eq(onboardingApplications.status, "submitted"),
        ),
      )
      .returning({ id: onboardingApplications.id });
    if (rejected.length === 0) {
      return {
        success: false,
        error: "Application is already being processed",
      };
    }
    // The free-text reason stays on the application row (redacted with it).
    // Events are append-only, so anything written here outlives retention.
    await this.writeApplicationAuditEvent(applicationId, "rejected", actor, {});
    await this.sendApplicationRejectionEmail(application, reason);
    return {
      success: true,
      status: "rejected",
      rejectionReason: reason,
      rejectedAtMs,
    };
  }

  /**
   * Remove an application and everything its approval provisioned: the
   * platform restaurant, its users, subscription, setup tokens and market join
   * request, then the management tenant, its subscription, the credential
   * delivery and the application row. For a shop registered by mistake and for
   * e2e cleanup. Refused once the restaurant has orders, and each database is
   * deleted in one batch, so a restaurant other rows still point at is left
   * whole rather than half-deleted. Audit events are append-only (a DB trigger
   * enforces it) and stay, with a "purged" event added.
   */
  async purgeApplication(
    applicationId: string,
    actor: { id: string; email: string },
  ): Promise<{ success: boolean; code?: string; error?: string }> {
    const application = await this.getApplication(applicationId);
    if (!application) return { success: false, error: "Application not found" };
    if (application.status === "provisioning") {
      return {
        success: false,
        code: "INVALID_STATUS",
        error: "Application is being provisioned",
      };
    }

    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    const tenant = application.tenantId
      ? await managementDb
          .select({ platformRestaurantId: tenants.platformRestaurantId })
          .from(tenants)
          .where(eq(tenants.id, application.tenantId))
          .get()
      : undefined;
    const restaurantId = tenant?.platformRestaurantId;

    if (restaurantId) {
      if (!this.env.PLATFORM_DB) {
        throw new Error("Platform DB binding is not configured");
      }
      const platformDb = drizzle(this.env.PLATFORM_DB);
      const [orderCount] = await platformDb
        .select({ count: sql<number>`count(*)` })
        .from(orders)
        .where(eq(orders.restaurantId, restaurantId));
      if ((orderCount?.count ?? 0) > 0) {
        return {
          success: false,
          code: "RESTAURANT_HAS_ORDERS",
          error: "The restaurant already has orders and cannot be purged",
        };
      }

      const restaurantUsers = platformDb
        .select({ id: users.id })
        .from(users)
        .where(eq(users.restaurantId, restaurantId));
      try {
        await platformDb.batch([
          platformDb
            .delete(passwordResetTokens)
            .where(inArray(passwordResetTokens.userId, restaurantUsers)),
          platformDb
            .delete(marketJoinRequests)
            .where(eq(marketJoinRequests.restaurantId, restaurantId)),
          platformDb
            .delete(shopSubscriptions)
            .where(eq(shopSubscriptions.restaurantId, restaurantId)),
          // Metering rows (restaurant_id, no ON DELETE CASCADE) appear as soon
          // as the owner makes an API request, e.g. logs in. Left behind they
          // fail the restaurant delete with a FOREIGN KEY error.
          platformDb
            .delete(usageMeterBuckets)
            .where(eq(usageMeterBuckets.restaurantId, restaurantId)),
          platformDb
            .delete(usageEvents)
            .where(eq(usageEvents.restaurantId, restaurantId)),
          platformDb
            .delete(usageMeters)
            .where(eq(usageMeters.restaurantId, restaurantId)),
          platformDb
            .delete(storageCounters)
            .where(eq(storageCounters.restaurantId, restaurantId)),
          // Same FK, written whenever the owner's dashboard reports an error;
          // they carry the owner's error messages and URLs, so they go too.
          platformDb
            .delete(errorReports)
            .where(eq(errorReports.restaurantId, restaurantId)),
          // Every sign-in is audited, with FKs to both the shop and the user.
          platformDb
            .delete(auditLogs)
            .where(
              or(
                eq(auditLogs.restaurantId, restaurantId),
                inArray(auditLogs.userId, restaurantUsers),
              ),
            ),
          platformDb.delete(users).where(eq(users.restaurantId, restaurantId)),
          platformDb
            .delete(restaurants)
            .where(eq(restaurants.id, restaurantId)),
        ]);
      } catch (error) {
        console.error("[OnboardingService] Purge platform rows failed:", error);
        // Only a foreign-key failure means other rows still point at the
        // restaurant. Anything else (SQLITE_BUSY, an outage) is not a reason
        // the shop cannot be purged, so let it surface as a server error.
        if (!/FOREIGN KEY constraint failed/i.test(errorChain(error))) {
          throw error;
        }
        return {
          success: false,
          code: "RESTAURANT_IN_USE",
          error: "Other records still reference this restaurant",
        };
      }
      await this.invalidateRestaurantListCache();
    }

    // Children before parents: credential deliveries reference both the
    // application and the tenant, and the application references the tenant.
    // Management shop_subscriptions key on the tenant id (see
    // rollbackTenantProvisioning).
    const managementDeletes = [
      this.env.MANAGEMENT_DB.prepare(
        "DELETE FROM onboarding_credential_deliveries WHERE application_id = ?",
      ).bind(applicationId),
      this.env.MANAGEMENT_DB.prepare(
        "DELETE FROM onboarding_applications WHERE id = ?",
      ).bind(applicationId),
      ...(application.tenantId
        ? [
            this.env.MANAGEMENT_DB.prepare(
              "DELETE FROM shop_subscriptions WHERE restaurant_id = ?",
            ).bind(application.tenantId),
            this.env.MANAGEMENT_DB.prepare(
              "DELETE FROM tenants WHERE id = ?",
            ).bind(application.tenantId),
          ]
        : []),
    ];
    await this.env.MANAGEMENT_DB.batch(managementDeletes);
    await this.writeApplicationAuditEvent(applicationId, "purged", actor, {
      ...(application.tenantId ? { tenantId: application.tenantId } : {}),
      ...(restaurantId ? { restaurantId } : {}),
    });
    return { success: true };
  }

  async regenerateSetupPasswordLink(
    applicationId: string,
    actor: { id: string; email: string },
  ): Promise<{
    success: boolean;
    ownerAccount?: ProvisionedOwnerAccount;
    credentialDelivery?: CredentialDelivery;
    error?: string;
  }> {
    const application = await this.getApplication(applicationId);
    if (!application) return { success: false, error: "Application not found" };
    if (application.status !== "completed" || !application.tenantId) {
      return { success: false, error: "Application has not been approved" };
    }
    if (!this.env.PLATFORM_DB) {
      return { success: false, error: "Platform DB binding is not configured" };
    }

    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    const [tenant] = await managementDb
      .select({
        platformRestaurantId: tenants.platformRestaurantId,
        ownerUserId: tenants.ownerUserId,
        ownerUsername: tenants.ownerUsername,
      })
      .from(tenants)
      .where(eq(tenants.id, application.tenantId))
      .limit(1);
    if (
      !tenant?.platformRestaurantId ||
      !tenant.ownerUserId ||
      !tenant.ownerUsername
    ) {
      return { success: false, error: "Owner account is unavailable" };
    }

    const nowMs = Date.now();
    const setupPasswordToken = crypto.randomUUID();
    const setupPasswordExpiresAtMs = nowMs + 24 * 60 * 60 * 1000;
    const ownerAccount: ProvisionedOwnerAccount = {
      restaurantId: tenant.platformRestaurantId,
      userId: tenant.ownerUserId,
      username: tenant.ownerUsername,
      setupPasswordToken,
      setupPasswordLink: this.buildSetupPasswordLink(setupPasswordToken),
      setupPasswordExpiresAt: new Date(setupPasswordExpiresAtMs).toISOString(),
    };

    // One batch: any link already handed out stops working at the same moment
    // the replacement becomes valid.
    const platformDb = drizzle(this.env.PLATFORM_DB);
    await platformDb.batch([
      platformDb
        .update(passwordResetTokens)
        .set({ usedAt: new Date(nowMs) })
        .where(
          and(
            eq(passwordResetTokens.userId, ownerAccount.userId),
            isNull(passwordResetTokens.usedAt),
          ),
        ),
      platformDb.insert(passwordResetTokens).values({
        userId: ownerAccount.userId,
        token: setupPasswordToken,
        tokenType: "email",
        otpCode: null,
        expiresAt: new Date(setupPasswordExpiresAtMs),
        usedAt: null,
        ipAddress: null,
        userAgent: "management-onboarding-regeneration",
        createdAt: new Date(nowMs),
      }),
    ]);

    const pendingDelivery = await this.createCredentialDelivery(
      application,
      application.tenantId,
      ownerAccount,
    );
    const delivery = await this.dispatchCredentialDelivery(
      application,
      ownerAccount,
      pendingDelivery,
    );
    await this.writeApplicationAuditEvent(
      applicationId,
      "setup_link_regenerated",
      actor,
      {
        deliveryId: delivery.id,
      },
    );
    return { success: true, ownerAccount, credentialDelivery: delivery };
  }

  /**
   * Update application status
   */
  async updateApplicationStatus(
    id: string,
    status: OnboardingStatus,
  ): Promise<void> {
    await this.env.MANAGEMENT_DB.prepare(
      `UPDATE onboarding_applications SET status = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(status, new Date().toISOString(), id)
      .run();
  }

  // ============================================================
  // Helper Methods
  // ============================================================

  private generateApplicationId(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, "");
    const random = randomBase36Upper(8);
    return `APP-${dateStr}-${random}`;
  }

  private generateApplicationSecret(): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return `onb_${this.base64UrlEncode(bytes)}`;
  }

  private async hashApplicationSecret(secret: string): Promise<string> {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(secret),
    );
    return `sha256:${this.base64UrlEncode(new Uint8Array(digest))}`;
  }

  private base64UrlEncode(bytes: Uint8Array): string {
    let binary = "";
    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }
    return btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }

  private constantTimeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;

    let result = 0;
    for (let index = 0; index < a.length; index++) {
      result |= a.charCodeAt(index) ^ b.charCodeAt(index);
    }
    return result === 0;
  }

  private generateSubdomain(businessName: string): string {
    const base = createSubdomainBase(businessName);

    // Add random suffix for uniqueness
    const suffix = randomBase36(6);
    return base ? `${base}-${suffix}` : `tenant-${suffix}`;
  }

  private generateSubdomainSuggestions(base: string): string[] {
    const suggestions: string[] = [];
    const suffixes = [randomBase36(6), randomBase36(6), randomBase36(6)];

    for (const suffix of suffixes) {
      suggestions.push(`${base}-${suffix}`);
    }

    return suggestions;
  }

  private async createTenantWithSubscription(
    application: OnboardingApplication,
  ) {
    const tenant = await this.tenantService.provisionTenantWithSubscription({
      businessName: application.businessName,
      contactEmail: application.contactEmail,
      contactPhone: application.contactPhone,
      latitude: application.latitude ?? null,
      longitude: application.longitude ?? null,
      planId: application.planId,
      subdomain: application.assignedSubdomain,
    });
    if (!tenant) {
      throw new Error("Tenant creation failed");
    }

    return tenant;
  }

  private async createPlatformOwnerAccount(
    application: OnboardingApplication,
    tenantId: string,
  ): Promise<ProvisionedOwnerAccount> {
    if (!this.env.PLATFORM_DB) {
      throw new Error("Platform DB binding is not configured");
    }

    const nowMs = Date.now();
    // Platform domain IDs must be UUID v7: apps/image-processor rejects any
    // access token whose `sub` is not v7 (middleware/auth.ts UUID_V7_PATTERN),
    // so a v4 owner id would silently break menu image uploads for this tenant.
    const restaurantId = generateUUID();
    const userId = generateUUID();
    const username = await this.generateAvailableOwnerUsername(application);
    const loginSlug = await this.generateAvailableLoginSlug(restaurantId);
    const passwordHash = await bcrypt.hash(this.generateUnusablePassword(), 10);
    // Security token, not a domain id — keep v4. UUID v7 embeds a timestamp and
    // carries 74 random bits instead of v4's 122, which weakens a setup link.
    const setupPasswordToken = crypto.randomUUID();
    const setupPasswordExpiresAtMs = nowMs + 24 * 60 * 60 * 1000;
    // The platform API's moduleGate middleware reads shop_subscriptions from the
    // PLATFORM DB keyed by restaurant_id. TenantService only writes the
    // management-side row (keyed by tenant id), so without this the owner gets
    // SUBSCRIPTION_NOT_FOUND on every module-gated endpoint.
    // Tier mapping is shared with TenantService via planIdToTier so both sides
    // stay consistent.
    const planTier = planIdToTier(application.planId);
    const isTrial = planTier === PLAN_TIERS.TRIAL;
    const ownerAccount: ProvisionedOwnerAccount = {
      restaurantId,
      userId,
      username,
      setupPasswordToken,
      setupPasswordLink: this.buildSetupPasswordLink(setupPasswordToken),
      setupPasswordExpiresAt: new Date(setupPasswordExpiresAtMs).toISOString(),
    };

    const platformDb = drizzle(this.env.PLATFORM_DB);
    const marketJoinRequestWrites = buildMarketJoinRequestWrites({
      restaurantId,
      marketId: application.marketId,
      stallNumber: application.stallNumber,
      requestedAt: new Date(nowMs),
    });

    try {
      await platformDb.batch([
        platformDb.insert(restaurants).values({
          ...buildProvisionedRestaurantValues({
            id: restaurantId,
            businessName: application.businessName,
            contactEmail: application.contactEmail,
            countryCode: application.countryCode,
            city: application.city,
            phone: this.initialRestaurantPhone(application),
            address:
              application.address?.trim() ||
              this.initialRestaurantAddress(application),
            district:
              application.district ??
              this.initialRestaurantDistrict(application),
          }),
          loginSlug,
          latitude: application.latitude ?? null,
          longitude: application.longitude ?? null,
          createdAt: new Date(nowMs),
          updatedAt: new Date(nowMs),
        }),
        ...marketJoinRequestWrites.map((write) =>
          platformDb.insert(marketJoinRequests).values(write.values),
        ),
        platformDb.insert(users).values({
          id: userId,
          username,
          email: application.contactEmail,
          phone: application.contactPhone || null,
          fullName: application.contactName,
          passwordHash,
          role: 1,
          restaurantId,
          isActive: true,
          isVerified: false,
          totalOrders: 0,
          totalSpent: 0,
          tokenVersion: 1,
          createdAt: new Date(nowMs),
          updatedAt: new Date(nowMs),
        }),
        // Must come after the restaurants insert: restaurant_id is an FK.
        platformDb.insert(shopSubscriptions).values({
          id: generateUUID(),
          restaurantId,
          planTier,
          moduleOverrides: {},
          isActive: true,
          trialEndsAt: isTrial ? new Date(nowMs + TRIAL_DURATION_MS) : null,
          billingCycleStartAt: isTrial ? null : new Date(nowMs),
          billingCycleEndAt: isTrial
            ? null
            : new Date(nowMs + DEFAULT_BILLING_CYCLE_MS),
          notes: `Provisioned from onboarding application ${application.id}`,
          createdAt: new Date(nowMs),
          updatedAt: new Date(nowMs),
        }),
        platformDb.insert(passwordResetTokens).values({
          userId,
          token: setupPasswordToken,
          tokenType: "email",
          otpCode: null,
          expiresAt: new Date(setupPasswordExpiresAtMs),
          usedAt: null,
          ipAddress: null,
          userAgent: "management-onboarding",
          createdAt: new Date(nowMs),
        }),
      ]);

      await this.invalidateRestaurantListCache();

      await this.env.MANAGEMENT_DB.prepare(
        `UPDATE tenants
         SET platform_restaurant_id = ?, owner_user_id = ?, owner_username = ?,
             updated_at = ?
         WHERE id = ?`,
      )
        .bind(
          restaurantId,
          userId,
          username,
          new Date(nowMs).toISOString(),
          tenantId,
        )
        .run();

      return ownerAccount;
    } catch (error) {
      await this.runRollbackStep("platform owner account", () =>
        this.rollbackPlatformOwnerAccount(ownerAccount),
      );
      throw error;
    }
  }

  private async createCredentialDelivery(
    application: OnboardingApplication,
    tenantId: string,
    ownerAccount: ProvisionedOwnerAccount,
  ): Promise<CredentialDelivery> {
    const nowMs = Date.now();
    const channel =
      this.env.ONBOARDING_EMAIL_ENABLED === "true" ? "email" : "manual";
    const delivery: CredentialDelivery = {
      id: generateUUID(),
      channel,
      status: "pending",
      recipientEmail: application.contactEmail,
      recipientName: application.contactName,
      setupPasswordExpiresAt: ownerAccount.setupPasswordExpiresAt,
    };

    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    await managementDb.insert(onboardingCredentialDeliveries).values({
      id: delivery.id,
      applicationId: application.id,
      tenantId,
      restaurantId: ownerAccount.restaurantId,
      userId: ownerAccount.userId,
      recipientEmail: delivery.recipientEmail,
      recipientName: delivery.recipientName,
      username: ownerAccount.username,
      setupPasswordExpiresAtMs: Date.parse(ownerAccount.setupPasswordExpiresAt),
      deliveryChannel: delivery.channel,
      status: delivery.status,
      errorMessage: delivery.errorMessage ?? null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    });

    return delivery;
  }

  private async dispatchCredentialDelivery(
    application: OnboardingApplication,
    ownerAccount: ProvisionedOwnerAccount,
    delivery: CredentialDelivery,
  ): Promise<CredentialDelivery> {
    if (delivery.channel === "manual") {
      return delivery;
    }

    const emailResult = await this.sendSetupPasswordEmail(
      application,
      ownerAccount,
    );
    const updatedDelivery: CredentialDelivery = {
      ...delivery,
      status: emailResult.status,
      errorMessage: emailResult.errorMessage,
    };

    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    await managementDb
      .update(onboardingCredentialDeliveries)
      .set({
        status: updatedDelivery.status,
        errorMessage: updatedDelivery.errorMessage ?? null,
        updatedAtMs: Date.now(),
      })
      .where(eq(onboardingCredentialDeliveries.id, delivery.id));

    return updatedDelivery;
  }

  private async rollbackPlatformOwnerAccount(
    ownerAccount: ProvisionedOwnerAccount,
  ): Promise<void> {
    if (!this.env.PLATFORM_DB) return;

    await this.runRollbackStep("platform password reset token", () =>
      this.env
        .PLATFORM_DB!.prepare(
          "DELETE FROM password_reset_tokens WHERE user_id = ?",
        )
        .bind(ownerAccount.userId)
        .run(),
    );
    await this.runRollbackStep("platform user", () =>
      this.env
        .PLATFORM_DB!.prepare("DELETE FROM users WHERE id = ?")
        .bind(ownerAccount.userId)
        .run(),
    );
    // Both must be deleted before the restaurant row: each carries an FK onto
    // restaurants.id, and a leftover row makes the restaurant delete fail.
    await this.runRollbackStep("platform market join request", () =>
      drizzle(this.env.PLATFORM_DB!)
        .delete(marketJoinRequests)
        .where(eq(marketJoinRequests.restaurantId, ownerAccount.restaurantId))
        .run(),
    );
    await this.runRollbackStep("platform shop subscription", () =>
      this.env
        .PLATFORM_DB!.prepare(
          "DELETE FROM shop_subscriptions WHERE restaurant_id = ?",
        )
        .bind(ownerAccount.restaurantId)
        .run(),
    );
    await this.runRollbackStep("platform restaurant", () =>
      this.env
        .PLATFORM_DB!.prepare("DELETE FROM restaurants WHERE id = ?")
        .bind(ownerAccount.restaurantId)
        .run(),
    );
  }

  private async runRollbackStep(
    step: string,
    operation: () => Promise<unknown>,
  ): Promise<void> {
    try {
      await operation();
    } catch (rollbackError) {
      console.error(
        `[OnboardingService] Rollback failed during ${step}:`,
        rollbackError,
      );
    }
  }

  private async rollbackCredentialDelivery(deliveryId: string): Promise<void> {
    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    await managementDb
      .delete(onboardingCredentialDeliveries)
      .where(eq(onboardingCredentialDeliveries.id, deliveryId))
      .run();
  }

  private async getProvisionedOwnerAccount(
    application: OnboardingApplication,
  ): Promise<ProvisionedOwnerAccount | undefined> {
    if (!this.env.PLATFORM_DB || !application.tenantId) return undefined;

    const tenant = await this.env.MANAGEMENT_DB.prepare(
      `SELECT platform_restaurant_id, owner_user_id, owner_username
       FROM tenants WHERE id = ?`,
    )
      .bind(application.tenantId)
      .first<{
        platform_restaurant_id?: string | null;
        owner_user_id?: string | null;
        owner_username?: string | null;
      }>();

    if (
      !tenant?.platform_restaurant_id ||
      !tenant.owner_user_id ||
      !tenant.owner_username
    ) {
      return undefined;
    }

    const resetToken = await this.env.PLATFORM_DB.prepare(
      `SELECT token, expires_at_ms
       FROM password_reset_tokens
       WHERE user_id = ? AND used_at_ms IS NULL AND expires_at_ms > ?
       ORDER BY expires_at_ms DESC
       LIMIT 1`,
    )
      .bind(tenant.owner_user_id, Date.now())
      .first<{ token: string; expires_at_ms: number }>();

    if (!resetToken) return undefined;

    return {
      restaurantId: tenant.platform_restaurant_id,
      userId: tenant.owner_user_id,
      username: tenant.owner_username,
      setupPasswordToken: resetToken.token,
      setupPasswordLink: this.buildSetupPasswordLink(resetToken.token),
      setupPasswordExpiresAt: new Date(resetToken.expires_at_ms).toISOString(),
    };
  }

  private async getCredentialDelivery(
    applicationId: string,
  ): Promise<CredentialDelivery | undefined> {
    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    const [row] = await managementDb
      .select()
      .from(onboardingCredentialDeliveries)
      .where(eq(onboardingCredentialDeliveries.applicationId, applicationId))
      .orderBy(desc(onboardingCredentialDeliveries.createdAtMs))
      .limit(1);

    if (!row) return undefined;

    return {
      id: row.id,
      channel: row.deliveryChannel as CredentialDeliveryChannel,
      status: row.status as CredentialDeliveryStatus,
      recipientEmail: row.recipientEmail,
      recipientName: row.recipientName,
      setupPasswordExpiresAt: new Date(
        row.setupPasswordExpiresAtMs,
      ).toISOString(),
      errorMessage: row.errorMessage ?? undefined,
    };
  }

  private async rollbackTenantProvisioning(tenantId: string): Promise<void> {
    await this.runRollbackStep("management shop subscription", () =>
      this.env.MANAGEMENT_DB.prepare(
        "DELETE FROM shop_subscriptions WHERE restaurant_id = ?",
      )
        .bind(tenantId)
        .run(),
    );
    await this.runRollbackStep("management tenant", () =>
      this.env.MANAGEMENT_DB.prepare("DELETE FROM tenants WHERE id = ?")
        .bind(tenantId)
        .run(),
    );
  }

  private async invalidateRestaurantListCache(): Promise<void> {
    const prefix = "restaurants:list";
    let cursor: string | undefined;

    do {
      const list = await this.env.CACHE_KV.list({ prefix, cursor });
      const keys = list.keys.filter(
        ({ name }) => name === prefix || name.startsWith(`${prefix}:`),
      );

      await Promise.all(keys.map(({ name }) => this.env.CACHE_KV.delete(name)));
      cursor = list.list_complete ? undefined : list.cursor;
    } while (cursor);
  }

  /** Shop code for staff login URLs: id-derived, random fallback on collision. */
  private async generateAvailableLoginSlug(
    restaurantId: string,
  ): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug =
        attempt === 0 ? loginSlugFromId(restaurantId) : randomLoginSlug();
      const existing = await this.env
        .PLATFORM_DB!.prepare(
          "SELECT id FROM restaurants WHERE login_slug = ? LIMIT 1",
        )
        .bind(slug)
        .first();
      if (!existing) return slug;
    }
    return randomLoginSlug();
  }

  private async generateAvailableOwnerUsername(
    application: OnboardingApplication,
  ): Promise<string> {
    const base = this.slugifyUsername(
      application.contactEmail.split("@")[0] ||
        application.assignedSubdomain ||
        application.businessName,
    );

    for (let attempt = 0; attempt < 10; attempt++) {
      const username =
        attempt === 0 ? base : `${base}-${randomBase36(4).toLowerCase()}`;
      const existing = await this.env
        .PLATFORM_DB!.prepare("SELECT id FROM users WHERE username = ? LIMIT 1")
        .bind(username)
        .first();
      if (!existing) return username;
    }

    return `${base}-${crypto.randomUUID().slice(0, 8)}`;
  }

  /**
   * The result must pass apps/api's login schema, which only accepts
   * /^[a-zA-Z0-9_-]+$/. Keeping the "." from an email local part such as
   * "tan.mei" produced an owner who could set a password and then never log in:
   * login rejects the username with VALIDATION_ERROR before checking it.
   */
  private slugifyUsername(value: string): string {
    const username = value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9_-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);

    return username.length >= 3 ? username : `owner-${randomBase36(6)}`;
  }

  private generateUnusablePassword(): string {
    return `disabled-${crypto.randomUUID()}-${randomBase36Upper(12)}`;
  }

  private initialRestaurantAddress(application: OnboardingApplication): string {
    if (
      typeof application.latitude === "number" &&
      typeof application.longitude === "number"
    ) {
      return `Onboarding GPS ${application.latitude.toFixed(6)}, ${application.longitude.toFixed(6)}`;
    }
    return `Onboarding application ${application.id}`;
  }

  private async writeApplicationAuditEvent(
    applicationId: string,
    eventType: string,
    actor: { id: string; email: string } | undefined,
    metadata: Record<string, string>,
  ): Promise<void> {
    const managementDb = drizzle(this.env.MANAGEMENT_DB);
    await managementDb.insert(onboardingApplicationAuditEvents).values({
      id: generateUUID(),
      applicationId,
      eventType,
      actorId: actor?.id ?? null,
      actorEmail: actor?.email ?? null,
      metadata: JSON.stringify(metadata),
      createdAtMs: Date.now(),
    });
  }

  private initialRestaurantDistrict(
    application: OnboardingApplication,
  ): string {
    return application.assignedSubdomain
      ? `onboarding-${application.assignedSubdomain}`
      : `onboarding-${application.id.toLowerCase()}`;
  }

  private initialRestaurantPhone(application: OnboardingApplication): string {
    const phone = application.contactPhone.trim();
    if (!phone) {
      throw new Error("Application contact phone is required");
    }

    return phone;
  }

  /** Rejection is persisted first; an email failure must never undo it. */
  private async sendApplicationRejectionEmail(
    application: OnboardingApplication,
    reason: string,
  ): Promise<void> {
    if (this.env.ONBOARDING_EMAIL_ENABLED !== "true") return;

    const result = await this.sendApplicantEmail({
      to: application.contactEmail,
      ...applicantEmails(application.locale).rejected({
        contactName: application.contactName,
        businessName: application.businessName,
        reason,
      }),
    });
    if (!result.success) {
      console.error(
        "[OnboardingService] Application rejection email failed:",
        result.error,
      );
    }
  }

  private async sendSetupPasswordEmail(
    application: OnboardingApplication,
    ownerAccount: ProvisionedOwnerAccount,
  ): Promise<{
    attempted: boolean;
    status: CredentialDeliveryStatus;
    errorMessage?: string;
  }> {
    if (this.env.ONBOARDING_EMAIL_ENABLED !== "true") {
      return { attempted: false, status: "pending" };
    }

    const result = await this.sendApplicantEmail({
      to: application.contactEmail,
      ...applicantEmails(application.locale).setupPassword({
        contactName: application.contactName,
        businessName: application.businessName,
        username: ownerAccount.username,
        setupLink: ownerAccount.setupPasswordLink,
        expiresAt: ownerAccount.setupPasswordExpiresAt,
      }),
    });

    if (!result.success) {
      return {
        attempted: true,
        status: "failed",
        errorMessage: result.error ?? "Failed to send onboarding email",
      };
    }

    return { attempted: true, status: "sent" };
  }

  /**
   * The owner sets their password on the admin dashboard, so the link must be
   * built on that app. ADMIN_APP_URL says so explicitly; the CORS_ORIGIN
   * fallback only works while the admin origin happens to be listed first, and
   * reordering that allow-list would silently send owners to an app with no
   * /reset-password route.
   */
  private buildSetupPasswordLink(token: string): string {
    const baseUrl =
      this.env.ADMIN_APP_URL?.trim().replace(/\/+$/, "") ||
      this.firstConfiguredOrigin(this.env.CORS_ORIGIN) ||
      this.stripApiPath(this.env.API_BASE_URL) ||
      "http://localhost:3000";

    return `${baseUrl}/reset-password?token=${encodeURIComponent(token)}&purpose=setup`;
  }

  private buildApplicationStatusLink(
    applicationId: string,
    applicationSecret: string,
  ): string {
    const baseUrl =
      this.env.ONBOARDING_APP_URL ||
      this.firstConfiguredOrigin(this.env.CORS_ORIGIN) ||
      this.stripApiPath(this.env.API_BASE_URL) ||
      "http://localhost:3000";
    return `${baseUrl}/status/${encodeURIComponent(applicationId)}#${encodeURIComponent(applicationSecret)}`;
  }

  /**
   * Slack reads `<…>` as control sequences (`<!channel>`, `<url|label>`), so
   * applicant-supplied text must not carry them into a message.
   */
  private escapeSlackText(value: string): string {
    return value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  private buildAdminOnboardingLink(): string {
    const baseUrl =
      this.env.ADMIN_APP_URL?.trim().replace(/\/+$/, "") ||
      this.firstConfiguredOrigin(this.env.CORS_ORIGIN) ||
      this.stripApiPath(this.env.API_BASE_URL) ||
      "http://localhost:3001";
    return `${baseUrl}/dashboard/platform/onboarding`;
  }

  private escapeHtml(value: string): string {
    return value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  private firstConfiguredOrigin(value: string | undefined): string | undefined {
    if (!value || value.trim() === "*") return undefined;
    return value
      .split(",")
      .map((origin) => origin.trim())
      .find(Boolean);
  }

  private stripApiPath(value: string | undefined): string | undefined {
    if (!value) return undefined;
    return value.replace(/\/api(?:\/v\d+)?$/i, "").replace(/\/+$/, "");
  }

  private mapRowToApplication(
    row: Record<string, unknown>,
  ): OnboardingApplication {
    return {
      id: row.id as string,
      businessName: row.business_name as string,
      contactName: row.contact_name as string,
      contactEmail: row.contact_email as string,
      contactPhone: row.contact_phone as string,
      address: row.address as string | undefined,
      district: row.district as string | undefined,
      city: row.city as string,
      countryCode: row.country_code as OnboardingApplication["countryCode"],
      marketId: row.market_id as string | undefined,
      stallNumber: row.stall_number as string | undefined,
      planId: row.plan_id as OnboardingPlanId | null,
      latitude: row.latitude as number | undefined,
      longitude: row.longitude as number | undefined,
      requestedSubdomain: row.requested_subdomain as string | undefined,
      assignedSubdomain: row.assigned_subdomain as string | undefined,
      status: row.status as OnboardingStatus,
      rejectionReason: row.rejection_reason as string | undefined,
      rejectedAtMs: row.rejected_at_ms as number | undefined,
      locale: (row.locale ?? undefined) as OnboardingApplication["locale"],
      tenantId: row.tenant_id as string | undefined,
      ipAddress: row.ip_address as string | undefined,
      userAgent: row.user_agent as string | undefined,
      createdAt: row.created_at as string,
      submittedAt: row.submitted_at as string | undefined,
      completedAt: row.completed_at as string | undefined,
      updatedAt: row.updated_at as string,
    };
  }
}

/** The message of an error and every `cause` beneath it (D1 wraps SQLite's). */
function errorChain(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth += 1) {
    parts.push(current instanceof Error ? current.message : String(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return parts.join(" | ");
}
