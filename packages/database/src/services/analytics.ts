import {
  and,
  asc,
  avg,
  count,
  countDistinct,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  lt,
  ne,
  sql,
  sum,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import {
  categories,
  customers,
  menuItems,
  orderItems,
  orders,
  restaurants,
  tables,
} from "../schema";
import { moneyAmountExpression, sumMoneyAmount } from "../utils/money-sql";
import { displayRestaurantCurrencySql } from "../utils/market-currency";
import { roundToCurrencyCents, type CurrencyCode } from "@makanmasak/utils";
import {
  FULFILLED_ORDER_STATUSES,
  revenueRecognisedOrder,
  revenueReportableOrder,
} from "../utils/order-analytics";
import {
  businessDateNow,
  dateFromUnixMs,
  strftimeFromUnixMs,
  strftimeNow,
  unixMsDiffMinutes,
} from "../utils/sql-time";
import {
  BusinessTimezoneResolver,
  PLATFORM_BUSINESS_TIMEZONE_OFFSET_MINUTES,
} from "../utils/business-timezone";
import { BaseService } from "./base";

/**
 * Buckets returned when the caller gives no `limit`: a short recent history
 * without a range, or enough for a year of daily buckets with one.
 */
function defaultBucketLimit(filters: AnalyticsFilters): number {
  return filters.dateFrom || filters.dateTo ? 400 : 30;
}

/**
 * Sargable lower bound for the dashboard's business-day/month filters, which
 * compare an expression and cannot use an index. `days` must stay a superset of
 * the exact filter beside it. Read from SQLite's clock, like those filters.
 */
function createdWithinDays(days: number): SQL {
  return gte(
    orders.createdAt,
    sql`(unixepoch('now') - ${days * 86_400}) * 1000`,
  );
}

function recognisedRevenueCents(centsColumn: SQLWrapper): SQL<number> {
  return sql<number>`CASE
    WHEN ${revenueRecognisedOrder()}
    THEN ${centsColumn}
    ELSE 0
  END`;
}

/** Net amount for an order-level revenue report, including partial refunds. */
function recognisedOrderRevenueCents(): SQL<number> {
  return sql<number>`CASE
    WHEN ${revenueReportableOrder()}
    THEN CASE
      WHEN COALESCE(${orders.refundAmountCents}, 0) >= ${orders.totalAmountCents} THEN 0
      ELSE ${orders.totalAmountCents} - COALESCE(${orders.refundAmountCents}, 0)
    END
    ELSE 0
  END`;
}

/** Aggregates the stored integer-cent revenue without converting to major units. */
function sumOrderRevenueCents(): SQL<number> {
  return sql<number>`coalesce(sum(${recognisedOrderRevenueCents()}), 0)`;
}

type RevenueDataRow = {
  date: string;
  currency: CurrencyCode;
  revenueCents: number;
  orderCount: number;
  averageOrderValueCents: number;
};

type RevenueComparisonRow = Pick<
  RevenueDataRow,
  "date" | "currency" | "revenueCents"
>;

export type MoneyByCurrency = Array<{
  currency: CurrencyCode;
  amountCents: number;
}>;

export type GrowthRateByCurrency = Array<{
  currency: CurrencyCode;
  percentage: number;
}>;

export interface DateRange {
  dateFrom?: string;
  dateTo?: string;
}

export interface AnalyticsFilters extends DateRange {
  restaurantId?: string;
  groupBy?: "day" | "week" | "month" | "year";
  includeComparison?: boolean;
  limit?: number;
  metric?: "orders" | "revenue" | "avg_order_value" | "customer_count";
  period?: "daily" | "weekly" | "monthly" | "yearly";
  year?: string;
  month?: string;
}

export interface RevenueData {
  date: string;
  /** Revenue entries are independent currencies and must never be added. */
  revenue: MoneyByCurrency;
  orderCount: number;
  averageOrderValue: MoneyByCurrency;
  comparison?: {
    previousRevenue: MoneyByCurrency;
    growthRate: GrowthRateByCurrency;
  };
}

export interface OrderAnalytics {
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  /** Values are never combined across restaurant currencies. */
  averageOrderValue: MoneyByCurrency;
  totalRevenue: MoneyByCurrency;
  conversionRate: number;
  averagePreparationTime: number;
  popularTimeSlots: Array<{ hour: number; orderCount: number }>;
  /** Change against the equally long window immediately before this one, in
   * percent. Callers used to pair these figures with the dashboard summary's
   * month-over-month rates, so a year's revenue was shown beside a monthly
   * change (#312). Zero when there is no prior window or it earned nothing. */
  revenueGrowth: GrowthRateByCurrency;
  averageOrderValueGrowth: GrowthRateByCurrency;
  orderGrowth: number;
}

export interface MenuAnalytics {
  popularItems: Array<{
    itemId: number;
    itemName: string;
    categoryName: string;
    quantity: number;
    revenue: number;
    /** The restaurant currency for this individual menu item. */
    currency: CurrencyCode;
    growthRate?: number;
  }>;
  categoryPerformance: Array<{
    categoryId: number;
    categoryName: string;
    quantity: number;
    revenue: number;
    /** A category belongs to one restaurant, so this labels its scalar. */
    currency: CurrencyCode;
    itemCount: number;
  }>;
  lowPerformingItems: Array<{
    itemId: number;
    itemName: string;
    quantity: number;
    lastOrdered?: Date;
  }>;
}

export interface CustomerAnalytics {
  totalCustomers: number;
  newCustomers: number;
  returningCustomers: number;
  averageOrdersPerCustomer: number;
  customerLifetimeValue: MoneyByCurrency;
  topCustomers: Array<{
    customerId: string;
    customerName: string;
    totalOrders: number;
    totalSpent: MoneyByCurrency;
  }>;
}

export interface TableAnalytics {
  tableUtilization: Array<{
    tableId: number;
    tableNumber: string;
    utilizationRate: number;
    averageOccupancyTime: number;
    totalRevenue: number;
  }>;
  peakHours: Array<{ hour: number; occupancyRate: number }>;
  averageTurnoverTime: number;
}

export interface DashboardData {
  summary: {
    todayRevenue: number;
    todayOrders: number;
    monthRevenue: number;
    monthOrders: number;
    growthRates: {
      revenueGrowth: number;
      orderGrowth: number;
    };
  };
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    status: string;
    totalAmount: number;
    customerInfo: (typeof orders.$inferSelect)["customerInfo"];
    tableNumber: string | null;
    createdAt: Date;
  }>;
  topSellingItems: Array<{
    itemId: number;
    itemName: string;
    quantity: number;
    revenue: number;
  }>;
  tableStatus: {
    occupied: number;
    available: number;
    total: number;
  };
}

export class AnalyticsService extends BaseService {
  private readonly businessTimezone = new BusinessTimezoneResolver(this.db);

  /**
   * The UTC offset this query's business days are cut at (#329).
   *
   * An unscoped filter aggregates across every tenant, so there is no single
   * shop's midnight to honour; the platform constant says that out loud
   * rather than quietly borrowing one restaurant's boundary for all of them.
   */
  private async offsetMinutesFor(restaurantId?: string): Promise<number> {
    return restaurantId
      ? this.businessTimezone.offsetMinutes(restaurantId)
      : PLATFORM_BUSINESS_TIMEZONE_OFFSET_MINUTES;
  }

  // 取得營收分析資料
  async getRevenueAnalytics(filters: AnalyticsFilters): Promise<RevenueData[]> {
    try {
      const {
        restaurantId,
        dateFrom,
        dateTo,
        groupBy = "day",
        includeComparison = false,
        limit = defaultBucketLimit(filters),
      } = filters;

      // 建構日期條件
      const conditions = [];
      if (restaurantId) {
        conditions.push(eq(orders.restaurantId, restaurantId));
      }
      if (dateFrom) {
        conditions.push(gte(orders.createdAt, new Date(dateFrom)));
      }
      if (dateTo) {
        conditions.push(lte(orders.createdAt, new Date(dateTo)));
      }

      conditions.push(revenueReportableOrder());

      // 生成日期分組 SQL
      const dateGroupSql = this.getDateGroupSQL(
        groupBy,
        await this.offsetMinutesFor(restaurantId),
      );

      // 查詢營收資料
      const currency = displayRestaurantCurrencySql(restaurants.settings);
      // A restaurant has one currency, so retain the caller's exact bucket
      // limit there. An unscoped platform query can produce up to three rows
      // per date (TWD, MYR, VND), which are collapsed into one response bucket.
      const queryLimit = restaurantId ? limit : limit * 3;
      const revenueRows = await this.db
        .select({
          date: sql<string>`${dateGroupSql}`,
          currency,
          revenueCents: sumOrderRevenueCents(),
          orderCount: count(orders.id),
          averageOrderValueCents: sql<number>`coalesce(avg(${recognisedOrderRevenueCents()}), 0)`,
        })
        .from(orders)
        .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .groupBy(sql`${dateGroupSql}`, currency)
        // Newest first, so the limit drops the oldest buckets, never the
        // most recent ones.
        .orderBy(desc(sql`${dateGroupSql}`), currency)
        .limit(queryLimit);
      // The widened SQL limit counts (date, currency) rows; the caller's limit
      // counts dates. Rows arrive date-ordered (newest first) and a date has at most three, so
      // the first `limit` dates are always complete — drop whatever follows,
      // which may be a date cut off part-way through its currencies.
      const keptDates = new Set<string>();
      const revenueData = revenueRows
        .filter((row) => {
          if (!keptDates.has(row.date) && keptDates.size >= limit) return false;
          keptDates.add(row.date);
          return true;
        })
        // Stable sort: currencies keep their order within a date.
        .sort((a, b) => a.date.localeCompare(b.date));

      // 如果需要對比資料
      if (includeComparison) {
        return await this.addComparisonData(revenueData, filters);
      }

      return this.toRevenueData(revenueData);
    } catch (error) {
      this.handleError(error, "getRevenueAnalytics");
    }
  }

