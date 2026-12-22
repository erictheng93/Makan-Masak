import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("drizzle-orm/d1", () => ({
  drizzle: vi.fn(() => ({})),
}));

import { ForecastService } from "./ForecastService";
import { MAX_FORECAST_RANGE_DAYS } from "../schemas/validation";
import {
  BusinessTimezoneResolver,
  forecastCache,
  menuItems,
  orderItems,
  orders,
  restaurants,
} from "@makanmasak/database";
import {
  createSelectFixtureDb,
  type SelectFixtures,
} from "@makanmasak/database/testing";
import type { ForecastMetadata } from "@makanmasak/shared-types";

/**
 * The service builds this metadata block for every forecast it generates
 * (`ForecastService.generateForecast`). Mocked `ForecastResult`s have to carry
 * the same complete shape, so fixtures share one builder and vary only
 * `generatedAt`.
 */
function forecastMetadata(generatedAt: string): ForecastMetadata {
  return {
    dataSourceDays: 28,
    model: "weighted_moving_average",
    weights: { 1: 0.4, 2: 0.3, 3: 0.2, 4: 0.1 },
    generatedAt,
  };
}

function createKV(initial: Record<string, unknown> = {}) {
  const values = new Map<string, string>(
    Object.entries(initial).map(([key, value]) => [
      key,
      typeof value === "string" ? value : JSON.stringify(value),
    ]),
  );

  return {
    values,
    kv: {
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
    } as unknown as KVNamespace,
  };
}

/**
 * Select fixtures are keyed by table, not by call order: `from(table)`
 * decides which queue a query draws from, so adding a query against one
 * table can no longer shift another table's results out from under it.
 * `ForecastService` doesn't share a hoisted `db` mock (its `drizzle-orm/d1`
 * mock just returns `{}`) — each test that needs a select assigns
 * `service["db"] = createSelectDb({...})` directly after constructing
 * the service, matching the file's existing convention.
 *
 * Two things still need care when the code under test grows a new query:
 *
 * - Within a single table the queue is positional. The Nth read of a table
 *   takes that table's Nth fixture, so a new query means inserting a fixture
 *   at the matching index rather than appending one at the end.
 * - A table has to be listed in `fixtureTables` before it can be declared. An
 *   unregistered table matches no queue, so every read of it throws.
 *
 * Missing and exhausted fixtures both throw and name the table. Nothing
 * falls back to `[]`; a silent empty result is what made the previous
 * positional queues so hard to trace back to their cause.
 *
 * `forecastCache`, `menuItems`, and `orderItems` are all read directly
 * somewhere in this service (`getStaleCache`, `getForecast`, `getAccuracy`,
 * `getAlerts`, `getHistoricalSales`), so all three are registered below.
 * `getAccuracy`'s and `getHistoricalSales`'s actuals queries innerJoin
 * `orders` and `menuItems` but select `from(orderItems)`, so those calls
 * still route to `orderItems` — joins never change the routing table.
 * `orders` is never itself the `from(table)` target anywhere in this
 * service, so it stays out of `fixtureTables`; it is imported only so the
 * regression test below has a real, unregistered table to demonstrate the
 * "<unknown table>" case.
 *
 * One extension beyond the base recipe: a queued entry may be an `Error`
 * instance instead of a rows array, in which case the read rejects with that
 * exact error instead of returning rows. This is only for genuinely
 * simulating a backend failure (e.g. the "ingredient db unavailable" case
 * below) — it never fires unless a test deliberately queues an `Error`, so
 * the missing/exhausted-fixture throws for every other read are unaffected.
 *
 * `getAlerts` wraps only its ingredient-forecast select
 * (`forecastCache`, queried for `forecastType: "ingredient_level"`) in a
 * local try/catch that logs to `console.error` and continues without
 * ingredient alerts. A harness throw (missing/exhausted fixture, or an
 * injected `Error` fixture) from that one query is swallowed there and never
 * surfaces as a rejected promise — assert via `console.error` and the
 * returned alert list instead of `rejects.toThrow()`. Every other select in
 * this file (`getStaleCache`, `getForecast`, `getAccuracy`, the menu-item
 * inventory read in `getAlerts`, `getHistoricalSales`) has no surrounding
 * try/catch of its own, so a harness throw there surfaces directly as a
 * rejected promise.
 */
