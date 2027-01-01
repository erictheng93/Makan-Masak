<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("nav.ownerOverview") }}</h1>
    </header>

    <div
      v-if="error"
      class="ui-panel ui-toolbar justify-between p-4"
      role="alert"
    >
      <p class="text-sm text-ios-red">{{ error }}</p>
      <button type="button" class="btn-secondary" @click="fetchAllData">
        {{ t("owner.retry") }}
      </button>
    </div>

    <section v-if="emergencyAlerts.length > 0" class="ui-panel">
      <h2 class="p-4 text-base font-semibold text-ios-red">
        {{ t("owner.emergency") }}
      </h2>
      <ul class="divide-y divide-ios-separator px-4">
        <li
          v-for="alert in emergencyAlerts"
          :key="alert.id"
          class="ui-toolbar justify-between py-3"
        >
          <div class="min-w-0 flex-1 text-sm">
            <p class="font-medium">{{ alertTitle(alert) }}</p>
            <p class="text-ios-secondary">{{ alertDescription(alert) }}</p>
            <p class="text-xs text-ios-secondary">
              {{ formatAlertTime(alert.createdAt) }}
            </p>
          </div>
          <div class="flex gap-2">
            <button
              type="button"
              class="btn-primary btn-sm"
              :disabled="alertWrites.isPending(alert.id)"
              @click="handleEmergencyAlert(alert.id, 'resolve')"
            >
              {{ t("owner.resolve") }}
            </button>
            <button
              type="button"
              class="btn-secondary btn-sm text-ios-red"
              :data-testid="`escalate-${alert.id}`"
              :disabled="alertWrites.isPending(alert.id)"
              @click="handleEmergencyAlert(alert.id, 'escalate')"
            >
              {{
                alertWrites.isPending(alert.id)
                  ? t("common.processing")
                  : t("owner.escalate")
              }}
            </button>
          </div>
        </li>
      </ul>
    </section>

    <SetupChecklistCard />

    <dl class="ui-stat-strip">
      <div v-for="kpi in kpiMetrics" :key="kpi.key" class="ui-stat">
        <dt>{{ kpi.label }}</dt>
        <dd class="ui-stat-value">{{ kpi.value }}</dd>
        <dd v-if="kpi.change" :class="kpi.down && 'text-ios-red'">
          {{ kpi.change }}
        </dd>
      </div>
    </dl>

    <section class="ui-panel p-4">
      <h2 class="mb-3 text-base font-semibold">
        {{ t("owner.quickActions") }}
      </h2>
      <div class="ui-toolbar">
        <button
          v-for="action in quickActions"
          :key="action.key"
          type="button"
          class="btn-secondary"
          @click="handleQuickAction(action.key)"
        >
          <component :is="action.icon" class="h-4 w-4" aria-hidden="true" />
          {{ action.label }}
        </button>
      </div>
    </section>

    <div class="grid gap-6 lg:grid-cols-3">
      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">
            {{ t("owner.realtimeOrders") }}
          </h2>
          <span class="text-xs text-ios-secondary">
            {{ t("owner.liveUpdate") }}
          </span>
        </div>
        <div
          v-if="showSkeleton"
          class="space-y-2 px-4 pb-4"
          role="status"
          :aria-label="t('owner.loading')"
        >
          <div v-for="n in 3" :key="n" class="ui-skeleton h-11" />
        </div>
        <p
          v-else-if="!realtimeOrders.length"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ emptyText(known.orders) }}
        </p>
        <ul v-else class="divide-y divide-ios-separator px-4 pb-2">
          <li
            v-for="order in realtimeOrders"
            :key="order.id"
            class="flex items-center justify-between gap-3 py-2 text-sm"
          >
            <div class="min-w-0">
              <p class="font-medium">{{ order.place }}</p>
              <p class="truncate text-xs text-ios-secondary">
                {{ order.orderNumber }} ·
                {{ t("owner.itemCount", { count: order.items }) }} ·
                {{ order.time }}
              </p>
            </div>
            <span :class="orderStatusBadge(order.status)">
              {{ t(`orders.status.${order.status}`) }}
            </span>
          </li>
        </ul>
      </section>

      <section class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{ t("owner.staffActivity") }}
        </h2>
        <div
          v-if="showSkeleton"
          class="space-y-2 px-4 pb-4"
          role="status"
          :aria-label="t('owner.loading')"
        >
          <div v-for="n in 3" :key="n" class="ui-skeleton h-11" />
        </div>
        <p
          v-else-if="!staffActivity.length"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ emptyText(known.users) }}
        </p>
        <ul v-else class="divide-y divide-ios-separator px-4 pb-2">
          <li
            v-for="staff in staffActivity"
            :key="staff.id"
            class="flex items-center justify-between gap-3 py-2 text-sm"
          >
            <div class="min-w-0">
              <p class="truncate font-medium">{{ staff.name }}</p>
              <p class="text-xs text-ios-secondary">{{ staff.role }}</p>
            </div>
            <span
              v-if="known.onShift"
              class="badge"
              :class="staff.status === 'online' && 'badge-success'"
            >
              {{
                staff.status === "online"
                  ? t("owner.statusOnline")
                  : t("owner.statusOffline")
              }}
            </span>
          </li>
        </ul>
      </section>

      <section class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{ t("owner.todayFinance") }}
        </h2>
        <dl class="divide-y divide-ios-separator px-4 pb-2 text-sm">
          <div
            v-for="row in financeRows"
            :key="row.label"
            class="flex justify-between gap-3 py-3"
          >
            <dt class="text-ios-secondary">{{ row.label }}</dt>
            <dd class="font-semibold tabular-nums">{{ row.value }}</dd>
          </div>
        </dl>
      </section>
    </div>

    <section class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("owner.popularItems") }}
      </h2>
      <div
        v-if="showSkeleton"
        class="space-y-2 px-4 pb-4"
        role="status"
        :aria-label="t('owner.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-11" />
      </div>
      <p
        v-else-if="!popularItems.length"
        class="px-4 pb-4 text-sm text-ios-secondary"
      >
        {{ emptyText(known.dashboard) }}
      </p>
      <ol v-else class="divide-y divide-ios-separator px-4 pb-2">
        <li
          v-for="item in popularItems"
          :key="item.id"
          class="flex items-center gap-3 py-3 text-sm"
        >
          <span class="w-4 shrink-0 tabular-nums text-ios-secondary">
            {{ item.rank }}
          </span>
          <span class="min-w-0 flex-1 truncate font-medium">{{
            item.name
          }}</span>
          <span class="shrink-0 text-ios-secondary">
            {{ t("owner.salesCount", { count: item.sales }) }}
          </span>
          <span class="w-24 shrink-0 text-end font-semibold tabular-nums">
            {{ formatPrice(item.revenue) }}
          </span>
        </li>
      </ol>
    </section>

    <section class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("owner.systemHealth") }}
      </h2>
      <p
        v-if="healthFailed && !healthData"
        class="px-4 pb-4 text-sm text-ios-secondary"
      >
        {{ t("common.loadFailed") }}
      </p>
      <ul v-else class="divide-y divide-ios-separator px-4 pb-2">
        <li
          v-for="system in systemHealth"
          :key="system.name"
          class="flex items-center justify-between gap-3 py-2 text-sm"
        >
          <div>
            <p class="font-medium">{{ system.name }}</p>
            <p class="text-xs text-ios-secondary">{{ system.description }}</p>
          </div>
          <span
            v-if="healthData"
            :class="healthBadges[system.status] ?? healthBadges.error"
          >
            {{ healthLabel(system.status) }}
          </span>
          <span v-else class="text-ios-secondary">–</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { ref, reactive, computed, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useCurrency } from "@/composables/useCurrency";
