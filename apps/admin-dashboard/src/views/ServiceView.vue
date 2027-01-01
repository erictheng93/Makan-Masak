<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("serviceView.title") }}</h1>
      <button type="button" class="btn-secondary" @click="refreshOrders">
        <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("serviceView.refresh") }}
      </button>
    </header>

    <dl class="ui-stat-strip">
      <div class="ui-stat">
        <dt>{{ t("serviceView.readyForDelivery") }}</dt>
        <dd
          class="ui-stat-value"
          :class="orderStats.readyForDelivery > 0 && 'text-ios-orange'"
        >
          {{ orderStats.readyForDelivery }}
        </dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("serviceView.delivering") }}</dt>
        <dd class="ui-stat-value">{{ orderStats.delivering }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("serviceView.delivered") }}</dt>
        <dd class="ui-stat-value">{{ todayDelivered }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("serviceView.avgDeliveryTime") }}</dt>
        <dd class="ui-stat-value">
          {{ avgDeliveryTime }} {{ t("serviceView.minutes") }}
        </dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div class="ui-toolbar justify-between p-4">
        <h2 class="text-base font-semibold">
          {{ t("serviceView.pendingOrders") }}
        </h2>
        <select
          id="serviceview-selectedTable"
          v-model="selectedTable"
          :aria-label="t('orders.columns.tableNumber')"
        >
          <option value="">{{ t("serviceView.allTables") }}</option>
          <option v-for="table in availableTables" :key="table" :value="table">
            {{ t("serviceView.tableNumber", { number: table }) }}
          </option>
        </select>
      </div>
      <p
        v-if="!canClaim"
        data-testid="delivery-role-hint"
        class="px-4 pb-2 text-sm text-ios-secondary"
      >
        {{ t("serviceView.claimRoleHint") }}
      </p>

      <div v-if="!ordersLoaded" class="space-y-3 p-4" aria-busy="true">
        <div v-for="n in 3" :key="n" class="ui-skeleton h-28" />
      </div>
      <LoadError
        v-else-if="loadFailed && orders.length === 0"
        :title="t('serviceView.loadFailed')"
        @retry="refreshOrders"
      />
      <div v-else-if="filteredOrders.length === 0" class="ui-empty-state">
        <CheckCircleIcon aria-hidden="true" />
        <h3>{{ t("serviceView.noOrders") }}</h3>
        <p>{{ t("serviceView.allDelivered") }}</p>
        <button
          v-if="selectedTable"
          type="button"
          class="btn-secondary"
          @click="selectedTable = ''"
        >
          {{ t("serviceView.allTables") }}
        </button>
      </div>
      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="order in filteredOrders"
          :key="order.id"
          class="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
        >
          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h3 class="text-3xl font-bold tracking-tight break-words">
                {{
                  ["table", "seat"].includes(order.orderType)
                    ? t("serviceView.tableNumber", {
                        number: order.tableNumber,
                      })
                    : t("serviceView.takeawayDelivery")
                }}
              </h3>
              <span
                class="text-base font-semibold"
                :class="waitTone(order.readyAt)"
              >
                {{ waitingText(order.readyAt) }}
              </span>
              <span v-if="order.localPhase" class="badge badge-info">
                {{ t("serviceView.delivering") }}
                {{ getDeliveryDuration(order.deliveryStartTime) }}
              </span>
              <span class="text-sm text-ios-secondary">
                {{ order.orderNumber }}
              </span>
            </div>
            <ul class="space-y-1 text-base">
              <li v-for="item in order.items" :key="item.id">
                <span class="font-semibold">{{ item.quantity }} ×</span>
                {{ item.menuItemName }}
                <span
                  v-if="customizationText(item)"
                  class="text-sm text-ios-secondary"
                >
                  {{ customizationText(item) }}
                </span>
                <p
                  v-if="item.specialInstructions"
                  class="text-sm text-ios-orange"
                >
                  {{ item.specialInstructions }}
                </p>
              </li>
            </ul>
            <p v-if="order.deliveryNotes" class="text-sm text-ios-orange">
              {{ order.deliveryNotes }}
            </p>
            <p
              v-if="order.customerInfo.name || order.customerInfo.phone"
              class="text-sm text-ios-secondary"
            >
              {{ order.customerInfo.name }} {{ order.customerInfo.phone }}
            </p>
          </div>
          <div class="flex flex-col gap-2 sm:w-48">
            <button
              v-if="canClaim && order.status === 'ready' && !order.localPhase"
              type="button"
              class="btn-primary btn-lg"
              :disabled="rowWrites.isPending(order.id)"
              @click="startDelivery(order)"
            >
              <ArrowPathIcon
                v-if="rowWrites.isPending(order.id)"
                class="h-4 w-4 animate-spin"
                aria-hidden="true"
              />
              {{ t("serviceView.startDelivery") }}
            </button>
            <button
              v-else-if="
                canDeliver &&
                order.localPhase === 'delivering' &&
                order.assignedTo === String(authStore.user?.id)
              "
              type="button"
              class="btn-primary btn-lg"
              :disabled="rowWrites.isPending(order.id)"
              @click="completeDelivery(order)"
            >
              {{ t("serviceView.confirmDelivery") }}
            </button>
            <button
              v-if="order.customerInfo.phone"
              type="button"
              class="btn-ghost"
              @click="selectedOrderForContact = order"
            >
              {{ t("serviceView.contactCustomer") }}
            </button>
          </div>
        </li>
      </ul>
    </section>

    <section class="ui-panel">
      <div class="ui-toolbar justify-between p-4">
        <h2 class="text-base font-semibold">
          {{ t("serviceView.todayTimeline") }}
        </h2>
        <p class="text-sm text-ios-secondary">
          {{ t("serviceView.serviceEfficiency") }}
          <span class="font-semibold tabular-nums"
            >{{ deliveryEfficiency }}%</span
          >
        </p>
      </div>
      <ul
        v-if="todayDeliveryRecords.length"
        class="max-h-64 divide-y divide-ios-separator overflow-y-auto px-4 pb-2 text-sm"
      >
        <li
          v-for="record in todayDeliveryRecords"
          :key="record.id"
          class="flex justify-between gap-3 py-2"
        >
          <span>
            <span class="text-ios-secondary tabular-nums">{{
              record.completedAt
            }}</span>
            {{ record.orderNumber }}
          </span>
          <span class="tabular-nums"
            >{{ record.duration }} {{ t("serviceView.minutes") }}</span
          >
        </li>
      </ul>
    </section>

    <AppDialog
      :open="Boolean(selectedOrderForContact)"
      :title="t('serviceView.contactCustomer')"
      size="sm"
      @close="selectedOrderForContact = null"
    >
      <template v-if="selectedOrderForContact">
        <p class="text-sm text-ios-secondary">
          {{ selectedOrderForContact.orderNumber }}
        </p>
        <p class="text-lg font-semibold">
          {{ selectedOrderForContact.customerInfo.name }}
          {{ selectedOrderForContact.customerInfo.phone }}
        </p>
      </template>
      <template #footer>
        <button type="button" class="btn-secondary" @click="contact('sms')">
          {{ t("serviceView.sendMessage") }}
        </button>
        <button type="button" class="btn-primary" @click="contact('tel')">
          {{ t("serviceView.makeCall") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { ArrowPathIcon, CheckCircleIcon } from "@heroicons/vue/24/outline";
import { useToast } from "vue-toastification";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useRowWrites } from "@/composables/useRowWrites";
import { useAuthStore } from "@/stores/auth";
import { ROLE_STATUS_PERMISSIONS } from "@makanmasak/shared-types";
import { api, unwrapApiData } from "@/services/api";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useLiveOrderRefresh } from "@/composables/useLiveOrderRefresh";
import { useWebSocketService } from "@/services/websocketService";
import {
  RealtimeEventType,
  type Order as ApiOrder,
  type OrderItem as ApiOrderItem,
} from "@makanmasak/shared-types";

