<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("nav.dashboard") }}</h1>
      <button
        type="button"
        :disabled="isLoading"
        class="btn-secondary"
        @click="refreshData"
      >
        <RefreshCw class="h-4 w-4" aria-hidden="true" />
        {{ t("dashboard.refresh") }}
      </button>
      <p>{{ t("dashboard.lastUpdated", { time: lastUpdatedText }) }}</p>
    </header>

    <div
      v-if="dashboardStore.error"
      class="ui-panel ui-toolbar justify-between p-4"
      role="alert"
    >
      <p class="text-sm text-ios-red">{{ dashboardStore.error }}</p>
      <button type="button" class="btn-secondary" @click="refreshData">
        {{ t("common.retry") }}
      </button>
    </div>

    <SetupChecklistCard />
    <MarketOpenTodayCard />

    <dl class="ui-stat-strip">
      <div
        v-if="dashboardStore.waitingOrders !== null"
        class="ui-stat"
        data-testid="dashboard-waiting-orders"
      >
        <dt>{{ t("dashboard.waitingOrders") }}</dt>
        <dd
          class="ui-stat-value"
          :class="dashboardStore.waitingOrders > 0 && 'text-ios-orange'"
        >
          <RouterLink to="/dashboard/orders" class="hover:underline">
            {{ dashboardStore.waitingOrders }}
          </RouterLink>
        </dd>
      </div>
      <div v-for="stat in stats" :key="stat.label" class="ui-stat">
        <dt>{{ stat.label }}</dt>
        <dd class="ui-stat-value">{{ stat.value }}</dd>
      </div>
    </dl>

    <div class="grid gap-6 lg:grid-cols-2">
      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">
            {{ t("dashboard.revenueTrend") }}
          </h2>
          <select
            id="dashboardview-revenueChartPeriod"
            v-model="revenueChartPeriod"
            :aria-label="t('ui.revenuePeriod')"
            :disabled="switchingChart === 'revenue'"
            :aria-busy="switchingChart === 'revenue'"
            @change="switchPeriod('revenue', updateRevenueChart)"
          >
            <option value="daily">{{ t("dashboard.today") }}</option>
            <option value="weekly">{{ t("dashboard.thisWeek") }}</option>
            <option value="monthly">{{ t("dashboard.thisMonth") }}</option>
          </select>
        </div>
        <div class="px-4 pb-4">
          <p
            v-if="dashboardStore.failedCharts.revenue && !revenueChart.length"
            class="text-sm text-ios-secondary"
          >
            {{ t("common.loadFailed") }}
          </p>
          <LazyChart v-else min-height="14rem">
            <RevenueChart
              :data="revenueChart"
              :loading="isLoading && !revenueChart.length"
              :period="revenueChartPeriod"
            />
          </LazyChart>
        </div>
      </section>

      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">
            {{ t("dashboard.orderTrend") }}
          </h2>
          <select
            id="dashboardview-ordersChartPeriod"
            v-model="ordersChartPeriod"
            :aria-label="t('ui.orderPeriod')"
            :disabled="switchingChart === 'orders'"
            :aria-busy="switchingChart === 'orders'"
            @change="switchPeriod('orders', updateOrdersChart)"
          >
            <option value="daily">{{ t("dashboard.today") }}</option>
            <option value="weekly">{{ t("dashboard.thisWeek") }}</option>
            <option value="monthly">{{ t("dashboard.thisMonth") }}</option>
          </select>
        </div>
        <div class="px-4 pb-4">
          <p
            v-if="dashboardStore.failedCharts.orders && !ordersChart.length"
            class="text-sm text-ios-secondary"
          >
            {{ t("common.loadFailed") }}
          </p>
          <LazyChart v-else min-height="14rem">
            <OrdersChart
              :data="ordersChart"
              :loading="isLoading && !ordersChart.length"
              :period="ordersChartPeriod"
            />
          </LazyChart>
        </div>
      </section>
    </div>

    <div class="grid gap-6 lg:grid-cols-2">
      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">
            {{ t("dashboard.recentOrders") }}
          </h2>
          <RouterLink to="/dashboard/orders" class="ui-link">
            {{ t("dashboard.viewAll") }}
          </RouterLink>
        </div>
        <p v-if="statsUnknown" class="px-4 pb-4 text-sm text-ios-secondary">
          {{ t("common.loadFailed") }}
        </p>
        <RecentOrders
          v-else
          :orders="recentOrders"
          :loading="isLoading && !recentOrders.length"
          @order-click="navigateToOrder"
        />
      </section>

      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">
            {{ t("dashboard.popularItems") }}
          </h2>
          <RouterLink to="/dashboard/menu" class="ui-link">
            {{ t("dashboard.viewAll") }}
          </RouterLink>
        </div>
        <p v-if="statsUnknown" class="px-4 pb-4 text-sm text-ios-secondary">
          {{ t("common.loadFailed") }}
        </p>
        <TopMenuItems
          v-else
          :items="topMenuItems"
          :loading="isLoading && !topMenuItems.length"
          @item-click="navigateToMenuItem"
        />
      </section>
    </div>

    <RealtimeNotificationPanel />

    <section v-if="canAccessAdminFeatures" class="ui-panel p-4">
      <h2 class="mb-3 text-base font-semibold">
        {{ t("dashboard.quickActions") }}
      </h2>
      <div class="ui-toolbar">
        <RouterLink
          v-for="link in quickLinks"
          :key="link.label"
          :to="link.to"
          class="btn-secondary"
        >
          {{ link.label }}
        </RouterLink>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { RouterLink, useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { useDashboardStore } from "@/stores/dashboard";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useLiveOrderRefresh } from "@/composables/useLiveOrderRefresh";
