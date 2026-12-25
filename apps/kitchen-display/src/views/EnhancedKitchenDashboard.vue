<template>
  <div
    class="kitchen-page min-h-screen bg-ios-bg"
    data-testid="kitchen-dashboard"
  >
    <!-- Kitchen Header (fixed top) -->
    <KitchenHeader
      :is-connected="isRealtimeConnected"
      :connection-status="realtimeConnectionStatus"
      :urgent-count="stats.urgentOrders"
      :view-mode="viewMode"
      @logout="handleLogout"
      @refresh="handleRefresh"
      @reconnect="reconnectRealtime"
      @toggle-fullscreen="toggleFullscreen"
      @open-my-shifts="handleOpenMyShifts"
      @open-settings="handleOpenSettings"
      @update:view-mode="setViewMode"
    />

    <main class="px-4 pb-6 pt-2 sm:px-5">
      <OfflineStatus class="mb-3" />

      <p
        v-if="viewMode === 'kanban' && orderManagementStore.hasActiveFilters"
        class="mb-2 flex flex-wrap items-center gap-x-3 text-sm font-semibold text-ios-orange"
      >
        {{ t("filters.matchCount") }} {{ filteredOrders.length }}
        {{ t("filters.matchUnit") }}
        <button
          type="button"
          class="btn-ghost btn-sm"
          data-testid="board-clear-filters"
          @click="orderManagementStore.clearFilters()"
        >
          {{ t("common.clearAll") }}
        </button>
      </p>

      <div
        v-if="ordersError && lastUpdated === null"
        role="alert"
        class="ui-panel ui-empty-state"
      >
        <AlertTriangle aria-hidden="true" />
        <h2>{{ t("kitchen.loadOrdersFailed") }}{{ ordersError }}</h2>
        <button type="button" class="btn-primary" @click="handleRefresh">
          {{ t("common.retry") }}
        </button>
      </div>

      <div
        v-else-if="isInitialLoading && orders.length === 0"
        role="status"
        class="grid grid-cols-1 gap-3 md:grid-cols-3"
      >
        <span class="sr-only">{{ t("kitchen.loadingOrders") }}</span>
        <div v-for="n in 3" :key="n" class="ui-skeleton h-80" />
      </div>

      <!-- Kanban Mode: KanbanBoard -->
      <KanbanBoard
        v-else-if="viewMode === 'kanban'"
        :pending-orders="filteredPendingOrders"
        :preparing-orders="filteredPreparingOrders"
        :ready-orders="filteredReadyOrders"
        :start-order="handleBatchStartOrder"
        :complete-order="handleBatchCompleteOrder"
        @start-cooking="handleStartCooking"
        @mark-ready="handleMarkReady"
        @view-details="handleViewDetails"
      />

      <!-- Grid Mode: Filters + Responsive Card Grid -->
      <template v-else>
        <div class="mb-4">
          <OrderFilters
            :orders="orders"
            :filtered-count="filteredOrders.length"
          />
        </div>

        <div v-if="filteredOrders.length === 0" class="ui-empty-state">
          <ClipboardList aria-hidden="true" />
          <h2>{{ t("kitchen.noOrders") }}</h2>
          <p>{{ t("kitchen.newOrdersHint") }}</p>
        </div>

        <!-- Order Cards Grid -->
        <div
          v-else
          class="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          <OrderCard
            v-for="order in filteredOrders"
            :key="order.id"
            :order="order"
            :status-type="getOrderStatusType(order.status)"
            @start-cooking="handleStartCooking"
            @mark-ready="handleMarkReady"
            @view-details="handleViewDetails"
          />
        </div>
      </template>
    </main>

    <!-- Order Details Modal -->
    <OrderDetailsModal
      v-if="selectedOrder"
      :order="selectedOrder"
      show
      @close="selectedOrderId = null"
      @update-status="handleUpdateOrderStatus"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { storeToRefs } from "pinia";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { ClipboardList, AlertTriangle } from "lucide-vue-next";
import { RealtimeEventType } from "@makanmasak/shared-types";
import type { RealtimeEvent } from "@makanmasak/shared-types";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";
import { useI18n } from "@/i18n";
import { useOrdersStore } from "@/stores/orders";
import { useOrderManagementStore } from "@/stores/orderManagement";
import { useAudioNotifications } from "@/composables/useAudioNotifications";
import { useKitchenRealtimeService } from "@/services/realtimeService";
import type {
  ItemStatus,
  KitchenOrder,
  KitchenSSEEvent,
  OrderStatus,
} from "@/types";

