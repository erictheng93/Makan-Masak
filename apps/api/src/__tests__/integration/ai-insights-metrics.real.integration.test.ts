import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createTestDatabase,
  type TestDatabase,
} from "@makanmasak/database/testing";
import {
  categories,
  createDatabase,
  menuItems,
  orderItems,
  orders,
  restaurants,
} from "@makanmasak/database";
import { AIInsightsService } from "../../../../../packages/ai-analytics/src/services/AIInsightsService";

/**
 * Real-D1 cover for the figures the AI report is built from: the shop's own
 * business day, net collected revenue, a previous window that does not overlap
 * the current one, and the product rankings.
 */

const RESTAURANT_ID = "ai-insights-restaurant";

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
  const now = new Date("2026-01-01T00:00:00.000Z");

  await testDb.drizzle.insert(restaurants).values({
    id: RESTAURANT_ID,
    name: "AI Insights Restaurant",
    type: "restaurant",
    category: "casual",
    address: "1 Insight Road",
    district: "Central",
    phone: "0200000002",
  });
  const [category] = await testDb.drizzle
    .insert(categories)
    .values({
      restaurantId: RESTAURANT_ID,
      name: "Mains",
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  const dishes = await testDb.drizzle
    .insert(menuItems)
    .values(
      ["Starter", "Side"].map((name) => ({
        restaurantId: RESTAURANT_ID,
        categoryId: category.id,
        name,
        priceCents: 10000,
        costPriceCents: 4000,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .returning();

  // Six orders on Taipei 2026-01-12 01:00 (still 01-11 in UTC), each opening
  // with the starter and adding three sides.
  const placed = [
    ...Array.from({ length: 6 }, () => ({
      at: "2026-01-11T17:00:00.000Z",
      extra: {},
    })),
    // Refunded in part, unpaid, and in the previous window.
    {
      at: "2026-01-12T04:00:00.000Z",
      extra: {
        paymentStatus: "partial_refunded",
        refundAmountCents: 30000,
      },
    },
    { at: "2026-01-12T05:00:00.000Z", extra: { paymentStatus: "pending" } },
    { at: "2026-01-11T04:00:00.000Z", extra: {} },
  ];
  for (const [index, { at, extra }] of placed.entries()) {
    const createdAt = new Date(at);
    const [order] = await testDb.drizzle
      .insert(orders)
      .values({
        restaurantId: RESTAURANT_ID,
        orderNumber: `AI-${index}`,
        status: "paid",
        paymentStatus: "completed",
        totalAmountCents: 40000,
        createdAt,
        updatedAt: createdAt,
        ...extra,
      })
      .returning();
    if (index >= 6) continue;
    // A cancelled line rung up first: it is not a sale, nor the first item.
    if (index === 0) {
      await testDb.drizzle.insert(orderItems).values({
        orderId: order.id,
        menuItemId: dishes[1]!.id,
        quantity: 5,
        unitPriceCents: 10000,
        totalPriceCents: 50000,
        status: "cancelled",
        createdAt,
        updatedAt: createdAt,
      });
    }
    for (const [position, dish] of dishes.entries()) {
      const quantity = position === 0 ? 1 : 3;
      await testDb.drizzle.insert(orderItems).values({
        orderId: order.id,
        menuItemId: dish.id,
        quantity,
        unitPriceCents: 10000,
        totalPriceCents: 10000 * quantity,
        createdAt,
        updatedAt: createdAt,
      });
    }
  }
});

afterAll(async () => {
  await testDb?.dispose();
});

describe("AI insights metrics (real D1)", () => {
  it("cuts days at the shop's midnight and counts net collected revenue", async () => {
    const service = new AIInsightsService(
      testDb.bindings.DB,
      createDatabase(testDb.bindings.DB),
    );
    const analyze = vi.spyOn(service["productAnalysis"], "analyzeProducts");

    const metrics = await service["gatherBusinessMetrics"](RESTAURANT_ID, {
      range: "custom",
      startDate: "2026-01-12",
      endDate: "2026-01-12",
    });

    expect(metrics.totalOrders).toBe(7);
    expect(metrics.totalRevenue).toBe(6 * 400 + 100);
    // Previous window is Taipei 01-11 only: one order of 400.
    expect(metrics.orderGrowth).toBe(600);
    expect(metrics.peakHours[0]).toMatchObject({ hour: 1, orderCount: 6 });
    expect(metrics.dailyMetrics).toEqual([
      expect.objectContaining({ date: "2026-01-12", orders: 7 }),
    ]);
    expect(analyze).toHaveBeenCalledOnce();

    expect(metrics.trafficDrivers).toEqual([
      expect.objectContaining({
        menuItemName: "Starter",
        firstItemInOrderCount: 6,
      }),
    ]);
    // Same number of orders, three times the units.
    expect(metrics.topProducts.map((p) => p.menuItemName)).toEqual([
      "Side",
      "Starter",
    ]);
    expect(metrics.topProducts[0]).toMatchObject({
      salesRank: 1,
      totalRevenue: 1800,
      totalProfit: 60 * 18,
      firstItemInOrderCount: 0,
      dailyData: [
        expect.objectContaining({
          date: "2026-01-12",
          orders: 6,
          revenue: 1800,
        }),
      ],
    });
    expect(metrics.topProducts[1]?.categories).not.toContain("bestseller");
  });

  it("caches each custom range under its own versioned key", async () => {
    const service = new AIInsightsService(
      testDb.bindings.DB,
      createDatabase(testDb.bindings.DB),
    );
    const range = (startDate: string) => ({
      range: "custom" as const,
      startDate,
      endDate: "2026-01-31",
    });
    const report = (startDate: string) =>
      ({
        restaurantId: RESTAURANT_ID,
        timeRange: range(startDate),
        executiveSummary: startDate,
      }) as Parameters<(typeof service)["cacheReport"]>[0];
    // What the previous deploy stored: the bare range name.
    await testDb.bindings.DB.prepare(
      `INSERT INTO ai_insights_cache
         (id, restaurant_id, insight_type, time_range, data,
          generated_at_ms, expires_at_ms)
       VALUES ('old', ?, 'full_report', 'custom', '{}', ?, ?)`,
    )
      .bind(RESTAURANT_ID, Date.now(), Date.now() + 60_000)
      .run();

    await expect(
      service["getCachedReport"](RESTAURANT_ID, range("2026-01-01")),
    ).resolves.toBeNull();

    await service["cacheReport"](report("2026-01-01"));
    await service["cacheReport"](report("2026-01-08"));

    for (const startDate of ["2026-01-01", "2026-01-08"]) {
      await expect(
        service["getCachedReport"](RESTAURANT_ID, range(startDate)),
      ).resolves.toMatchObject({ executiveSummary: startDate });
    }
  });
});