  // 取得訂單分析
  async getOrderAnalytics(filters: AnalyticsFilters): Promise<OrderAnalytics> {
    try {
      const { restaurantId, dateFrom, dateTo } = filters;

      const conditions = [];
      if (restaurantId) {
        conditions.push(eq(orders.restaurantId, restaurantId));
      }
      if (dateFrom) {
        conditions.push(gte(orders.createdAt, new Date(dateFrom)));
      }
      if (dateTo) {
        conditions.push(lte(orders.createdAt, new Date(dateTo)));
      }

      // Two queries, not one. `totalOrders` counts every order in the window
      // because it is the denominator of the conversion rate below -- filtering
      // it to fulfilled orders as well would make that rate a set divided by
      // itself, permanently 100%.
      //
      // Revenue and average order value must exclude everything that was not
      // fulfilled. Without that filter the KPI cards counted cancelled orders
      // as income: NT$1,185 across 7 orders on a screen whose own revenue
      // report, chart and CSV export all said NT$570 across 4, the difference
      // being three cancellations (#312). The two queries immediately below
      // this one always did filter by status, so the distinction was known --
      // it was only the headline figures that missed it.
      const fulfilled = inArray(orders.status, FULFILLED_ORDER_STATUSES);
      const statsQuery = this.db
        .select({
          totalOrders: count(),
          completedOrders: sql<number>`count(case when ${fulfilled} then 1 end)`,
          cancelledOrders: sql<number>`count(case when ${orders.status} = 'cancelled' then 1 end)`,
          averagePreparationTime: sql<
            number | null
          >`avg(case when ${fulfilled} then ${orders.actualPrepTime} end)`,
        })
        .from(orders)
        .where(and(...conditions));

      // Cents from different restaurant currencies are incomparable. The
      // platform view therefore groups recognised revenue before it ever
      // leaves D1; restaurant-scoped callers still receive the one-element
      // shape for their restaurant's currency.
      const currency = displayRestaurantCurrencySql(restaurants.settings);
      const revenueQuery = this.db
        .select({
          currency,
          totalRevenueCents: sumOrderRevenueCents(),
          averageOrderValueCents: sql<number>`coalesce(avg(${recognisedOrderRevenueCents()}), 0)`,
        })
        .from(orders)
        .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
        .where(and(...conditions, revenueReportableOrder()))
        .groupBy(currency);
      // 熱門時段分析。
      //
      // The hour has to be cut at the shop's own offset, like every other
      // bucket in this file. Bucketing in UTC shifted a Taipei shop's whole
      // day by eight hours: measured against production on 2026-09-01, orders
      // placed at 09:48, 10:35, 10:54, 23:21, 23:38, 01:34 and 01:35 (+08)
      // came back as hours 1, 2, 2, 15, 15, 17, 17, and the dashboard told a
      // shop with no afternoon trade that its peak was 16:00-18:00 (#290).
      //
      // Resolved per restaurant rather than hardcoded to +8 -- that shortcut
      // is what #329 removed from these helpers, because it silently
      // mis-bucketed every shop that had chosen another zone and was shown
      // that choice back.
      const orderHour = strftimeFromUnixMs(
        "%H",
        orders.createdAt,
        await this.offsetMinutesFor(restaurantId),
      );
      const slotsQuery = this.db
        .select({
          hour: sql<number>`CAST(${orderHour} AS INTEGER)`,
          orderCount: count(),
        })
        .from(orders)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .groupBy(orderHour)
        .orderBy(desc(count()));

      const [[orderStats], revenueStats, popularTimeSlots] =
        await this.db.batch([statsQuery, revenueQuery, slotsQuery]);
      const { completedOrders, cancelledOrders, averagePreparationTime } =
        orderStats;
      const conversionRate =
        orderStats.totalOrders > 0
          ? (completedOrders / orderStats.totalOrders) * 100
          : 0;
      const totalRevenue = this.toMoneyByCurrency(
        revenueStats,
        (row) => Number(row.totalRevenueCents) || 0,
      );
      const averageOrderValue = this.toMoneyByCurrency(revenueStats, (row) =>
        roundToCurrencyCents(
          Number(row.averageOrderValueCents) || 0,
          row.currency,
        ),
      );

      // Growth against the window immediately before this one, the same
      // construction getFinancialReport uses. The alternative in place before
      // this was the dashboard summary's month-over-month rate, which is a
      // fixed window: selecting "this year" showed a year's revenue with a
      // monthly change beside it, describing two different spans in one card.
      const { revenueGrowth, averageOrderValueGrowth, orderGrowth } =
        await this.getPriorWindowGrowth(
          filters,
          totalRevenue,
          averageOrderValue,
          orderStats.totalOrders,
        );

      return {
        totalOrders: orderStats.totalOrders,
        completedOrders,
        cancelledOrders,
        averageOrderValue,
        totalRevenue,
        revenueGrowth,
        averageOrderValueGrowth,
        orderGrowth,
        conversionRate: Math.round(conversionRate * 100) / 100,
        averagePreparationTime: Number(averagePreparationTime) || 0,
        popularTimeSlots: popularTimeSlots.map((slot) => ({
          hour: slot.hour,
          orderCount: slot.orderCount,
        })),
      };
    } catch (error) {
      this.handleError(error, "getOrderAnalytics");
    }
  }

  /**
   * Revenue and order change against the equally long window ending where the
   * current one begins. Returns zeros when the caller gave no date range (the
   * window has no length, so "the period before" is undefined) or when the
   * prior window earned nothing — a percentage against zero is not a growth
   * rate, and reporting one as an enormous positive number is worse than
   * reporting none.
   */
  private async getPriorWindowGrowth(
    filters: AnalyticsFilters,
    currentRevenue: MoneyByCurrency,
    currentAverageOrderValue: MoneyByCurrency,
    currentOrders: number,
  ): Promise<{
    revenueGrowth: GrowthRateByCurrency;
    averageOrderValueGrowth: GrowthRateByCurrency;
    orderGrowth: number;
  }> {
    const none = {
      revenueGrowth: currentRevenue.map(({ currency }) => ({
        currency,
        percentage: 0,
      })),
      averageOrderValueGrowth: currentAverageOrderValue.map(({ currency }) => ({
        currency,
        percentage: 0,
      })),
      orderGrowth: 0,
    };
    if (!filters.dateFrom || !filters.dateTo) return none;

    const fromMs = new Date(filters.dateFrom).getTime();
    const toMs = new Date(filters.dateTo).getTime();
    const span = toMs - fromMs;
    if (!Number.isFinite(span) || span <= 0) return none;

    const priorConditions = [
      gte(orders.createdAt, new Date(fromMs - span)),
      lte(orders.createdAt, new Date(fromMs)),
    ];
    if (filters.restaurantId) {
      priorConditions.push(eq(orders.restaurantId, filters.restaurantId));
    }

    const priorCountQuery = this.db
      .select({ total: count() })
      .from(orders)
      .where(and(...priorConditions));

    const currency = displayRestaurantCurrencySql(restaurants.settings);
    const priorRevenueQuery = this.db
      .select({
        currency,
        totalCents: sumOrderRevenueCents(),
        averageOrderValueCents: sql<number>`coalesce(avg(${recognisedOrderRevenueCents()}), 0)`,
      })
      .from(orders)
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(and(...priorConditions, revenueReportableOrder()))
      .groupBy(currency);

    const [[priorOrders], priorRevenue] = await this.db.batch([
      priorCountQuery,
      priorRevenueQuery,
    ]);
    const priorRevenueByCurrency = this.toMoneyByCurrency(
      priorRevenue,
      (row) => Number(row.totalCents) || 0,
    );
    const priorAverageOrderValueByCurrency = this.toMoneyByCurrency(
      priorRevenue,
      (row) =>
        roundToCurrencyCents(
          Number(row.averageOrderValueCents) || 0,
          row.currency,
        ),
    );
    const priorOrderTotal = priorOrders.total;

    return {
      revenueGrowth: currentRevenue.map((current) => ({
        currency: current.currency,
        percentage: this.growthAgainst(
          current.amountCents,
          priorRevenueByCurrency.find(
            (prior) => prior.currency === current.currency,
          )?.amountCents ?? 0,
        ),
      })),
      averageOrderValueGrowth: currentAverageOrderValue.map((current) => ({
        currency: current.currency,
        percentage: this.growthAgainst(
          current.amountCents,
          priorAverageOrderValueByCurrency.find(
            (prior) => prior.currency === current.currency,
          )?.amountCents ?? 0,
        ),
      })),
      orderGrowth:
        priorOrderTotal > 0
          ? Math.round(
              ((currentOrders - priorOrderTotal) / priorOrderTotal) * 10000,
            ) / 100
          : 0,
    };
  }

