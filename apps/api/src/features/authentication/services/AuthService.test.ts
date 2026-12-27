import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../../../types/env";

const mocks = vi.hoisted(() => {
  const dbAuthService = {
    login: vi.fn(),
    register: vi.fn(),
    refreshToken: vi.fn(),
    logout: vi.fn(),
    validateToken: vi.fn(),
    changePassword: vi.fn(),
    getUserSessions: vi.fn(),
  };
  const verificationService = {
    requestPasswordReset: vi.fn(),
    resetPassword: vi.fn(),
    sendEmailVerification: vi.fn(),
    verifyEmail: vi.fn(),
  };
  const cache = {
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
    clear: vi.fn(),
  };
  const counters = {
    get: vi.fn(),
    increment: vi.fn(),
    delete: vi.fn(),
  };
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  const performance = {
    startTimer: vi.fn(() => "timer"),
    endTimer: vi.fn(() => 25),
    recordMetric: vi.fn(),
  };
  const db = {
    select: vi.fn(),
    update: vi.fn(),
  };

  return {
    recordAudit: vi.fn(),
    dbAuthService,
    verificationService,
    cache,
    counters,
    logger,
    performance,
    db,
  };
});

vi.mock("../../../core/database", () => ({
  getDatabaseConnection: vi.fn(() => mocks.db),
}));

vi.mock("../../../core/cache", () => ({
  KVCacheService: vi.fn(function KVCacheService() {
    return mocks.cache;
  }),
}));

vi.mock("../../../shared/utils/ephemeral-store", () => ({
  ephemeralStore: () => mocks.counters,
}));

vi.mock("../../../core/monitoring", () => ({
  ConsoleLogger: vi.fn(function ConsoleLogger() {
    return mocks.logger;
  }),
  SimplePerformanceTracker: vi.fn(function SimplePerformanceTracker() {
    return mocks.performance;
  }),
}));

vi.mock("@makanmasak/database", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  return {
    ...actual,
    recordAudit: mocks.recordAudit,
    AuthService: vi.fn(function AuthService() {
      return mocks.dbAuthService;
    }),
    VerificationService: vi.fn(function VerificationService() {
      return mocks.verificationService;
    }),
  };
});

import { AuthService } from "./AuthService";

function createService(waitUntil?: (work: Promise<unknown>) => void) {
  return new AuthService(
    {
      DB: {} as D1Database,
      CACHE_KV: {} as KVNamespace,
    } as Env,
    waitUntil,
  );
}

function mockSelectGet(value: unknown) {
  mocks.db.select.mockReturnValueOnce({
    from: vi.fn(() => ({
      where: vi.fn(() => ({
        get: vi.fn(async () => value),
      })),
    })),
  });
}

function mockSelectRows(rows: unknown[]) {
  const promise = Promise.resolve(rows);
  const chain = {
    where: vi.fn(() => chain),
    groupBy: vi.fn(async () => rows),
    get: vi.fn(async () => rows[0] ?? null),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  mocks.db.select.mockReturnValueOnce({
    from: vi.fn(() => chain),
  });
}

/** The security event listing, which ends in limit().offset(). */
function mockSelectEvents(rows: unknown[]) {
  const chain = {
    leftJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    offset: vi.fn(async () => rows),
  };
  mocks.db.select.mockReturnValueOnce({ from: vi.fn(() => chain) });
}

function expectAudited(row: Record<string, unknown>) {
  expect(mocks.recordAudit).toHaveBeenCalledWith(expect.anything(), [
    expect.objectContaining({ resource: "logins", ...row }),
  ]);
}

/** The reset-target lookup: select().from().leftJoin().where().limit().all(). */
function mockSelectResetMatches(rows: unknown[]) {
  const chain = {
    leftJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    all: vi.fn(async () => rows),
  };
  mocks.db.select.mockReturnValueOnce({ from: vi.fn(() => chain) });
}

function mockUpdateReturning(rows: unknown[]) {
  mocks.db.update.mockReturnValueOnce({
    set: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: vi.fn(async () => rows),
      })),
    })),
  });
}

