// apps/api/src/features/forecast/services/ForecastService.ts
import { drizzle } from "drizzle-orm/d1";
import { eq, and, sql, inArray, isNull, gte, lt } from "drizzle-orm";
import {
  forecastCache,
  menuItems,
  orders,
  orderItems,
  BusinessTimezoneResolver,
  dateFromUnixMs,
  getBusinessDate,
  strftimeFromUnixMs,
} from "@makanmasak/database";
import type {
  ForecastResult,
  ForecastItemResult,
  ForecastAccuracyItem,
  ForecastAlert,
  ForecastMetadata,
  GenerateForecastOptions,
  IForecastService,
} from "../types";
import { MAX_FORECAST_RANGE_DAYS } from "../schemas/validation";

const WEIGHTS = { 1: 0.4, 2: 0.3, 3: 0.2, 4: 0.1 };
const KV_TTL_SECONDS = 6 * 60 * 60; // 6 hours
const HISTORICAL_WEEKS = 4;

interface CachedItemData {
  predicted: number;
  confidence: number;
  trend: string;
  menuItemName?: string;
  trendPercent?: number;
  historicalAvg?: number;
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/**
 * Sargable `created_at` range that contains every instant of the business dates
 * `from`..`to` in any supported offset; the exact date filter stays beside it.
 */
function createdAround(from: string, to: string) {
  return and(
    gte(orders.createdAt, new Date(addDays(from, -1))),
    lt(orders.createdAt, new Date(addDays(to, 2))),
  );
}

export class ForecastService implements IForecastService {
  private db;
  private businessTimezone;

  constructor(
    d1: D1Database,
    private kv: KVNamespace,
  ) {
    this.db = drizzle(d1);
    this.businessTimezone = new BusinessTimezoneResolver(this.db);
  }

  async generateForecast(
    restaurantId: string,
    options: GenerateForecastOptions,
  ): Promise<ForecastResult[]> {
    const { startDate, endDate, type = "item_level", useAI = false } = options;
    const dates = this.getDateRange(startDate, endDate);
    const results: ForecastResult[] = [];

    for (const date of dates) {
      try {
        // `date` is a +08 business date, and `new Date("YYYY-MM-DD")` parses
        // at UTC midnight -- so only getUTCDay() reads back the weekday that
        // was written. getDay() re-reads that instant in the host timezone and
        // reports the day before west of Greenwich, which would pair a Monday
        // forecast with Sunday's history. Workers and CI both run at UTC, so
        // this only ever showed up on a developer's machine.
        const weekday = new Date(date).getUTCDay();
        const historicalData = await this.getHistoricalSales(
          restaurantId,
          date,
          weekday,
        );

        const items: ForecastItemResult[] = [];
        for (const [menuItemId, weeklyData] of Object.entries(historicalData)) {
          const item = this.calculatePrediction(Number(menuItemId), weeklyData);
          if (item) items.push(item);
        }

        const generatedBy = useAI ? "ai_enhanced" : "statistical";

        const metadata: ForecastMetadata = {
          dataSourceDays: HISTORICAL_WEEKS * 7,
          model: useAI ? "wma+ai" : "weighted_moving_average",
          weights: WEIGHTS,
          generatedAt: new Date().toISOString(),
        };

        const forecast: ForecastResult = {
          date,
          type,
          items,
          generatedBy,
          metadata,
        };
        results.push(forecast);

        await this.saveForecastToDb(restaurantId, forecast);

        const kvKey = `forecast:${restaurantId}:${date}:${type}`;
        await this.kv.put(kvKey, JSON.stringify([forecast]), {
          expirationTtl: KV_TTL_SECONDS,
        });
      } catch (error) {
        const staleResult = await this.getStaleCache(restaurantId, date, type);
        if (staleResult) {
          staleResult.stale = true;
          results.push(staleResult);
        } else {
          throw error;
        }
      }
    }

    return results;
  }