const { t } = useI18n();
const { formatTime } = useDateFormatter();
const toast = useToast();
const authStore = useAuthStore();

// Type definitions
interface ServiceCustomerInfo {
  name: string;
  phone: string;
}

interface ServiceOrderItem extends ApiOrderItem {
  menuItemName: string;
  specialInstructions?: string;
}

interface ServiceOrder {
  id: string;
  orderNumber: string;
  tableNumber: string;
  orderType: NonNullable<ApiOrder["orderType"]>;
  status: ApiOrder["status"];
  localPhase?: "delivering";
  readyAt: number;
  deliveryStartTime?: string | number | null;
  customerInfo: ServiceCustomerInfo;
  deliveryNotes?: string;
  assignedTo?: string;
  deliveredAt?: string | number | null;
  items: ServiceOrderItem[];
}

// 響應式數據
// Waiting times are worked out from this, so they move without a refresh.
const now = ref(Date.now());
const ordersLoaded = ref(false);
const loadFailed = ref(false);
const rowWrites = useRowWrites<string>();
// POST /orders/:id/delivery-claim is requireRole([0, 3]).
const canClaim = computed(() => [0, 3].includes(authStore.user?.role ?? -1));
const canDeliver = computed(() =>
  Boolean(
    ROLE_STATUS_PERMISSIONS[authStore.user?.role ?? -1]?.includes("delivered"),
  ),
);
const selectedTable = ref("");
const todayDelivered = ref(0);
const deliveryEfficiency = ref(0);
const avgDeliveryTime = ref(0);