import { api, unwrapApiList } from "@/services/api";
import { useAuthStore } from "@/stores/auth";
import { ownerService } from "@/services/ownerService";
import type { EmergencyAlert } from "@/services/ownerService";
import { createAlertPresenter } from "@/utils/alertPresentation";
import { schedulingService } from "@/services/schedulingService";
import SetupChecklistCard from "@/components/dashboard/SetupChecklistCard.vue";
import {
  hasRequestFailure,
  staffPresence,
  toOnShiftIds,
} from "@/utils/ownerDashboard";
import {
  resolveOwnerSystemHealth,
  type OwnerHealthStatusPayload,
} from "@/utils/ownerSystemHealth";
import {
  toOwnerRealtimeOrder,
  type OwnerActiveOrder,
} from "@/utils/ownerRealtimeOrders";
import {
  Cog6ToothIcon,
  DocumentTextIcon,
  ClipboardDocumentListIcon,
  UserPlusIcon,
} from "@heroicons/vue/24/outline";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import { useRowWrites } from "@/composables/useRowWrites";
import { markErrorHandled } from "@/utils/errorHandler";

const { t } = useI18n();
const toast = useToast();
const { formatPrice } = useCurrency();
const router = useRouter();
const authStore = useAuthStore();

// --- State ---
const isLoading = ref(false);
const error = ref<string | null>(null);
// Skeletons only until the first answer; the 30s poll keeps what is on screen.
const hasLoaded = ref(false);
const showSkeleton = computed(() => isLoading.value && !hasLoaded.value);
// What has been answered at least once. Until then a figure is a dash, not a
// zero; from then on a failed refresh keeps the last one.
const known = reactive({
  dashboard: false,
  orders: false,
  userStats: false,
  users: false,
  onShift: false,
});
const figure = (isKnown: boolean, value: string) => (isKnown ? value : "–");
const emptyText = (isKnown: boolean) =>
  isKnown ? t("owner.noData") : t("common.loadFailed");

