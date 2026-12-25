<template>
  <div class="kitchen-page ui-page mx-auto min-h-screen !max-w-3xl px-4 py-6">
    <PageHeading :title="t('history.title')">
      <div class="ui-tabs" role="group">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          :aria-pressed="activeTab === tab.key"
          @click="activeTab = tab.key"
        >
          {{ tab.label }}
        </button>
      </div>
    </PageHeading>

    <div v-if="loading" role="status" class="space-y-4">
      <span class="sr-only">{{ t("common.loading") }}</span>
      <div class="ui-skeleton h-24" />
      <div class="ui-skeleton h-64" />
    </div>
    <div v-else-if="loadError" role="alert" class="ui-panel ui-empty-state">
      <AlertTriangle aria-hidden="true" />
      <h2>{{ loadError }}</h2>
      <button
        type="button"
        data-testid="history-retry"
        class="btn-primary"
        @click="loadOrders"
      >
        {{ t("common.retry") }}
      </button>
    </div>
    <template v-else>
      <div data-testid="history-summary" class="ui-stat-strip !grid-cols-3">
        <div class="ui-stat">
          {{ t("history.totalOrders") }}
          <span class="ui-stat-value">{{ summary.total }}</span>
        </div>
        <div class="ui-stat">
          {{ t("history.avgPrepTime") }}
          <span class="ui-stat-value">{{ summary.avgCookingTime ?? "—" }}</span>
        </div>
        <div class="ui-stat">
          {{ t("history.onTimeRate") }}
          <span class="ui-stat-value">
            {{ summary.onTimeRate === null ? "—" : `${summary.onTimeRate}%` }}
          </span>
        </div>
      </div>

      <ul
        v-if="filteredOrders.length > 0"
        class="ui-panel divide-y divide-ios-separator"
      >
        <li
          v-for="order in filteredOrders"
          :key="order.id"
          class="flex items-start justify-between gap-3 p-4"
        >
          <div class="min-w-0">
            <p
              class="flex flex-wrap items-center gap-2 text-base font-semibold"
            >
              <span
                :class="{
                  'text-ios-secondary line-through':
                    order.status === 'cancelled',
                }"
              >
                {{ placeLabel(order) }}
              </span>
              <span :class="orderStatusBadge(order.status)">
                {{ statusLabel(order.status) }}
              </span>
            </p>
            <p class="mt-1 text-sm text-ios-secondary">
              {{ detailLine(order) }}
            </p>
          </div>
          <span class="shrink-0 text-sm tabular-nums text-ios-secondary">
            {{ formatTime(order.createdAt) }}
          </span>
        </li>
      </ul>

      <div v-else class="ui-panel ui-empty-state">
        <Inbox aria-hidden="true" />
        <h2>{{ t("history.noRecords") }}</h2>
        <p>{{ t("history.noRecordsHint") }}</p>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { AlertTriangle, Inbox } from "lucide-vue-next";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import PageHeading from "@/components/layout/PageHeading.vue";
import { tableLabel } from "@/utils/table";
import { useAuthStore } from "@/stores/auth";
import { useI18n } from "@/i18n";
import { kitchenApi } from "@/services/kitchenApi";
import type { KitchenOrder, OrderStatus } from "@/types";

// ── Auth ──────────────────────────────────────────────────────────────────────
const authStore = useAuthStore();
const { t, locale } = useI18n();

// ── Tab state ─────────────────────────────────────────────────────────────────
type TabKey = "today" | "yesterday" | "week";

const tabs = computed<{ key: TabKey; label: string }[]>(() => [
  { key: "today", label: t("history.today") },
  { key: "yesterday", label: t("history.yesterday") },
  { key: "week", label: t("history.thisWeek") },
]);

const activeTab = ref<TabKey>("today");

// ── Data ──────────────────────────────────────────────────────────────────────
const allOrders = ref<KitchenOrder[]>([]);
const loading = ref(true);
const loadError = ref("");

async function loadOrders() {
  const restaurantId = authStore.restaurantId;
  loadError.value = "";
  if (!restaurantId) {
    loading.value = false;
    loadError.value = t("myShifts.noRestaurant");
    return;
  }

  loading.value = true;
  try {
    const response = await kitchenApi.getOrders(restaurantId);
    if (response.success && response.data) {
      // Collect all orders from the three queues
      allOrders.value = [
        ...response.data.pending,
        ...response.data.preparing,
        ...response.data.ready,
      ];
    } else {
      loadError.value = t("history.loadFailed");
    }
  } catch (err) {
    console.error("Failed to fetch history orders:", err);
    loadError.value = t("history.loadFailed");
  } finally {
    loading.value = false;
  }
}