const selectedOrderForContact = ref<ServiceOrder | null>(null);

let timeInterval: NodeJS.Timeout | null = null;
// Order events refetch at once. The poll keeps its pace while the socket is up:
// a lost event would let two runners go for the same dish.
const { load, refreshSoon } = useLiveOrderRefresh(() => refreshOrders());
const orderPoller = createVisibilityAwarePoller({
  intervalMs: 15_000,
  onTick: () => refreshOrders(),
});

const socket = useWebSocketService();
const claimSubscription = socket.subscribe(
  [RealtimeEventType.ORDER_DELIVERY_CLAIMED],
  (event) => {
    if (event.type !== RealtimeEventType.ORDER_DELIVERY_CLAIMED) return;
    const { orderId, deliveryAssignedTo, deliveryStartTime } = event.data;
    const order = orders.value.find((candidate) => candidate.id === orderId);
    if (order?.status === "ready") {
      order.localPhase = "delivering";
      order.assignedTo = deliveryAssignedTo;
      order.deliveryStartTime = deliveryStartTime;
    }
    // A list requested just before the claim may still arrive without it.
    refreshSoon();
  },
);

// 訂單數據 - fetched from API
const orders = ref<ServiceOrder[]>([]);

// 「配送中」是這台裝置上的本地標記,不是訂單狀態——伺服器只認 ORDER_STATUSES 的
// 八個值。存進 sessionStorage,讓重新整理清單或重載頁面都不會把送菜員手上的單洗掉。
const DELIVERY_PHASE_STORAGE_KEY_PREFIX = "service-view:delivery-phase";

interface LocalDeliveryPhase {
  deliveryStartTime: string;
  assignedTo: string;
}

function getDeliveryPhaseStorageKey(): string | null {
  const restaurantId = authStore.restaurantId;
  const userId = authStore.user?.id;
  if (restaurantId == null || restaurantId === "" || userId == null) {
    return null;
  }

  return `${DELIVERY_PHASE_STORAGE_KEY_PREFIX}:${encodeURIComponent(
    String(restaurantId),
  )}:${encodeURIComponent(String(userId))}`;
}

function readStoredDeliveryPhases(
  storageKey = getDeliveryPhaseStorageKey(),
): Record<string, LocalDeliveryPhase> {
  if (!storageKey) return {};

  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const restored: Record<string, LocalDeliveryPhase> = {};
    for (const [id, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      const phase = value as Partial<LocalDeliveryPhase> | null;
      if (typeof phase?.deliveryStartTime !== "string") continue;
      restored[id] = {
        deliveryStartTime: phase.deliveryStartTime,
        assignedTo:
          typeof phase.assignedTo === "string" ? phase.assignedTo : "",
      };
    }
    return restored;
  } catch {
    // Private-mode browsers throw on access; a lost phase is recoverable.
    return {};
  }
}