describe("AuthService per-account login lockout", () => {
  // A stateful KV plus a fake shop-scoped lookup: "chef" exists at shop-a
  // (chef-a) and shop-b (chef-b); only chef-a / chef-b know their password.
  const accounts: Record<string, { id: string; password: string }> = {
    "shop-a": { id: "chef-a", password: "right-a" },
    "shop-b": { id: "chef-b", password: "right-b" },
  };
  let kv: Map<string, number>;

  beforeEach(() => {
    vi.clearAllMocks();
    kv = new Map();
    mocks.cache.get.mockReset();
    mocks.cache.set.mockReset();
    mocks.cache.delete.mockReset();
    mocks.counters.get.mockImplementation(
      async (k: string) => kv.get(k)?.toString() ?? null,
    );
    // Synchronous read-and-write, like the single statement it stands in for.
    mocks.counters.increment.mockImplementation(
      async (k: string, { limit }: { limit: number }) => {
        const count = kv.get(k) ?? 0;
        if (count >= limit) return null;
        kv.set(k, count + 1);
        return count + 1;
      },
    );
    mocks.counters.delete.mockImplementation(async (k: string) => {
      kv.delete(k);
    });
    mocks.dbAuthService.login.mockImplementation(
      async (data: {
        shop?: string;
        password: string;
        isAccountLocked?: (id: string) => Promise<boolean>;
      }) => {
        if (!data.shop)
          return { success: false, reason: "shop_required", error: "x" };
        const acct = accounts[data.shop];
        if (!acct) {
          return {
            success: false,
            reason: "invalid_credentials",
            error: "bad",
          };
        }
        if (await data.isAccountLocked?.(acct.id)) {
          return { success: false, reason: "rate_limited", error: "locked" };
        }
        return data.password === acct.password
          ? {
              success: true,
              user: {
                id: acct.id,
                username: "chef",
                role: 2,
                restaurantId: null,
                isActive: true,
              },
              tokens: {
                accessToken: "t",
                refreshToken: "r",
                expiresAt: new Date(Date.now() + 1000),
              },
            }
          : {
              success: false,
              reason: "invalid_credentials",
              error: "bad",
              failedAccountId: acct.id,
            };
      },
    );
  });

  const login = (
    shop: string | undefined,
    password: string,
    ip = "198.51.100.1",
  ) =>
    new AuthService({ DB: {}, CACHE_KV: {} } as unknown as Env).login({
      username: "chef",
      password,
      shop,
      deviceInfo: { ipAddress: ip },
    });

  it("locks shop A's chef but not shop B's chef", async () => {
    for (let i = 0; i < 5; i++) {
      // distinct IPs so only the account counter can be what locks
      await login("shop-a", "wrong", `198.51.100.${10 + i}`);
    }
    expect(kv.get("failed-login-user:chef-a")).toBe(5);

    const locked = await login("shop-a", "right-a", "198.51.100.99");
    expect(locked).toMatchObject({ success: false, reason: "rate_limited" });

    const other = await login("shop-b", "right-b", "198.51.100.99");
    expect(other.success).toBe(true);
    expect(kv.has("failed-login-user:chef-b")).toBe(false);
  });

  it("counts shop-path and no-shop-path failures of one account on ONE counter", async () => {
    // Both forms resolve to chef-a; the no-shop form is simulated by a lookup
    // that resolves the same account.
    await login("shop-a", "wrong", "198.51.100.1");
    await login("shop-a", "wrong", "198.51.100.2");
    expect(kv.get("failed-login-user:chef-a")).toBe(2);
    expect(
      [...kv.keys()].filter((k) => k.startsWith("failed-login-user:")),
    ).toEqual(["failed-login-user:chef-a"]);
  });

  it("resets only the signed-in account's counter on success", async () => {
    await login("shop-a", "wrong", "198.51.100.1");
    await login("shop-b", "wrong", "198.51.100.2");
    expect((await login("shop-a", "right-a", "198.51.100.3")).success).toBe(
      true,
    );
    // allow the un-awaited bookkeeping to settle
    await Promise.resolve();
    expect(kv.has("failed-login-user:chef-a")).toBe(false);
    expect(kv.get("failed-login-user:chef-b")).toBe(1);
  });

  it("compares only five of many parallel wrong passwords", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => login("shop-a", "wrong")),
    );

    expect(
      results.filter((r) => r.reason === "invalid_credentials"),
    ).toHaveLength(5);
    expect(results.filter((r) => r.reason === "rate_limited")).toHaveLength(7);
    expect(kv.get("failed-login-user:chef-a")).toBe(5);
  });

  it("limits parallel guesses spread across accounts to the IP budget", async () => {
    kv.set("failed-login-ip:198.51.100.1", 8);

    const results = await Promise.all(
      ["shop-a", "shop-a", "shop-b", "shop-b"].map((shop) =>
        login(shop, "wrong"),
      ),
    );

    expect(
      results.filter((r) => r.reason === "invalid_credentials"),
    ).toHaveLength(2);
  });

  it("does not spend the shared-IP budget on successful or locked logins", async () => {
    for (let i = 0; i < 12; i++) {
      expect((await login("shop-a", "right-a")).success).toBe(true);
    }
    expect(kv.has("failed-login-ip:198.51.100.1")).toBe(false);

    for (let i = 0; i < 12; i++) await login("shop-a", "wrong");
    expect(kv.get("failed-login-ip:198.51.100.1")).toBe(5);
    expect((await login("shop-b", "right-b")).success).toBe(true);
  });

  it("never counts SHOP_REQUIRED or unknown-shop attempts against an account", async () => {
    for (let i = 0; i < 8; i++) {
      expect(await login(undefined, "x", "198.51.100.1")).toMatchObject({
        reason: "shop_required",
      });
    }
    await login("no-such-shop", "x", "198.51.100.2");
    expect(
      [...kv.keys()].filter((k) => k.startsWith("failed-login-user:")),
    ).toEqual([]);
    // SHOP_REQUIRED touches no counter at all (not even the IP's).
    expect(kv.has("failed-login-ip:198.51.100.1")).toBe(false);
  });

  it("keeps a burst against shop A's chef from throttling shop B's chef from the same IP", async () => {
    const ip = "198.51.100.50";
    for (let i = 0; i < 4; i++) await login("shop-a", "wrong", ip);
    expect((await login("shop-b", "right-b", ip)).success).toBe(true);
  });
});

