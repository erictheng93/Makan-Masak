import { defineStore } from "pinia";
import { ref, computed, readonly } from "vue";
import type { DashboardStats, ChartData, OrderStatus } from "@/types";
import { api } from "@/services/api";
import { useAuthStore } from "./auth";
import { useCurrency } from "@/composables/useCurrency";
import { t } from "@/i18n";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

type AnalyticsPeriod = "daily" | "weekly" | "monthly";
type TopMenuItemsPeriod = "today" | "week" | "month";
type AnalyticsGroupBy = "day" | "week" | "month";
type RevenueAnalyticsPoint = {
  label?: string;
  date?: string;
  week?: string;
  month?: string;
  year?: string;
  value?: number;
  /** One entry per currency, in cents — never a scalar (#407). */
  revenue?: Array<{ currency: string; amountCents: number }>;
  orderCount?: number;
  orders?: number;
};
type ProductAnalyticsPoint = {
  name?: string;
  itemName?: string;
  count?: number;
  quantity?: number;
  orders?: number;
  revenue?: number;
};
type ProductAnalyticsPayload =
  | { popularItems?: ProductAnalyticsPoint[] }
  | ProductAnalyticsPoint[];

export type AnalyticsDashboardPayload = {
  summary: {
    todayRevenue: number;
    todayOrders: number;
    /** Both absent from an API older than this dashboard. */
    completedOrders?: number;
    averageOrderValue?: number;
    monthRevenue: number;
    monthOrders: number;
    growthRates: { revenueGrowth: number | null; orderGrowth: number | null };
  };
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    status: OrderStatus;
    totalAmount: number;
    tableNumber: string | null;
    createdAt: string;
  }>;
  topSellingItems: Array<{
    itemId: number;
    itemName: string;
    quantity: number;
    revenue: number;
  }>;
  tableStatus: { occupied: number; available: number; total: number };
};

export type DashboardRecentOrder = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  total: number;
  tableNumber: string;
  createdAt: string;
};

export function mapDashboardPayload(
  payload: AnalyticsDashboardPayload,
): DashboardStats {
  const { summary } = payload;

  return {
    todayOrders: summary.todayOrders,
    todayRevenue: summary.todayRevenue,
    averageOrderValue: summary.averageOrderValue ?? null,
    // A fraction, as formatPercentage expects. Cancelled orders are in neither
    // figure.
    completionRate:
      summary.completedOrders !== undefined && summary.todayOrders > 0
        ? summary.completedOrders / summary.todayOrders
        : null,
    topMenuItems: payload.topSellingItems.map((item) => ({
      id: item.itemId,
      name: item.itemName,
      quantity: item.quantity,
      revenue: item.revenue,
    })),
    revenueChart: [],
    ordersChart: [],
  };
}

const periodGroupBy: Record<AnalyticsPeriod, AnalyticsGroupBy> = {
  daily: "day",
  weekly: "week",
  monthly: "month",
};

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

const getAnalyticsDateRange = (
  period: AnalyticsPeriod,
  now: Date = new Date(),
) => {
  const taipeiNow = new Date(now.getTime() + TAIPEI_OFFSET_MS);
  const year = taipeiNow.getUTCFullYear();
  const month = taipeiNow.getUTCMonth();
  let date = taipeiNow.getUTCDate();

  if (period === "weekly") {
    const daysSinceMonday = (taipeiNow.getUTCDay() + 6) % 7;
    date -= daysSinceMonday;
  } else if (period === "monthly") {
    date = 1;
  }

  const from = new Date(Date.UTC(year, month, date) - TAIPEI_OFFSET_MS);
  return { dateFrom: from.toISOString(), dateTo: now.toISOString() };
};

const topMenuItemsGroupBy: Record<TopMenuItemsPeriod, AnalyticsGroupBy> = {
  today: "day",
  week: "week",
  month: "month",
};

const buildAnalyticsUrl = (
  endpoint: "dashboard" | "revenue" | "products",
  params: Record<string, string | number>,
) => {
  const searchParams = new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  );

  return `/analytics/${endpoint}?${searchParams.toString()}`;
};

const getChartLabel = (point: RevenueAnalyticsPoint) =>
  point.label ?? point.date ?? point.week ?? point.month ?? point.year ?? "";

const mapRevenuePoints = (
  points: RevenueAnalyticsPoint[],
  valueSelector: (point: RevenueAnalyticsPoint) => number | undefined,
) =>
  points.map((point) => ({
    label: getChartLabel(point),
    value: point.value ?? valueSelector(point) ?? 0,
  })) as ChartData[];

