import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../../../types/env";

const mocks = vi.hoisted(() => {
  const databaseService = {
    getDashboardData: vi.fn(),
    getRevenueAnalytics: vi.fn(),
    getMenuAnalytics: vi.fn(),
    getCustomerAnalytics: vi.fn(),
    getOrderAnalytics: vi.fn(),
    getRealtimeDashboard: vi.fn(),
    getFinancialReport: vi.fn(),
  };
  const cache = {
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
    clear: vi.fn(),
  };

  return { databaseService, cache };
});

vi.mock("../../../core/cache", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  return {
    ...actual,
    KVCacheService: vi.fn(function KVCacheService() {
      return mocks.cache;
    }),
    NoopCacheService: vi.fn(function NoopCacheService() {
      return mocks.cache;
    }),
  };
});

vi.mock("../../../core/monitoring", () => ({
  ConsoleLogger: vi.fn(function ConsoleLogger() {
    return {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
  }),
}));

vi.mock("@makanmasak/database", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();

  return {
    ...actual,
    AnalyticsService: vi.fn(function AnalyticsService() {
      return mocks.databaseService;
    }),
  };
});

import { AnalyticsService as DatabaseAnalyticsService } from "@makanmasak/database";
import { KVCacheService } from "../../../core/cache";
import { AnalyticsService } from "./AnalyticsService";

function createService() {
  return new AnalyticsService(
    {} as D1Database,
    { DB: {} as D1Database, CACHE_KV: {} as KVNamespace } as Env,
    {} as KVNamespace,
  );
}

describe("AnalyticsService cache writes", () => {
  it("answers without waiting for the KV write when the request can defer it", async () => {
    mocks.cache.get.mockResolvedValue(null);
    mocks.databaseService.getDashboardData.mockResolvedValue({
      summary: { todayRevenue: 0, todayOrders: 0 },
    });
    mocks.cache.set.mockReturnValueOnce(new Promise<void>(() => undefined));
    const defer = vi.fn();
    const service = new AnalyticsService(
      {} as D1Database,
      { DB: {} as D1Database } as Env,
      {} as KVNamespace,
      defer,
    );

    await expect(service.getDashboardData("rest-1")).resolves.toMatchObject({
      summary: { todayOrders: 0 },
    });

    expect(mocks.cache.set).toHaveBeenCalledOnce();
    expect(defer).toHaveBeenCalledOnce();
    expect(defer).toHaveBeenCalledWith(expect.any(Promise));
  });
});

const dashboardSummary = {
  todayRevenue: 1250,
  todayOrders: 25,
  completedOrders: 0,
  averageOrderValue: 0,
  monthRevenue: 12_500,
  monthOrders: 250,
  growthRates: {
    revenueGrowth: 12,
    orderGrowth: 8,
  },
};

const dashboardData = {
  summary: dashboardSummary,
  recentOrders: [
    {
      id: "order-1",
      orderNumber: "A-001",
      status: "paid",
      totalAmount: 1250,
      customerInfo: null,
      tableNumber: "A1",
      createdAt: new Date("2026-06-07T11:00:00.000Z"),
    },
  ],
  topSellingItems: [
    {
      itemId: 7,
      itemName: "Nasi Lemak",
      quantity: 4,
      revenue: 800,
    },
  ],
  tableStatus: { occupied: 2, available: 3, total: 5 },
};