import type { ChartData, TopMenuItem } from "@/types";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { RefreshCw } from "@lucide/vue";

import RevenueChart from "@/components/dashboard/RevenueChart.vue";
import OrdersChart from "@/components/dashboard/OrdersChart.vue";
import TopMenuItems from "@/components/dashboard/TopMenuItems.vue";
import RecentOrders from "@/components/dashboard/RecentOrders.vue";
import SetupChecklistCard from "@/components/dashboard/SetupChecklistCard.vue";
import MarketOpenTodayCard from "@/components/dashboard/MarketOpenTodayCard.vue";
import RealtimeNotificationPanel from "@/components/RealtimeNotificationPanel.vue";

import LazyChart from "@/components/LazyChart.vue";

const { t } = useI18n();
const { formatRelativeTime } = useDateFormatter();
const router = useRouter();
const authStore = useAuthStore();
const dashboardStore = useDashboardStore();

type DashboardChartPeriod = "daily" | "weekly" | "monthly";

interface RevenueChartPoint {
  label: string;
  value: number;
  date: string;
}

interface OrdersChartPoint {
  label: string;
  total: number;
  date: string;
}

interface DashboardTopMenuItem {
  id: string;
  name: string;
  quantity: number;
  revenue: number;
  category?: string;
  percentage?: number;
}

const revenueChartPeriod = ref<DashboardChartPeriod>("daily");
const ordersChartPeriod = ref<DashboardChartPeriod>("daily");

const isLoading = computed(() => dashboardStore.isLoading || waiting.value);
const switchingChart = ref<"revenue" | "orders" | null>(null);
const switchPeriod = async (
  chart: "revenue" | "orders",
  update: () => Promise<void>,
) => {
  switchingChart.value = chart;
  try {
    await update();
  } finally {
    switchingChart.value = null;
  }
};
const canAccessAdminFeatures = computed(() => authStore.canAccessAdminFeatures);

const getChartDate = (point: ChartData) => point.date ?? point.label;

const topMenuItems = computed<DashboardTopMenuItem[]>(() =>
  dashboardStore.topMenuItems.map((item: TopMenuItem, index) => ({
    id: String(item.id ?? `${item.name}-${index}`),
    name: item.name,
    quantity: item.quantity ?? item.count ?? 0,
    revenue: item.revenue,
    category: item.category,
    percentage: item.percentage,
  })),
);