  // 取得菜單分析
  async getMenuAnalytics(filters: AnalyticsFilters): Promise<MenuAnalytics> {
    try {
      const { restaurantId, dateFrom, dateTo, limit = 10 } = filters;

      const conditions = [];
      if (restaurantId) {
        conditions.push(eq(orders.restaurantId, restaurantId));
      }
      if (dateFrom) {
        conditions.push(gte(orders.createdAt, new Date(dateFrom)));
      }
      if (dateTo) {
        conditions.push(lte(orders.createdAt, new Date(dateTo)));
      }
      // 排除已取消訂單
      conditions.push(sql`${orders.status} != 'cancelled'`);

      // 熱門菜品
      const popularItems = await this.db
        .select({
          itemId: orderItems.menuItemId,
          itemName: menuItems.name,
          categoryName: categories.name,
          currency: displayRestaurantCurrencySql(restaurants.settings),
          quantity: sum(orderItems.quantity),
          revenue: sumMoneyAmount(
            recognisedRevenueCents(orderItems.totalPriceCents),
          ),
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
        .innerJoin(menuItems, eq(orderItems.menuItemId, menuItems.id))
        .leftJoin(categories, eq(menuItems.categoryId, categories.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .groupBy(
          orderItems.menuItemId,
          menuItems.name,
          categories.name,
          displayRestaurantCurrencySql(restaurants.settings),
        )
        .orderBy(desc(sum(orderItems.quantity)))
        .limit(limit);

      // 分類表現
      const categoryPerformance = await this.db
        .select({
          categoryId: categories.id,
          categoryName: categories.name,
          currency: displayRestaurantCurrencySql(restaurants.settings),
          quantity: sum(orderItems.quantity),
          revenue: sumMoneyAmount(
            recognisedRevenueCents(orderItems.totalPriceCents),
          ),
          itemCount: count(sql`DISTINCT ${menuItems.id}`),
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
        .innerJoin(menuItems, eq(orderItems.menuItemId, menuItems.id))
        .innerJoin(categories, eq(menuItems.categoryId, categories.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .groupBy(
          categories.id,
          categories.name,
          displayRestaurantCurrencySql(restaurants.settings),
        )
        .orderBy(
          desc(
            sumMoneyAmount(recognisedRevenueCents(orderItems.totalPriceCents)),
          ),
        );

      // 表現差的菜品（近期很少被點）
      const lowPerformingItems = await this.db
        .select({
          itemId: menuItems.id,
          itemName: menuItems.name,
          quantity: sum(orderItems.quantity),
          lastOrdered: sql<Date>`MAX(${orders.createdAt})`,
        })
        .from(menuItems)
        .leftJoin(orderItems, eq(menuItems.id, orderItems.menuItemId))
        .leftJoin(orders, eq(orderItems.orderId, orders.id))
        .where(
          restaurantId ? eq(menuItems.restaurantId, restaurantId) : undefined,
        )
        .groupBy(menuItems.id, menuItems.name)
        .having(sql`COALESCE(SUM(${orderItems.quantity}), 0) < 5`)
        .orderBy(asc(sql`COALESCE(SUM(${orderItems.quantity}), 0)`))
        .limit(limit);

      return {
        popularItems: popularItems.map((item) => ({
          itemId: item.itemId,
          itemName: item.itemName,
          categoryName: item.categoryName || "Uncategorized",
          quantity: Number(item.quantity) || 0,
          revenue: Number(item.revenue) || 0,
          currency: item.currency,
        })),
        categoryPerformance: categoryPerformance.map((cat) => ({
          categoryId: cat.categoryId,
          categoryName: cat.categoryName,
          quantity: Number(cat.quantity) || 0,
          revenue: Number(cat.revenue) || 0,
          currency: cat.currency,
          itemCount: cat.itemCount,
        })),
        lowPerformingItems: lowPerformingItems.map((item) => ({
          itemId: item.itemId,
          itemName: item.itemName,
          quantity: Number(item.quantity) || 0,
          lastOrdered: item.lastOrdered,
        })),
      };
    } catch (error) {
      this.handleError(error, "getMenuAnalytics");
    }
  }

  // 取得顧客分析
  async getCustomerAnalytics(
    filters: AnalyticsFilters,
  ): Promise<CustomerAnalytics> {
    try {
      const { restaurantId, dateFrom, dateTo, limit = 10 } = filters;

      const conditions = [];
      if (restaurantId) {
        conditions.push(eq(orders.restaurantId, restaurantId));
      }
      if (dateFrom) {
        conditions.push(gte(orders.createdAt, new Date(dateFrom)));
      }
      if (dateTo) {
        conditions.push(lte(orders.createdAt, new Date(dateTo)));
      }

      // 總顧客數（有註冊的）
      //
      // `count()` here counted order rows, not customers, so a single customer
      // with 3 orders reported `totalCustomers: 3` and — since `newCustomers`
      // is correctly grouped by customer — `returningCustomers: 2` for a
      // restaurant that has served exactly one person. Latent while every
      // `customer_id` was NULL; #294 starts attributing orders, so it would
      // have begun showing owners a wrong number rather than a zero.
      // 平均每客戶訂單數
      //
      // These two rollups used to be raw `sql` subqueries that named their
      // columns as strings and applied no filter at all — not the restaurant,
      // not the date range — so they averaged across every tenant on the
      // platform while every sibling metric in the same payload was scoped.
      // That stayed invisible only because `orders.customer_id` was always
      // NULL in production; #294 starts attributing orders to logged-in
      // customers, which would have turned each restaurant's analytics page
      // into a platform-wide readout. Rebuilt as Drizzle subqueries so
      // `conditions` actually reaches them and the columns are checked at
      // compile time (CLAUDE.md's Layer 2 rule — raw string SQL is exactly how
      // the filter went missing unnoticed).
      const customerOrderCounts = this.db
        .select({
          customerId: orders.customerId,
          orderCount: count().as("order_count"),
        })
        .from(orders)
        .where(and(...conditions, sql`${orders.customerId} IS NOT NULL`))
        .groupBy(orders.customerId)
        .as("customer_order_counts");

      const customerStatsQuery = this.db
        .select({
          totalCustomers: count(),
          averageOrdersPerCustomer: avg(customerOrderCounts.orderCount),
        })
        .from(customerOrderCounts);

      // 顧客終身價值
      const currency = displayRestaurantCurrencySql(restaurants.settings);
      const customerTotals = this.db
        .select({
          customerId: orders.customerId,
          currency: currency.as("currency"),
          totalSpentCents: sumOrderRevenueCents().as("total_spent_cents"),
        })
        .from(orders)
        .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
        .where(
          and(
            ...conditions,
            sql`${orders.customerId} IS NOT NULL`,
            revenueReportableOrder(),
          ),
        )
        .groupBy(orders.customerId, currency)
        .as("customer_totals");

      const lifetimeQuery = this.db
        .select({
          currency: customerTotals.currency,
          customerLifetimeValueCents: sql<number>`coalesce(avg(${customerTotals.totalSpentCents}), 0)`,
        })
        .from(customerTotals)
        .groupBy(sql`${customerTotals.currency}`);

      // Rank customers before splitting their spend by currency. Ranking the
      // `(customer, currency)` rows directly would let a customer with six
      // orders across three currencies lose to a customer with three orders in
      // one currency, and can also cut a selected customer's currencies off at
      // the SQL limit.
      // At the platform scope, money across currencies is incomparable, so
      // order count is the only sound rank. Within one restaurant there is one
      // currency, and preserving spend rank avoids changing the established
      // merchant-facing ordering.
      const topCustomerRank = restaurantId
        ? desc(sumOrderRevenueCents())
        : desc(count());
      const topCustomerTotals = this.db
        .select({
          customerId: orders.customerId,
          customerName: customers.displayName,
          // `restaurants` also has a `total_orders` column. Drizzle expands a
          // subquery field by its alias in this outer select, so a distinct
          // alias is required to keep the join unambiguous on real D1.
          totalOrders: count().as("top_customer_order_count"),
        })
        .from(orders)
        .innerJoin(customers, eq(orders.customerId, customers.id))
        .where(and(...conditions, revenueReportableOrder()))
        .groupBy(orders.customerId, customers.displayName)
        .orderBy(topCustomerRank, asc(customers.displayName))
        .limit(limit)
        .as("top_customer_totals");

      const topQuery = this.db
        .select({
          customerId: topCustomerTotals.customerId,
          customerName: topCustomerTotals.customerName,
          totalOrders: topCustomerTotals.totalOrders,
          currency,
          totalSpentCents: sumOrderRevenueCents(),
        })
        .from(topCustomerTotals)
        .innerJoin(orders, eq(orders.customerId, topCustomerTotals.customerId))
        .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
        .where(and(...conditions, revenueReportableOrder()))
        .groupBy(
          topCustomerTotals.customerId,
          topCustomerTotals.customerName,
          sql`${topCustomerTotals.totalOrders}`,
          currency,
        )
        .orderBy(
          desc(topCustomerTotals.totalOrders),
          asc(topCustomerTotals.customerName),
          currency,
        );

      // Returning = ordered in the window and also before it. Without a
      // start date nothing is "before", so every customer is new.
      const returningQuery = this.db
        .select({ total: countDistinct(orders.customerId) })
        .from(orders)
        .where(
          and(
            restaurantId ? eq(orders.restaurantId, restaurantId) : undefined,
            dateFrom ? lt(orders.createdAt, new Date(dateFrom)) : sql`0`,
            inArray(
              orders.customerId,
              this.db
                .select({ customerId: orders.customerId })
                .from(orders)
                .where(and(...conditions)),
            ),
          ),
        );

      const [
        [{ totalCustomers, averageOrdersPerCustomer }],
        customerLifetimeValue,
        topCustomers,
        [{ total: returningCustomers }],
      ] = await this.db.batch([
        customerStatsQuery,
        lifetimeQuery,
        topQuery,
        returningQuery,
      ]);
      // New = their first ever order falls inside the window.
      const newCustomers = totalCustomers - returningCustomers;
      const topCustomersById = new Map<
        string,
        {
          customerId: string;
          customerName: string;
          totalOrders: number;
          totalSpent: MoneyByCurrency;
        }
      >();
      for (const customer of topCustomers) {
        if (!customer.customerId) continue;
        const entry = topCustomersById.get(customer.customerId) ?? {
          customerId: customer.customerId,
          customerName: customer.customerName,
          totalOrders: 0,
          totalSpent: [],
        };
        entry.totalOrders = Number(customer.totalOrders) || 0;
        entry.totalSpent.push({
          currency: customer.currency,
          amountCents: Number(customer.totalSpentCents) || 0,
        });
        topCustomersById.set(customer.customerId, entry);
      }

      return {
        totalCustomers,
        newCustomers,
        returningCustomers,
        averageOrdersPerCustomer: Number(averageOrdersPerCustomer) || 0,
        customerLifetimeValue: this.toMoneyByCurrency(
          customerLifetimeValue,
          (row) =>
            roundToCurrencyCents(
              Number(row.customerLifetimeValueCents) || 0,
              row.currency,
            ),
        ),
        topCustomers: Array.from(topCustomersById.values())
          .map((customer) => ({
            ...customer,
            totalSpent: this.sortMoneyByCurrency(customer.totalSpent),
          }))
          .sort((left, right) => {
            if (restaurantId) {
              return (
                (right.totalSpent[0]?.amountCents ?? 0) -
                  (left.totalSpent[0]?.amountCents ?? 0) ||
                left.customerName.localeCompare(right.customerName)
              );
            }
            return (
              right.totalOrders - left.totalOrders ||
              left.customerName.localeCompare(right.customerName)
            );
          })
          .slice(0, limit),
      };
    } catch (error) {
      this.handleError(error, "getCustomerAnalytics");
    }
  }

  // 取得桌子分析
  async getTableAnalytics(filters: AnalyticsFilters): Promise<TableAnalytics> {
    try {
      const { restaurantId, dateFrom, dateTo } = filters;

      const conditions = [];
      if (restaurantId) {
        conditions.push(eq(orders.restaurantId, restaurantId));
      }
      if (dateFrom) {
        conditions.push(gte(orders.createdAt, new Date(dateFrom)));
      }
      if (dateTo) {
        conditions.push(lte(orders.createdAt, new Date(dateTo)));
      }

      const tableConditions = [isNull(tables.deletedAt)];
      if (restaurantId) {
        tableConditions.push(eq(tables.restaurantId, restaurantId));
      }
      const tableCountCondition = restaurantId
        ? sql`restaurant_id = ${restaurantId} AND deleted_at_ms IS NULL`
        : sql`deleted_at_ms IS NULL`;

      // 桌子使用率
      const tableUtilization = await this.db
        .select({
          tableId: tables.id,
          tableNumber: tables.number,
          utilizationRate: sql<number>`
            CASE 
              WHEN ${tables.totalUsage} > 0 
              THEN ROUND((${tables.totalUsage} * ${tables.averageOccupancyMinutes}) / (24.0 * 60), 2)
              ELSE 0 
            END
          `,
          averageOccupancyTime: tables.averageOccupancyMinutes,
          totalRevenue: sumMoneyAmount(
            recognisedRevenueCents(orders.totalAmountCents),
          ),
        })
        .from(tables)
        .leftJoin(
          orders,
          and(
            eq(tables.id, orders.tableId),
            eq(orders.restaurantId, tables.restaurantId),
            ...conditions,
          ),
        )
        .where(and(...tableConditions))
        .groupBy(
          tables.id,
          tables.number,
          tables.averageOccupancyMinutes,
          tables.totalUsage,
        )
        .orderBy(
          desc(sumMoneyAmount(recognisedRevenueCents(orders.totalAmountCents))),
        );

      // 高峰時段. Same business-hour boundary as every other bucket here --
      // see the note in getOrderAnalytics for what UTC bucketing did to a
      // Taipei shop's numbers (#290).
      //
      // On the denominator: `tableCountCondition` counts tables that are not
      // soft-deleted, and deliberately does NOT also require `is_active`. That
      // differs from getDashboardData's tableStatus on purpose. tableStatus is
      // a live snapshot whose three figures must satisfy
      // total = occupied + available, so it counts only tables that can be
      // seated right now. This is a historical window, and `is_active` is a
      // current flag: a table parked in 維護中 today would otherwise vanish
      // from the denominator of a month it was serving customers throughout,
      // inflating that month's occupancy after the fact. What does matter is
      // that the two halves agree, and they do -- the numerator's join is
      // filtered by `isNull(tables.deletedAt)` and nothing more, so the rate
      // cannot exceed 100%.
      const peakHourExpr = strftimeFromUnixMs(
        "%H",
        orders.createdAt,
        await this.offsetMinutesFor(restaurantId),
      );
      const peakHours = await this.db
        .select({
          hour: sql<number>`CAST(${peakHourExpr} AS INTEGER)`,
          occupancyRate: sql<number>`
            ROUND(
              COUNT(DISTINCT ${orders.tableId}) * 100.0 /
              (SELECT COUNT(*) FROM tables WHERE ${tableCountCondition}),
              2
            )
          `,
        })
        .from(orders)
        .innerJoin(tables, eq(orders.tableId, tables.id))
        .where(and(...conditions, isNull(tables.deletedAt)))
        .groupBy(peakHourExpr)
        .orderBy(sql`CAST(${peakHourExpr} AS INTEGER)`);

      // 平均翻台時間
      const [{ averageTurnoverTime }] = await this.db
        .select({
          averageTurnoverTime: avg(tables.averageOccupancyMinutes),
        })
        .from(tables)
        .where(and(...tableConditions));

      return {
        tableUtilization: tableUtilization.map((table) => ({
          tableId: table.tableId,
          tableNumber: table.tableNumber,
          utilizationRate: Number(table.utilizationRate) || 0,
          averageOccupancyTime: table.averageOccupancyTime || 0,
          totalRevenue: Number(table.totalRevenue) || 0,
        })),
        peakHours: peakHours.map((hour) => ({
          hour: hour.hour,
          occupancyRate: Number(hour.occupancyRate) || 0,
        })),
        averageTurnoverTime: Number(averageTurnoverTime) || 0,
      };
    } catch (error) {
      this.handleError(error, "getTableAnalytics");
    }
  }

  // 取得儀表板資料
  async getDashboardData(restaurantId: string): Promise<DashboardData> {
    try {
      // If no restaurantId provided (e.g., system admin), return empty data
      if (!restaurantId) {
        return {
          summary: {
            todayRevenue: 0,
            todayOrders: 0,
            monthRevenue: 0,
            monthOrders: 0,
            growthRates: {
              revenueGrowth: 0,
              orderGrowth: 0,
            },
          },
          recentOrders: [],
          topSellingItems: [],
          tableStatus: {
            occupied: 0,
            available: 0,
            total: 0,
          },
        };
      }

      // One offset for every bucket in this dashboard: the day, the month and
      // the month it is compared against all have to be cut at the same
      // midnight, or the comparison is between two different calendars.
      const offsetMinutes = await this.offsetMinutesFor(restaurantId);
      const orderBusinessDate = dateFromUnixMs(orders.createdAt, offsetMinutes);
      const orderBusinessMonth = strftimeFromUnixMs(
        "%Y-%m",
        orders.createdAt,
        offsetMinutes,
      );
      const currentBusinessMonth = strftimeNow("%Y-%m", offsetMinutes);
      const previousBusinessMonth = strftimeNow(
        "%Y-%m",
        offsetMinutes,
        "start of month",
        "-1 month",
      );

      // 訂單數計非取消訂單；營收則依收款狀態（含已部分退款）判斷。
      // 履約狀態與收款狀態刻意分開，delivered 但尚未結帳的訂單仍算訂單，
      // 不算營收。

      // 今日營收和訂單數
      const todayStatsQuery = this.db
        .select({
          revenue: sumMoneyAmount(recognisedOrderRevenueCents()),
          orderCount: count(),
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            createdWithinDays(3),
            eq(orderBusinessDate, businessDateNow(offsetMinutes)),
            ne(orders.status, "cancelled"),
          ),
        );

      const todayRevenueQuery = this.db
        .select({
          revenue: sumMoneyAmount(recognisedOrderRevenueCents()),
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            createdWithinDays(3),
            eq(orderBusinessDate, businessDateNow(offsetMinutes)),
            revenueReportableOrder(),
          ),
        );

      // 本月營收和訂單數
      const monthStatsQuery = this.db
        .select({
          revenue: sumMoneyAmount(recognisedOrderRevenueCents()),
          orderCount: count(),
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            createdWithinDays(33),
            eq(orderBusinessMonth, currentBusinessMonth),
            ne(orders.status, "cancelled"),
          ),
        );

      const monthRevenueQuery = this.db
        .select({
          revenue: sumMoneyAmount(recognisedOrderRevenueCents()),
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            createdWithinDays(33),
            eq(orderBusinessMonth, currentBusinessMonth),
            revenueReportableOrder(),
          ),
        );

      // 上月資料（用於計算成長率）
      const lastMonthStatsQuery = this.db
        .select({
          revenue: sumMoneyAmount(recognisedOrderRevenueCents()),
          orderCount: count(),
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            createdWithinDays(65),
            eq(orderBusinessMonth, previousBusinessMonth),
            ne(orders.status, "cancelled"),
          ),
        );

      const lastMonthRevenueQuery = this.db
        .select({
          revenue: sumMoneyAmount(recognisedOrderRevenueCents()),
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            createdWithinDays(65),
            eq(orderBusinessMonth, previousBusinessMonth),
            revenueReportableOrder(),
          ),
        );

      // 最近訂單
      const recentOrdersQuery = this.db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          status: orders.status,
          totalAmount: moneyAmountExpression(orders.totalAmountCents),
          customerInfo: orders.customerInfo,
          tableNumber: tables.number,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .leftJoin(tables, eq(orders.tableId, tables.id))
        .where(eq(orders.restaurantId, restaurantId))
        .orderBy(desc(orders.createdAt))
        .limit(10);

      // 熱銷商品 — 計非取消訂單即可（不限定 paid，否則剛出餐的熱賣品都會被排除）
      const topSellingItemsQuery = this.db
        .select({
          itemId: menuItems.id,
          itemName: menuItems.name,
          quantity: sum(orderItems.quantity),
          revenue: sumMoneyAmount(
            recognisedRevenueCents(orderItems.totalPriceCents),
          ),
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .innerJoin(menuItems, eq(orderItems.menuItemId, menuItems.id))
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            createdWithinDays(33),
            eq(orderBusinessMonth, currentBusinessMonth),
            ne(orders.status, "cancelled"),
          ),
        )
        .groupBy(menuItems.id, menuItems.name)
        .orderBy(desc(sum(orderItems.quantity)))
        .limit(5);

      // 桌子狀態
      // The owner overview renders this as `occupied/total` with an "N 可用"
      // subtitle, so the three numbers have to satisfy total = occupied +
      // available. That only holds if every one of them counts the same
      // population: tables that exist (not soft-deleted) *and* can actually be
      // seated (is_active). A table parked in 維護中 sets is_active = 0 without
      // being deleted (TableSetupTab writes `isActive: status !== "maintenance"`),
      // and leaving it in `total` alone reproduces the very symptom #272 was
      // filed about — "0/4" for a shop with one usable table.
      const tableStatusQuery = this.db
        .select({
          total: count(),
          occupied: sum(
            sql<number>`CASE WHEN ${tables.isOccupied} THEN 1 ELSE 0 END`,
          ),
          available: sum(
            sql<number>`CASE WHEN NOT ${tables.isOccupied} THEN 1 ELSE 0 END`,
          ),
        })
        .from(tables)
        .where(
          and(
            eq(tables.restaurantId, restaurantId),
            isNull(tables.deletedAt),
            eq(tables.isActive, true),
          ),
        );

      // 九筆查詢彼此獨立（沒有任何一筆吃另一筆的結果），所以走一次 db.batch()
      // 而不是九個 await。D1 主庫在 APAC、Worker 卻跑在使用者落點的 colo，
      // 單一 `SELECT 1` 實測 113ms（`/api/v1/system/health` 自報），序列化的話
      // 光這個函式就是九個來回。batch 把它壓成一次。
      const [
        [todayStats],
        [todayRevenueRow],
        [monthStats],
        [monthRevenueRow],
        [lastMonthStats],
        [lastMonthRevenueRow],
        recentOrders,
        topSellingItems,
        [tableStatus],
      ] = await this.db.batch([
        todayStatsQuery,
        todayRevenueQuery,
        monthStatsQuery,
        monthRevenueQuery,
        lastMonthStatsQuery,
        lastMonthRevenueQuery,
        recentOrdersQuery,
        topSellingItemsQuery,
        tableStatusQuery,
      ]);

      // 計算成長率 — 營收成長率用已結帳的營收，訂單成長率用非取消訂單數
      const revenueGrowth = this.calculateGrowthRate(
        Number(monthRevenueRow?.revenue) || 0,
        Number(lastMonthRevenueRow?.revenue) || 0,
      );
      const orderGrowth = this.calculateGrowthRate(
        monthStats.orderCount,
        lastMonthStats.orderCount,
      );

      return {
        summary: {
          todayRevenue: Number(todayRevenueRow?.revenue) || 0,
          todayOrders: todayStats.orderCount,
          monthRevenue: Number(monthRevenueRow?.revenue) || 0,
          monthOrders: monthStats.orderCount,
          growthRates: {
            revenueGrowth,
            orderGrowth,
          },
        },
        recentOrders: recentOrders.map((order) => ({
          id: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          totalAmount: order.totalAmount,
          customerInfo: order.customerInfo,
          tableNumber: order.tableNumber,
          createdAt: order.createdAt,
        })),
        topSellingItems: topSellingItems.map((item) => ({
          itemId: item.itemId,
          itemName: item.itemName,
          quantity: Number(item.quantity) || 0,
          revenue: Number(item.revenue) || 0,
        })),
        tableStatus: {
          occupied: Number(tableStatus.occupied) || 0,
          available: Number(tableStatus.available) || 0,
          total: tableStatus.total,
        },
      };
    } catch (error) {
      this.handleError(error, "getDashboardData");
    }
  }

  // 輔助函數：生成日期分組 SQL
  private getDateGroupSQL(groupBy: string, offsetMinutes: number) {
    switch (groupBy) {
      case "day":
        return dateFromUnixMs(orders.createdAt, offsetMinutes);
      case "week":
        return strftimeFromUnixMs("%Y-W%W", orders.createdAt, offsetMinutes);
      case "month":
        return strftimeFromUnixMs("%Y-%m", orders.createdAt, offsetMinutes);
      case "year":
        return strftimeFromUnixMs("%Y", orders.createdAt, offsetMinutes);
      default:
        return dateFromUnixMs(orders.createdAt, offsetMinutes);
    }
  }

  // 輔助函數：計算成長率
  private calculateGrowthRate(current: number, previous: number): number {
    if (previous === 0) return current > 0 ? 100 : 0;
    return Math.round(((current - previous) / previous) * 100 * 100) / 100;
  }

  /** Collapses SQL's (date, currency) groups into one date response. */
  private toRevenueData(rows: RevenueDataRow[]): RevenueData[] {
    const byDate = new Map<
      string,
      {
        revenue: MoneyByCurrency;
        averageOrderValue: MoneyByCurrency;
        orderCount: number;
      }
    >();

    for (const row of rows) {
      const bucket = byDate.get(row.date) ?? {
        revenue: [],
        averageOrderValue: [],
        orderCount: 0,
      };
      bucket.revenue.push({
        currency: row.currency,
        amountCents: Number(row.revenueCents) || 0,
      });
      bucket.averageOrderValue.push({
        currency: row.currency,
        amountCents: roundToCurrencyCents(
          Number(row.averageOrderValueCents) || 0,
          row.currency,
        ),
      });
      bucket.orderCount += Number(row.orderCount) || 0;
      byDate.set(row.date, bucket);
    }

    return Array.from(byDate, ([date, bucket]) => ({
      date,
      revenue: this.sortMoneyByCurrency(bucket.revenue),
      orderCount: bucket.orderCount,
      averageOrderValue: this.sortMoneyByCurrency(bucket.averageOrderValue),
    }));
  }

  private sortMoneyByCurrency(entries: MoneyByCurrency): MoneyByCurrency {
    const sortOrder: Record<CurrencyCode, number> = { TWD: 0, MYR: 1, VND: 2 };
    return [...entries].sort(
      (left, right) => sortOrder[left.currency] - sortOrder[right.currency],
    );
  }

  private toMoneyByCurrency<T extends { currency: CurrencyCode }>(
    rows: T[],
    amountCents: (row: T) => number,
  ): MoneyByCurrency {
    return this.sortMoneyByCurrency(
      rows.map((row) => ({
        currency: row.currency,
        amountCents: amountCents(row),
      })),
    );
  }

  /** A prior value of zero has no meaningful percentage baseline. */
  private growthAgainst(current: number, previous: number): number {
    if (previous <= 0) return 0;
    return Math.round(((current - previous) / previous) * 10000) / 100;
  }

  private sumMoneyByCurrency(buckets: MoneyByCurrency[]): MoneyByCurrency {
    const totals = new Map<CurrencyCode, number>();
    for (const bucket of buckets) {
      for (const entry of bucket) {
        totals.set(
          entry.currency,
          (totals.get(entry.currency) ?? 0) + entry.amountCents,
        );
      }
    }
    return this.sortMoneyByCurrency(
      Array.from(totals, ([currency, amountCents]) => ({
        currency,
        amountCents,
      })),
    );
  }

  private subtractMoneyByCurrency(
    minuend: MoneyByCurrency,
    subtrahend: MoneyByCurrency,
  ): MoneyByCurrency {
    const deductions = new Map(
      subtrahend.map(({ currency, amountCents }) => [currency, amountCents]),
    );
    return this.sortMoneyByCurrency(
      minuend.map(({ currency, amountCents }) => ({
        currency,
        amountCents: amountCents - (deductions.get(currency) ?? 0),
      })),
    );
  }

  /**
   * Legacy consumers of the richer report objects still use major-unit scalar
   * fields. They are valid only for a restaurant-scoped query; fail rather
   * than silently reintroducing a cross-currency cents sum.
   */
  private singleCurrencyMajor(entries: MoneyByCurrency): number {
    if (entries.length === 0) return 0;
    if (entries.length !== 1) {
      throw new Error(
        "A scalar money value cannot represent multiple currencies",
      );
    }
    return entries[0].amountCents / 100;
  }

  // 輔助函數：添加對比資料
  private async addComparisonData(
    revenueData: RevenueDataRow[],
    filters: AnalyticsFilters,
  ): Promise<RevenueData[]> {
    const comparisonByDate = await this.getComparisonRevenueByDate(
      filters,
      revenueData,
    );

    return this.toRevenueData(revenueData).map((item) => {
      const previousRevenue = comparisonByDate.get(item.date) ?? [];
      return {
        ...item,
        comparison: {
          previousRevenue,
          growthRate: item.revenue.map((current) => ({
            currency: current.currency,
            percentage: this.calculateGrowthRate(
              current.amountCents,
              previousRevenue.find(
                (previous) => previous.currency === current.currency,
              )?.amountCents ?? 0,
            ),
          })),
        },
      };
    });
  }

  /**
   * Financial summary totals intentionally use the complete filter window,
   * not the limited chart buckets returned by getRevenueAnalytics().
   */
  private async getRevenueTotalsByCurrency(filters: AnalyticsFilters): Promise<{
    revenue: MoneyByCurrency;
    averageOrderValue: MoneyByCurrency;
    orderCount: number;
  }> {
    const { restaurantId, dateFrom, dateTo } = filters;
    const baseConditions = [];
    if (restaurantId)
      baseConditions.push(eq(orders.restaurantId, restaurantId));
    if (dateFrom)
      baseConditions.push(gte(orders.createdAt, new Date(dateFrom)));
    if (dateTo) baseConditions.push(lte(orders.createdAt, new Date(dateTo)));
    baseConditions.push(revenueReportableOrder());

    const currency = displayRestaurantCurrencySql(restaurants.settings);
    const rows = await this.db
      .select({
        currency,
        revenueCents: sumOrderRevenueCents(),
        orderCount: count(),
      })
      .from(orders)
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(and(...baseConditions))
      .groupBy(currency);

    const revenue = this.sortMoneyByCurrency(
      rows.map((row) => ({
        currency: row.currency,
        amountCents: Number(row.revenueCents) || 0,
      })),
    );
    return {
      revenue,
      averageOrderValue: this.sortMoneyByCurrency(
        rows.map((row) => ({
          currency: row.currency,
          amountCents:
            row.orderCount > 0
              ? roundToCurrencyCents(
                  (Number(row.revenueCents) || 0) / row.orderCount,
                  row.currency,
                )
              : 0,
        })),
      ),
      orderCount: rows.reduce(
        (total, row) => total + (Number(row.orderCount) || 0),
        0,
      ),
    };
  }

  /** Sum the tax already carried inside recognised order totals. */
  private async getTaxTotal(
    filters: AnalyticsFilters,
  ): Promise<MoneyByCurrency> {
    const { restaurantId, dateFrom, dateTo } = filters;
    const conditions = [];
    if (restaurantId) conditions.push(eq(orders.restaurantId, restaurantId));
    if (dateFrom) conditions.push(gte(orders.createdAt, new Date(dateFrom)));
    if (dateTo) conditions.push(lte(orders.createdAt, new Date(dateTo)));
    // A partial refund does not record the tax portion that was reversed, so
    // this aggregate intentionally stays on fully-settled orders until that
    // information is persisted instead of overstating tax with the full value.
    conditions.push(revenueRecognisedOrder());

    const currency = displayRestaurantCurrencySql(restaurants.settings);
    const rows = await this.db
      .select({
        currency,
        taxCents: sql<number>`coalesce(sum(${orders.taxAmountCents}), 0)`,
      })
      .from(orders)
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(and(...conditions))
      .groupBy(currency);
    return this.sortMoneyByCurrency(
      rows.map((row) => ({
        currency: row.currency,
        amountCents: Number(row.taxCents) || 0,
      })),
    );
  }

  private async getComparisonRevenueByDate(
    filters: AnalyticsFilters,
    revenueData: RevenueDataRow[],
  ): Promise<Map<string, MoneyByCurrency>> {
    if (revenueData.length === 0) return new Map();

    const {
      restaurantId,
      dateFrom,
      dateTo,
      groupBy = "day",
      limit = defaultBucketLimit(filters),
    } = filters;
    const queryLimit = restaurantId ? limit : limit * 3;
    const conditions = [];
    if (restaurantId) {
      conditions.push(eq(orders.restaurantId, restaurantId));
    }
    conditions.push(revenueReportableOrder());

    if (dateFrom && dateTo) {
      const dateRange = this.getPreviousDateRange(dateFrom, dateTo);
      if (dateRange) {
        conditions.push(gte(orders.createdAt, dateRange.dateFrom));
        conditions.push(lt(orders.createdAt, dateRange.dateToExclusive));

        const shiftedDateGroupSql = this.getShiftedDateGroupSQL(
          groupBy,
          dateRange.spanMs,
          await this.offsetMinutesFor(restaurantId),
        );

        const currency = displayRestaurantCurrencySql(restaurants.settings);
        const comparisonData = await this.db
          .select({
            date: sql<string>`${shiftedDateGroupSql}`,
            currency,
            revenueCents: sumOrderRevenueCents(),
          })
          .from(orders)
          .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
          .where(and(...conditions))
          .groupBy(sql`${shiftedDateGroupSql}`, currency)
          .orderBy(desc(sql`${shiftedDateGroupSql}`), currency)
          .limit(queryLimit);

        return this.moneyByDate(comparisonData);
      }
    }

    const dateGroupSql = this.getDateGroupSQL(
      groupBy,
      await this.offsetMinutesFor(restaurantId),
    );
    const priorBuckets = revenueData.map((item) =>
      this.getPreviousBucketDate(item.date, groupBy),
    );
    // One bound JSON value: D1 allows 100 parameters and there can be more
    // buckets than that.
    conditions.push(
      sql`${dateGroupSql} IN (SELECT value FROM json_each(${JSON.stringify(priorBuckets)}))`,
    );

    const currency = displayRestaurantCurrencySql(restaurants.settings);
    const comparisonData = await this.db
      .select({
        date: sql<string>`${dateGroupSql}`,
        currency,
        revenueCents: sumOrderRevenueCents(),
      })
      .from(orders)
      .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
      .where(and(...conditions))
      .groupBy(sql`${dateGroupSql}`, currency)
      .orderBy(desc(sql`${dateGroupSql}`), currency)
      .limit(queryLimit);

    const priorRevenueByDate = this.moneyByDate(comparisonData);

    return new Map(
      revenueData.map((item) => [
        item.date,
        priorRevenueByDate.get(
          this.getPreviousBucketDate(item.date, groupBy),
        ) ?? [],
      ]),
    );
  }

  private moneyByDate(
    rows: RevenueComparisonRow[],
  ): Map<string, MoneyByCurrency> {
    const byDate = new Map<string, MoneyByCurrency>();
    for (const row of rows) {
      const entries = byDate.get(row.date) ?? [];
      entries.push({
        currency: row.currency,
        amountCents: Number(row.revenueCents) || 0,
      });
      byDate.set(row.date, entries);
    }
    for (const [date, entries] of byDate) {
      byDate.set(date, this.sortMoneyByCurrency(entries));
    }
    return byDate;
  }

  private getPreviousDateRange(
    dateFrom: string,
    dateTo: string,
  ): { dateFrom: Date; dateToExclusive: Date; spanMs: number } | undefined {
    const fromMs = new Date(dateFrom).getTime();
    const toMs = new Date(dateTo).getTime();
    const span = toMs - fromMs;
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || span < 0) {
      return undefined;
    }

    return {
      dateFrom: new Date(fromMs - span),
      dateToExclusive: new Date(fromMs),
      spanMs: span,
    };
  }

  private getShiftedDateGroupSQL(
    groupBy: NonNullable<AnalyticsFilters["groupBy"]>,
    shiftMs: number,
    offsetMinutes: number,
  ): SQL {
    const shiftedDateSql = sql`(${orders.createdAt} + ${shiftMs})`;

    switch (groupBy) {
      case "day":
        return dateFromUnixMs(shiftedDateSql, offsetMinutes);
      case "week":
        return strftimeFromUnixMs("%Y-W%W", shiftedDateSql, offsetMinutes);
      case "month":
        return strftimeFromUnixMs("%Y-%m", shiftedDateSql, offsetMinutes);
      case "year":
        return strftimeFromUnixMs("%Y", shiftedDateSql, offsetMinutes);
    }
  }

  private getPreviousBucketDate(
    value: string,
    groupBy: NonNullable<AnalyticsFilters["groupBy"]>,
  ): string {
    const date = this.parseAnalyticsDate(value);

    switch (groupBy) {
      case "day":
        date.setUTCDate(date.getUTCDate() - 1);
        break;
      case "week":
        date.setUTCDate(date.getUTCDate() - 7);
        break;
      case "month":
        date.setUTCMonth(date.getUTCMonth() - 1);
        break;
      case "year":
        date.setUTCFullYear(date.getUTCFullYear() - 1);
        break;
    }

    return this.formatAnalyticsDate(date, groupBy);
  }

  // 取得效能分析 (Referenced in API routes)
  async getPerformanceAnalytics(filters: AnalyticsFilters): Promise<{
    orderProcessingTime: number;
    kitchenEfficiency: number;
    tableUtilization: number;
    customerSatisfaction: number;
    trends: Array<{
      date: string;
      revenue: MoneyByCurrency;
      orderCount: number;
      averageOrderValue: MoneyByCurrency;
    }>;
  }> {
    try {
      const { restaurantId, dateFrom, dateTo } = filters;
      const conditions = [];
      if (restaurantId) conditions.push(eq(orders.restaurantId, restaurantId));
      if (dateFrom) conditions.push(gte(orders.createdAt, new Date(dateFrom)));
      if (dateTo) conditions.push(lte(orders.createdAt, new Date(dateTo)));

      const performanceData = await this.getPerformanceReport(restaurantId!, {
        dateFrom,
        dateTo,
      });
      const revenueData = await this.getRevenueAnalytics({
        ...filters,
        restaurantId,
        groupBy: filters.groupBy ?? "day",
      });

      return {
        ...performanceData,
        trends: revenueData.map((item) => ({
          date: item.date,
          revenue: item.revenue,
          orderCount: item.orderCount,
          averageOrderValue: item.averageOrderValue,
        })),
      };
    } catch (error) {
      this.handleError(error, "getPerformanceAnalytics");
    }
  }

  // 取得實時儀表板資料 (Referenced in API routes)
  //
  // `dashboard` 是這裡本來就要查的那份 DashboardData，順手回傳出去。
  // 呼叫端（AnalyticsService.getRealtimeData）以前會自己再查一次同一份資料，
  // 等於整組九筆查詢跑兩遍。回傳它就不必再查。
  async getRealtimeDashboard(restaurantId: string): Promise<{
    activeOrders: number;
    kitchenQueue: number;
    averageWaitTime: number;
    occupiedTables: number;
    todayRevenue: number;
    dashboard: DashboardData;
    alerts: Array<{ type: string; severity: string; message: string }>;
  }> {
    try {
      // 活躍訂單數
      const activeOrdersQuery = this.db
        .select({ activeOrders: count() })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            sql`${orders.status} IN ('confirmed', 'preparing', 'ready')`,
          ),
        );

      // 廚房隊列
      const kitchenQueueQuery = this.db
        .select({ kitchenQueue: count() })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            eq(orders.status, "preparing"),
          ),
        );

      // 平均等待時間 (基於最近完成的訂單)
      const averageWaitTimeQuery = this.db
        .select({
          averageWaitTime: avg(
            sql<number>`
              CASE
                WHEN ${orders.readyAt} IS NOT NULL AND ${orders.createdAt} IS NOT NULL
                THEN ${unixMsDiffMinutes(orders.readyAt, orders.createdAt)}
                ELSE NULL
              END
            `,
          ),
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            inArray(orders.status, FULFILLED_ORDER_STATUSES),
            gte(orders.createdAt, sql`(unixepoch('now', '-2 hours') * 1000)`),
          ),
        );

      // dashboard 與這三筆彼此不相依，兩批同時發出去而不是排隊等。
      const [
        dashboardData,
        [[{ activeOrders }], [{ kitchenQueue }], [{ averageWaitTime }]],
      ] = await Promise.all([
        this.getDashboardData(restaurantId),
        this.db.batch([
          activeOrdersQuery,
          kitchenQueueQuery,
          averageWaitTimeQuery,
        ]),
      ]);

      return {
        dashboard: dashboardData,
        activeOrders,
        kitchenQueue,
        averageWaitTime: Number(averageWaitTime) || 0,
        occupiedTables: dashboardData.tableStatus.occupied,
        todayRevenue: dashboardData.summary.todayRevenue,
        alerts: [
          ...(Number(averageWaitTime) > 30
            ? [
                {
                  type: "performance",
                  severity: "warning",
                  message: "Average wait time is above 30 minutes",
                },
              ]
            : []),
          ...(kitchenQueue > 10
            ? [
                {
                  type: "operations",
                  severity: "warning",
                  message: "Kitchen queue has more than 10 active orders",
                },
              ]
            : []),
          ...(dashboardData.tableStatus.total > 0 &&
          dashboardData.tableStatus.occupied / dashboardData.tableStatus.total >
            0.9
            ? [
                {
                  type: "capacity",
                  severity: "info",
                  message: "Table occupancy is above 90%",
                },
              ]
            : []),
        ],
      };
    } catch (error) {
      this.handleError(error, "getRealtimeDashboard");
    }
  }

  // 取得詳細效能分析 (Referenced in API routes)
  async getDetailedPerformanceAnalytics(filters: AnalyticsFilters): Promise<{
    overview: {
      totalOrders: number;
      completionRate: number;
      averageOrderValue: MoneyByCurrency;
    };
    kitchenMetrics: {
      averagePreparationTime: number;
      efficiency: number;
    };
    serviceMetrics: {
      orderProcessingTime: number;
      tableUtilization: number;
    };
    customerMetrics: {
      satisfaction: number;
      totalCustomers: number;
    };
    recommendations: string[];
  }> {
    try {
      const { restaurantId } = filters;
      const performanceData = await this.getPerformanceReport(
        restaurantId!,
        filters,
      );
      const orderAnalytics = await this.getOrderAnalytics(filters);
      const customerAnalytics = await this.getCustomerAnalytics(filters);

      return {
        overview: {
          totalOrders: orderAnalytics.totalOrders,
          completionRate: orderAnalytics.conversionRate,
          averageOrderValue: orderAnalytics.averageOrderValue,
        },
        kitchenMetrics: {
          averagePreparationTime: orderAnalytics.averagePreparationTime,
          efficiency: performanceData.kitchenEfficiency,
        },
        serviceMetrics: {
          orderProcessingTime: performanceData.orderProcessingTime,
          tableUtilization: performanceData.tableUtilization,
        },
        customerMetrics: {
          satisfaction: performanceData.customerSatisfaction,
          totalCustomers: customerAnalytics.totalCustomers,
        },
        recommendations: performanceData.recommendations,
      };
    } catch (error) {
      this.handleError(error, "getDetailedPerformanceAnalytics");
    }
  }

  // 取得店主儀表板資料 (Referenced in API routes)
  async getOwnerDashboard(
    restaurantId: string,
    filters: AnalyticsFilters,
  ): Promise<{
    financialSummary: {
      monthRevenue: number;
      todayRevenue: number;
      revenueGrowth: number;
      averageOrderValue: number;
    };
    operationalMetrics: {
      totalOrders: number;
      tableUtilization: number;
      occupiedTables: number;
      availableTables: number;
    };
    staffPerformance: {
      averageServiceTime: number;
      staffEfficiency: number;
    };
    customerInsights: {
      totalCustomers: number;
      newCustomers: number;
      returningCustomers: number;
      customerLifetimeValue: number;
    };
    businessTrends: RevenueData[];
  }> {
    try {
      const scope = { ...filters, restaurantId };
      const [dashboardData, revenueData, customerAnalytics, tableAnalytics] =
        await Promise.all([
          this.getDashboardData(restaurantId),
          this.getRevenueAnalytics(scope),
          this.getCustomerAnalytics(scope),
          this.getTableAnalytics(scope),
        ]);
      return {
        financialSummary: {
          monthRevenue: dashboardData.summary.monthRevenue,
          todayRevenue: dashboardData.summary.todayRevenue,
          revenueGrowth: dashboardData.summary.growthRates.revenueGrowth,
          averageOrderValue: this.singleCurrencyMajor(
            revenueData[0]?.averageOrderValue ?? [],
          ),
        },
        operationalMetrics: {
          totalOrders: dashboardData.summary.monthOrders,
          tableUtilization: tableAnalytics.averageTurnoverTime,
          occupiedTables: dashboardData.tableStatus.occupied,
          availableTables: dashboardData.tableStatus.available,
        },
        staffPerformance: {
          // Staff-level tracking is not present in the current schema.
          averageServiceTime: 0,
          staffEfficiency: 0,
        },
        customerInsights: {
          totalCustomers: customerAnalytics.totalCustomers,
          newCustomers: customerAnalytics.newCustomers,
          returningCustomers: customerAnalytics.returningCustomers,
          // This method always receives a concrete restaurant id, so the
          // legacy scalar owner dashboard remains sound.
          customerLifetimeValue: this.singleCurrencyMajor(
            customerAnalytics.customerLifetimeValue,
          ),
        },
        businessTrends: revenueData.slice(-30), // Last 30 data points
      };
    } catch (error) {
      this.handleError(error, "getOwnerDashboard");
    }
  }

  // 取得財務報告 (Referenced in API routes)
  async getFinancialReport(filters: AnalyticsFilters): Promise<{
    summary: {
      totalRevenue: MoneyByCurrency;
      totalOrders: number;
      averageOrderValue: MoneyByCurrency;
      taxAmount: MoneyByCurrency;
      netRevenue: MoneyByCurrency;
      previousPeriodRevenue: MoneyByCurrency;
      growthRate: GrowthRateByCurrency;
    };
    revenueBreakdown: {
      byDay: RevenueData[];
      byCategory: MenuAnalytics["categoryPerformance"];
      topItems: MenuAnalytics["popularItems"];
    };
    expenseAnalysis: {
      totalExpenses: number;
      expenseCategories: unknown[];
    };
    profitability: {
      grossProfit: number;
      netProfit: number;
      profitMargin: number;
    };
    projections: Array<{
      date: string;
      projectedRevenue: MoneyByCurrency;
      basis: string;
    }>;
  }> {
    try {
      const [revenueData, menuAnalytics, totals, taxAmount] = await Promise.all(
        [
          this.getRevenueAnalytics(filters),
          this.getMenuAnalytics(filters),
          this.getRevenueTotalsByCurrency(filters),
          this.getTaxTotal(filters),
        ],
      );
      const totalRevenue = totals.revenue;
      const totalOrders = totals.orderCount;
      const projections = this.buildRevenueProjections(revenueData);

      // Period-over-period growth: build a same-length prior window
      // immediately preceding the current one and compare revenue.
      let growthRate: GrowthRateByCurrency = totalRevenue.map(
        ({ currency }) => ({
          currency,
          percentage: 0,
        }),
      );
      let previousPeriodRevenue: MoneyByCurrency = [];
      if (filters.dateFrom && filters.dateTo) {
        const fromMs = new Date(filters.dateFrom).getTime();
        const toMs = new Date(filters.dateTo).getTime();
        const span = toMs - fromMs;
        if (span > 0) {
          const priorTotals = await this.getRevenueTotalsByCurrency({
            ...filters,
            dateFrom: new Date(fromMs - span).toISOString(),
            dateTo: new Date(fromMs).toISOString(),
          });
          previousPeriodRevenue = priorTotals.revenue;
          growthRate = totalRevenue.map((current) => ({
            currency: current.currency,
            percentage: this.growthAgainst(
              current.amountCents,
              priorTotals.revenue.find(
                (prior) => prior.currency === current.currency,
              )?.amountCents ?? 0,
            ),
          }));
        }
      }

      return {
        summary: {
          totalRevenue,
          totalOrders,
          averageOrderValue: totals.averageOrderValue,
          taxAmount,
          // totalRevenue is gross (tax_amount_cents is part of the order
          // total), so net is what the restaurant keeps once tax is handed on.
          netRevenue: this.subtractMoneyByCurrency(totalRevenue, taxAmount),
          previousPeriodRevenue,
          growthRate,
        },
        revenueBreakdown: {
          byDay: revenueData,
          byCategory: menuAnalytics.categoryPerformance,
          topItems: menuAnalytics.popularItems.slice(0, 10),
        },
        expenseAnalysis: {
          // Expense data is not modeled yet; keep this section explicit.
          totalExpenses: 0,
          expenseCategories: [],
        },
        profitability: {
          // TODO: Compute once cost/expense tracking is modeled. Leave at 0
          // rather than echoing revenue, which would imply a 100% margin.
          grossProfit: 0,
          netProfit: 0,
          profitMargin: 0,
        },
        projections,
      };
    } catch (error) {
      this.handleError(error, "getFinancialReport");
    }
  }

  private buildRevenueProjections(revenueData: RevenueData[]): Array<{
    date: string;
    projectedRevenue: MoneyByCurrency;
    basis: string;
  }> {
    if (revenueData.length === 0) return [];

    const ordered = [...revenueData].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    const recent = ordered.slice(-7);
    const revenueByCurrency = this.sumMoneyByCurrency(
      recent.map((item) => item.revenue),
    ).map(({ currency, amountCents }) => ({
      currency,
      amountCents: roundToCurrencyCents(amountCents / recent.length, currency),
    }));
    const lastDate = this.parseAnalyticsDate(ordered[ordered.length - 1].date);

    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(lastDate);
      date.setDate(date.getDate() + index + 1);

      return {
        date: date.toISOString().slice(0, 10),
        projectedRevenue: revenueByCurrency,
        basis: `${recent.length}-period moving average`,
      };
    });
  }

  private parseAnalyticsDate(value: string): Date {
    const weekMatch = /^(?<year>\d{4})-W(?<week>\d{2})$/.exec(value);
    if (weekMatch?.groups) {
      return this.parseSqliteWeekDate(
        Number(weekMatch.groups.year),
        Number(weekMatch.groups.week),
      );
    }

    const normalized = /^\d{4}$/.test(value)
      ? `${value}-01-01`
      : /^\d{4}-\d{2}$/.test(value)
        ? `${value}-01`
        : value;
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }

  private parseSqliteWeekDate(year: number, week: number): Date {
    const yearStart = new Date(Date.UTC(year, 0, 1));
    if (week === 0) return yearStart;

    const firstMonday = new Date(yearStart);
    const day = firstMonday.getUTCDay();
    firstMonday.setUTCDate(
      firstMonday.getUTCDate() + (day === 1 ? 0 : (8 - day) % 7),
    );
    firstMonday.setUTCDate(firstMonday.getUTCDate() + (week - 1) * 7);
    return firstMonday;
  }

  private formatAnalyticsDate(
    date: Date,
    groupBy: NonNullable<AnalyticsFilters["groupBy"]>,
  ): string {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");

    switch (groupBy) {
      case "day":
        return `${year}-${month}-${day}`;
      case "week": {
        const week = this.getSqliteWeekNumber(date);
        return `${year}-W${String(week).padStart(2, "0")}`;
      }
      case "month":
        return `${year}-${month}`;
      case "year":
        return String(year);
    }
  }

  private getSqliteWeekNumber(date: Date): number {
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const firstMonday = new Date(yearStart);
    const day = firstMonday.getUTCDay();
    firstMonday.setUTCDate(
      firstMonday.getUTCDate() + (day === 1 ? 0 : (8 - day) % 7),
    );

    if (date < firstMonday) return 0;
    return (
      Math.floor(
        (date.getTime() - firstMonday.getTime()) / (7 * 24 * 60 * 60 * 1000),
      ) + 1
    );
  }

  // 取得效能報告
  async getPerformanceReport(
    restaurantId: string,
    dateRange: DateRange,
  ): Promise<{
    orderProcessingTime: number;
    kitchenEfficiency: number;
    tableUtilization: number;
    customerSatisfaction: number;
    recommendations: string[];
  }> {
    try {
      const { dateFrom, dateTo } = dateRange;
      const conditions = [eq(orders.restaurantId, restaurantId)];

      if (dateFrom) conditions.push(gte(orders.createdAt, new Date(dateFrom)));
      if (dateTo) conditions.push(lte(orders.createdAt, new Date(dateTo)));

      // 訂單處理時間
      const [{ avgProcessingTime }] = await this.db
        .select({
          avgProcessingTime: avg(
            sql<number>`
              CASE 
                WHEN ${orders.readyAt} IS NOT NULL AND ${orders.createdAt} IS NOT NULL 
                THEN ${unixMsDiffMinutes(orders.readyAt, orders.createdAt)}
                ELSE NULL 
              END
            `,
          ),
        })
        .from(orders)
        .where(
          and(...conditions, inArray(orders.status, FULFILLED_ORDER_STATUSES)),
        );

      // 廚房效率（實際準備時間 vs 預估準備時間）
      const [{ kitchenEfficiency }] = await this.db
        .select({
          kitchenEfficiency: avg(
            sql<number>`
              CASE 
                WHEN ${orders.actualPrepTime} > 0 AND ${orders.estimatedPrepTime} > 0
                THEN (${orders.estimatedPrepTime} * 100.0 / ${orders.actualPrepTime})
                ELSE NULL
              END
            `,
          ),
        })
        .from(orders)
        .where(
          and(...conditions, inArray(orders.status, FULFILLED_ORDER_STATUSES)),
        );

      // 桌子使用率
      const [{ tableUtilization }] = await this.db
        .select({
          tableUtilization: avg(
            sql<number>`
              CASE 
                WHEN ${tables.totalUsage} > 0 
                THEN (${tables.totalUsage} * ${tables.averageOccupancyMinutes}) / (24.0 * 60) * 100
                ELSE 0 
              END
            `,
          ),
        })
        .from(tables)
        .where(
          and(eq(tables.restaurantId, restaurantId), isNull(tables.deletedAt)),
        );

      // 顧客滿意度（基於評分）
      const [{ customerSatisfaction }] = await this.db
        .select({
          customerSatisfaction: avg(orders.rating),
        })
        .from(orders)
        .where(and(...conditions, sql`${orders.rating} IS NOT NULL`));

      // 生成建議
      const recommendations = [];
      if ((Number(avgProcessingTime) || 0) > 30) {
        recommendations.push(
          "Consider optimizing kitchen workflow to reduce order processing time",
        );
      }
      if ((Number(kitchenEfficiency) || 100) < 80) {
        recommendations.push(
          "Review preparation time estimates and kitchen processes",
        );
      }
      if ((Number(tableUtilization) || 0) < 50) {
        recommendations.push(
          "Improve table management to increase utilization rate",
        );
      }
      if ((Number(customerSatisfaction) || 5) < 4) {
        recommendations.push(
          "Focus on improving customer service and food quality",
        );
      }

      return {
        orderProcessingTime: Number(avgProcessingTime) || 0,
        kitchenEfficiency: Number(kitchenEfficiency) || 100,
        tableUtilization: Number(tableUtilization) || 0,
        customerSatisfaction: Number(customerSatisfaction) || 0,
        recommendations,
      };
    } catch (error) {
      this.handleError(error, "getPerformanceReport");
    }
  }
}