export const useDashboardStore = defineStore("dashboard", () => {
  const stats = ref<DashboardStats | null>(null);
  const revenueChartData = ref<ChartData[]>([]);
  const ordersChartData = ref<ChartData[]>([]);
  const recentOrdersData = ref<DashboardRecentOrder[]>([]);
  // Orders nobody has confirmed yet; null until known, so a failed read is not 0.
  const waitingOrders = ref<number | null>(null);
  const isLoading = ref(false);
  const error = ref<string | null>(null);
  const lastUpdated = ref<Date | null>(null);

  const authStore = useAuthStore();

  // Computed properties
  const todayOrders = computed(() => stats.value?.todayOrders || 0);
  const todayRevenue = computed(() => stats.value?.todayRevenue || 0);
  const averageOrderValue = computed(
    () => stats.value?.averageOrderValue ?? null,
  );
  const completionRate = computed(() => stats.value?.completionRate ?? null);
  const topMenuItems = computed(() => stats.value?.topMenuItems || []);
  const revenueChart = computed(() => revenueChartData.value);
  const ordersChart = computed(() => ordersChartData.value);
  const recentOrders = computed(() => recentOrdersData.value);

  // Actions
  let latestStatsRequest = 0;
  const fetchDashboardStats = async (dateRange?: {
    from: string;
    to: string;
  }) => {
    const requestId = ++latestStatsRequest;
    const restaurantId = authStore.restaurantId;
    if (!restaurantId) {
      isLoading.value = false;
      error.value = t("dashboardStore.restaurantIdMissing");
      return;
    }

    isLoading.value = true;
    error.value = null;

    try {
      const params = {
        restaurantId: restaurantId.toString(),
        ...(dateRange && { from: dateRange.from, to: dateRange.to }),
      };

      const response = await api.get<AnalyticsDashboardPayload>(
        buildAnalyticsUrl("dashboard", params),
      );

      if (
        requestId !== latestStatsRequest ||
        authStore.restaurantId !== restaurantId
      )
        return;
      if (response.data.success && response.data.data) {
        const payload = response.data.data;
        stats.value = mapDashboardPayload(payload);
        recentOrdersData.value = payload.recentOrders.map((order) => ({
          id: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          total: order.totalAmount,
          tableNumber: order.tableNumber ?? "",
          createdAt: new Date(order.createdAt).toISOString(),
        }));
        lastUpdated.value = new Date();
      } else {
        error.value =
          response.data.error?.message || t("dashboardStore.fetchDataFailed");
      }
    } catch (err: unknown) {
      if (
        requestId !== latestStatsRequest ||
        authStore.restaurantId !== restaurantId
      )
        return;
      error.value = resolveUserFacingError(err, t, {
        fallbackKey: "dashboardStore.fetchDashboardFailed",
        codeKeys: {
          MODULE_NOT_ENABLED: "errors.subscription.moduleNotEnabled",
          SUBSCRIPTION_NOT_FOUND: "errors.subscription.subscriptionNotFound",
          NO_RESTAURANT: "errors.subscription.noRestaurant",
        },
      }).message;
      console.error("Dashboard fetch error:", err);
    } finally {
      if (requestId === latestStatsRequest) isLoading.value = false;
    }
  };

  // Both charts use the revenue endpoint. Share just the pending read, so
  // refreshing after it settles still fetches current totals.
  let pendingCharts = new Map<string, Promise<RevenueAnalyticsPoint[]>>();
  const latestChartRequest = { revenue: 0, orders: 0 };
  const failedCharts = ref({ revenue: false, orders: false });
  const shownPeriod: Record<string, AnalyticsPeriod> = {};
  const fetchChart = async (
    chart: "revenue" | "orders",
    period: AnalyticsPeriod,
  ) => {
    const requestId = ++latestChartRequest[chart];
    const restaurantId = authStore.restaurantId;
    if (!restaurantId) return [];

    const target = chart === "orders" ? ordersChartData : revenueChartData;
    const isCurrent = () =>
      requestId === latestChartRequest[chart] &&
      authStore.restaurantId === restaurantId;
    const range = getAnalyticsDateRange(period);
    const key = JSON.stringify([restaurantId, period, range.dateFrom]);
    const pending = pendingCharts;
    try {
      let request = pending.get(key);
      if (!request) {
        request = api
          .get<RevenueAnalyticsPoint[]>(
            buildAnalyticsUrl("revenue", {
              restaurantId,
              groupBy: periodGroupBy[period],
              ...range,
            }),
          )
          .then(({ data }) => {
            if (!data.success) throw new Error("Chart analytics refused");
            return data.data ?? [];
          })
          .finally(() => pending.delete(key));
        pending.set(key, request);
      }
      const points = mapRevenuePoints(
        await request,
        chart === "orders"
          ? (point) => point.orderCount ?? point.orders
          : (point) =>
              point.revenue?.[0]
                ? point.revenue[0].amountCents / 100
                : undefined,
      );
      if (isCurrent()) {
        target.value = points;
        shownPeriod[chart] = period;
        failedCharts.value[chart] = false;
      }
      return points;
    } catch (err) {
      console.error("Chart analytics fetch error:", err);
      if (isCurrent()) {
        failedCharts.value[chart] = true;
        // A refresh keeps what is on screen; another period's points must not
        // stay under the new label.
        if (shownPeriod[chart] !== period) target.value = [];
      }
      return [];
    }
  };
  const fetchRevenueAnalytics = (period: AnalyticsPeriod) =>
    fetchChart("revenue", period);
  const fetchOrderAnalytics = (period: AnalyticsPeriod) =>
    fetchChart("orders", period);

  const fetchTopMenuItems = async (
    limit: number = 10,
    period: TopMenuItemsPeriod = "today",
  ) => {
    if (!authStore.restaurantId) return [];

    try {
      const response = await api.get(
        buildAnalyticsUrl("products", {
          restaurantId: authStore.restaurantId,
          limit,
          groupBy: topMenuItemsGroupBy[period],
        }),
      );

      if (response.data.success) {
        const data = response.data.data as ProductAnalyticsPayload;
        const popularItems = Array.isArray(data) ? data : data.popularItems;
        return (popularItems ?? []).slice(0, limit).map((item) => ({
          name: item.name ?? item.itemName,
          count: item.count ?? item.quantity ?? item.orders ?? 0,
          revenue: item.revenue ?? 0,
        }));
      }
      return [];
    } catch (err) {
      console.error("Top menu items fetch error:", err);
      return [];
    }
  };

  const fetchWaitingOrders = async () => {
    const restaurantId = authStore.restaurantId;
    if (!restaurantId) return;
    try {
      const { data } = await api.get<Array<{ status: OrderStatus }>>(
        `/orders/active?restaurantId=${encodeURIComponent(restaurantId)}`,
      );
      if (authStore.restaurantId !== restaurantId) return;
      waitingOrders.value = data.success
        ? (data.data ?? []).filter((order) => order.status === "pending").length
        : null;
    } catch {
      waitingOrders.value = null;
    }
  };

  const refreshStats = () => {
    return fetchDashboardStats();
  };

  const clearStats = () => {
    latestStatsRequest++;
    latestChartRequest.orders++;
    latestChartRequest.revenue++;
    pendingCharts = new Map();
    isLoading.value = false;
    stats.value = null;
    revenueChartData.value = [];
    ordersChartData.value = [];
    failedCharts.value = { revenue: false, orders: false };
    recentOrdersData.value = [];
    waitingOrders.value = null;
    error.value = null;
    lastUpdated.value = null;
  };

  // Helper functions for formatting
  const { formatPrice } = useCurrency();

  const formatCurrency = (amount: number) => formatPrice(amount);

  const formatPercentage = (value: number) => {
    return `${(value * 100).toFixed(1)}%`;
  };

  const getGrowthIndicator = (current: number, previous: number) => {
    if (previous === 0) return { value: 0, isPositive: true };

    const growth = ((current - previous) / previous) * 100;
    return {
      value: Math.abs(growth),
      isPositive: growth >= 0,
    };
  };

  return {
    stats: readonly(stats),
    isLoading: readonly(isLoading),
    error: readonly(error),
    lastUpdated: readonly(lastUpdated),
    todayOrders,
    todayRevenue,
    averageOrderValue,
    completionRate,
    topMenuItems,
    revenueChart,
    ordersChart,
    failedCharts: readonly(failedCharts),
    recentOrders,
    waitingOrders,
    fetchWaitingOrders,
    fetchDashboardStats,
    fetchRevenueAnalytics,
    fetchOrderAnalytics,
    fetchTopMenuItems,
    refreshStats,
    clearStats,
    formatCurrency,
    formatPercentage,
    getGrowthIndicator,
  };
});