const revenueChart = computed<RevenueChartPoint[]>(() =>
  dashboardStore.revenueChart.map((point) => ({
    label: point.label,
    value: point.value,
    date: getChartDate(point),
  })),
);

const ordersChart = computed<OrdersChartPoint[]>(() =>
  dashboardStore.ordersChart.map((point) => ({
    label: point.label,
    total: point.value,
    date: getChartDate(point),
  })),
);

const recentOrders = computed(() => dashboardStore.recentOrders);
const statsUnknown = computed(
  () => !!dashboardStore.error && !dashboardStore.lastUpdated,
);

const lastUpdatedText = computed(() => {
  if (!dashboardStore.lastUpdated) return t("dashboard.neverUpdated");
  return formatRelativeTime(dashboardStore.lastUpdated);
});

// A dash until the first answer arrives; a background refresh keeps the numbers.
const stats = computed(() => {
  const { averageOrderValue, completionRate } = dashboardStore;
  const known = (value: string | number | null) =>
    dashboardStore.lastUpdated && value !== null ? value : "–";
  return [
    {
      label: t("dashboard.todayOrders"),
      value: known(dashboardStore.todayOrders),
    },
    {
      label: t("dashboard.todayRevenue"),
      value: known(dashboardStore.formatCurrency(dashboardStore.todayRevenue)),
    },
    {
      label: t("dashboard.averageOrderValue"),
      value: known(
        averageOrderValue === null
          ? null
          : dashboardStore.formatCurrency(averageOrderValue),
      ),
    },
    {
      label: t("dashboard.completionRate"),
      value: known(
        completionRate === null
          ? null
          : dashboardStore.formatPercentage(completionRate),
      ),
    },
  ];
});

const quickLinks = computed(() => [
  { to: "/dashboard/menu", label: t("dashboard.manageMenu") },
  { to: "/dashboard/seating", label: t("dashboard.manageTables") },
  { to: "/dashboard/employees", label: t("dashboard.manageStaff") },
  { to: "/dashboard/pos", label: t("dashboard.posSystem") },
  { to: "/dashboard/group-orders", label: t("dashboard.groupOrders") },
  {
    to: "/dashboard/seating/waiting-list",
    label: t("dashboard.waitingManagement"),
  },
  { to: "/dashboard/analytics", label: t("dashboard.detailedAnalysis") },
]);

const refreshData = async () => {
  // The two charts read their own state, filled only by these calls. Without
  // them here they stay empty until someone picks a *different* period from a
  // dropdown that already defaults to "daily" -- so the common path is a
  // dashboard with two blank charts that the refresh button does not fix.
  await Promise.all([
    dashboardStore.fetchDashboardStats(),
    dashboardStore.fetchWaitingOrders(),
    updateRevenueChart(),
    updateOrdersChart(),
  ]);
};

const updateRevenueChart = async () => {
  await dashboardStore.fetchRevenueAnalytics(revenueChartPeriod.value);
};

const updateOrdersChart = async () => {
  await dashboardStore.fetchOrderAnalytics(ordersChartPeriod.value);
};

const navigateToMenuItem = (item: DashboardTopMenuItem) => {
  router.push({
    path: "/dashboard/menu",
    query: { highlightItem: String(item.id) },
  });
};

const navigateToOrder = () => {
  router.push("/dashboard/orders");
};

// The refresh used to live in the dashboard store and reloaded only the stat
// cards, leaving both charts as first loaded; it also kept running in a
// background tab. Poll the same refreshData the button uses instead.
// These numbers only move when an order does, so while the socket is up order
// events drive the refresh and the poll is a 5-minute safety net.
const { isLive, load, waiting } = useLiveOrderRefresh(() => refreshData());
const dashboardPoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  isLive,
  onTick: () => {
    if (isLoading.value) return;
    return refreshData();
  },
});

onMounted(() => {
  dashboardPoller.start();
  load(refreshData);
});

onUnmounted(() => {
  dashboardPoller.stop();
});
</script>