let loadedDeliveryPhaseStorageKey = getDeliveryPhaseStorageKey();
const localDeliveryPhases = ref<Record<string, LocalDeliveryPhase>>(
  readStoredDeliveryPhases(loadedDeliveryPhaseStorageKey),
);

function syncDeliveryPhasesWithAuthenticatedSession() {
  const storageKey = getDeliveryPhaseStorageKey();
  if (storageKey === loadedDeliveryPhaseStorageKey) return false;

  loadedDeliveryPhaseStorageKey = storageKey;
  localDeliveryPhases.value = readStoredDeliveryPhases(storageKey);
  // Do not leave an earlier session's delivery actions usable while its
  // replacement list is loading.
  orders.value = [];
  return true;
}

function persistDeliveryPhases() {
  const storageKey = getDeliveryPhaseStorageKey();
  if (!storageKey) return;

  try {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify(localDeliveryPhases.value),
    );
  } catch {
    // Keeping the in-memory phase is still better than dropping it.
  }
}

// 伺服器不再列為 ready 的單(已送達或已取消)留著只會讓 key 無限累積。
function pruneDeliveryPhases(readyOrderIds: string[]) {
  const stillReady = new Set(readyOrderIds);
  let changed = false;
  for (const id of Object.keys(localDeliveryPhases.value)) {
    if (!stillReady.has(id)) {
      delete localDeliveryPhases.value[id];
      changed = true;
    }
  }
  if (changed) persistDeliveryPhases();
}

function isCompleteReadyOrderResponse(response: { data: unknown }) {
  const payload = response.data;
  if (!payload || typeof payload !== "object") return false;

  const pagination = (payload as { pagination?: unknown }).pagination;
  if (!pagination || typeof pagination !== "object") return false;

  const totalPages = (pagination as { totalPages?: unknown }).totalPages;
  return typeof totalPages === "number" && totalPages <= 1;
}

// 今日配送記錄 - populated from delivered orders
const todayDeliveryRecords = ref<
  Array<{
    id: string;
    orderNumber: string;
    completedAt: string;
    duration: number;
  }>
>([]);

// 計算屬性
const orderStats = computed(() => ({
  readyForDelivery: orders.value.filter(
    (o) => o.status === "ready" && !o.localPhase,
  ).length,
  delivering: orders.value.filter((o) => o.localPhase === "delivering").length,
}));

const availableTables = computed(() => {
  const tables = new Set(
    orders.value.map((o) => o.tableNumber).filter(Boolean),
  );
  return Array.from(tables).sort();
});

const filteredOrders = computed(() => {
  let filtered = orders.value.filter(
    (o) => o.status === "ready" || o.localPhase === "delivering",
  );

  if (selectedTable.value) {
    filtered = filtered.filter((o) => o.tableNumber === selectedTable.value);
  }

  // 等最久的排最前面
  return filtered.sort(
    (a, b) => new Date(a.readyAt).getTime() - new Date(b.readyAt).getTime(),
  );
});

// 方法
const updateAverageDeliveryTime = () => {
  const records = todayDeliveryRecords.value;
  if (records.length === 0) return;
  avgDeliveryTime.value = Math.round(
    records.reduce((sum, r) => sum + r.duration, 0) / records.length,
  );
};