describe("AnalyticsService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-07T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns cached analytics without calling database readers", async () => {
    const cachedProduct = {
      popularItems: [],
      categoryPerformance: [],
      lowPerformingItems: [],
    };
    const cachedCustomer = {
      totalCustomers: 9,
      newCustomers: 2,
      returningCustomers: 7,
      averageOrdersPerCustomer: 3,
      customerLifetimeValue: 450,
      topCustomers: [],
    };
    const cachedPerformance = {
      totalOrders: 20,
      completedOrders: 18,
      cancelledOrders: 2,
      averageOrderValue: 50,
      totalRevenue: 900,
      conversionRate: 90,
      averagePreparationTime: 12,
      popularTimeSlots: [],
    };

    mocks.cache.get
      .mockResolvedValueOnce(dashboardData)
      .mockResolvedValueOnce([{ date: "2026-06-07", revenue: 100 }])
      .mockResolvedValueOnce(cachedProduct)
      .mockResolvedValueOnce(cachedCustomer)
      .mockResolvedValueOnce(cachedPerformance);

    const service = createService();

    await expect(service.getDashboardData("7", "today")).resolves.toEqual(
      dashboardData,
    );
    await expect(
      service.getRevenueAnalytics({ restaurantId: "7" }),
    ).resolves.toHaveLength(1);
    await expect(
      service.getProductAnalytics({ restaurantId: "7" }),
    ).resolves.toBe(cachedProduct);
    await expect(
      service.getCustomerAnalytics({ restaurantId: "7" }),
    ).resolves.toBe(cachedCustomer);
    await expect(
      service.getPerformanceAnalytics({ restaurantId: "7" }),
    ).resolves.toBe(cachedPerformance);

    expect(mocks.databaseService.getDashboardData).not.toHaveBeenCalled();
    expect(mocks.databaseService.getRevenueAnalytics).not.toHaveBeenCalled();
    expect(mocks.databaseService.getMenuAnalytics).not.toHaveBeenCalled();
    expect(mocks.databaseService.getCustomerAnalytics).not.toHaveBeenCalled();
    expect(mocks.databaseService.getOrderAnalytics).not.toHaveBeenCalled();
  });

  it("loads analytics from database and stores cache entries", async () => {
    const revenue = [
      {
        date: "2026-06-07",
        revenue: 200,
        orderCount: 4,
        averageOrderValue: 50,
      },
    ];
    const product = {
      popularItems: [
        {
          itemId: 1,
          itemName: "Nasi Lemak",
          categoryName: "Rice",
          quantity: 4,
          revenue: 200,
        },
      ],
      categoryPerformance: [
        {
          categoryId: 1,
          categoryName: "Rice",
          quantity: 4,
          revenue: 200,
          itemCount: 1,
        },
      ],
      lowPerformingItems: [],
    };
    const customer = {
      totalCustomers: 10,
      newCustomers: 3,
      returningCustomers: 7,
      averageOrdersPerCustomer: 2,
      customerLifetimeValue: 300,
      topCustomers: [],
    };
    const performance = {
      totalOrders: 5,
      completedOrders: 4,
      cancelledOrders: 1,
      averageOrderValue: 50,
      totalRevenue: 200,
      conversionRate: 80,
      averagePreparationTime: 10,
      popularTimeSlots: [{ hour: 12, orderCount: 3 }],
    };
    mocks.cache.get.mockResolvedValue(null);
    mocks.databaseService.getDashboardData.mockResolvedValue(dashboardData);
    mocks.databaseService.getRevenueAnalytics.mockResolvedValue(revenue);
    mocks.databaseService.getMenuAnalytics.mockResolvedValue(product);
    mocks.databaseService.getCustomerAnalytics.mockResolvedValue(customer);
    mocks.databaseService.getOrderAnalytics.mockResolvedValue(performance);

    const service = createService();
    const filters = {
      restaurantId: "7",
      dateFrom: "2026-06-01",
      dateTo: "2026-06-07",
      groupBy: "day" as const,
    };

    await expect(service.getDashboardData("7", "week")).resolves.toEqual(
      dashboardData,
    );
    await expect(service.getRevenueAnalytics(filters)).resolves.toEqual(
      revenue,
    );
    await expect(service.getProductAnalytics(filters)).resolves.toEqual(
      product,
    );
    await expect(service.getCustomerAnalytics(filters)).resolves.toEqual(
      customer,
    );
    await expect(service.getPerformanceAnalytics(filters)).resolves.toEqual(
      performance,
    );

    expect(mocks.databaseService.getDashboardData).toHaveBeenCalledWith("7");
    expect(mocks.databaseService.getRevenueAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "7", dateFrom: "2026-06-01" }),
    );
    expect(mocks.databaseService.getMenuAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "7", groupBy: "day" }),
    );
    expect(mocks.cache.set).toHaveBeenCalledWith(
      'analytics:reports:7:dashboard:v3:{"period":"week"}',
      dashboardData,
      expect.any(Number),
    );
  });

  it("computes realtime metrics from the single realtime snapshot", async () => {
    mocks.databaseService.getRealtimeDashboard.mockResolvedValue({
      activeOrders: 6,
      kitchenQueue: 3,
      occupiedTables: 4,
      dashboard: { summary: dashboardSummary, tableStatus: { total: 10 } },
    });

    await expect(createService().getRealtimeData("7")).resolves.toEqual({
      timestamp: "2026-06-07T12:00:00.000Z",
      summary: dashboardSummary,
      activeOrders: 6,
      pendingOrders: 3,
      tableUtilization: 40,
    });

    // The summary and tableStatus come off the snapshot getRealtimeDashboard
    // already fetched. Calling getDashboardData as well re-ran its nine queries
    // against a cross-region D1 primary for data we were handed (#316), so the
    // point of the fix is that this stays at zero.
    expect(mocks.databaseService.getRealtimeDashboard).toHaveBeenCalledOnce();
    expect(mocks.databaseService.getDashboardData).not.toHaveBeenCalled();
  });

  it("returns the empty snapshot without a realtime query when no restaurant is scoped", async () => {
    mocks.databaseService.getDashboardData.mockResolvedValue({
      summary: dashboardSummary,
      tableStatus: { total: 0 },
    });

    await expect(createService().getRealtimeData()).resolves.toEqual({
      timestamp: "2026-06-07T12:00:00.000Z",
      summary: dashboardSummary,
      activeOrders: 0,
      pendingOrders: 0,
      tableUtilization: 0,
    });

    expect(mocks.databaseService.getDashboardData).toHaveBeenCalledWith("");
    expect(mocks.databaseService.getRealtimeDashboard).not.toHaveBeenCalled();
  });

  it("generates json and csv exports with encoded payload metadata", async () => {
    const service = createService();
    vi.spyOn(service, "getDashboardData").mockResolvedValue(dashboardData);
    vi.spyOn(service, "getRevenueAnalytics").mockResolvedValue([
      {
        // RevenueData has no free-text column, so the quoting case rides on
        // `date`, the one string field the CSV writer emits.
        date: 'quoted, "value"',
        revenue: [{ currency: "TWD", amountCents: 10000 }],
        orderCount: 2,
        averageOrderValue: [{ currency: "TWD", amountCents: 5000 }],
      },
    ]);

    const jsonExport = await service.generateExport({
      type: "dashboard",
      format: "json",
      restaurantId: "7",
      dateFrom: "2026-06-01",
      dateTo: "2026-06-07",
    });
    const csvExport = await service.generateExport({
      type: "revenue",
      format: "csv",
      restaurantId: "7",
    });

    const jsonPayload = decodeURIComponent(
      jsonExport.data.download_url.split(",", 2)[1],
    );
    const csvPayload = decodeURIComponent(
      csvExport.data.download_url.split(",", 2)[1],
    );

    expect(jsonExport.data).toMatchObject({
      filename: "dashboard_1780833600000.json",
      content_type: "application/json",
      expires_at: "2026-06-08T12:00:00.000Z",
    });
    expect(JSON.parse(jsonPayload)).toMatchObject({
      metadata: {
        type: "dashboard",
        restaurantId: "7",
        generatedAt: "2026-06-07T12:00:00.000Z",
      },
      data: {
        ...dashboardData,
        recentOrders: dashboardData.recentOrders.map((order) => ({
          ...order,
          createdAt: order.createdAt.toISOString(),
        })),
      },
    });
    expect(csvExport.data.content_type).toBe("text/csv");
    // Money per currency is one major-unit column per currency: a number a
    // spreadsheet can use, never a JSON blob and never a cross-currency sum.
    expect(csvPayload.split("\n")).toEqual([
      "date,revenue.TWD,orderCount,averageOrderValue.TWD",
      '"quoted, ""value""",100,2,50',
    ]);
  });

  it("normalizes financial reports and clears analytics report prefixes", async () => {
    mocks.cache.get.mockResolvedValue(null);
    mocks.databaseService.getFinancialReport.mockResolvedValue({
      summary: {
        totalRevenue: [
          { currency: "TWD", amountCents: 50000 },
          { currency: "MYR", amountCents: 12500 },
        ],
        totalOrders: 10,
        averageOrderValue: [
          { currency: "TWD", amountCents: 5000 },
          { currency: "MYR", amountCents: 2500 },
        ],
        taxAmount: [
          { currency: "TWD", amountCents: 2500 },
          { currency: "MYR", amountCents: 625 },
        ],
        netRevenue: [
          { currency: "TWD", amountCents: 47500 },
          { currency: "MYR", amountCents: 11875 },
        ],
        previousPeriodRevenue: [
          { currency: "TWD", amountCents: 25000 },
          { currency: "MYR", amountCents: 12500 },
        ],
        growthRate: [
          { currency: "TWD", percentage: 100 },
          { currency: "MYR", percentage: 0 },
        ],
      },
      // The database layer returns one `byDay` bucket list at the grain the
      // filters asked for, labelled `date` and counting `orderCount`. This
      // endpoint republishes it under the period-named key.
      revenueBreakdown: {
        byDay: [
          {
            date: "2026-06-07",
            revenue: [{ currency: "TWD", amountCents: 50000 }],
            orderCount: 10,
            averageOrderValue: [{ currency: "TWD", amountCents: 5000 }],
          },
        ],
        byCategory: [],
        topItems: [],
      },
    });

    const service = createService();
    await expect(
      service.getFinancialReport({
        restaurantId: "7",
        period: "daily",
        dateFrom: "2026-06-01T00:00:00.000Z",
        dateTo: "2026-06-08T00:00:00.000Z",
      }),
    ).resolves.toEqual({
      totalRevenue: [
        { currency: "TWD", amountCents: 50000 },
        { currency: "MYR", amountCents: 12500 },
      ],
      totalOrders: 10,
      averageOrderValue: [
        { currency: "TWD", amountCents: 5000 },
        { currency: "MYR", amountCents: 2500 },
      ],
      taxAmount: [
        { currency: "TWD", amountCents: 2500 },
        { currency: "MYR", amountCents: 625 },
      ],
      netRevenue: [
        { currency: "TWD", amountCents: 47500 },
        { currency: "MYR", amountCents: 11875 },
      ],
      periodComparison: {
        previousPeriodRevenue: [
          { currency: "TWD", amountCents: 25000 },
          { currency: "MYR", amountCents: 12500 },
        ],
        growthRate: [
          { currency: "TWD", percentage: 100 },
          { currency: "MYR", percentage: 0 },
        ],
      },
      breakdown: {
        daily: [
          {
            date: "2026-06-07",
            revenue: [{ currency: "TWD", amountCents: 50000 }],
            orders: 10,
          },
        ],
      },
    });

    await service.clearCache("7");
    await service.clearCache();

    expect(mocks.databaseService.getFinancialReport).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurantId: "7",
        period: "daily",
        dateFrom: "2026-06-01T00:00:00.000Z",
        dateTo: "2026-06-08T00:00:00.000Z",
      }),
    );
    expect(mocks.cache.clear).toHaveBeenNthCalledWith(
      1,
      "analytics:reports:7:",
    );
    expect(mocks.cache.clear).toHaveBeenNthCalledWith(2, "analytics:reports:");
  });

  it("clears only the requested restaurant's reports and preserves sync records", async () => {
    const actual = await vi.importActual<typeof import("../../../core/cache")>(
      "../../../core/cache",
    );
    const store = new Map<string, string>([["analytics:sync:7:latest", "{}"]]);
    const kv = {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      put: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      delete: vi.fn(async (key: string) => {
        store.delete(key);
      }),
      list: vi.fn(async ({ prefix }: { prefix?: string }) => ({
        keys: [...store.keys()]
          .filter((name) => name.startsWith(prefix ?? ""))
          .map((name) => ({ name })),
        list_complete: true,
      })),
    };
    vi.mocked(KVCacheService).mockImplementationOnce(function (
      namespace: KVNamespace,
    ) {
      return new actual.KVCacheService(namespace);
    } as never);

    const service = new AnalyticsService(
      {} as D1Database,
      { DB: {} as D1Database, CACHE_KV: kv as never } as unknown as Env,
      kv as never,
    );
    mocks.databaseService.getDashboardData.mockResolvedValue(dashboardData);
    mocks.databaseService.getRevenueAnalytics.mockResolvedValue([]);
    mocks.databaseService.getMenuAnalytics.mockResolvedValue({
      popularItems: [],
      categoryPerformance: [],
    });
    mocks.databaseService.getCustomerAnalytics.mockResolvedValue({});
    mocks.databaseService.getOrderAnalytics.mockResolvedValue({});
    mocks.databaseService.getFinancialReport.mockResolvedValue({});

    await service.getDashboardData("70");
    await service.getDashboardData("7:other");
    await service.getDashboardData();
    const otherKeys = [...store.keys()];
    const filters = { dateFrom: "2026-06-01", restaurantId: "7" };
    await service.getDashboardData("7");
    await service.getRevenueAnalytics(filters);
    await service.getProductAnalytics(filters);
    await service.getCustomerAnalytics(filters);
    await service.getPerformanceAnalytics(filters);
    await service.getFinancialReport(filters);
    expect(store.size).toBe(otherKeys.length + 6);

    await service.clearCache("7");
    expect([...store.keys()]).toEqual(otherKeys);
    await service.clearCache();
    expect([...store.keys()]).toEqual(["analytics:sync:7:latest"]);
  });

  it("reads through a replica-eligible D1 session", () => {
    createService();

    // Every route that builds this service is a read-only dashboard or report,
    // and the wrapped service issues no writes, so its queries do not have to
    // cross to the APAC primary (#321). Asserting the constraint here is the
    // only cheap check available: the effect is invisible locally — miniflare
    // reports no served_by_primary — and invisible in production too until
    // read replication is switched on.
    expect(DatabaseAnalyticsService).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { readSessionConstraint: "first-unconstrained" },
    );
  });
});