// --- Raw API data refs ---
const dashboardSummary = ref<{
  todayRevenue: number;
  todayOrders: number;
  /** Absent from an API older than this page. */
  averageOrderValue?: number;
  monthRevenue: number;
  monthOrders: number;
  growthRates: { revenueGrowth: number | null; orderGrowth: number | null };
}>({
  todayRevenue: 0,
  todayOrders: 0,
  monthRevenue: 0,
  monthOrders: 0,
  growthRates: { revenueGrowth: null, orderGrowth: null },
});

const dashboardTopItems = ref<
  Array<{
    itemId: number;
    itemName: string;
    quantity: number;
    revenue: number;
  }>
>([]);

const dashboardTableStatus = ref<{
  occupied: number;
  available: number;
  total: number;
}>({ occupied: 0, available: 0, total: 0 });

const activeOrdersData = ref<OwnerActiveOrder[]>([]);

const userStatsData = ref<{
  summary: {
    total_users: number;
    active_users: number;
    inactive_users: number;
  };
}>({
  summary: { total_users: 0, active_users: 0, inactive_users: 0 },
});

// Employee ids clocked in and not yet out, from
// GET /scheduling/:restaurantId/clocked-in. This is the only presence signal
// the system has — there is no session/heartbeat notion of "online".
const onShiftIds = ref<Set<string>>(new Set());

const staffListData = ref<
  Array<{
    id: number;
    username: string;
    fullName?: string;
    role: number;
    status?: string;
  }>
>([]);

const healthData = ref<OwnerHealthStatusPayload | { status: string } | null>(
  null,
);
const healthFailed = ref(false);

// --- Quick actions (static UI config, not data) ---
const quickActions = [
  { key: "add-staff", label: t("owner.actions.addStaff"), icon: UserPlusIcon },
  {
    key: "update-menu",
    label: t("owner.actions.updateMenu"),
    icon: DocumentTextIcon,
  },
  {
    key: "view-reports",
    label: t("owner.actions.viewReports"),
    icon: ClipboardDocumentListIcon,
  },
  {
    key: "system-settings",
    label: t("owner.actions.systemSettings"),
    icon: Cog6ToothIcon,
  },
];

// --- Computed: KPI metrics ---
const monthOverMonth = (rate: number | null) =>
  `${t("owner.kpi.monthOverMonth")} ${
    rate === null ? "—" : `${rate >= 0 ? "+" : ""}${rate.toFixed(1)}%`
  }`;