  private async getStaleCache(
    restaurantId: string,
    date: string,
    type: string,
  ): Promise<ForecastResult | null> {
    const dbResult = await this.db
      .select({
        data: forecastCache.data,
        metadata: forecastCache.metadata,
        generatedBy: forecastCache.generatedBy,
      })
      .from(forecastCache)
      .where(
        and(
          eq(forecastCache.restaurantId, restaurantId),
          eq(forecastCache.forecastDate, date),
          eq(forecastCache.forecastType, type),
        ),
      )
      .limit(1);

    if (!dbResult.length) return null;

    const row = dbResult[0];
    const dataDict = (row.data as Record<string, CachedItemData> | null) || {};
    const items: ForecastItemResult[] = Object.entries(dataDict).map(
      ([id, v]) => ({
        menuItemId: Number(id),
        menuItemName: v.menuItemName || "",
        predicted: v.predicted,
        confidence: v.confidence,
        trend: v.trend as "up" | "down" | "stable",
        trendPercent: v.trendPercent || 0,
        historicalAvg: v.historicalAvg || 0,
      }),
    );

    return {
      date,
      type: type as "item_level" | "ingredient_level",
      items,
      generatedBy: row.generatedBy as "statistical" | "ai_enhanced",
      metadata: row.metadata as ForecastMetadata,
      stale: true,
    };
  }

  async getForecast(
    restaurantId: string,
    startDate: string,
    endDate: string,
    type: string = "item_level",
  ): Promise<ForecastResult[]> {
    const dates = this.getDateRange(startDate, endDate);
    const byDate = new Map<string, ForecastResult[]>();
    const key = (date: string) => `forecast:${restaurantId}:${date}:${type}`;
    for (let i = 0; i < dates.length; i += 6) {
      await Promise.all(
        dates.slice(i, i + 6).map(async (date) => {
          const cached = await this.kv.get(key(date));
          if (cached) byDate.set(date, JSON.parse(cached) as ForecastResult[]);
        }),
      );
    }
    const missing = dates.filter((date) => !byDate.has(date));
    if (!missing.length) return dates.flatMap((date) => byDate.get(date)!);
    const rows = await this.db
      .select({
        date: forecastCache.forecastDate,
        data: forecastCache.data,
        metadata: forecastCache.metadata,
        generatedBy: forecastCache.generatedBy,
        expiresAt: forecastCache.expiresAt,
      })
      .from(forecastCache)
      .where(
        and(
          eq(forecastCache.restaurantId, restaurantId),
          eq(forecastCache.forecastType, type),
          sql`${forecastCache.forecastDate} IN (SELECT value FROM json_each(${JSON.stringify(missing)}))`,
        ),
      );
    const saved = new Map(rows.map((row) => [row.date, row]));
    for (let i = 0; i < missing.length; i += 3) {
      await Promise.all(
        missing.slice(i, i + 3).map(async (date) => {
          const row = saved.get(date);
          if (row && (!row.expiresAt || row.expiresAt.getTime() > Date.now())) {
            const dataDict =
              (row.data as Record<string, CachedItemData> | null) || {};
            const items: ForecastItemResult[] = Object.entries(dataDict).map(
              ([id, v]) => ({
                menuItemId: Number(id),
                menuItemName: v.menuItemName || "",
                predicted: v.predicted,
                confidence: v.confidence,
                trend: v.trend as "up" | "down" | "stable",
                trendPercent: v.trendPercent || 0,
                historicalAvg: v.historicalAvg || 0,
              }),
            );

            const forecast: ForecastResult = {
              date,
              type: type as "item_level" | "ingredient_level",
              items,
              generatedBy: row.generatedBy as "statistical" | "ai_enhanced",
              metadata: row.metadata as ForecastMetadata,
            };
            byDate.set(date, [forecast]);
            await this.kv.put(key(date), JSON.stringify([forecast]), {
              expirationTtl: KV_TTL_SECONDS,
            });
            return;
          }

          const generated = await this.generateForecast(restaurantId, {
            startDate: date,
            endDate: date,
            type: type as "item_level" | "ingredient_level",
          });
          byDate.set(date, generated);
        }),
      );
    }
    return dates.flatMap((date) => byDate.get(date)!);
  }