const fixtureTables = {
  forecastCache,
  menuItems,
  orderItems,
  restaurants,
};
type SelectFixtureName = keyof typeof fixtureTables;

/**
 * Every restaurant-scoped query resolves the shop's business-day boundary
 * first (#329). It is read once per service instance and is not what most of
 * these tests are about, so the default answers Taipei; the business-day tests
 * below declare their own.
 */
function createSelectDb(fixtures: SelectFixtures<SelectFixtureName> = {}) {
  return createSelectFixtureDb(fixtureTables, {
    restaurants: [[{ timezone: "Asia/Taipei" }]],
    ...fixtures,
  });
}

/**
 * `service["db"]` is the drizzle instance; the fixture stands in for it and
 * implements only the reads this suite drives.
 */
/**
 * vi.spyOn cannot name a private method, but an indexed-access type can — so
 * the target is viewed through an object carrying each method's real signature.
 */
type ForecastServicePrivates = {
  getHistoricalSales: ForecastService["getHistoricalSales"];
  saveForecastToDb: ForecastService["saveForecastToDb"];
  getStaleCache: ForecastService["getStaleCache"];
};

function spyOnPrivate<K extends keyof ForecastServicePrivates>(
  service: ForecastService,
  key: K,
) {
  return vi.spyOn(service as unknown as ForecastServicePrivates, key);
}

function useSelectDb(
  service: ForecastService,
  db: ReturnType<typeof createSelectDb>,
): void {
  (service as unknown as { db: unknown }).db = db;
  // The timezone resolver is built in the constructor against the drizzle
  // instance this fixture is replacing, so it has to be re-pointed at the
  // fixture too or it keeps reading the mocked-away db (#329).
  (service as unknown as { businessTimezone: unknown }).businessTimezone =
    new BusinessTimezoneResolver(db as never);
}

/**
 * The +08 business-day bucketing in `getHistoricalSales` and `getAccuracy` is
 * not covered here: every query in this file is answered by a fixture, so no
 * SQL runs and the `DATE(... , '+8 hours')` arithmetic is never evaluated. It
 * is pinned against a real D1 instead, in
 * `src/__tests__/integration/forecast-business-day.real.integration.test.ts`
 * (#291). Assert bucketing there, not with a source-text match here.
 */