const kpiMetrics = computed(() => {
  const summary = dashboardSummary.value;
  const revenueGrowth = summary.growthRates?.revenueGrowth ?? 0;
  const orderGrowth = summary.growthRates?.orderGrowth ?? 0;
  const table = dashboardTableStatus.value;

  return [
    {
      key: "revenue",
      label: t("owner.kpi.todayRevenue"),
      value: figure(known.dashboard, formatPrice(summary.todayRevenue)),
      change:
        known.dashboard && monthOverMonth(summary.growthRates.revenueGrowth),
      down: revenueGrowth < 0,
    },
    {
      key: "orders",
      label: t("owner.kpi.todayOrders"),
      value: figure(known.dashboard, String(summary.todayOrders)),
      change:
        known.dashboard && monthOverMonth(summary.growthRates.orderGrowth),
      down: orderGrowth < 0,
    },
    {
      // Who is clocked in, from the same signal as the staff list below, so
      // the two cannot disagree.
      key: "staff",
      label: t("owner.kpi.onShift"),
      value: figure(
        known.onShift && known.userStats,
        `${onShiftIds.value.size}/${userStatsData.value.summary.active_users}`,
      ),
    },
    {
      key: "tables",
      label: t("owner.kpi.tableUtilization"),
      value: figure(known.dashboard, `${table.occupied}/${table.total}`),
      change:
        known.dashboard && `${table.available} ${t("owner.kpi.available")}`,
    },
  ];
});

// --- Computed: Realtime orders from active orders API ---
const realtimeOrders = computed(() => {
  return activeOrdersData.value
    .slice(0, 5)
    .map((order) => toOwnerRealtimeOrder(order, t));
});

// --- Computed: Staff activity from users list ---
const ROLE_NAMES: Record<number, string> = {
  0: "Admin",
  1: t("owner.roles.owner"),
  2: t("owner.roles.chef"),
  3: t("owner.roles.service"),
  4: t("owner.roles.cashier"),
};

const staffActivity = computed(() => {
  return staffListData.value.slice(0, 6).map((user) => ({
    id: user.id,
    name: user.fullName || user.username,
    role: ROLE_NAMES[user.role] ?? t("owner.roles.staff"),
    status: staffPresence(user.id, onShiftIds.value),
  }));
});

// --- Computed: Today's finance ---
const todayRevenue = computed(() => dashboardSummary.value.todayRevenue);
const todayOrders = computed(() => dashboardSummary.value.todayOrders);
const averageOrderValue = computed(
  () => dashboardSummary.value.averageOrderValue,
);

const financeRows = computed(() =>
  [
    { label: t("owner.revenue"), value: formatPrice(todayRevenue.value) },
    { label: t("owner.orderCount"), value: String(todayOrders.value) },
    {
      label: t("owner.avgOrderValue"),
      value: figure(
        averageOrderValue.value !== undefined,
        formatPrice(averageOrderValue.value ?? 0),
      ),
    },
    {
      label: t("owner.estimatedMonthly"),
      value: formatPrice(todayRevenue.value * 30),
    },
  ].map((row) => ({ ...row, value: figure(known.dashboard, row.value) })),
);

// --- Computed: Popular items from dashboard top-selling items ---
const popularItems = computed(() => {
  return dashboardTopItems.value.map((item, index) => ({
    id: item.itemId,
    rank: index + 1,
    name: item.itemName,
    sales: item.quantity,
    revenue: item.revenue,
  }));
});

const healthBadges: Record<string, string> = {
  healthy: "badge badge-success",
  warning: "badge badge-warning",
  error: "badge badge-danger",
};
const healthLabel = (status: string) =>
  status === "healthy"
    ? t("owner.statusHealthy")
    : status === "warning"
      ? t("owner.statusWarning")
      : t("owner.statusError");