  async getAccuracy(
    restaurantId: string,
    startDate: string,
    endDate: string,
  ): Promise<ForecastAccuracyItem[]> {
    const forecasts = await this.db
      .select({
        forecastDate: forecastCache.forecastDate,
        data: forecastCache.data,
      })
      .from(forecastCache)
      .where(
        and(
          eq(forecastCache.restaurantId, restaurantId),
          sql`${forecastCache.forecastDate} >= ${startDate}`,
          sql`${forecastCache.forecastDate} <= ${endDate}`,
          eq(forecastCache.forecastType, "item_level"),
        ),
      );

    if (!forecasts.length) return [];

    const menuItemIds = new Set<number>();
    for (const f of forecasts) {
      const data = (f.data as Record<string, unknown>) || {};
      for (const id of Object.keys(data)) menuItemIds.add(Number(id));
    }
    const nameMap = new Map<number, string>();
    if (menuItemIds.size > 0) {
      // D1 has a 100-parameter binding limit; chunk large sets
      const idArray = [...menuItemIds];
      const CHUNK_SIZE = 90;
      for (let i = 0; i < idArray.length; i += CHUNK_SIZE) {
        const chunk = idArray.slice(i, i + CHUNK_SIZE);
        const names = await this.db
          .select({ id: menuItems.id, name: menuItems.name })
          .from(menuItems)
          .where(inArray(menuItems.id, chunk));
        for (const row of names) nameMap.set(row.id, row.name);
      }
    }

    const actualOrderDate = dateFromUnixMs(
      orders.createdAt,
      await this.businessTimezone.offsetMinutes(restaurantId),
    );
    const actuals = await this.db
      .select({
        menuItemId: orderItems.menuItemId,
        itemName: menuItems.name,
        actualQuantity: sql<number>`SUM(${orderItems.quantity})`,
        orderDate: actualOrderDate,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(menuItems, eq(orderItems.menuItemId, menuItems.id))
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          inArray(orders.status, [
            "confirmed",
            "preparing",
            "ready",
            "delivered",
            "paid",
          ]),
          sql`${orderItems.status} != 'cancelled'`,
          createdAround(startDate, endDate),
          sql`${actualOrderDate} >= ${startDate}`,
          sql`${actualOrderDate} <= ${endDate}`,
        ),
      )
      .groupBy(orderItems.menuItemId, actualOrderDate);

    const actualMap = new Map<string, Map<number, number>>();
    for (const row of actuals) {
      if (!actualMap.has(row.orderDate))
        actualMap.set(row.orderDate, new Map());
      actualMap.get(row.orderDate)!.set(row.menuItemId, row.actualQuantity);
    }

    const accuracyItems: ForecastAccuracyItem[] = [];
    for (const forecast of forecasts) {
      const predictions: Record<string, { predicted: number }> =
        (forecast.data as Record<string, { predicted: number }>) || {};
      const dateActuals = actualMap.get(forecast.forecastDate) || new Map();

      for (const [menuItemIdStr, pred] of Object.entries(predictions)) {
        const menuItemId = Number(menuItemIdStr);
        const actual = dateActuals.get(menuItemId) || 0;
        const deviation =
          pred.predicted > 0
            ? (Math.abs(actual - pred.predicted) / pred.predicted) * 100
            : 0;
        const menuItemName = nameMap.get(menuItemId) || `Item #${menuItemId}`;

        accuracyItems.push({
          menuItemId,
          menuItemName,
          predicted: pred.predicted,
          actual,
          deviation: Math.round(deviation * 10) / 10,
        });
      }
    }

    return accuracyItems;
  }

