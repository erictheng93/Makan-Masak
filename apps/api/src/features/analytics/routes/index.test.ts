import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../../middleware/auth";

const auth = vi.hoisted(() => ({
  user: {
    id: "user-7",
    username: "owner",
    role: 1,
    restaurantId: "rest-1",
  } as AuthUser,
}));

vi.mock("../../../middleware/auth", () => ({
  authMiddleware: vi.fn(async (c, next) => {
    c.set("user", auth.user);
    await next();
  }),
  // Mirrors the real guard's role check so the route's role list is exercised.
  requireRole: vi.fn(
    (allowed: number[]) =>
      async (
        c: {
          get: (key: "user") => { role: number } | undefined;
          json: (body: unknown, status: number) => Response;
        },
        next: () => Promise<void>,
      ) => {
        const role = c.get("user")?.role;
        if (role === undefined || !allowed.includes(role)) {
          return c.json(
            { success: false, error: { code: "INSUFFICIENT_ROLE" } },
            403,
          );
        }
        await next();
      },
  ),
}));

vi.mock("../../../middleware/moduleGate", () => ({
  moduleGate: vi.fn(
    () => async (_c: unknown, next: () => Promise<void>) => next(),
  ),
}));

const serviceFns = vi.hoisted(() => ({
  clearCache: vi.fn(),
  getDashboardData: vi.fn(),
  getRevenueAnalytics: vi.fn(),
  getProductAnalytics: vi.fn(),
  getCustomerAnalytics: vi.fn(),
  getPerformanceAnalytics: vi.fn(),
  generateExport: vi.fn(),
  getRealtimeData: vi.fn(),
  getFinancialReport: vi.fn(),
}));

vi.mock("../services/AnalyticsService", () => ({
  AnalyticsService: class {
    clearCache = serviceFns.clearCache;
    getDashboardData = serviceFns.getDashboardData;
    getRevenueAnalytics = serviceFns.getRevenueAnalytics;
    getProductAnalytics = serviceFns.getProductAnalytics;
    getCustomerAnalytics = serviceFns.getCustomerAnalytics;
    getPerformanceAnalytics = serviceFns.getPerformanceAnalytics;
    generateExport = serviceFns.generateExport;
    getRealtimeData = serviceFns.getRealtimeData;
    getFinancialReport = serviceFns.getFinancialReport;
  },
}));

import routes from "./index";
import { ApiError } from "../../../shared/utils/api-error";

// The production app converts ApiError instances at its outer router. This
// feature-route suite mounts the router directly, so retain that boundary here
// when asserting authorization failures.
routes.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(
      { success: false, error: { code: err.code, message: err.message } },
      err.status as 400 | 401 | 403 | 404 | 409,
    );
  }

  return c.json({ success: false, error: { message: String(err) } }, 500);
});

function createKv() {
  const values = new Map<string, string>();

  return {
    values,
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    put: vi.fn(
      async (
        key: string,
        value: string,
        _options?: { expirationTtl?: number },
      ) => {
        values.set(key, value);
      },
    ),
    delete: vi.fn(async (key: string) => {
      values.delete(key);
    }),
  };
}

function request(
  path: string,
  method = "GET",
  body?: unknown,
  kv = createKv(),
) {
  const res = routes.request(
    path,
    {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers:
        body === undefined ? undefined : { "Content-Type": "application/json" },
    },
    { DB: {}, CACHE_KV: kv } as never,
  );

  return { res, kv };
}