// --- Computed: System health ---
const systemHealth = computed(() => {
  const statuses = resolveOwnerSystemHealth({
    healthData: healthData.value,
    tableTotal: dashboardTableStatus.value.total,
    todayOrders: dashboardSummary.value.todayOrders,
  });

  return [
    {
      name: t("owner.systemNames.api"),
      description: t("owner.systemDescriptions.api"),
      status: statuses.api,
    },
    {
      name: t("owner.systemNames.database"),
      description: t("owner.systemDescriptions.database"),
      status: statuses.database,
    },
    {
      name: t("owner.systemNames.realtime"),
      description: t("owner.systemDescriptions.realtime"),
      status: statuses.realtime,
    },
  ];
});

// --- Emergency alerts (#285): open operational alerts, refreshed by the
// same 30s poll as the rest of the dashboard. ---
const emergencyAlerts = ref<EmergencyAlert[]>([]);
const alertWrites = useRowWrites<string>();

const formatAlertTime = (createdAtMs: number) =>
  new Date(createdAtMs).toLocaleString();

// --- Helpers ---
const getStatusText = (status: string) => {
  const statusMap: Record<string, string> = {
    new: t("owner.status.new"),
    confirmed: t("owner.status.new"),
    preparing: t("owner.status.preparing"),
    ready: t("owner.status.ready"),
    delivered: t("owner.status.delivered"),
  };
  return statusMap[status] || status;
};

// Presentation lives in a testable module; this view only wires it up.
const alertPresenter = createAlertPresenter(t, getStatusText);
const alertTitle = alertPresenter.title;
const alertDescription = alertPresenter.description;

function buildScopedUrl(
  path: string,
  params: Record<string, string | number | boolean> = {},
): string {
  const searchParams = new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  );

  if (authStore.restaurantId) {
    searchParams.set("restaurantId", String(authStore.restaurantId));
  }

  const query = searchParams.toString();
  return query ? `${path}?${query}` : path;
}

// The health probe is the slowest call here (~1.7s on production) and the one
// an owner looks at least, so it fills its own panel when it lands instead of
// holding every other number behind isLoading.
async function fetchHealth() {
  try {
    // 503 means "critical" and its body is the report the health panel shows.
    const res = await api.get("/monitoring/health", {
      validateStatus: (s: number) => s < 400 || s === 503,
    });
    const payload = res.data;
    healthData.value = (
      payload?.success ? payload.data : payload
    ) as typeof healthData.value;
    healthFailed.value = false;
  } catch {
    // The panel keeps its last reading; without one it says the check failed.
    healthFailed.value = true;
  }
}

const currentRestaurantId = () =>
  authStore.restaurantId ? String(authStore.restaurantId) : null;