  async getAlerts(restaurantId: string): Promise<ForecastAlert[]> {
    const alerts: ForecastAlert[] = [];
    const tomorrow = getBusinessDate(
      await this.businessTimezone.offsetMinutes(restaurantId),
      new Date(Date.now() + 86400000),
    );

    const forecasts = await this.getForecast(restaurantId, tomorrow, tomorrow);
    if (!forecasts.length || !forecasts[0].items.length) return [];

    const menuItemRows = await this.db
      .select({
        id: menuItems.id,
        name: menuItems.name,
        inventoryCount: menuItems.inventoryCount,
      })
      .from(menuItems)
      .where(
        and(
          eq(menuItems.restaurantId, restaurantId),
          eq(menuItems.isAvailable, true),
          isNull(menuItems.deletedAt),
        ),
      );

    const inventoryMap = new Map(menuItemRows.map((m) => [m.id, m]));

    for (const item of forecasts[0].items) {
      const menuItem = inventoryMap.get(item.menuItemId);
      if (!menuItem) continue;

      if (item.predicted > 30 && item.confidence >= 0.7) {
        alerts.push({
          type: "high_demand",
          menuItemId: item.menuItemId,
          menuItemName: item.menuItemName,
          message: `明日預估高需求：${Math.ceil(item.predicted)} 份，請提前備料`,
          messageKey: "forecast.alertHighDemandMessage",
          messageParams: { predicted: Math.ceil(item.predicted) },
          severity: item.predicted > 50 ? "warning" : "info",
          data: { predicted: item.predicted, confidence: item.confidence },
        });
      }

      if (
        menuItem.inventoryCount !== null &&
        item.predicted > menuItem.inventoryCount
      ) {
        alerts.push({
          type: "low_stock",
          menuItemId: item.menuItemId,
          menuItemName: item.menuItemName,
          message: `預估需要 ${Math.ceil(item.predicted)} 份，但庫存只有 ${menuItem.inventoryCount} 份`,
          messageKey: "forecast.alertLowStockMessage",
          messageParams: {
            predicted: Math.ceil(item.predicted),
            currentStock: menuItem.inventoryCount,
          },
          severity:
            item.predicted > menuItem.inventoryCount * 2
              ? "critical"
              : "warning",
        });
      }

      if (item.historicalAvg > 0 && item.predicted > item.historicalAvg * 1.5) {
        alerts.push({
          type: "unusual_spike",
          menuItemId: item.menuItemId,
          menuItemName: item.menuItemName,
          message: `預估量 ${Math.ceil(item.predicted)} 份，比平均 ${Math.round(item.historicalAvg)} 份高出 ${Math.round(item.trendPercent)}%`,
          messageKey: "forecast.alertUnusualSpikeMessage",
          messageParams: {
            predicted: Math.ceil(item.predicted),
            average: Math.round(item.historicalAvg),
            percent: Math.round(item.trendPercent),
          },
          severity:
            item.predicted > item.historicalAvg * 2 ? "warning" : "info",
        });
      }
    }

    // --- Ingredient-level alerts ---
    try {
      const ingredientForecasts = await this.db
        .select({
          data: forecastCache.data,
        })
        .from(forecastCache)
        .where(
          and(
            eq(forecastCache.restaurantId, restaurantId),
            eq(forecastCache.forecastDate, tomorrow),
            eq(forecastCache.forecastType, "ingredient_level"),
          ),
        )
        .limit(1);

      if (ingredientForecasts.length) {
        const ingredients = ingredientForecasts[0].data as unknown as Array<{
          ingredientId: number;
          ingredientName: string;
          unit: string;
          predictedQuantity: number;
          currentStock?: number;
        }>;

        for (const ing of ingredients) {
          if (ing.currentStock === undefined || ing.currentStock === null)
            continue;

          // Procurement needed: predicted > currentStock
          if (ing.predictedQuantity > ing.currentStock) {
            const gap =
              Math.round((ing.predictedQuantity - ing.currentStock) * 100) /
              100;
            const ratio =
              ing.currentStock > 0
                ? ing.predictedQuantity / ing.currentStock
                : 10;
            alerts.push({
              type: "procurement_needed",
              menuItemId: 0,
              menuItemName: "",
              ingredientId: ing.ingredientId,
              ingredientName: ing.ingredientName,
              message: `${ing.ingredientName} 需採購：預測需要 ${ing.predictedQuantity} ${ing.unit}，庫存僅 ${ing.currentStock} ${ing.unit}，缺口 ${gap} ${ing.unit}`,
              messageKey: "forecast.alertProcurementNeededMessage",
              messageParams: {
                predicted: ing.predictedQuantity,
                currentStock: ing.currentStock,
                gap,
                unit: ing.unit,
              },
              severity: ratio > 2 ? "critical" : "warning",
              data: {
                predicted: ing.predictedQuantity,
                currentStock: ing.currentStock,
                gap,
                unit: ing.unit,
              },
            });
          }

          // Excess stock: currentStock > predicted x 3
          if (
            ing.currentStock > ing.predictedQuantity * 3 &&
            ing.predictedQuantity > 0
          ) {
            alerts.push({
              type: "excess_stock",
              menuItemId: 0,
              menuItemName: "",
              ingredientId: ing.ingredientId,
              ingredientName: ing.ingredientName,
              message: `${ing.ingredientName} 庫存過量：庫存 ${ing.currentStock} ${ing.unit}，預測僅需 ${ing.predictedQuantity} ${ing.unit}`,
              messageKey: "forecast.alertExcessStockMessage",
              messageParams: {
                predicted: ing.predictedQuantity,
                currentStock: ing.currentStock,
                unit: ing.unit,
              },
              severity: "info",
              data: {
                predicted: ing.predictedQuantity,
                currentStock: ing.currentStock,
                unit: ing.unit,
              },
            });
          }
        }
      }
    } catch (error) {
      console.error("Ingredient alert generation error:", error);
      // Don't fail the whole alert generation if ingredient alerts fail
    }

    return alerts.sort((a, b) => {
      const severityOrder = { critical: 0, warning: 1, info: 2 };
      return severityOrder[a.severity] - severityOrder[b.severity];
    });
  }

