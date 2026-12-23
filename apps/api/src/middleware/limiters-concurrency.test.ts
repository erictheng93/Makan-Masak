/**
 * Parallel requests against the real counter store (SQLite built from the
 * shipped migration): a limiter that reads, then writes, lets them all through.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { D1EphemeralStore } from "../shared/utils/ephemeral-store";
import { rateLimitMiddleware as windowRateLimit } from "./rateLimit";
import { rateLimitMiddleware } from "./rateLimiter";
import { GeoIntelligentRateLimiter } from "./geo-rate-limiting";
import { enforceGuestOrderThrottle } from "../features/guest-orders/services/guest-order-throttle";
import { enforcePiiRevealThrottle } from "../features/members/services/pii-reveal-throttle";
import type { Env } from "../types/env";

vi.mock("../shared/utils/ephemeral-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../shared/utils/ephemeral-store")>()),
  ephemeralStore: (env: { STORE: unknown }) => env.STORE,
}));

const MIGRATION = fileURLToPath(
  new URL(
    "../../../../packages/database/migrations_fresh/0043_ephemeral_kv.sql",
    import.meta.url,
  ).href,
);

let store: D1EphemeralStore;
let now: number;

beforeEach(() => {
  const sqlite = new Database(":memory:");
  for (const statement of readFileSync(MIGRATION, "utf8").split(
    "--> statement-breakpoint",
  )) {
    sqlite.exec(statement);
  }
  now = Date.now();
  store = new D1EphemeralStore(
    drizzle(sqlite) as unknown as ConstructorParameters<
      typeof D1EphemeralStore
    >[0],
    () => now,
  );
});

const env = () => ({ DB: {}, STORE: store }) as unknown as Env;
const headers = { "CF-Connecting-IP": "203.0.113.10" };

async function statuses(app: Hono<{ Bindings: Env }>, path: string, n: number) {
  const responses = await Promise.all(
    Array.from({ length: n }, () => app.request(path, { headers }, env())),
  );
  return responses.map((response) => response.status).sort();
}

const passed = (list: number[]) => list.filter((s) => s === 200).length;

describe("limiters under parallel requests", () => {
  it("rateLimit: lets only maxRequests through", async () => {
    const app = new Hono<{ Bindings: Env }>();
    app.use("*", windowRateLimit({ maxRequests: 3 }));
    app.get("/", (c) => c.json({ ok: true }));

    const result = await statuses(app, "/", 10);

    expect(passed(result)).toBe(3);
    expect(result.filter((s) => s === 429)).toHaveLength(7);
  });

  it("rateLimit: gives back outcomes that the skip options do not count", async () => {
    const app = new Hono<{ Bindings: Env }>();
    app.use(
      "*",
      windowRateLimit({ maxRequests: 2, skipSuccessfulRequests: true }),
    );
    app.get("/ok", (c) => c.json({ ok: true }));
    app.get("/bad", (c) => c.json({ ok: false }, 400));

    for (let i = 0; i < 5; i++) {
      expect(await statuses(app, "/ok", 1)).toEqual([200]);
    }
    expect(await statuses(app, "/bad", 5)).toEqual([400, 400, 429, 429, 429]);
  });

  it("rateLimiter: lets only maxRequests through, in a window that does not move", async () => {
    const app = new Hono<{ Bindings: Env }>();
    app.use(
      "*",
      rateLimitMiddleware({
        windowMs: 60_000,
        maxRequests: 3,
        keyPrefix: "parallel",
      }),
    );
    app.get("/", (c) => c.json({ ok: true }));

    expect(passed(await statuses(app, "/", 10))).toBe(3);

    // Later attempts must not push the window's end back.
    now += 59_000;
    expect(await statuses(app, "/", 1)).toEqual([429]);
    now += 1_000;
    expect(await statuses(app, "/", 1)).toEqual([200]);
  });

  it("applyRateLimit: lets only the burst limit through, counting the previous window", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 0, 1) + 30_000);
    now = Date.now();
    const limiter = new GeoIntelligentRateLimiter(
      store,
      undefined,
      { waitUntil: () => undefined },
      env(),
    );
    const config = {
      requests: 6,
      windowSeconds: 60,
      burstMultiplier: 1,
      blockDuration: 60,
    };
    const index = Math.floor(Date.now() / 60_000);
    // Half of the previous window's 4 requests still counts.
    await store.put(`rl:id:${index - 1}`, "4", { expirationTtl: 120 });

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        limiter.applyRateLimit(new Request("https://t/"), config, "id"),
      ),
    );

    expect(results.filter((r) => r.allowed)).toHaveLength(4);
    vi.restoreAllMocks();
  });

  it("guest order throttle: 30 of 40 parallel orders pass", async () => {
    const context = {
      env: env(),
      req: {
        header: (name: string) =>
          headers[name as "CF-Connecting-IP"] as string | undefined,
        raw: new Request("https://t/", { method: "POST" }),
      },
      executionCtx: { waitUntil: () => undefined },
    };

    const results = await Promise.allSettled(
      Array.from({ length: 40 }, () =>
        enforceGuestOrderThrottle(context, "restaurant-1"),
      ),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(30);
  });

  it("PII reveal throttle: 30 of 35 parallel reveals pass", async () => {
    const context = {
      env: env(),
      req: { raw: new Request("https://t/", { method: "POST" }) },
      executionCtx: { waitUntil: () => undefined },
    };

    const results = await Promise.allSettled(
      Array.from({ length: 35 }, () =>
        enforcePiiRevealThrottle(context, "user-1"),
      ),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(30);
  });
});