// --- Fetch all data with graceful degradation ---
async function fetchAllData() {
  if (isLoading.value) return;
  void fetchHealth();
  isLoading.value = true;
  error.value = null;

  try {
    const restaurantId = authStore.restaurantId
      ? String(authStore.restaurantId)
      : null;

    const [dashboardRes, activeOrdersRes, userStatsRes, usersRes, onShiftRes] =
      await Promise.allSettled([
        api.get(buildScopedUrl("/analytics/dashboard", { period: "today" })),
        api.get(buildScopedUrl("/orders/active")),
        api.get(buildScopedUrl("/users/stats")),
        api.get(buildScopedUrl("/users", { limit: 10 })),
        restaurantId
          ? schedulingService.getClockedInEmployees(restaurantId)
          : Promise.resolve([]),
        // Emergency alerts (#285). Applied as soon as they land, so a resolve
        // made while slower requests are out is not undone; a failure leaves the
        // panel as it was rather than claiming nothing is wrong.
        alertWrites
          .read(() =>
            restaurantId
              ? ownerService.listEmergencyAlerts(restaurantId)
              : Promise.resolve([]),
          )
          .then((alerts) => {
            if (restaurantId === currentRestaurantId()) {
              emergencyAlerts.value = alerts;
            }
          }),
      ]);

    if (restaurantId !== currentRestaurantId()) return;

    // Dashboard summary + top items + table status
    if (
      dashboardRes.status === "fulfilled" &&
      dashboardRes.value.data?.success
    ) {
      const data = dashboardRes.value.data.data as {
        summary: typeof dashboardSummary.value;
        topSellingItems?: typeof dashboardTopItems.value;
        tableStatus?: typeof dashboardTableStatus.value;
      };
      const s = data.summary;
      dashboardSummary.value = {
        todayRevenue: s?.todayRevenue ?? 0,
        todayOrders: s?.todayOrders ?? 0,
        averageOrderValue: s?.averageOrderValue,
        monthRevenue: s?.monthRevenue ?? 0,
        monthOrders: s?.monthOrders ?? 0,
        growthRates: {
          revenueGrowth: s?.growthRates?.revenueGrowth ?? null,
          orderGrowth: s?.growthRates?.orderGrowth ?? null,
        },
      };
      dashboardTopItems.value = data.topSellingItems ?? [];
      dashboardTableStatus.value = data.tableStatus ?? {
        occupied: 0,
        available: 0,
        total: 0,
      };
      known.dashboard = true;
    }

    // Active orders
    if (
      activeOrdersRes.status === "fulfilled" &&
      activeOrdersRes.value.data?.success
    ) {
      activeOrdersData.value = (activeOrdersRes.value.data.data ??
        []) as typeof activeOrdersData.value;
      known.orders = true;
    }

    // User stats
    if (
      userStatsRes.status === "fulfilled" &&
      userStatsRes.value.data?.success
    ) {
      userStatsData.value = userStatsRes.value.data
        .data as typeof userStatsData.value;
      known.userStats = true;
    }

    // Users list (for staff activity)
    if (usersRes.status === "fulfilled" && usersRes.value.data?.success) {
      const usersPayload = usersRes.value.data.data as
        | typeof staffListData.value
        | { data: typeof staffListData.value };
      staffListData.value =
        unwrapApiList<(typeof staffListData.value)[number]>(usersPayload);
      known.users = true;
    }

    // On shift now
    if (onShiftRes.status === "fulfilled") {
      onShiftIds.value = toOnShiftIds(onShiftRes.value);
      known.onShift = true;
    }

    const requestFailed = hasRequestFailure([
      dashboardRes,
      activeOrdersRes,
      userStatsRes,
      usersRes,
    ]);
    // Health is loaded separately: a failing probe must not blank the whole dashboard.
    if (requestFailed) {
      error.value = t("owner.fetchError");
    }
  } catch {
    error.value = t("owner.fetchError");
  } finally {
    hasLoaded.value = true;
    isLoading.value = false;
  }
}

// --- Quick action handler (navigation via Vue Router) ---
const handleQuickAction = (action: string) => {
  const route = ownerService.getQuickActionRoute(action);
  if (route) {
    router.push(route);
  }
};

// --- Emergency alert handler ---
const handleEmergencyAlert = async (alertId: string, action: string) => {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;
  await alertWrites.run(alertId, async () => {
    // Resolving drops the alert at once; escalating changes nothing on screen.
    const index =
      action === "resolve"
        ? emergencyAlerts.value.findIndex((alert) => alert.id === alertId)
        : -1;
    const [removed] =
      index === -1 ? [] : emergencyAlerts.value.splice(index, 1);
    try {
      if (action === "resolve") {
        await alertWrites.track(() =>
          ownerService.resolveEmergencyAlert(alertId, String(restaurantId)),
        );
      } else if (action === "escalate") {
        await ownerService.escalateEmergencyAlert(
          alertId,
          String(restaurantId),
        );
        toast.success(t("owner.escalated"));
      }
    } catch (err) {
      if (
        removed &&
        restaurantId === authStore.restaurantId &&
        !emergencyAlerts.value.some((alert) => alert.id === alertId)
      ) {
        emergencyAlerts.value.splice(index, 0, removed);
      }
      markErrorHandled(err);
      console.error("Error handling emergency alert:", err);
      toast.error(t("owner.operationFailed"));
    }
  });
};

// --- Lifecycle: fetch data + polling ---
// Paused while the tab is hidden: each tick is ~6 requests.
const dataPoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  onTick: () => fetchAllData(),
});

onMounted(() => {
  void fetchAllData();
  dataPoller.start();
});

onUnmounted(() => dataPoller.stop());
</script>