const refreshOrders = async () => {
  try {
    // Auth may hydrate after this view is created, or change without a reload.
    syncDeliveryPhasesWithAuthenticatedSession();

    // Delivery in progress is local to this device, so only fetch server-ready orders.
    const response = await rowWrites.read(() =>
      api.get("/orders", {
        status: "ready",
        restaurantId: authStore.restaurantId,
      }),
    );
    const data = unwrapApiData<ApiOrder[]>(response);
    if (Array.isArray(data)) {
      // `/orders` is paginated. Only an explicitly single-page response proves
      // that a locally tracked order has left the server's ready set.
      if (isCompleteReadyOrderResponse(response)) {
        pruneDeliveryPhases(data.map((order) => String(order.id)));
      }
      orders.value = data.map((order) => {
        // The rebuilt row would otherwise drop the phase this device is
        // holding, sending an in-progress delivery back to「開始配送」.
        return {
          id: order.id,
          orderNumber: order.orderNumber,
          tableNumber: order.table?.number ?? "",
          orderType: order.orderType ?? "table",
          status: order.status,
          localPhase: order.deliveryAssignedTo
            ? ("delivering" as const)
            : undefined,
          deliveryStartTime: order.deliveryStartTime,
          assignedTo: order.deliveryAssignedTo ?? undefined,
          readyAt: order.readyAt ?? order.updatedAt,
          customerInfo: {
            name: order.customerInfo?.name ?? order.customer?.fullName ?? "",
            phone: order.customerInfo?.phone ?? order.customer?.phone ?? "",
          },
          deliveryNotes: order.notes ?? "",
          items: (order.items ?? []).map((item) => ({
            ...item,
            menuItemName: item.itemSnapshot?.name ?? item.menuItem?.name ?? "",
            specialInstructions: item.customizations?.specialInstructions,
          })),
        };
      });
    }

    // Also fetch today's delivered orders for the timeline
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const deliveredResponse = await rowWrites.read(() =>
      api.get("/orders", {
        status: "delivered",
        restaurantId: authStore.restaurantId,
        dateFrom: todayStart.toISOString(),
      }),
    );
    const deliveredData = unwrapApiData<ApiOrder[]>(deliveredResponse);
    if (Array.isArray(deliveredData)) {
      todayDelivered.value = deliveredData.length;
      todayDeliveryRecords.value = deliveredData.map((order) => {
        const completedAt = order.deliveredAt ?? order.updatedAt;
        const startTime = order.readyAt ?? order.createdAt;
        const duration =
          completedAt && startTime
            ? Math.round(
                (new Date(completedAt).getTime() -
                  new Date(startTime).getTime()) /
                  (1000 * 60),
              )
            : 0;
        return {
          id: order.id,
          orderNumber: order.orderNumber,
          completedAt: formatClockTime(completedAt) || "-",
          duration,
        };
      });

      updateAverageDeliveryTime();

      // Calculate efficiency (on-time percentage estimate)
      deliveryEfficiency.value =
        todayDelivered.value > 0
          ? Math.min(
              100,
              Math.round(
                (todayDeliveryRecords.value.filter((r) => r.duration <= 10)
                  .length /
                  todayDelivered.value) *
                  100,
              ),
            )
          : 0;
    }
    loadFailed.value = false;
  } catch (err) {
    console.error("Failed to refresh orders:", err);
    loadFailed.value = true;
  } finally {
    ordersLoaded.value = true;
  }
};

watch(getDeliveryPhaseStorageKey, (storageKey, previousStorageKey) => {
  if (storageKey === previousStorageKey) return;
  if (syncDeliveryPhasesWithAuthenticatedSession() && storageKey) {
    void refreshOrders();
  }
});

// A claim can lose to a colleague, so it waits for the server.
const startDelivery = (order: ServiceOrder) =>
  rowWrites.run(order.id, async () => {
    try {
      const response = await rowWrites.track(() =>
        api.post(`/orders/${order.id}/delivery-claim`),
      );
      const claimed = unwrapApiData<ApiOrder>(response);
      const row = orders.value.find((candidate) => candidate.id === order.id);
      if (row && claimed) {
        row.localPhase = "delivering";
        row.deliveryStartTime = claimed.deliveryStartTime;
        row.assignedTo = claimed.deliveryAssignedTo ?? undefined;
      }
    } catch (err) {
      console.error("Failed to claim delivery", err);
      toast.error(t("serviceView.actionFailed"));
      await refreshOrders();
    }
  });