// Components
import KitchenHeader from "@/components/layout/KitchenHeader.vue";
import OrderCard from "@/components/orders/OrderCard.vue";
import OrderFilters from "@/components/orders/OrderFilters.vue";
import KanbanBoard from "@/components/orders/KanbanBoard.vue";
import OrderDetailsModal from "@/components/orders/OrderDetailsModal.vue";
import OfflineStatus from "@/components/offline/OfflineStatus.vue";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { sameOrderId } from "@/utils/orderId";
import { itemIdsToFinish, itemIdsToStart } from "@/utils/items";
import { loginPath } from "@/utils/login-shop";

// Props
const props = defineProps<{
  restaurantId: string;
}>();

// Numeric restaurantId (router params are always strings)
// restaurantId is a UUID string — keep as string for comparison
const restaurantIdNum = computed(() => props.restaurantId);

// Composables
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const { t } = useI18n();
const ordersStore = useOrdersStore();
const orderManagementStore = useOrderManagementStore();
const kitchenRealtime = useKitchenRealtimeService();
const audioNotifications = useAudioNotifications();

const handleRealtimeOrderEvent = (event: KitchenSSEEvent) => {
  if (ordersStore.handleSSEEvent(event)) void fetchOrders();
  void audioNotifications.handleSSEEvent(event);
};

// State
// The id, not the order: the store replaces the object on every update.
const selectedOrderId = ref<KitchenOrder["id"] | null>(null);
const viewMode = ref<"kanban" | "grid">("kanban");

// Computed
const {
  orders,
  stats,
  loading: isLoading,
  lastUpdated,
  error: ordersError,
} = storeToRefs(ordersStore);

// Only the first load may cover the board. Background refreshes (the 30s
// auto-refresh, realtime catch-up, after every action) used to flip the empty
// state off and raise the full-screen loading overlay whenever there were no
// orders: a white flash every 30 seconds on an idle kitchen screen.
const isInitialLoading = computed(
  () => isLoading.value && lastUpdated.value === null,
);

const selectedOrder = computed(() =>
  orders.value.find((order) => sameOrderId(order.id, selectedOrderId.value)),
);
// An order that left the board must not reopen the dialog if it comes back.
watch(selectedOrder, (order) => {
  if (!order) selectedOrderId.value = null;
});

const { filterOrders, sortOrders } = orderManagementStore;

const filteredOrders = computed(() => sortOrders(filterOrders(orders.value)));

const filteredPendingOrders = computed(() =>
  filteredOrders.value.filter((order) => order.status === "confirmed"),
);

const filteredPreparingOrders = computed(() =>
  filteredOrders.value.filter((order) => order.status === "preparing"),
);

const filteredReadyOrders = computed(() =>
  filteredOrders.value.filter((order) => order.status === "ready"),
);

type RealtimeDisplayStatus =
  | "connected"
  | "connecting"
  | "disconnected"
  | "error";

const realtimeConnectionStatus = computed<RealtimeDisplayStatus>(() => {
  switch (kitchenRealtime.status.value) {
    case "connected":
      return "connected";
    case "connecting":
    case "reconnecting":
      return "connecting";
    case "error":
      return "error";
    default:
      return "disconnected";
  }
});

const isRealtimeConnected = computed(() => kitchenRealtime.isConnected.value);

watch(
  () => ordersStore.missedOrders,
  (missed) => {
    if (missed) void audioNotifications.announceMissedOrders(missed.ids);
  },
);

// Events sent while the socket was down are gone, so catch up the moment it
// comes back instead of waiting for the next auto-refresh (or forever, when
// auto-refresh is off). The first connect is skipped: onMounted just fetched.
let hasConnected = false;
watch(
  () => kitchenRealtime.status.value,
  (status) => {
    if (status !== "connected") return;
    if (hasConnected) void fetchOrders();
    hasConnected = true;
  },
);

// Helpers
const getOrderStatusType = (
  status: OrderStatus,
): "pending" | "preparing" | "ready" => {
  if (status === "preparing") return "preparing";
  if (status === "ready") return "ready";
  return "pending";
};

// Methods
const setViewMode = (mode: "kanban" | "grid") => {
  viewMode.value = mode;
  localStorage.setItem("kitchen-view-mode", mode);
};