onMounted(loadOrders);

// ── Date helpers ──────────────────────────────────────────────────────────────
function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

function tabRange(): { from: Date; to: Date } {
  const now = new Date();
  if (activeTab.value === "today") {
    return { from: startOfDay(now), to: endOfDay(now) };
  }
  if (activeTab.value === "yesterday") {
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    return { from: startOfDay(yesterday), to: endOfDay(yesterday) };
  }
  // week: last 7 days
  const weekAgo = new Date(now);
  weekAgo.setDate(weekAgo.getDate() - 6);
  return { from: startOfDay(weekAgo), to: endOfDay(now) };
}

// ── Filtered orders ───────────────────────────────────────────────────────────
const filteredOrders = computed<KitchenOrder[]>(() => {
  const { from, to } = tabRange();
  return allOrders.value.filter((order) => {
    const ts = new Date(order.createdAt).getTime();
    return ts >= from.getTime() && ts <= to.getTime();
  });
});

// ── Summary ───────────────────────────────────────────────────────────────────
const summary = computed(() => {
  const orders = filteredOrders.value;
  const total = orders.length;

  // Average cooking time (minutes) across all items that have start + end
  let totalCookSecs = 0;
  let cookCount = 0;
  orders.forEach((order) => {
    order.items.forEach((item) => {
      if (item.startedAt && item.completedAt) {
        const diff =
          (new Date(item.completedAt).getTime() -
            new Date(item.startedAt).getTime()) /
          60000;
        totalCookSecs += diff;
        cookCount++;
      }
    });
  });
  const avgCookingTime =
    cookCount > 0 ? Math.round(totalCookSecs / cookCount) : null;

  // On-time rate: completed orders (delivered/paid) that were finished within estimatedTime
  const completedOrders = orders.filter(
    (o) => o.status === "delivered" || o.status === "paid",
  );
  const onTimeCount = completedOrders.filter((o) => {
    if (!o.estimatedTime || !o.confirmedAt) return false;
    const elapsed = (Date.now() - new Date(o.confirmedAt).getTime()) / 60000;
    return elapsed <= o.estimatedTime;
  }).length;
  const onTimeRate =
    completedOrders.length > 0
      ? Math.round((onTimeCount / completedOrders.length) * 100)
      : null;

  return { total, avgCookingTime, onTimeRate };
});

// ── Per-order cooking time ────────────────────────────────────────────────────
function orderCookingTime(order: KitchenOrder): number {
  let total = 0;
  let count = 0;
  order.items.forEach((item) => {
    if (item.startedAt && item.completedAt) {
      total +=
        (new Date(item.completedAt).getTime() -
          new Date(item.startedAt).getTime()) /
        60000;
      count++;
    }
  });
  return count > 0 ? Math.round(total / count) : 0;
}

// ── Badge helpers ─────────────────────────────────────────────────────────────
function statusLabel(status: OrderStatus): string {
  return statusLabels.value[status] ?? t("orderStatus.unknown");
}

const statusLabels = computed<Record<OrderStatus, string>>(() => ({
  pending: t("orderStatus.pending"),
  confirmed: t("orderStatus.confirmed"),
  preparing: t("orderStatus.preparing"),
  ready: t("orderStatus.ready"),
  delivered: t("orderStatus.served"),
  paid: t("orderStatus.paid"),
  cancelled: t("orderStatus.cancelled"),
  refunded: t("orderStatus.refunded"),
}));

function typeLabel(type: string): string {
  return orderTypeLabels.value[type] ?? type;
}

const orderTypeLabels = computed<Record<string, string>>(() => ({
  dine_in: t("orderType.dineIn"),
  takeaway: t("orderType.takeaway"),
  delivery: t("orderType.delivery"),
}));

function placeLabel(order: KitchenOrder): string {
  const table = tableLabel(order.tableName);
  if (table !== undefined) return `${t("filters.tableNumber")} ${table}`;
  return typeLabel(order.deliveryInfo?.type ?? "takeaway");
}

/** Order number, type (unless it already heads the row), size and time taken. */
function detailLine(order: KitchenOrder): string {
  const minutes = orderCookingTime(order);
  return [
    order.orderNumber,
    tableLabel(order.tableName) !== undefined && order.deliveryInfo?.type
      ? typeLabel(order.deliveryInfo.type)
      : "",
    `${order.totalItems} ${t("common.items")}`,
    minutes ? `${minutes} ${t("time.minutes")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

// ── Time formatter ────────────────────────────────────────────────────────────
function formatTime(isoString: string): string {
  try {
    const date = new Date(isoString);
    return date.toLocaleTimeString(locale.value, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    return "--:--";
  }
}
</script>