  private async getHistoricalSales(
    restaurantId: string,
    targetDate: string,
    weekday: number,
  ): Promise<Record<string, { name: string; weeklySales: number[] }>> {
    const offsetMinutes =
      await this.businessTimezone.offsetMinutes(restaurantId);
    const orderDate = dateFromUnixMs(orders.createdAt, offsetMinutes);
    const result = await this.db
      .select({
        menuItemId: orderItems.menuItemId,
        itemName: menuItems.name,
        quantitySum: sql<number>`SUM(${orderItems.quantity})`,
        orderDate,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .innerJoin(menuItems, eq(orderItems.menuItemId, menuItems.id))
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          inArray(orders.status, [
            "confirmed",
            "preparing",
            "ready",
            "delivered",
            "paid",
          ]),
          sql`${orderItems.status} != 'cancelled'`,
          sql`CAST(${strftimeFromUnixMs("%w", orders.createdAt, offsetMinutes)} AS INTEGER) = ${weekday}`,
          createdAround(addDays(targetDate, -HISTORICAL_WEEKS * 7), targetDate),
          sql`${orderDate} >= DATE(${targetDate}, '-' || ${HISTORICAL_WEEKS * 7} || ' days')`,
          sql`${orderDate} < ${targetDate}`,
        ),
      )
      .groupBy(orderItems.menuItemId, orderDate)
      .orderBy(sql`${orderDate} DESC`);

    // Same-weekday slots, newest first. A week that has not finished yet (the
    // target is more than a week ahead) says nothing about demand.
    const today = getBusinessDate(offsetMinutes);
    const slots = Array.from({ length: HISTORICAL_WEEKS }, (_, i) =>
      addDays(targetDate, -7 * (i + 1)),
    ).filter((date) => date < today);

    const sales = new Map<number, Map<string, number>>();
    const names = new Map<number, string>();
    for (const row of result) {
      names.set(row.menuItemId, row.itemName);
      const byDate = sales.get(row.menuItemId) ?? new Map<string, number>();
      byDate.set(row.orderDate, row.quantitySum);
      sales.set(row.menuItemId, byDate);
    }

    const grouped: Record<string, { name: string; weeklySales: number[] }> = {};
    for (const [menuItemId, byDate] of sales) {
      // Weeks without a sale after the first one are real zeroes; weeks before
      // it are unknown (the item may not have been on the menu).
      const weeks = Math.max(
        0,
        ...slots.map((date, i) => (byDate.has(date) ? i + 1 : 0)),
      );
      grouped[menuItemId] = {
        name: names.get(menuItemId)!,
        weeklySales: slots.slice(0, weeks).map((date) => byDate.get(date) ?? 0),
      };
    }

    return grouped;
  }