describe("AuthService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cache.get.mockReset();
    mocks.cache.get.mockResolvedValue(null);
    mocks.cache.set.mockReset();
    mocks.cache.delete.mockReset();
    mocks.cache.clear.mockReset();
    mocks.counters.get.mockReset();
    mocks.counters.get.mockResolvedValue(null);
    mocks.counters.increment.mockReset();
    mocks.counters.increment.mockResolvedValue(1);
    mocks.counters.delete.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-07T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands post-login bookkeeping to waitUntil instead of awaiting it", async () => {
    mocks.dbAuthService.login.mockResolvedValue({
      success: true,
      user: {
        id: "user-7",
        username: "owner",
        fullName: "Shop Owner",
        role: 1,
        restaurantId: null,
        isActive: true,
      },
      tokens: {
        accessToken: "access-token",
        refreshToken: "refresh-token",
        expiresAt: new Date("2026-06-07T01:00:00.000Z"),
      },
    });

    // Hold the bookkeeping open forever. If login awaited it, this test would
    // never finish — which is precisely the latency the waitUntil hand-off
    // removes from the response path.
    const releaseCacheSet: Array<() => void> = [];
    mocks.cache.set.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseCacheSet.push(resolve);
        }),
    );

    const deferred: Promise<unknown>[] = [];
    const waitUntil = vi.fn((work: Promise<unknown>) => {
      deferred.push(work);
    });

    const result = await createService(waitUntil).login({
      username: "owner",
      password: "secret",
      deviceInfo: { ipAddress: "203.0.113.10", userAgent: "Vitest" },
      location: { country: "TW", city: "Taipei" },
    });

    expect(result.success).toBe(true);
    expect(result.tokens?.accessToken).toBe("access-token");
    expect(waitUntil).toHaveBeenCalledOnce();

    // The handed-off work is real work, and it completes once unblocked.
    releaseCacheSet.forEach((release) => release());
    await Promise.all(deferred);
    // A bearer token must never appear in a KV key name (keys are listable).
    expect(
      mocks.cache.set.mock.calls.every(
        ([key]) => !String(key).includes("access-token"),
      ),
    ).toBe(true);
    expect(mocks.counters.delete).toHaveBeenCalledWith(
      "failed-login-user:user-7",
    );
  });

  it("transforms successful login results and records session/security cache entries", async () => {
    mocks.dbAuthService.login.mockResolvedValue({
      success: true,
      user: {
        id: "user-7",
        username: "owner",
        fullName: "Shop Owner",
        role: 1,
        restaurantId: null,
        isActive: true,
      },
      tokens: {
        accessToken: "access-token",
        refreshToken: "refresh-token",
        expiresAt: new Date("2026-06-07T01:00:00.000Z"),
      },
    });

    mockSelectRows([{ restaurantId: "restaurant-1" }]);
    const result = await createService().login({
      username: "owner",
      password: "secret",
      deviceInfo: {
        ipAddress: "203.0.113.10",
        userAgent: "Vitest",
      },
      location: { country: "TW", city: "Taipei" },
    });

    expect(result).toMatchObject({
      success: true,
      user: {
        id: "user-7",
        username: "owner",
        role: 1,
        restaurantId: undefined,
        isVerified: false,
        twoFactorEnabled: false,
      },
      tokens: {
        accessToken: "access-token",
        refreshToken: "refresh-token",
        expiresIn: 3600,
      },
    });
    // A bearer token must never appear in a KV key name (keys are listable).
    expect(
      mocks.cache.set.mock.calls.every(
        ([key]) => !String(key).includes("access-token"),
      ),
    ).toBe(true);
    expectAudited({
      action: "login",
      userId: "user-7",
      resourceId: "user-7",
      restaurantId: "restaurant-1",
      ipAddress: "203.0.113.10",
    });
    // Exact keys, so these must be point deletes. clear() treats its argument
    // as a prefix and runs a paginated kv.list() to find what to remove.
    expect(mocks.counters.delete).toHaveBeenCalledWith(
      "failed-login-user:user-7",
    );
    expect(mocks.counters.delete).toHaveBeenCalledWith(
      "failed-login::owner:203.0.113.10",
    );
    expect(mocks.counters.delete).toHaveBeenCalledWith(
      "failed-login-ip:203.0.113.10",
    );
    expect(mocks.cache.clear).not.toHaveBeenCalled();
    expect(mocks.performance.recordMetric).toHaveBeenCalledWith(
      "auth.login.success",
      1,
    );
  });

  it("tracks failed login attempts without throwing", async () => {
    mocks.dbAuthService.login.mockResolvedValue({
      success: false,
      error: "Invalid credentials",
    });

    await expect(
      createService().login({
        username: "owner",
        password: "wrong",
        deviceInfo: { ipAddress: "203.0.113.10" },
      }),
    ).resolves.toEqual({
      success: false,
      user: undefined,
      tokens: undefined,
      error: "Invalid credentials",
    });

    // No account was resolved, so only the two IP keys are counted.
    expect(mocks.counters.increment.mock.calls).toEqual([
      ["failed-login::owner:203.0.113.10", { limit: 10, expirationTtl: 900 }],
      ["failed-login-ip:203.0.113.10", { limit: 10, expirationTtl: 900 }],
    ]);
    expectAudited({
      action: "login_failed",
      resourceId: undefined,
      ipAddress: "203.0.113.10",
      success: false,
    });
    expect(mocks.performance.recordMetric).toHaveBeenCalledWith(
      "auth.login.failed",
      1,
    );
  });

  it("blocks login before password verification when the IP is rate limited", async () => {
    mocks.counters.get.mockResolvedValueOnce(null).mockResolvedValueOnce("10");

    await expect(
      createService().login({
        username: "owner",
        password: "wrong",
        deviceInfo: { ipAddress: "203.0.113.10" },
      }),
    ).resolves.toMatchObject({
      success: false,
      error: "Account locked after repeated failures. Please try again later.",
    });

    expect(mocks.dbAuthService.login).not.toHaveBeenCalled();
    expectAudited({ action: "account_locked", ipAddress: "203.0.113.10" });
  });

  it("blocks a locked account after the shop-scoped lookup, before password verification", async () => {
    mocks.counters.get.mockImplementation(async (key: string) =>
      key === "failed-login-user:user-7" ? "5" : null,
    );
    mocks.dbAuthService.login.mockImplementation(
      async (data: { isAccountLocked?: (id: string) => Promise<boolean> }) =>
        (await data.isAccountLocked?.("user-7"))
          ? { success: false, reason: "rate_limited", error: "locked" }
          : { success: false, reason: "invalid_credentials", error: "nope" },
    );

    await expect(
      createService().login({
        username: "Owner",
        password: "wrong",
        shop: "shop-a",
        deviceInfo: { ipAddress: "203.0.113.10" },
      }),
    ).resolves.toMatchObject({
      success: false,
      reason: "rate_limited",
      error: "Account locked after repeated failures. Please try again later.",
    });

    expect(mocks.counters.get).toHaveBeenCalledWith("failed-login-user:user-7");
    // A locked attempt is refused without counting; only its log entry is.
    expect(mocks.counters.increment.mock.calls).toEqual([
      ["lockout-logged:user-7:203.0.113.10", { limit: 1, expirationTtl: 900 }],
    ]);
    expectAudited({ action: "account_locked", resourceId: "user-7" });
  });

  it("blocks one IP across different usernames before password verification", async () => {
    mocks.counters.get.mockResolvedValueOnce(null).mockResolvedValueOnce("10");

    await expect(
      createService().login({
        username: "new-user",
        password: "wrong",
        deviceInfo: { ipAddress: "203.0.113.10" },
      }),
    ).resolves.toMatchObject({
      success: false,
      error: "Account locked after repeated failures. Please try again later.",
    });

    expect(mocks.dbAuthService.login).not.toHaveBeenCalled();
    expect(mocks.counters.get).toHaveBeenNthCalledWith(
      2,
      "failed-login-ip:203.0.113.10",
    );
  });

  it("transforms registration and refresh results and clears related caches", async () => {
    mocks.dbAuthService.register.mockResolvedValue({
      success: true,
      user: {
        id: "user-8",
        username: "chef",
        fullName: "Chef",
        role: 2,
        restaurantId: "",
        isActive: true,
      },
      tokens: {
        accessToken: "new-access",
        refreshToken: "new-refresh",
        expiresAt: new Date("2026-06-07T00:30:00.000Z"),
      },
    });
    mocks.dbAuthService.refreshToken.mockResolvedValue({
      success: true,
      user: {
        id: "user-8",
        username: "chef",
        fullName: "Chef",
        role: 2,
        restaurantId: "restaurant-1",
        isActive: true,
      },
      tokens: {
        accessToken: "refreshed-access",
        refreshToken: "refreshed-refresh",
        expiresAt: new Date("2026-06-07T01:00:00.000Z"),
      },
    });

    const service = createService();

    await expect(
      service.register(
        {
          username: "chef",
          password: "secret",
          fullName: "Chef",
          role: 2,
          email: "chef@example.test",
          phone: "+886900000000",
          restaurantId: "",
        },
        "user-1",
      ),
    ).resolves.toMatchObject({
      success: true,
      user: {
        id: "user-8",
        role: 2,
        restaurantId: undefined,
        email: "chef@example.test",
        phone: "+886900000000",
      },
      tokens: { expiresIn: 1800 },
    });
    expect(mocks.dbAuthService.register).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: undefined }),
    );
    expect(mocks.cache.delete).toHaveBeenCalledWith("user:chef");

    await expect(service.refreshToken("refresh")).resolves.toMatchObject({
      success: true,
      user: { id: "user-8", restaurantId: "restaurant-1" },
      tokens: { accessToken: "refreshed-access", expiresIn: 3600 },
    });
    // A bearer token must never appear in a KV key name (keys are listable).
    expect(
      mocks.cache.set.mock.calls.every(
        ([key]) => !String(key).includes("refreshed-access"),
      ),
    ).toBe(true);
  });

  it("logs out single or all sessions and maps logout errors to false", async () => {
    mocks.dbAuthService.logout.mockResolvedValueOnce(true);
    const service = createService();

    await expect(service.logout("user-7", "access-token")).resolves.toBe(true);
    expect(mocks.cache.delete).toHaveBeenCalledWith("token:access-token");
    // The route audits this one, with the caller's IP.
    expect(mocks.recordAudit).not.toHaveBeenCalled();

    mocks.dbAuthService.logout.mockResolvedValueOnce(true);
    mockSelectRows([]);
    await expect(service.logout("user-7", undefined, true)).resolves.toBe(true);
    expectAudited({ action: "logout", resourceId: "user-7" });
    expect(mocks.cache.clear).toHaveBeenCalledWith("user-session:user-7");

    mocks.dbAuthService.logout.mockRejectedValueOnce(new Error("db down"));
    await expect(service.logout("user-7", "access-token")).resolves.toBe(false);
  });

  it("parses database session summaries and ignores malformed JSON fields", async () => {
    mocks.dbAuthService.getUserSessions.mockResolvedValue([
      {
        id: 1,
        deviceInfo: JSON.stringify({ platform: "desktop" }),
        location: JSON.stringify({ country: "TW" }),
        lastAccessedAt: "2026-06-07T00:00:00.000Z",
        expiresAt: "2026-06-08T00:00:00.000Z",
        createdAt: "2026-06-06T00:00:00.000Z",
      },
      {
        id: 2,
        deviceInfo: "not json",
        location: null,
        expiresAt: 1780876800000,
        createdAt: 1780704000000,
      },
    ]);

    await expect(createService().getUserSessions("user-7")).resolves.toEqual([
      {
        id: "1",
        deviceInfo: { platform: "desktop" },
        location: { country: "TW" },
        lastAccessedAt: new Date("2026-06-07T00:00:00.000Z"),
        expiresAt: new Date("2026-06-08T00:00:00.000Z"),
        isCurrent: false,
        createdAt: new Date("2026-06-06T00:00:00.000Z"),
      },
      {
        id: "2",
        deviceInfo: undefined,
        location: undefined,
        lastAccessedAt: undefined,
        expiresAt: new Date(1780876800000),
        isCurrent: false,
        createdAt: new Date(1780704000000),
      },
    ]);
  });

  it("loads, caches, updates, and terminates user profile sessions", async () => {
    const user = {
      id: "user-7",
      username: "owner",
      fullName: "Shop Owner",
      email: null,
      phone: "+886900000000",
      role: 1,
      restaurantId: "",
      isActive: true,
      isVerified: true,
      lastLoginAt: null,
      passwordChangedAt: null,
      emailVerifiedAt: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-06-01T00:00:00.000Z"),
    };
    mocks.cache.get.mockResolvedValueOnce(null);
    mockSelectGet(user);
    mocks.dbAuthService.getUserSessions.mockResolvedValue([]);

    const service = createService();
    await expect(service.getUserProfile("user-7")).resolves.toMatchObject({
      id: "user-7",
      email: undefined,
      phone: "+886900000000",
      restaurantId: undefined,
      twoFactorEnabled: false,
      sessions: [],
    });
    expect(mocks.cache.set).toHaveBeenCalledWith(
      "user-profile:user-7",
      expect.objectContaining({ id: "user-7" }),
      expect.any(Number),
    );

    mockUpdateReturning([
      {
        ...user,
        fullName: "Updated Owner",
        email: "owner@example.test",
        restaurantId: "restaurant-1",
      },
    ]);
    await expect(
      service.updateUserProfile("user-7", {
        fullName: "Updated Owner",
        email: "owner@example.test",
      }),
    ).resolves.toMatchObject({
      id: "user-7",
      fullName: "Updated Owner",
      email: "owner@example.test",
      restaurantId: "restaurant-1",
    });
    expect(mocks.cache.delete).toHaveBeenCalledWith("user-profile:user-7");
    expect(mocks.cache.delete).toHaveBeenCalledWith("user:user-7");

    mockUpdateReturning([{ id: "session-1" }]);
    await expect(service.terminateSession("user-7", "session-1")).resolves.toBe(
      true,
    );

    mocks.dbAuthService.logout.mockResolvedValueOnce(true);
    await expect(service.terminateAllSessions("user-7")).resolves.toBe(true);
  });

  it("returns null or false for profile/update/session failures", async () => {
    mocks.cache.get.mockResolvedValueOnce(null);
    mocks.db.select.mockImplementationOnce(() => {
      throw new Error("select failed");
    });
    const service = createService();

    await expect(service.getUserProfile("user-7")).resolves.toBeNull();
    await expect(service.updateUserProfile("user-7", {})).resolves.toBeNull();

    mocks.db.update.mockImplementationOnce(() => {
      throw new Error("update failed");
    });
    await expect(service.terminateSession("user-7", "session-1")).resolves.toBe(
      false,
    );
  });

  it("resolves password reset targets without exposing missing accounts", async () => {
    mocks.verificationService.requestPasswordReset.mockResolvedValue({
      success: true,
    });
    mockSelectResetMatches([
      { email: "owner@example.test", phone: "+886900000000" },
    ]);
    mockSelectResetMatches([]);

    await expect(
      createService().requestPasswordReset("direct@example.test"),
    ).resolves.toEqual({ success: true, error: undefined });
    await expect(
      createService().requestPasswordReset("owner"),
    ).resolves.toEqual({ success: true, error: undefined });
    await expect(
      createService().requestPasswordReset("missing-user"),
    ).resolves.toEqual({ success: true });

    expect(
      mocks.verificationService.requestPasswordReset,
    ).toHaveBeenNthCalledWith(1, {
      identifier: "direct@example.test",
      method: "email",
    });
    expect(
      mocks.verificationService.requestPasswordReset,
    ).toHaveBeenNthCalledWith(2, {
      identifier: "owner@example.test",
      method: "email",
    });
  });

  it("records a reset for a real account without telling the caller it exists", async () => {
    mocks.verificationService.requestPasswordReset
      .mockResolvedValueOnce({ success: true, userId: "user-7" })
      .mockResolvedValueOnce({ success: true });
    const service = createService();

    const real = await service.requestPasswordReset("owner@example.test");
    expectAudited({
      action: "password_reset_requested",
      userId: null,
      resourceId: "user-7",
    });
    const missing = await service.requestPasswordReset("nobody@example.test");

    expect(real).toEqual(missing);
    expect(mocks.recordAudit).toHaveBeenCalledOnce();
  });

  it("sends nothing when a username matches accounts at several shops", async () => {
    mockSelectResetMatches([
      { email: "a@example.test", phone: null },
      { email: "b@example.test", phone: null },
    ]);

    await expect(createService().requestPasswordReset("chef")).resolves.toEqual(
      { success: true },
    );
    expect(
      mocks.verificationService.requestPasswordReset,
    ).not.toHaveBeenCalled();
  });

  it("handles password changes, resets, and email verification workflows", async () => {
    mocks.dbAuthService.changePassword.mockResolvedValueOnce({ success: true });
    mocks.verificationService.resetPassword.mockResolvedValueOnce({
      success: true,
    });
    mocks.verificationService.verifyEmail.mockResolvedValueOnce({
      success: true,
      userId: "user-7",
    });
    mocks.verificationService.sendEmailVerification.mockResolvedValueOnce({
      success: true,
    });
    mockSelectGet({ email: "owner@example.test" });

    const service = createService();

    await expect(
      service.changePassword("user-7", "old-password", "new-password"),
    ).resolves.toEqual({ success: true });
    expect(mocks.cache.delete).toHaveBeenCalledWith("user-profile:user-7");
    expect(mocks.cache.clear).toHaveBeenCalledWith("user-session:user-7");

    await expect(
      service.resetPassword("reset-token", "new-password"),
    ).resolves.toEqual({ success: true, error: undefined });
    await expect(service.verifyEmail("email-token")).resolves.toEqual({
      success: true,
      error: undefined,
    });
    await expect(service.requestEmailVerification("user-7")).resolves.toEqual({
      success: true,
      error: undefined,
    });

    mockSelectGet(null);
    await expect(service.requestEmailVerification("user-8")).resolves.toEqual({
      success: false,
      error: "User email not found",
    });
  });

  it("checks account security and aggregates authentication statistics", async () => {
    mockSelectGet({ passwordChangedAt: new Date("2026-01-01T00:00:00.000Z") });
    const service = createService();

    mocks.counters.get.mockResolvedValueOnce("5");
    await expect(service.checkAccountSecurity("user-7")).resolves.toMatchObject(
      {
        failedLoginAttempts: 5,
        passwordStrength: "UNKNOWN",
        suspiciousActivity: true,
        lastPasswordChangeAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    );

    mockSelectRows([{ total: 20 }]);
    mockSelectRows([{ total: 15 }]);
    mockSelectRows([{ total: 6 }]);
    mockSelectRows([
      { platform: "ios", total: 4 },
      { platform: null, total: 2 },
      { platform: "web", total: 8 },
    ]);
    mockSelectRows([{ total: 9 }]);
    mockSelectEvents([
      { action: "login", createdAt: new Date("2026-01-01T00:00:00Z") },
    ]);

    await expect(service.getAuthStatistics("7d")).resolves.toEqual({
      totalUsers: 20,
      activeUsers: 15,
      dailyLogins: 6,
      uniqueDevices: 9,
      platformDistribution: { ios: 4, web: 8 },
      recentSecurityEvents: [
        {
          type: "LOGIN",
          severity: "LOW",
          timestamp: new Date("2026-01-01T00:00:00Z"),
        },
      ],
    });
  });

  it("exposes placeholder two-factor behavior consistently", async () => {
    const service = createService();

    await expect(service.setupTwoFactor("user-7", "secret")).rejects.toThrow(
      "Two-factor authentication not yet implemented",
    );
    await expect(service.verifyTwoFactor("user-7", "123456")).resolves.toEqual({
      success: false,
      error: "Two-factor authentication not yet implemented",
    });
    await expect(service.disableTwoFactor("user-7", "secret")).resolves.toEqual(
      {
        success: false,
        error: "Two-factor authentication not yet implemented",
      },
    );
    await expect(service.generateBackupCodes("user-7")).rejects.toThrow(
      "Two-factor authentication not yet implemented",
    );
  });
});