const fetchOrders = async () => {
  try {
    await ordersStore.fetchOrders(restaurantIdNum.value);
    // With nothing on the board yet, the page itself shows the error.
    if (ordersError.value && lastUpdated.value) {
      toast.error(t("kitchen.loadOrdersFailed") + ordersError.value);
    }
  } catch (error: unknown) {
    console.error("Failed to fetch orders:", error);
    toast.error(
      `${t("kitchen.loadOrdersFailed")}：${resolveUserFacingError(error, t).message}`,
    );
  }
};

const handleStartCooking = async (orderId: string | number, itemId: number) => {
  try {
    const queued = await ordersStore.startCooking(
      restaurantIdNum.value,
      orderId,
      itemId,
    );
    await audioNotifications.handleOrderStartCooking();
    if (queued) toast.info(t("kitchen.queuedOffline"));
    else toast.success(t("kitchen.startedPreparing"));
  } catch (error: unknown) {
    toast.error(
      `${t("kitchen.operationFailed")}：${resolveUserFacingError(error, t).message}`,
    );
  }
};

const handleMarkReady = async (orderId: string | number, itemId: number) => {
  try {
    const queued = await ordersStore.markReady(
      restaurantIdNum.value,
      orderId,
      itemId,
    );
    await audioNotifications.handleOrderMarkReady();
    if (queued) toast.info(t("kitchen.queuedOffline"));
    else toast.success(t("kitchen.orderCompleted"));
  } catch (error: unknown) {
    toast.error(
      `${t("kitchen.operationFailed")}：${resolveUserFacingError(error, t).message}`,
    );
  }
};

const handleViewDetails = (order: KitchenOrder) => {
  selectedOrderId.value = order.id;
};

// Both reject when nothing was sent or a request failed; the board reports it.
const handleBatchStartOrder = async (orderId: string | number) => {
  const order = orders.value.find((o) => sameOrderId(o.id, orderId));
  const itemIds = itemIdsToStart(order?.items ?? []);
  if (itemIds.length === 0) throw new Error("No items to start");
  let queued = false;
  try {
    for (const itemId of itemIds) {
      if (
        await ordersStore.startCooking(restaurantIdNum.value, orderId, itemId)
      )
        queued = true;
    }
    return queued;
  } finally {
    await fetchOrders();
  }
};

const handleBatchCompleteOrder = async (orderId: string | number) => {
  const order = orders.value.find((o) => sameOrderId(o.id, orderId));
  const itemIds = itemIdsToFinish(order?.items ?? []);
  if (itemIds.length === 0) throw new Error("No items to finish");
  let queued = false;
  try {
    for (const itemId of itemIds) {
      if (await ordersStore.markReady(restaurantIdNum.value, orderId, itemId))
        queued = true;
    }
    return queued;
  } finally {
    await fetchOrders();
  }
};

const handleUpdateOrderStatus = async (
  orderId: string | number,
  itemId: number,
  status: ItemStatus,
) => {
  try {
    const move =
      status === "preparing"
        ? ordersStore.startCooking
        : status === "ready"
          ? ordersStore.markReady
          : undefined;
    if (await move?.(restaurantIdNum.value, orderId, itemId))
      toast.info(t("kitchen.queuedOffline"));

    await fetchOrders();
  } catch (error: unknown) {
    toast.error(
      `${t("kitchen.updateStatusFailed")}：${resolveUserFacingError(error, t).message}`,
    );
  }
};

const handleLogout = async () => {
  try {
    await authStore.logout();
    await router.push(loginPath());
    toast.success(t("kitchen.loggedOut"));
  } catch (error: unknown) {
    toast.error(
      `${t("kitchen.logoutFailed")}：${resolveUserFacingError(error, t).message}`,
    );
  }
};

const handleRefresh = async () => {
  await fetchOrders();
};

const reconnectRealtime = async () => {
  kitchenRealtime.disconnect();
  await kitchenRealtime.connect(restaurantIdNum.value);
};

const handleOpenMyShifts = async () => {
  await router.push("/my-shifts");
};

const handleOpenSettings = async () => {
  await router.push("/settings");
};

const toggleFullscreen = () => {
  if (document.fullscreenElement) {
    document.exitFullscreen();
  } else {
    document.documentElement.requestFullscreen();
  }
};

// Auto-refresh logic
let refreshInterval: ReturnType<typeof setInterval> | null = null;
// Bounds how late a ticket can appear if an event is never sent (a failed
// broadcast leaves the socket looking healthy). Raise only after measuring
// delivery in a real shop.
const LIVE_POLL_INTERVAL_MS = 60_000;
let lastPollAt = Date.now();
let realtimeSubscriptionId: string | null = null;
let menuSubscriptionId: string | null = null;
let disposed = false;