  private calculatePrediction(
    menuItemId: number,
    data: { name: string; weeklySales: number[] },
  ): ForecastItemResult | null {
    const { name, weeklySales } = data;
    if (weeklySales.length === 0) return null;

    const weightKeys = Object.keys(WEIGHTS).map(Number);
    let weightedSum = 0;
    let weightTotal = 0;
    for (let i = 0; i < weeklySales.length && i < weightKeys.length; i++) {
      const weight = WEIGHTS[(i + 1) as keyof typeof WEIGHTS];
      weightedSum += weeklySales[i] * weight;
      weightTotal += weight;
    }
    const predicted = weightTotal > 0 ? weightedSum / weightTotal : 0;

    const historicalAvg =
      weeklySales.reduce((a, b) => a + b, 0) / weeklySales.length;
    const recentAvg =
      weeklySales.slice(0, 2).reduce((a, b) => a + b, 0) /
      Math.min(weeklySales.length, 2);
    const olderAvg =
      weeklySales.slice(2).length > 0
        ? weeklySales.slice(2).reduce((a, b) => a + b, 0) /
          weeklySales.slice(2).length
        : recentAvg;
    const trendPercent =
      olderAvg > 0 ? ((recentAvg - olderAvg) / olderAvg) * 100 : 0;

    const adjustedPredicted = predicted * (1 + (trendPercent / 100) * 0.5);

    const variance =
      weeklySales.reduce((sum, v) => sum + Math.pow(v - historicalAvg, 2), 0) /
      weeklySales.length;
    const stdDev = Math.sqrt(variance);
    const cv = historicalAvg > 0 ? stdDev / historicalAvg : 1;
    // A short history cannot be certain: one week of sales has no variance.
    const confidence = Math.max(
      0,
      Math.min(1 - cv, weeklySales.length / HISTORICAL_WEEKS),
    );

    return {
      menuItemId,
      menuItemName: name,
      predicted: Math.round(adjustedPredicted * 10) / 10,
      confidence: Math.round(confidence * 100) / 100,
      trend: trendPercent > 5 ? "up" : trendPercent < -5 ? "down" : "stable",
      trendPercent: Math.round(trendPercent * 10) / 10,
      historicalAvg: Math.round(historicalAvg * 10) / 10,
    };
  }

  private async saveForecastToDb(
    restaurantId: string,
    forecast: ForecastResult,
  ): Promise<void> {
    const dataJson: Record<string, CachedItemData> = {};
    for (const item of forecast.items) {
      dataJson[item.menuItemId] = {
        predicted: item.predicted,
        confidence: item.confidence,
        trend: item.trend,
        menuItemName: item.menuItemName,
        trendPercent: item.trendPercent,
        historicalAvg: item.historicalAvg,
      };
    }

    await this.db
      .insert(forecastCache)
      .values({
        restaurantId,
        forecastDate: forecast.date,
        forecastType: forecast.type,
        data: dataJson as unknown as Record<
          string,
          { predicted: number; confidence: number; trend: string }
        >,
        metadata: forecast.metadata,
        generatedBy: forecast.generatedBy,
        expiresAt: new Date(Date.now() + KV_TTL_SECONDS * 1000),
        createdAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          forecastCache.restaurantId,
          forecastCache.forecastDate,
          forecastCache.forecastType,
        ],
        set: {
          data: dataJson as unknown as Record<
            string,
            { predicted: number; confidence: number; trend: string }
          >,
          metadata: forecast.metadata,
          generatedBy: forecast.generatedBy,
          expiresAt: new Date(Date.now() + KV_TTL_SECONDS * 1000),
          createdAt: new Date(),
        },
      });
  }

  /**
   * 縱深防禦：每個日期都要跑一輪 D1 讀寫再加一次 KV put，而目前唯一的上限
   * 是 generateForecastSchema 的 refinement。任何沒經過該 schema 的呼叫端
   * （內部服務、日後新增的路由）都不該能把一次請求放大成數千筆寫入，
   * 所以服務層自己也夾同一個上限。
   */
  private getDateRange(start: string, end: string): string[] {
    const dates: string[] = [];
    const current = new Date(start);
    const endDate = new Date(end);
    while (current <= endDate && dates.length < MAX_FORECAST_RANGE_DAYS) {
      dates.push(this.formatDate(current));
      // Steps in UTC to match formatDate's toISOString. Stepping in local time
      // shifts the instant by an hour across a DST boundary, which is enough
      // to make toISOString repeat or skip a date.
      current.setUTCDate(current.getUTCDate() + 1);
    }
    return dates;
  }

  private formatDate(date: Date): string {
    return date.toISOString().split("T")[0];
  }
}
