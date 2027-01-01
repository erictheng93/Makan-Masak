<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("nav.analytics") }}</h1>
      <div class="ui-toolbar">
        <select
          id="analyticsview-selectedPeriod"
          v-model="selectedPeriod"
          :aria-label="t('ui.analysisPeriod')"
        >
          <option value="today">{{ t("analytics.period.today") }}</option>
          <option value="week">{{ t("analytics.period.week") }}</option>
          <option value="month">{{ t("analytics.period.month") }}</option>
          <option value="quarter">{{ t("analytics.period.quarter") }}</option>
          <option value="year">{{ t("analytics.period.year") }}</option>
        </select>
        <button
          type="button"
          class="btn-secondary"
          :disabled="isExporting || isLoading || failed.has('revenue')"
          @click="exportReport"
        >
          <DocumentArrowDownIcon class="h-4 w-4" aria-hidden="true" />
          {{
            isExporting ? t("analytics.exporting") : t("analytics.exportReport")
          }}
        </button>
      </div>
      <p>{{ t("analytics.subtitle") }}</p>
    </header>

    <div
      v-if="error"
      class="ui-panel ui-toolbar justify-between p-4"
      role="alert"
    >
      <p class="text-sm text-ios-red">{{ error }}</p>
      <button type="button" class="btn-secondary" @click="fetchAllData">
        {{ t("analytics.retry") }}
      </button>
    </div>

    <dl
      class="ui-stat-strip transition-opacity"
      :class="isLoading && 'opacity-60'"
      :aria-busy="isLoading"
    >
      <div v-for="stat in stats" :key="stat.label" class="ui-stat">
        <dt>{{ stat.label }}</dt>
        <dd class="ui-stat-value">
          {{ isFirstLoad || failed.has(stat.from) ? "–" : stat.value }}
        </dd>
        <dd
          v-if="stat.change && !isFirstLoad && !failed.has(stat.from)"
          :class="stat.down && 'text-ios-red'"
        >
          {{ stat.change }} {{ t("analytics.metrics.vsPrevious") }}
        </dd>
      </div>
    </dl>

    <div
      class="grid gap-6 transition-opacity lg:grid-cols-2"
      :class="isLoading && 'opacity-60'"
      :aria-busy="isLoading"
    >
      <section class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{ t("analytics.charts.revenueTrend") }}
        </h2>
        <div
          v-if="isFirstLoad"
          class="space-y-2 px-4 pb-4"
          role="status"
          :aria-label="t('analytics.loading')"
        >
          <div v-for="n in 4" :key="n" class="ui-skeleton h-6" />
        </div>
        <p
          v-else-if="failed.has('revenue')"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("common.loadFailed") }}
        </p>
        <p
          v-else-if="!revenueChartData.length"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("analytics.noData") }}
        </p>
        <ul v-else class="max-h-64 space-y-2 overflow-y-auto px-4 pb-4 text-sm">
          <li
            v-for="item in revenueChartData"
            :key="`${item.date}-${item.currency}`"
            class="flex items-center gap-3"
          >
            <span class="w-20 shrink-0 text-ios-secondary">
              {{ formatDate(item.date) }}
              <template v-if="revenueTotals.length > 1">
                {{ item.currency }}
              </template>
            </span>
            <span class="h-2 flex-1 rounded-full bg-ios-bg">
              <span
                class="block h-2 rounded-full bg-ios-blue"
                :style="{ width: `${item.percentage}%` }"
              />
            </span>
            <span class="w-24 shrink-0 text-end font-medium tabular-nums">
              {{ formatCents(item.amountCents, item.currency) }}
            </span>
          </li>
        </ul>
      </section>

      <section class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{ t("analytics.charts.orderStatusDist") }}
        </h2>
        <div
          v-if="isFirstLoad"
          class="space-y-2 px-4 pb-4"
          role="status"
          :aria-label="t('analytics.loading')"
        >
          <div v-for="n in 3" :key="n" class="ui-skeleton h-8" />
        </div>
        <p
          v-else-if="failed.has('performance')"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("common.loadFailed") }}
        </p>
        <dl v-else class="divide-y divide-ios-separator px-4 pb-2 text-sm">
          <div
            v-for="status in orderStatusData"
            :key="status.name"
            class="flex justify-between gap-3 py-3"
          >
            <dt class="text-ios-secondary">{{ status.name }}</dt>
            <dd class="font-semibold tabular-nums">{{ status.count }}</dd>
          </div>
        </dl>
      </section>

      <section class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{ t("analytics.popularItems.title") }}
        </h2>
        <div
          v-if="isFirstLoad"
          class="space-y-2 px-4 pb-4"
          role="status"
          :aria-label="t('analytics.loading')"
        >
          <div v-for="n in 5" :key="n" class="ui-skeleton h-11" />
        </div>
        <p
          v-else-if="failed.has('products')"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("common.loadFailed") }}
        </p>
        <p
          v-else-if="!popularItems.length"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("analytics.noData") }}
        </p>
        <ol v-else class="divide-y divide-ios-separator px-4 pb-2 text-sm">
          <li
            v-for="(item, index) in popularItems"
            :key="item.id"
            class="flex items-center gap-3 py-2"
          >
            <span class="w-4 shrink-0 tabular-nums text-ios-secondary">
              {{ index + 1 }}
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate font-medium">{{ item.name }}</p>
              <p class="text-xs text-ios-secondary">
                {{
                  t("analytics.popularItems.ordersCount", {
                    count: item.orders,
                  })
                }}
              </p>
              <div class="mt-1 h-1 rounded-full bg-ios-bg">
                <div
                  class="h-1 rounded-full bg-ios-blue"
                  :style="{
                    width: `${popularItems[0]?.orders ? (item.orders / popularItems[0].orders) * 100 : 0}%`,
                  }"
                />
              </div>
            </div>
            <span class="shrink-0 font-semibold tabular-nums">
              {{ formatCurrency(item.revenue, item.currency) }}
            </span>
          </li>
        </ol>
      </section>

      <section class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{ t("analytics.businessHours.title") }}
        </h2>
        <div
          v-if="isFirstLoad"
          class="space-y-2 px-4 pb-4"
          role="status"
          :aria-label="t('analytics.loading')"
        >
          <div v-for="n in 5" :key="n" class="ui-skeleton h-6" />
        </div>
        <p
          v-else-if="failed.has('performance')"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("common.loadFailed") }}
        </p>
        <p
          v-else-if="!businessHours.length"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("analytics.noData") }}
        </p>
        <ul v-else class="space-y-2 px-4 pb-4 text-sm">
          <li
            v-for="period in businessHours"
            :key="period.time"
            class="flex items-center gap-3"
            data-testid="analytics-hour"
            :data-hour="period.time"
          >
            <span class="w-28 shrink-0 tabular-nums text-ios-secondary">
              {{ period.time }}
            </span>
            <span class="h-2 flex-1 rounded-full bg-ios-bg">
              <span
                class="block h-2 rounded-full bg-ios-blue"
                :style="{ width: `${period.percentage}%` }"
              />
            </span>
            <span class="w-14 shrink-0 text-end tabular-nums">
              {{
                t("analytics.businessHours.orders", { count: period.orders })
              }}
            </span>
          </li>
        </ul>
      </section>
    </div>

    <section
      class="ui-panel transition-opacity"
      :class="isLoading && 'opacity-60'"
      :aria-busy="isLoading"
    >
      <h2 class="p-4 text-base font-semibold">
        {{ t("analytics.detailedReport.title") }}
      </h2>
      <div
        v-if="isFirstLoad"
        class="space-y-2 px-4 pb-4"
        role="status"
        :aria-label="t('analytics.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-11" />
      </div>
      <p
        v-else-if="failed.has('revenue')"
        class="px-4 pb-4 text-sm text-ios-secondary"
      >
        {{ t("common.loadFailed") }}
      </p>
      <p
        v-else-if="!dailyData.length"
        class="px-4 pb-4 text-sm text-ios-secondary"
      >
        {{ t("analytics.noData") }}
      </p>
      <div v-else class="ui-table-scroll">
        <table class="max-sm:!text-xs max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
          <thead>
            <tr>
              <th>{{ t("analytics.detailedReport.date") }}</th>
              <th class="text-end">
                {{ t("analytics.detailedReport.orders") }}
              </th>
              <th class="text-end">
                {{ t("analytics.detailedReport.revenue") }}
              </th>
              <th class="text-end">
                {{ t("analytics.detailedReport.averageOrder") }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="day in dailyData" :key="day.date">
              <td class="whitespace-nowrap">{{ day.date }}</td>
              <td class="text-end">{{ day.orders }}</td>
              <td class="text-end">{{ formatMoneyByCurrency(day.revenue) }}</td>
              <td class="text-end">
                {{ formatMoneyByCurrency(day.averageOrder) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { toCsv } from "@/utils/csv";
import { toLocalDateStr } from "@/utils/dateUtils";
import { ref, computed, onMounted, watch } from "vue";
import { useI18n } from "@/i18n";
import { formatCurrency, getCurrencyConfig } from "@makanmasak/utils";
import type { CurrencyCode } from "@makanmasak/shared-types";
import {
  analyticsDateRange,
  type AnalyticsPeriod,
} from "@/utils/analyticsPeriod";
import { buildBusinessHourSlots } from "@/utils/businessHourSlots";
import { api } from "@/services/api";
import { markErrorHandled } from "@/utils/errorHandler";
import { useAuthStore } from "@/stores/auth";
import { DocumentArrowDownIcon } from "@heroicons/vue/24/outline";

const { t } = useI18n();
const authStore = useAuthStore();

type MoneyByCurrency = Array<{
  currency: CurrencyCode;
  amountCents: number;
}>;

// State
const selectedPeriod = ref("today");
const isLoading = ref(false);
/** Skeletons only until the first answer; later periods dim the old figures. */
const hasLoaded = ref(false);
const isFirstLoad = computed(() => isLoading.value && !hasLoaded.value);
const isExporting = ref(false);
const error = ref<string | null>(null);
/** The requests that failed for the selected period; their panels say so. */
type Source = "performance" | "products" | "revenue" | "realtime-dashboard";
const failed = ref(new Set<Source>());

// Raw API data
const performanceData = ref<{
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  averageOrderValue: MoneyByCurrency;
  totalRevenue: MoneyByCurrency;
  conversionRate: number;
  averagePreparationTime: number;
  popularTimeSlots: Array<{ hour: number; orderCount: number }>;
  // Change against the equally long window before the selected one, computed
  // server-side so it describes the same span as the figures above it (#312).
  revenueGrowth: Array<{ currency: CurrencyCode; percentage: number }>;
  averageOrderValueGrowth: Array<{
    currency: CurrencyCode;
    percentage: number;
  }>;
  orderGrowth: number | null;
}>({
  totalOrders: 0,
  completedOrders: 0,
  cancelledOrders: 0,
  averageOrderValue: [],
  totalRevenue: [],
  conversionRate: 0,
  averagePreparationTime: 0,
  popularTimeSlots: [],
  revenueGrowth: [],
  averageOrderValueGrowth: [],
  orderGrowth: null,
});

const productAnalytics = ref<{
  popularItems: Array<{
    itemId: number;
    itemName: string;
    categoryName: string;
    quantity: number;
    revenue: number;
    currency: CurrencyCode;
  }>;
}>({ popularItems: [] });

const revenueDataRaw = ref<
  Array<{
    date: string;
    revenue: MoneyByCurrency;
    orderCount: number;
    averageOrderValue: MoneyByCurrency;
  }>
>([]);

const currentTableUtilization = ref(0);

// Compute date range based on selected period
// Calendar boundaries, not rolling windows -- see analyticsDateRange. Kept as
// a wrapper so the selector's value stays the single input.
function getDateRange() {
  return analyticsDateRange(selectedPeriod.value as AnalyticsPeriod);
}

function buildAnalyticsUrl(
  endpoint: string,
  params: Record<string, string | number | boolean> = {},
): string {
  const searchParams = new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  );

  if (authStore.restaurantId) {
    searchParams.set("restaurantId", String(authStore.restaurantId));
  }

  const query = searchParams.toString();
  return query ? `/analytics/${endpoint}?${query}` : `/analytics/${endpoint}`;
}

// Computed: metrics for summary cards
const metrics = computed(() => ({
  // These come from the same response as the figures they sit beside, so both
  // describe the selected period. They used to come from the dashboard
  // summary, whose growth rates are always month-over-month: picking 本年 put a
  // year's revenue next to a monthly change (#312).
  totalOrders: performanceData.value.totalOrders || 0,
  ordersChange: performanceData.value.orderGrowth ?? null,
  averageOrderValue: performanceData.value.averageOrderValue,
  tableUtilization: currentTableUtilization.value,
}));

// The performance endpoint is the canonical full-window aggregate. Revenue
// buckets are chart data and may be capped by the requested `limit`, so adding
// them here would silently understate a long selected period.
const revenueTotals = computed(() => performanceData.value.totalRevenue);

// Computed: order status distribution. "In progress" is everything neither
// done nor cancelled, orders still waiting included.
const orderStatusData = computed(() => {
  const total = performanceData.value.totalOrders || 0;
  const completed = performanceData.value.completedOrders || 0;
  const cancelled = performanceData.value.cancelledOrders || 0;

  return [
    { name: t("analytics.orderStatus.delivered"), count: completed },
    {
      name: t("orders.stats.preparing"),
      count: Math.max(0, total - completed - cancelled),
    },
    { name: t("analytics.orderStatus.cancelled"), count: cancelled },
  ];
});

const stats = computed<
  Array<{
    label: string;
    from: Source;
    value: string | number;
    change?: string;
    down?: boolean;
  }>
>(() => [
  {
    label: t("analytics.metrics.totalRevenue"),
    from: "performance",
    value: formatMoneyByCurrency(revenueTotals.value),
    change: formatGrowthByCurrency(performanceData.value.revenueGrowth),
    down: performanceData.value.revenueGrowth.some((g) => g.percentage < 0),
  },
  {
    label: t("analytics.metrics.totalOrders"),
    from: "performance",
    value: metrics.value.totalOrders,
    change:
      metrics.value.ordersChange === null
        ? "—"
        : signedPercent(metrics.value.ordersChange),
    down: (metrics.value.ordersChange ?? 0) < 0,
  },
  {
    label: t("analytics.metrics.averageOrderValue"),
    from: "performance",
    value: formatMoneyByCurrency(metrics.value.averageOrderValue),
    change: formatGrowthByCurrency(
      performanceData.value.averageOrderValueGrowth,
    ),
    down: performanceData.value.averageOrderValueGrowth.some(
      (g) => g.percentage < 0,
    ),
  },
  {
    label: t("analytics.metrics.tableUtilization"),
    from: "realtime-dashboard",
    value: `${metrics.value.tableUtilization}%`,
  },
]);

// Computed: popular items
const popularItems = computed(() => {
  return (productAnalytics.value.popularItems || [])
    .slice(0, 5)
    .map((item) => ({
      id: item.itemId,
      name: item.itemName,
      orders: item.quantity,
      revenue: item.revenue,
      currency: item.currency,
    }));
});

// Computed: business hours, from the first to the last slot with orders.
const businessHours = computed(() => {
  const slots = buildBusinessHourSlots(
    performanceData.value.popularTimeSlots || [],
    true,
  );
  const first = slots.findIndex((slot) => slot.orders > 0);
  let last = slots.length - 1;
  while (last > first && slots[last].orders <= 0) last--;
  return first < 0 ? [] : slots.slice(first, last + 1);
});

// Computed: revenue chart data
const revenueChartData = computed(() => {
  const data = revenueDataRaw.value || [];
  if (data.length === 0) return [];

  const values = data.flatMap((bucket) => bucket.revenue);
  const maximumByCurrency = new Map<CurrencyCode, number>();
  for (const value of values) {
    maximumByCurrency.set(
      value.currency,
      Math.max(maximumByCurrency.get(value.currency) ?? 0, value.amountCents),
    );
  }

  return data.flatMap((bucket) =>
    bucket.revenue.map((value) => ({
      date: bucket.date,
      currency: value.currency,
      amountCents: value.amountCents,
      percentage: Math.round(
        (value.amountCents /
          Math.max(maximumByCurrency.get(value.currency) ?? 0, 1)) *
          100,
      ),
    })),
  );
});

// Computed: daily data for detailed table
const dailyData = computed(() => {
  return (revenueDataRaw.value || []).map((d) => ({
    date: d.date,
    orders: d.orderCount,
    revenue: d.revenue,
    averageOrder: d.averageOrderValue,
  }));
});

// Format date for display
function formatDate(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    return `${date.getMonth() + 1}/${date.getDate()}`;
  } catch {
    return dateStr;
  }
}

function formatCents(cents: number, currency: CurrencyCode): string {
  return formatCurrency(cents / 100, currency);
}

function formatMoneyByCurrency(amounts: MoneyByCurrency): string {
  if (amounts.length === 0) return "—";
  return amounts
    .map((amount) => formatCents(amount.amountCents, amount.currency))
    .join(" · ");
}

function signedPercent(percentage: number): string {
  return `${percentage >= 0 ? "+" : ""}${percentage.toFixed(1)}%`;
}

function formatGrowthByCurrency(
  growthRates: Array<{ currency: CurrencyCode; percentage: number }>,
): string {
  if (growthRates.length === 0) return "—";
  const several = revenueTotals.value.length > 1;
  return growthRates
    .map(({ currency, percentage }) =>
      several
        ? `${signedPercent(percentage)} ${currency}`
        : signedPercent(percentage),
    )
    .join(" · ");
}

// Fetch all analytics data
let latestRequest = 0;
async function fetchAllData() {
  const request = ++latestRequest;
  isLoading.value = true;
  error.value = null;

  const { dateFrom, dateTo } = getDateRange();
  const failures = new Set<Source>();
  // Nothing of an answer for a period no longer selected may reach the page.
  const read = async <T,>(
    source: Source,
    params: Record<string, string | number | boolean>,
    apply: (data: T) => void,
  ) => {
    try {
      const { data } = await api.get(buildAnalyticsUrl(source, params));
      if (!data?.success) throw new Error(`${source} refused`);
      if (request === latestRequest) apply(data.data as T);
    } catch (cause) {
      markErrorHandled(cause); // the page says so itself
      failures.add(source);
    }
  };

  await Promise.all([
    read<typeof performanceData.value>(
      "performance",
      { dateFrom, dateTo, groupBy: "day" },
      (data) => (performanceData.value = data),
    ),
    read<typeof productAnalytics.value>(
      "products",
      { dateFrom, dateTo, limit: 5 },
      (data) => (productAnalytics.value = data),
    ),
    read<typeof revenueDataRaw.value | null>(
      "revenue",
      { dateFrom, dateTo, groupBy: "day", includeComparison: true },
      (data) => (revenueDataRaw.value = data ?? []),
    ),
    read<{ tableUtilization?: number } | null>(
      "realtime-dashboard",
      {},
      (data) => (currentTableUtilization.value = data?.tableUtilization ?? 0),
    ),
  ]);
  if (request !== latestRequest) return;

  failed.value = failures;
  if (failures.size) error.value = t("analytics.fetchError");
  isLoading.value = false;
  hasLoaded.value = true;
}

/**
 * CSV cell: a plain number, so a spreadsheet can sum it. A day mixing
 * currencies names each one.
 */
function plainMoneyByCurrency(amounts: MoneyByCurrency): string | number {
  const plain = ({ currency, amountCents }: MoneyByCurrency[number]) =>
    (amountCents / 100).toFixed(getCurrencyConfig(currency)?.decimals ?? 2);
  if (amounts.length === 0) return "";
  if (amounts.length === 1) return Number(plain(amounts[0]));
  return amounts.map((a) => `${a.currency} ${plain(a)}`).join("; ");
}

// Export report as CSV (generated client-side from displayed data)
function exportReport() {
  isExporting.value = true;
  try {
    generateLocalCSV();
  } finally {
    isExporting.value = false;
  }
}

function generateLocalCSV() {
  const headers = [
    t("analytics.detailedReport.date"),
    t("analytics.detailedReport.orders"),
    t("analytics.detailedReport.revenue"),
    t("analytics.detailedReport.averageOrder"),
  ];

  const rows = dailyData.value.map((d) => [
    d.date,
    d.orders.toString(),
    plainMoneyByCurrency(d.revenue),
    plainMoneyByCurrency(d.averageOrder),
  ]);

  const csvContent = toCsv([headers, ...rows]);
  const BOM = "\uFEFF";
  const blob = new Blob([BOM + csvContent], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `analytics_${selectedPeriod.value}_${toLocalDateStr(new Date())}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

// Watch period changes and refetch
watch(selectedPeriod, () => {
  fetchAllData();
});

onMounted(() => {
  fetchAllData();
});
</script>