const startAutoRefresh = () => {
  if (settingsStore.autoRefresh && refreshInterval === null) {
    refreshInterval = setInterval(() => {
      if (document.hidden) return;
      // Realtime events (and the catch-up fetch on reconnect) keep the board
      // current while the socket is up, so the poll only runs as a fallback
      // then: every tick when disconnected, once a minute when connected.
      if (
        isRealtimeConnected.value &&
        Date.now() - lastPollAt < LIVE_POLL_INTERVAL_MS
      ) {
        return;
      }
      lastPollAt = Date.now();
      fetchOrders();
    }, settingsStore.refreshInterval * 1000);
  }
};

const resumePolling = () => {
  if (
    document.hidden ||
    refreshInterval === null ||
    Date.now() - lastPollAt < settingsStore.refreshInterval * 1000
  )
    return;
  lastPollAt = Date.now();
  void fetchOrders();
};
const stopAutoRefresh = () => {
  if (refreshInterval) {
    clearInterval(refreshInterval);
    refreshInterval = null;
  }
};

// Adapter: the WebSocket realtimeService delivers the shared RealtimeEvent,
// while the orders store consumes the kitchen's legacy KitchenSSEEvent shape.
// Map explicitly (data/timestamp/type are what the store reads) instead of
// casting the whole object through `unknown`. The type field is narrowed to
// the KitchenSSEEvent union — safe because we only subscribe to the matching
// order event types below.
const toKitchenSSEEvent = (event: RealtimeEvent): KitchenSSEEvent => ({
  type: event.type as KitchenSSEEvent["type"],
  eventId: event.eventId,
  timestamp: event.timestamp,
  restaurantId: event.restaurantId,
  data: event.data,
});

// Lifecycle
onMounted(async () => {
  // Check authentication
  if (!authStore.isAuthenticated || !authStore.isChef) {
    await router.push(loginPath());
    return;
  }

  // Check restaurant permissions
  if (String(authStore.restaurantId) !== restaurantIdNum.value) {
    await router.push("/unauthorized");
    return;
  }

  // Load saved view mode preference
  const savedViewMode = localStorage.getItem("kitchen-view-mode");
  if (savedViewMode === "kanban" || savedViewMode === "grid") {
    viewMode.value = savedViewMode;
  }

  // Initial load
  await fetchOrders();
  if (disposed) return;

  realtimeSubscriptionId = kitchenRealtime.subscribe(
    [
      RealtimeEventType.NEW_ORDER,
      RealtimeEventType.ORDER_STATUS_UPDATE,
      RealtimeEventType.ORDER_ITEM_STATUS_UPDATE,
      RealtimeEventType.ORDER_CANCELLED,
    ],
    (event) => {
      handleRealtimeOrderEvent(toKitchenSSEEvent(event));
    },
  );
  menuSubscriptionId = kitchenRealtime.subscribe(
    [RealtimeEventType.MENU_AVAILABILITY_UPDATE],
    (event) => {
      if (
        event.type !== RealtimeEventType.MENU_AVAILABILITY_UPDATE ||
        event.restaurantId !== restaurantIdNum.value
      )
        return;
      toast.info(
        t(
          event.data.isAvailable &&
            (event.data.inventoryCount == null || event.data.inventoryCount > 0)
            ? "realtime.menuAvailable"
            : "realtime.menuUnavailable",
          { name: event.data.menuItemName },
        ),
      );
    },
  );
  await kitchenRealtime.connect(restaurantIdNum.value);
  if (disposed) return;

  // Start auto-refresh
  startAutoRefresh();
  document.addEventListener("visibilitychange", resumePolling);
});

// Cleanup — registered at setup scope (NOT inside async onMounted after await,
// which would log "onUnmounted is called when there is no active component instance")
onUnmounted(() => {
  disposed = true;
  stopAutoRefresh();
  document.removeEventListener("visibilitychange", resumePolling);
  if (realtimeSubscriptionId) {
    kitchenRealtime.unsubscribe(realtimeSubscriptionId);
    realtimeSubscriptionId = null;
  }
  if (menuSubscriptionId) kitchenRealtime.unsubscribe(menuSubscriptionId);
  kitchenRealtime.disconnect();
});
</script>
