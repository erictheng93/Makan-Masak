import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rateLimitMiddleware } from "./rateLimiter";

// Guest tokens and locks live in the D1 ephemeral store; tests hand it a fake
// through a test-only env field so it stays distinct from CACHE_KV.
vi.mock("../shared/utils/ephemeral-store", () => ({
  ephemeralStore: (env: { EPHEMERAL: unknown }) => env.EPHEMERAL,
}));

function createStore(options: { failWrite?: boolean } = {}) {
  const counts = new Map<string, number>();
  const ttls: number[] = [];
  return {
    hit: async (
      key: string,
      hitOptions: { limit: number; expirationTtl: number },
    ) => {
      if (options.failWrite) throw new Error("D1 unavailable");
      ttls.push(hitOptions.expirationTtl);
      const expiresAt = Date.now() + hitOptions.expirationTtl * 1000;
      const count = counts.get(key) ?? 0;
      if (count >= hitOptions.limit) return { count: null, expiresAt };
      counts.set(key, count + 1);
      return { count: count + 1, expiresAt };
    },
    delete: async (key: string) => {
      counts.delete(key);
    },
    keys: () => Array.from(counts.keys()),
    ttls: () => [...ttls],
  };
}

/**
 * `rateLimitMiddleware` reads `c.get("tenant")`, which no middleware in this
 * file's import graph declares on Hono's global `ContextVariableMap`. Declaring
 * it on the test app's own `Variables` keeps `c.set("tenant", ...)` typed
 * without reaching into production's context typings.
 */
type TestVariables = {
  tenant: { mode: string; tenantId: string; enforceSingleTenant: boolean };
};

function createApp(
  kv: ReturnType<typeof createStore>,
  config: { windowMs?: number; maxRequests?: number } = {},
) {
  const app = new Hono<{ Variables: TestVariables }>();
  app.use("*", async (c, next) => {
    const tenantId = c.req.header("x-test-tenant");
    if (tenantId) {
      c.set("tenant", {
        mode: "saas",
        tenantId,
        enforceSingleTenant: false,
      });
    }
    await next();
  });
  app.use(
    "*",
    rateLimitMiddleware({
      windowMs: config.windowMs ?? 60_000,
      maxRequests: config.maxRequests ?? 1,
      keyPrefix: "tenant_test",
    }),
  );
  app.get("/", (c) => c.json({ success: true }));
  return app;
}

function tenantRequest(tenant: string) {
  return new Request("https://test/", {
    headers: { "x-test-tenant": tenant },
  });
}

describe("rateLimitMiddleware", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("limits by tenant identity before IP and isolates tenants sharing an IP", async () => {
    const kv = createStore();
    const app = createApp(kv);
    const env = { DB: {}, EPHEMERAL: kv };

    const firstTenantA = await app.fetch(
      new Request("https://test/", {
        headers: { "x-test-tenant": "tenant-a" },
      }),
      env as never,
    );
    const secondTenantA = await app.fetch(
      new Request("https://test/", {
        headers: { "x-test-tenant": "tenant-a" },
      }),
      env as never,
    );
    const firstTenantB = await app.fetch(
      new Request("https://test/", {
        headers: { "x-test-tenant": "tenant-b" },
      }),
      env as never,
    );

    expect(firstTenantA.status).toBe(200);
    expect(secondTenantA.status).toBe(429);
    expect(firstTenantB.status).toBe(200);
    expect(kv.keys()).toEqual(
      expect.arrayContaining([
        expect.stringContaining("tenant:tenant-a"),
        expect.stringContaining("tenant:tenant-b"),
      ]),
    );
  });

  it("still returns 429 rather than 500 once the limit is reached", async () => {
    const kv = createStore();
    const app = createApp(kv, { maxRequests: 2 });
    const env = { DB: {}, EPHEMERAL: kv };

    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push(
        (await app.fetch(tenantRequest("tenant-a"), env as never)).status,
      );
    }

    expect(statuses).toEqual([200, 200, 429, 429]);
  });

  it("fails open instead of 500 when the counter store is unavailable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const kv = createStore({ failWrite: true });
    const app = createApp(kv);
    const env = { DB: {}, EPHEMERAL: kv };

    // A limiter outage must not take the endpoint down with it.
    const response = await app.fetch(tenantRequest("tenant-a"), env as never);

    expect(response.status).toBe(200);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