function rawRequest(path: string, method: string, body: string) {
  return routes.request(
    path,
    {
      method,
      body,
      headers: { "Content-Type": "application/json" },
    },
    { DB: {}, CACHE_KV: createKv() } as never,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = {
    id: "user-7",
    username: "owner",
    role: 1,
    restaurantId: "rest-1",
  };
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-07T12:00:00.000Z"));

  serviceFns.clearCache.mockResolvedValue(undefined);
  serviceFns.getDashboardData.mockResolvedValue({ revenue: 100 });
  serviceFns.getRevenueAnalytics.mockResolvedValue([{ date: "2026-06-07" }]);
  serviceFns.getProductAnalytics.mockResolvedValue([{ itemId: 1 }]);
  serviceFns.getCustomerAnalytics.mockResolvedValue([{ customerId: 1 }]);
  serviceFns.getPerformanceAnalytics.mockResolvedValue([{ metric: "orders" }]);
  serviceFns.generateExport.mockResolvedValue({
    success: true,
    data: { filename: "analytics.json" },
  });
  serviceFns.getRealtimeData.mockResolvedValue({
    timestamp: "2026-06-07T12:00:00.000Z",
    activeOrders: 3,
  });
  serviceFns.getFinancialReport.mockResolvedValue({ totalRevenue: 500 });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("analytics routes", () => {
  it("stores batch sync payloads in restaurant-scoped KV and clears cache", async () => {
    const { res, kv } = request("/batch-sync", "POST", {
      sync_id: "sync one",
      events: [{ type: "order" }, { type: "payment" }],
    });
    const response = await res;

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: {
        syncId: "sync%20one",
        synced: true,
        itemCount: 2,
        restaurantId: "rest-1",
      },
    });
    expect(kv.put).toHaveBeenCalledWith(
      "analytics:batch-sync:rest-1:user-7:sync%20one",
      expect.stringContaining('"sync_id":"sync one"'),
      { expirationTtl: 60 * 60 * 24 * 30 },
    );
    expect(kv.put).toHaveBeenCalledWith(
      "analytics:batch-sync:rest-1:user-7:latest",
      expect.any(String),
      { expirationTtl: 60 * 60 * 24 * 30 },
    );
    expect(serviceFns.clearCache).toHaveBeenCalledWith("rest-1");
  });

  it("handles global batch sync and invalid JSON without clearing restaurant cache", async () => {
    auth.user = {
      id: "user-1",
      username: "admin",
      role: 0,
      restaurantId: undefined,
    };

    let response = await request("/batch-sync", "POST", { events: [] }).res;

    expect(response.status).toBe(200);
    expect(serviceFns.clearCache).not.toHaveBeenCalled();

    response = await rawRequest("/batch-sync", "POST", "{not json");

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      error: { code: "INVALID_JSON" },
    });
  });

  it("syncs a specific restaurant only for admins or the matching owner", async () => {
    let response = await request("/rest-1/sync", "POST", {
      sync_id: "manual",
      totals: { orders: 2 },
    }).res;

    expect(response.status).toBe(200);
    expect(serviceFns.clearCache).toHaveBeenCalledWith("rest-1");

    serviceFns.clearCache.mockClear();
    const denied = request("/other/sync", "POST", {});
    response = await denied.res;
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "ANALYTICS_SYNC_FORBIDDEN" },
    });
    expect(denied.kv.put).not.toHaveBeenCalled();
    expect(serviceFns.clearCache).not.toHaveBeenCalled();

    auth.user = { id: "user-1", username: "admin", role: 0 };
    response = await rawRequest("/rest-2/sync", "POST", "{bad");

    expect(response.status).toBe(400);
  });

  it("returns dashboard and revenue analytics with owner restaurant scoping", async () => {
    let response = await request("/dashboard?restaurantId=other&period=week")
      .res;

    expect(response.status).toBe(200);
    expect(serviceFns.getDashboardData).toHaveBeenCalledWith("rest-1", "week");

    response = await request(
      "/revenue?restaurantId=other&dateFrom=2026-06-01T00:00:00.000Z&dateTo=2026-06-07T00:00:00.000Z&groupBy=day&includeComparison=true",
    ).res;

    expect(response.status).toBe(200);
    expect(serviceFns.getRevenueAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurantId: "rest-1",
        groupBy: "day",
        includeComparison: true,
      }),
    );

    auth.user = { id: "user-1", username: "admin", role: 0 };
    response = await request("/dashboard?restaurant_id=admin-rest&period=today")
      .res;

    expect(response.status).toBe(200);
    expect(serviceFns.getDashboardData).toHaveBeenLastCalledWith(
      "admin-rest",
      "today",
    );
  });

  it("rejects an owner token without a restaurant before querying revenue", async () => {
    auth.user = {
      id: "orphan-owner",
      username: "orphan",
      role: 1,
      restaurantId: undefined,
    };

    const response = await request("/revenue?groupBy=day").res;

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      error: { code: "ANALYTICS_RESTAURANT_CONTEXT_REQUIRED" },
    });
    expect(serviceFns.getRevenueAnalytics).not.toHaveBeenCalled();
  });

  it("does not turn a context-less owner into a platform dashboard query", async () => {
    auth.user = {
      id: "orphan-owner",
      username: "orphan",
      role: 1,
      restaurantId: undefined,
    };

    const response = await request("/dashboard?period=week").res;

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      error: { code: "ANALYTICS_RESTAURANT_CONTEXT_REQUIRED" },
    });
    expect(serviceFns.getDashboardData).not.toHaveBeenCalled();
  });

  it("returns product, customer, and performance analytics with scoped filters", async () => {
    let response = await request("/products?restaurantId=other&limit=5").res;

    expect(response.status).toBe(200);
    expect(serviceFns.getProductAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "rest-1", limit: 5 }),
    );

    response = await request("/customers?restaurantId=other&groupBy=month").res;
    expect(response.status).toBe(200);
    expect(serviceFns.getCustomerAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "rest-1", groupBy: "month" }),
    );

    auth.user = {
      id: "user-9",
      username: "chef",
      role: 2,
      restaurantId: "kitchen-rest",
    };
    response = await request(
      "/performance?restaurantId=other&metric=revenue&limit=3",
    ).res;
    expect(response.status).toBe(200);
    expect(serviceFns.getPerformanceAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurantId: "kitchen-rest",
        metric: "revenue",
        limit: 3,
      }),
    );
  });

  it("generates exports and does not expose unsupported detailed analytics", async () => {
    let response = await request(
      "/export?restaurantId=other&type=revenue&format=csv&limit=10",
    ).res;

    expect(response.status).toBe(200);
    expect(serviceFns.generateExport).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurantId: "rest-1",
        type: "revenue",
        format: "csv",
        limit: 10,
      }),
    );

    response = await request(
      "/detailed-performance?restaurantId=other&includeStaffMetrics=true&includeItemAnalysis=true",
    ).res;
    expect(response.status).toBe(404);

    response = await request(
      "/financial-report?restaurantId=other&period=daily",
    ).res;
    expect(response.status).toBe(200);
    expect(serviceFns.getFinancialReport).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "rest-1", period: "daily" }),
    );
  });

  it("returns realtime and owner dashboards with role-aware restaurant selection", async () => {
    let response = await request("/realtime-dashboard?restaurantId=other").res;

    expect(response.status).toBe(200);
    expect(serviceFns.getRealtimeData).toHaveBeenCalledWith("rest-1");

    response = await request("/owner-dashboard?restaurantId=other").res;
    expect(response.status).toBe(200);
    expect(serviceFns.getDashboardData).toHaveBeenLastCalledWith("rest-1");

    auth.user = { id: "user-1", username: "admin", role: 0 };
    response = await request("/realtime-dashboard?restaurantId=admin-rest").res;
    expect(response.status).toBe(200);
    expect(serviceFns.getRealtimeData).toHaveBeenLastCalledWith("admin-rest");
  });

  it.each([2, 3, 4, 5])(
    "rejects role %i from owner-only analytics before querying",
    async (role) => {
      auth.user = { ...auth.user, role };

      const responses = await Promise.all([
        request("/dashboard?period=week").res,
        request("/revenue?groupBy=day").res,
        request("/financial-report").res,
        request("/products").res,
        request("/customers").res,
        request("/export?type=revenue").res,
        request("/owner-dashboard").res,
        request("/rest-1/sync", "POST", { sync_id: "x" }).res,
      ]);

      expect(responses.map((r) => r.status)).toEqual([
        403, 403, 403, 403, 403, 403, 403, 403,
      ]);
      expect(serviceFns.getDashboardData).not.toHaveBeenCalled();
      expect(serviceFns.getRevenueAnalytics).not.toHaveBeenCalled();
      expect(serviceFns.getFinancialReport).not.toHaveBeenCalled();
      expect(serviceFns.getProductAnalytics).not.toHaveBeenCalled();
      expect(serviceFns.getCustomerAnalytics).not.toHaveBeenCalled();
      expect(serviceFns.generateExport).not.toHaveBeenCalled();
      expect(serviceFns.clearCache).not.toHaveBeenCalled();
    },
  );

  it.each([3, 4, 5])(
    "rejects role %i from the chef-visible performance, realtime and SSE analytics",
    async (role) => {
      auth.user = { ...auth.user, role };

      const responses = await Promise.all([
        request("/performance?metric=revenue").res,
        request("/realtime-dashboard").res,
        request("/sse").res,
      ]);

      expect(responses.map((r) => r.status)).toEqual([403, 403, 403]);
      expect(serviceFns.getPerformanceAnalytics).not.toHaveBeenCalled();
      expect(serviceFns.getRealtimeData).not.toHaveBeenCalled();
    },
  );

  it("opens an SSE analytics stream with event-stream headers", async () => {
    const response = await request("/sse?lastEventId=evt-1").res;

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/event-stream");

    const reader = response.body?.getReader();
    const firstChunk = await reader?.read();
    await reader?.cancel();
    const text = new TextDecoder().decode(firstChunk?.value);

    expect(text).toContain("event: heartbeat");
    expect(text).toContain("SSE connected");
  });

  it("releases SSE timers on cancellation while a slow poll is pending", async () => {
    let finish!: () => void;
    const data = new Promise<void>((resolve) => {
      finish = resolve;
    });
    serviceFns.getRealtimeData.mockReturnValueOnce(data);
    const response = await request("/sse").res;
    const reader = response.body!.getReader();
    await reader.read();
    vi.advanceTimersByTime(20_000);
    expect(serviceFns.getRealtimeData).toHaveBeenCalledOnce();
    await reader.cancel();
    expect(vi.getTimerCount()).toBe(0);
    finish();
    await data;
    vi.advanceTimersByTime(60_000);
    expect(serviceFns.getRealtimeData).toHaveBeenCalledOnce();
    await expect(reader.read()).resolves.toMatchObject({ done: true });
  });

  it("closes the stream and releases its deadline on request abort", async () => {
    const abort = new AbortController();
    const response = await routes.request("/sse", { signal: abort.signal }, {
      DB: {},
      CACHE_KV: createKv(),
    } as never);
    const reader = response.body!.getReader();
    await reader.read();
    abort.abort();
    await expect(reader.read()).resolves.toMatchObject({ done: true });
    expect(vi.getTimerCount()).toBe(0);
  });
});