describe("ForecastService", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-07T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // 16:30 UTC is 00:30 the next day in Taipei but still 23:30 the same day in
  // Ho Chi Minh, so the two shops' "tomorrow" are a day apart. Formatting the
  // instant in UTC gives 6/7 for both, and the old hardcoded +8 gave 6/8 for
  // both -- each of which is wrong for one of them (#329).
  const ALERT_INSTANT = new Date("2026-06-06T16:30:00.000Z");

  it.each([
    ["Asia/Taipei", "2026-06-08"],
    ["Asia/Ho_Chi_Minh", "2026-06-07"],
  ])(
    "asks for tomorrow's forecast in %s, which is %s",
    async (timezone, expectedDate) => {
      vi.setSystemTime(ALERT_INSTANT);
      const service = new ForecastService({} as D1Database, createKV().kv);
      useSelectDb(service, createSelectDb({ restaurants: [[{ timezone }]] }));
      const getForecast = vi
        .spyOn(service, "getForecast")
        .mockResolvedValue([]);

      await service.getAlerts("restaurant-1");

      expect(getForecast).toHaveBeenCalledWith(
        "restaurant-1",
        expectedDate,
        expectedDate,
      );
    },
  );

  it("routes select fixtures by table and reports missing fixtures", async () => {
    const db = createSelectDb({
      forecastCache: [[{ id: "forecast-row" }]],
      menuItems: [[{ id: "menu-row" }]],
    });

    // Read in reverse declaration order: routing follows the table passed to
    // from(), not the execution order.
    await expect(db.select().from(menuItems)).resolves.toEqual([
      { id: "menu-row" },
    ]);
    await expect(db.select().from(forecastCache)).resolves.toEqual([
      { id: "forecast-row" },
    ]);
    await expect(db.select().from(forecastCache)).rejects.toThrow(
      "No select fixtures remaining for forecastCache",
    );
    // orders is innerJoin'd elsewhere but never the from(table) target in
    // ForecastService, so it stays out of fixtureTables and reports
    // <unknown table>.
    await expect(db.select().from(orders)).rejects.toThrow(
      "Missing select fixture for <unknown table>",
    );
  });

  it("returns cached forecasts without querying the database", async () => {
    const cached = [
      {
        date: "2026-06-08",
        type: "item_level",
        items: [{ menuItemId: 1, menuItemName: "Tea", predicted: 12 }],
        generatedBy: "statistical",
        metadata: { generatedAt: "2026-06-07T00:00:00.000Z" },
      },
    ];
    const { kv } = createKV({
      "forecast:restaurant-1:2026-06-08:item_level": cached,
    });
    const service = new ForecastService({} as D1Database, kv);

    await expect(
      service.getForecast(
        "restaurant-1",
        "2026-06-08",
        "2026-06-08",
        "item_level",
      ),
    ).resolves.toEqual(cached);
    expect(kv.get).toHaveBeenCalledWith(
      "forecast:restaurant-1:2026-06-08:item_level",
    );
  });

  it("generates weighted forecasts and persists them to KV and DB", async () => {
    const { kv, values } = createKV();
    const service = new ForecastService({} as D1Database, kv);
    spyOnPrivate(service, "getHistoricalSales").mockResolvedValue({
      1: { name: "Tea", weeklySales: [20, 10, 10, 10] },
      2: { name: "Rice", weeklySales: [] },
    });
    const saveSpy = vi
      .spyOn(service as unknown as ForecastServicePrivates, "saveForecastToDb")
      .mockResolvedValue(undefined);

    const forecasts = await service.generateForecast("restaurant-1", {
      startDate: "2026-06-08",
      endDate: "2026-06-09",
      type: "item_level",
      useAI: true,
    });

    expect(forecasts).toHaveLength(2);
    expect(forecasts[0]).toMatchObject({
      date: "2026-06-08",
      type: "item_level",
      generatedBy: "ai_enhanced",
      items: [
        {
          menuItemId: 1,
          menuItemName: "Tea",
          // WMA 14 ((20*.4 + 10*.3 + 10*.2 + 10*.1)), plus half the +50% trend.
          predicted: 17.5,
          confidence: 0.65,
          trend: "up",
          trendPercent: 50,
          historicalAvg: 12.5,
        },
      ],
    });
    expect(saveSpy).toHaveBeenCalledTimes(2);
    expect(saveSpy).toHaveBeenCalledWith(
      "restaurant-1",
      expect.objectContaining({ date: "2026-06-09", type: "item_level" }),
    );
    expect(
      JSON.parse(
        values.get("forecast:restaurant-1:2026-06-08:item_level") ?? "[]",
      ),
    ).toHaveLength(1);
    expect(kv.put).toHaveBeenCalledWith(
      "forecast:restaurant-1:2026-06-08:item_level",
      expect.any(String),
      { expirationTtl: 21_600 },
    );
  });

  it("returns stale DB cache when generation fails", async () => {
    const { kv } = createKV();
    const service = new ForecastService({} as D1Database, kv);
    spyOnPrivate(service, "getHistoricalSales").mockRejectedValue(
      new Error("db unavailable"),
    );
    spyOnPrivate(service, "getStaleCache").mockResolvedValue({
      date: "2026-06-08",
      type: "item_level",
      items: [],
      generatedBy: "statistical",
      metadata: {
        generatedAt: "old",
        dataSourceDays: 28,
        model: "statistical",
        weights: {},
      },
    });

    await expect(
      service.generateForecast("restaurant-1", {
        startDate: "2026-06-08",
        endDate: "2026-06-08",
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        date: "2026-06-08",
        stale: true,
      }),
    ]);
  });

  it("computes date ranges and weighted prediction details", () => {
    const service = new ForecastService({} as D1Database, createKV().kv);

    expect(service["getDateRange"]("2026-06-08", "2026-06-10")).toEqual([
      "2026-06-08",
      "2026-06-09",
      "2026-06-10",
    ]);

    expect(
      service["calculatePrediction"](7, {
        name: "Nasi Lemak",
        weeklySales: [10, 10, 10, 10],
      }),
    ).toEqual({
      menuItemId: 7,
      menuItemName: "Nasi Lemak",
      predicted: 10,
      confidence: 1,
      trend: "stable",
      trendPercent: 0,
      historicalAvg: 10,
    });

    expect(
      service["calculatePrediction"](7, {
        name: "Nasi Lemak",
        weeklySales: [],
      }),
    ).toBeNull();
  });

  it("caps confidence by the number of weeks observed", () => {
    const service = new ForecastService({} as D1Database, createKV().kv);
    const confidence = (weeklySales: number[]) =>
      service["calculatePrediction"](7, { name: "Tea", weeklySales })
        ?.confidence;

    expect(confidence([8])).toBe(0.25);
    expect(confidence([8, 8, 8])).toBe(0.75);
  });

  it("clamps the produced date range to MAX_FORECAST_RANGE_DAYS", () => {
    const service = new ForecastService({} as D1Database, createKV().kv);

    // 服務層自己也夾一次上限，不能只靠 zod refinement：這裡的區間是一年。
    const dates = service["getDateRange"]("2026-01-01", "2026-12-31");

    expect(dates).toHaveLength(MAX_FORECAST_RANGE_DAYS);
    expect(dates[0]).toBe("2026-01-01");
    expect(dates.at(-1)).toBe("2026-01-31");
  });

  it("hydrates fresh DB cache misses back into KV", async () => {
    const { kv } = createKV();
    const service = new ForecastService({} as D1Database, kv);
    useSelectDb(
      service,
      createSelectDb({
        forecastCache: [
          [
            {
              date: "2026-06-08",
              data: {
                1: {
                  predicted: 14,
                  confidence: 0.9,
                  trend: "up",
                  menuItemName: "Tea",
                  trendPercent: 25,
                  historicalAvg: 10,
                },
              },
              metadata: { generatedAt: "2026-06-07T00:00:00.000Z" },
              generatedBy: "statistical",
              expiresAt: new Date("2026-06-07T06:00:00.000Z"),
            },
          ],
        ],
      }),
    );

    const result = await service.getForecast(
      "restaurant-1",
      "2026-06-08",
      "2026-06-08",
    );

    expect(result).toEqual([
      {
        date: "2026-06-08",
        type: "item_level",
        items: [
          {
            menuItemId: 1,
            menuItemName: "Tea",
            predicted: 14,
            confidence: 0.9,
            trend: "up",
            trendPercent: 25,
            historicalAvg: 10,
          },
        ],
        generatedBy: "statistical",
        metadata: { generatedAt: "2026-06-07T00:00:00.000Z" },
      },
    ]);
    expect(kv.put).toHaveBeenCalledWith(
      "forecast:restaurant-1:2026-06-08:item_level",
      expect.any(String),
      { expirationTtl: 21_600 },
    );
  });

  it("falls back from expired DB cache by generating a fresh forecast", async () => {
    const { kv } = createKV();
    const service = new ForecastService({} as D1Database, kv);
    useSelectDb(
      service,
      createSelectDb({
        forecastCache: [
          [
            {
              date: "2026-06-08",
              data: {},
              metadata: { generatedAt: "old" },
              generatedBy: "statistical",
              expiresAt: new Date("2026-06-06T00:00:00.000Z"),
            },
          ],
        ],
      }),
    );
    const generateSpy = vi
      .spyOn(service, "generateForecast")
      .mockResolvedValue([
        {
          date: "2026-06-08",
          type: "item_level",
          items: [],
          generatedBy: "statistical",
          metadata: forecastMetadata("fresh"),
        },
      ]);

    await expect(
      service.getForecast("restaurant-1", "2026-06-08", "2026-06-08"),
    ).resolves.toEqual([
      expect.objectContaining({
        date: "2026-06-08",
        metadata: forecastMetadata("fresh"),
      }),
    ]);
    expect(generateSpy).toHaveBeenCalledWith("restaurant-1", {
      startDate: "2026-06-08",
      endDate: "2026-06-08",
      type: "item_level",
    });
  });

  it("computes accuracy across forecast, name, and actual sales queries", async () => {
    const service = new ForecastService({} as D1Database, createKV().kv);
    const predictions = Object.fromEntries(
      Array.from({ length: 95 }, (_, index) => [
        String(index + 1),
        { predicted: index === 0 ? 20 : 10 },
      ]),
    );
    useSelectDb(
      service,
      createSelectDb({
        forecastCache: [[{ forecastDate: "2026-06-08", data: predictions }]],
        menuItems: [
          Array.from({ length: 90 }, (_, index) => ({
            id: index + 1,
            name: `Item ${index + 1}`,
          })),
          [
            { id: 91, name: "Item 91" },
            { id: 92, name: "Item 92" },
          ],
        ],
        orderItems: [
          [
            {
              menuItemId: 1,
              itemName: "Tea",
              actualQuantity: 15,
              orderDate: "2026-06-08",
            },
          ],
        ],
      }),
    );

    const accuracy = await service.getAccuracy(
      "restaurant-1",
      "2026-06-08",
      "2026-06-08",
    );

    expect(accuracy).toHaveLength(95);
    expect(accuracy[0]).toEqual({
      menuItemId: 1,
      menuItemName: "Item 1",
      predicted: 20,
      actual: 15,
      deviation: 25,
    });
    expect(accuracy[94]).toEqual({
      menuItemId: 95,
      menuItemName: "Item #95",
      predicted: 10,
      actual: 0,
      deviation: 100,
    });
    // forecast cache + two chunked menu-item name reads + actual sales, plus
    // the one-off business-timezone lookup the accuracy buckets are cut at.
    expect(service["db"].select).toHaveBeenCalledTimes(5);
  });

  it("returns no accuracy rows when no forecasts exist", async () => {
    const service = new ForecastService({} as D1Database, createKV().kv);
    useSelectDb(
      service,
      createSelectDb({
        forecastCache: [[]],
      }),
    );

    await expect(
      service.getAccuracy("restaurant-1", "2026-06-08", "2026-06-08"),
    ).resolves.toEqual([]);
  });

  it("builds demand, stock, spike, and ingredient alerts in severity order", async () => {
    const service = new ForecastService({} as D1Database, createKV().kv);
    vi.spyOn(service, "getForecast").mockResolvedValue([
      {
        date: "2026-06-08",
        type: "item_level",
        generatedBy: "statistical",
        metadata: forecastMetadata("2026-06-07T00:00:00.000Z"),
        items: [
          {
            menuItemId: 1,
            menuItemName: "Tea",
            predicted: 60,
            confidence: 0.8,
            trend: "up",
            trendPercent: 200,
            historicalAvg: 20,
          },
        ],
      },
    ]);
    useSelectDb(
      service,
      createSelectDb({
        menuItems: [[{ id: 1, name: "Tea", inventoryCount: 20 }]],
        forecastCache: [
          [
            {
              data: [
                {
                  ingredientId: 7,
                  ingredientName: "Milk",
                  unit: "L",
                  predictedQuantity: 5,
                  currentStock: 2,
                },
                {
                  ingredientId: 8,
                  ingredientName: "Sugar",
                  unit: "kg",
                  predictedQuantity: 10,
                  currentStock: 40,
                },
                {
                  ingredientId: 9,
                  ingredientName: "Ignored",
                  unit: "kg",
                  predictedQuantity: 10,
                },
              ],
            },
          ],
        ],
      }),
    );

    const alerts = await service.getAlerts("restaurant-1");

    expect(alerts.map((alert) => alert.type)).toEqual([
      "low_stock",
      "procurement_needed",
      "high_demand",
      "unusual_spike",
      "excess_stock",
    ]);
    expect(alerts[0]).toMatchObject({
      severity: "critical",
      menuItemId: 1,
    });
    expect(alerts[1]).toMatchObject({
      ingredientId: 7,
      severity: "critical",
      data: { predicted: 5, currentStock: 2, gap: 3, unit: "L" },
    });
  });

  it("continues alert generation when ingredient forecast lookup fails", async () => {
    const service = new ForecastService({} as D1Database, createKV().kv);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(service, "getForecast").mockResolvedValue([
      {
        date: "2026-06-08",
        type: "item_level",
        generatedBy: "statistical",
        metadata: forecastMetadata("2026-06-07T00:00:00.000Z"),
        items: [
          {
            menuItemId: 1,
            menuItemName: "Tea",
            predicted: 31,
            confidence: 0.7,
            trend: "stable",
            trendPercent: 0,
            historicalAvg: 31,
          },
        ],
      },
    ]);
    // forecastCache's ingredient-forecast select throws here, standing in
    // for a genuine backend failure. getAlerts's local try/catch swallows
    // it (see doc comment above), so this never surfaces as a rejection —
    // only as the console.error call and a shorter alert list, asserted
    // below.
    useSelectDb(
      service,
      createSelectDb({
        menuItems: [[{ id: 1, name: "Tea", inventoryCount: null }]],
        forecastCache: [new Error("ingredient db unavailable")],
      }),
    );

    await expect(service.getAlerts("restaurant-1")).resolves.toEqual([
      expect.objectContaining({ type: "high_demand" }),
    ]);
    expect(console.error).toHaveBeenCalledWith(
      "Ingredient alert generation error:",
      expect.any(Error),
    );
    vi.mocked(console.error).mockRestore();
  });

  it("groups historical sales by menu item in descending query order", async () => {
    const service = new ForecastService({} as D1Database, createKV().kv);
    useSelectDb(
      service,
      createSelectDb({
        orderItems: [
          [
            {
              menuItemId: 1,
              itemName: "Tea",
              quantitySum: 12,
              orderDate: "2026-06-01",
            },
            {
              menuItemId: 1,
              itemName: "Tea",
              quantitySum: 8,
              orderDate: "2026-05-25",
            },
            {
              menuItemId: 2,
              itemName: "Rice",
              quantitySum: 4,
              orderDate: "2026-06-01",
            },
          ],
        ],
      }),
    );

    await expect(
      service["getHistoricalSales"]("restaurant-1", "2026-06-08", 1),
    ).resolves.toEqual({
      1: { name: "Tea", weeklySales: [12, 8] },
      2: { name: "Rice", weeklySales: [4] },
    });
  });

  it("fills unsold weeks after the first sale with zero and skips unfinished ones", async () => {
    const service = new ForecastService({} as D1Database, createKV().kv);
    const row = { menuItemId: 1, itemName: "Tea", quantitySum: 8 };
    const history = () =>
      createSelectDb({ orderItems: [[{ ...row, orderDate: "2026-05-18" }]] });

    useSelectDb(service, history());
    await expect(
      service["getHistoricalSales"]("restaurant-1", "2026-06-08", 1),
    ).resolves.toEqual({ 1: { name: "Tea", weeklySales: [0, 0, 8] } });

    // Today is 2026-06-07, so the 06-08 and 06-15 slots have no data yet.
    useSelectDb(service, history());
    await expect(
      service["getHistoricalSales"]("restaurant-1", "2026-06-15", 1),
    ).resolves.toEqual({ 1: { name: "Tea", weeklySales: [0, 0, 8] } });
  });
});