const completeDelivery = (order: ServiceOrder) =>
  rowWrites.run(order.id, async () => {
    syncDeliveryPhasesWithAuthenticatedSession();

    const findRow = () => orders.value.find((o) => o.id === order.id);
    const row = findRow();
    const previous = row && {
      status: row.status,
      localPhase: row.localPhase,
      deliveredAt: row.deliveredAt,
    };
    const phaseKey = String(order.id);
    const storedPhase = localDeliveryPhases.value[phaseKey];
    const previousAverage = avgDeliveryTime.value;
    const recordId = `local-${order.id}`;

    delete localDeliveryPhases.value[phaseKey];
    persistDeliveryPhases();
    if (row) {
      row.status = "delivered";
      row.localPhase = undefined;
      row.deliveredAt = new Date().toISOString();

      todayDelivered.value++;
      todayDeliveryRecords.value.unshift({
        id: recordId,
        orderNumber: order.orderNumber,
        completedAt: formatClockTime(new Date()) || "-",
        duration: order.deliveryStartTime
          ? Math.round(
              (Date.now() - new Date(order.deliveryStartTime).getTime()) /
                (1000 * 60),
            )
          : 0,
      });
      updateAverageDeliveryTime();
    }

    try {
      await rowWrites.track(() =>
        api.put(`/orders/${order.id}/status`, {
          status: "delivered",
          notes: `Delivered by service crew`,
        }),
      );
    } catch (err) {
      console.error("Complete delivery error:", err);
      const current = findRow();
      if (previous && current?.status === "delivered") {
        Object.assign(current, previous);
      }
      const index = todayDeliveryRecords.value.findIndex(
        (r) => r.id === recordId,
      );
      if (index > -1) {
        todayDeliveryRecords.value.splice(index, 1);
        todayDelivered.value--;
        avgDeliveryTime.value = previousAverage;
      }
      if (storedPhase) {
        localDeliveryPhases.value[phaseKey] = storedPhase;
        persistDeliveryPhases();
      }
      toast.error(t("serviceView.actionFailed"));
      // Refresh from server on error
      await refreshOrders();
    }
  });

const contact = (scheme: "tel" | "sms") => {
  const phone = selectedOrderForContact.value?.customerInfo.phone;
  if (phone) window.open(`${scheme}:${phone}`);
  selectedOrderForContact.value = null;
};

const minutesSince = (value: string | number) =>
  Math.max(0, Math.floor((now.value - new Date(value).getTime()) / 60_000));

const waitingText = (readyAt: number) => {
  const minutes = minutesSince(readyAt);
  if (minutes < 1) return t("serviceView.justReady");
  return minutes < 60
    ? t("serviceView.waitingMinutes", { minutes })
    : t("serviceView.waitingHours", { hours: Math.floor(minutes / 60) });
};

// Ten minutes is the line the on-time share below is measured against.
const waitTone = (readyAt: number) => {
  const minutes = minutesSince(readyAt);
  if (minutes >= 10) return "text-ios-red";
  return minutes >= 5 ? "text-ios-orange" : "text-ios-secondary";
};

const customizationText = (item: ServiceOrderItem) => {
  const { size, options, addOns } = item.customizations ?? {};
  return [
    size?.name,
    ...(options ?? []).map((option) => option.choiceName),
    ...(addOns ?? []).map((addOn) => `${addOn.name} × ${addOn.quantity}`),
  ]
    .filter(Boolean)
    .join("、");
};

const getDeliveryDuration = (startTime: string | number | null | undefined) => {
  if (!startTime) return "";
  return `${minutesSince(startTime)} ${t("serviceView.minutes")}`;
};

// Keeps the null/empty guard; also converts ISO strings to a Date because
// formatTime treats a bare string as an "HH:mm" time-of-day, not a datetime.
const formatClockTime = (
  dateTime: string | number | Date | null | undefined,
) => {
  if (!dateTime) return "-";
  const date = typeof dateTime === "string" ? new Date(dateTime) : dateTime;
  return formatTime(date);
};

// 生命週期
onMounted(() => {
  timeInterval = setInterval(() => (now.value = Date.now()), 30_000);

  // Fetch orders from API
  orderPoller.start();
  load(refreshOrders);
});

onUnmounted(() => {
  if (timeInterval) clearInterval(timeInterval);
  orderPoller.stop();
  socket.unsubscribe(claimSubscription);
});
</script>
