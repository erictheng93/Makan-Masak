import { defineStore } from "pinia";
import { ref, computed, watch, watchEffect, onScopeDispose } from "vue";
import { kitchenApi } from "@/services/kitchenApi";
import { offlineService } from "@/services/offlineService";
import type {
  KitchenOrder,
  KitchenStats,
  KitchenSSEEvent,
  OrderStatus,
  ItemStatus,
} from "@/types";
import { t } from "@/i18n";
import { sameOrderId, toOrderId } from "@/utils/orderId";
import { itemIdsToFinish, itemIdsToStart } from "@/utils/items";
import { useSettingsStore } from "@/stores/settings";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isKitchenOrder = (value: unknown): value is KitchenOrder =>
  isRecord(value) &&
  toOrderId(value.id) !== null &&
  typeof value.orderNumber === "string" &&
  Array.isArray(value.items);

const isOrderStatus = (value: unknown): value is OrderStatus =>
  typeof value === "string" &&
  [
    "pending",
    "confirmed",
    "preparing",
    "ready",
    "delivered",
    "paid",
    "cancelled",
    "refunded",
  ].includes(value);

// The statuses the kitchen board shows; the REST list returns exactly these.
const isKitchenBoardStatus = (value: unknown): boolean =>
  value === "confirmed" || value === "preparing" || value === "ready";

// Forward-only ranks: our own writes and overlays never move anything back.
const ITEM_RANK: Record<ItemStatus, number> = {
  pending: 0,
  preparing: 1,
  ready: 2,
  completed: 3,
};
const ORDER_RANK: Partial<Record<OrderStatus, number>> = {
  confirmed: 1,
  preparing: 2,
  ready: 3,
  delivered: 4,
};

const advanceItem = (
  order: KitchenOrder,
  itemId: number,
  status: ItemStatus,
  at: string,
  orderStatus?: OrderStatus,
): boolean => {
  const item = order.items.find((i) => i.id === itemId);
  if (!item) return false;

  if (ITEM_RANK[status] >= ITEM_RANK[item.status]) {
    item.status = status;
    if (status === "preparing" && !item.startedAt) item.startedAt = at;
    else if (status === "ready" && !item.completedAt) item.completedAt = at;
  }
  if (
    orderStatus &&
    !((ORDER_RANK[orderStatus] ?? 9) < (ORDER_RANK[order.status] ?? 0))
  ) {
    order.status = orderStatus;
  }
  return true;
};

/** An online item tap, kept until a list request sent after its reply lands. */
interface ItemTap {
  orderId: string | number;
  itemId: number;
  status: ItemStatus;
  at: string;
  orderStatus?: OrderStatus;
  confirmed?: number;
  /** Settles, never rejects, once the server has answered. */
  done?: Promise<unknown>;
}

// "Done" takes the place of "Start" at once, so the second half of a double tap
// lands on it. Anything slower is a cook who means it.
const DOUBLE_TAP_MS = 400;

const normalizeEventType = (type: KitchenSSEEvent["type"]) => {
  switch (type) {
    case "new_order":
      return "NEW_ORDER";
    case "order_status_update":
      return "ORDER_STATUS_UPDATE";
    case "order_item_status_update":
      return "ORDER_ITEM_STATUS_UPDATE";
    case "order_cancelled":
      return "ORDER_CANCELLED";
    default:
      return type;
  }
};

const timestampToIso = (timestamp: KitchenSSEEvent["timestamp"]) => {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime())
    ? new Date().toISOString()
    : date.toISOString();
};

const eventDeliveryType = (
  info: unknown,
): "dine_in" | "takeaway" | "delivery" | undefined => {
  const type = isRecord(info) ? info.type : undefined;
  return type === "dine_in" || type === "takeaway" || type === "delivery"
    ? type
    : undefined;
};

const buildKitchenOrderFromRealtimeData = (
  data: Record<string, unknown>,
  timestamp: KitchenSSEEvent["timestamp"],
): KitchenOrder | null => {
  const orderId = toOrderId(data.orderId);
  if (orderId === null) return null;

  const items = Array.isArray(data.items)
    ? data.items.map((item) => {
        const row = isRecord(item) ? item : {};
        return {
          id: Number(row.orderItemId ?? row.id ?? row.menuItemId ?? 0),
          name: String(row.menuItemName ?? row.name ?? ""),
          quantity: Number(row.quantity ?? 0),
          status: "pending" as const,
          notes: typeof row.notes === "string" ? row.notes : undefined,
          customizations: Array.isArray(row.customizations)
            ? row.customizations.map(String)
            : undefined,
          priority: "normal" as const,
          price: Number(row.price ?? 0),
        };
      })
    : [];

  const customer = isRecord(data.customer) ? data.customer : null;
  const tableId =
    data.tableId === undefined || data.tableId === null
      ? undefined
      : Number(data.tableId);

  return {
    id: orderId,
    orderNumber: String(data.orderNumber ?? `#${orderId}`),
    tableId: Number.isFinite(tableId) ? tableId : undefined,
    tableName:
      typeof data.tableName === "string"
        ? data.tableName
        : Number.isFinite(tableId)
          ? `Table ${tableId}`
          : undefined,
    // Servers before NEW_ORDER carried a status only announced orders that
    // were already on the board, so "confirmed" stays the fallback.
    status: isOrderStatus(data.status) ? data.status : "confirmed",
    deliveryInfo: {
      // Table-based guess is only the fallback for servers that predate
      // deliveryInfo on the event (a shop-code dine-in has no table).
      type:
        eventDeliveryType(data.deliveryInfo) ??
        (Number.isFinite(tableId) ? "dine_in" : "takeaway"),
    },
    orderSource:
      typeof data.orderSource === "string"
        ? (data.orderSource as KitchenOrder["orderSource"])
        : undefined,
    items,
    customerName:
      typeof customer?.name === "string" ? customer.name : undefined,
    notes: typeof data.notes === "string" ? data.notes : undefined,
    createdAt: timestampToIso(timestamp),
    totalItems: items.reduce((sum, item) => sum + item.quantity, 0),
    priority: "normal",
    elapsedTime: 0,
    totalAmount: Number(data.totalAmount ?? 0),
  };
};

const extractKitchenOrderPayload = (payload: unknown): KitchenOrder | null => {
  if (isRecord(payload) && isKitchenOrder(payload.order)) {
    return payload.order;
  }

  if (isKitchenOrder(payload)) {
    return payload;
  }

  return null;
};

const extractNewOrder = (event: KitchenSSEEvent): KitchenOrder | null => {
  const payloadOrder = extractKitchenOrderPayload(event.payload);
  if (payloadOrder) return payloadOrder;

  if (isRecord(event.data)) {
    const dataOrder = extractKitchenOrderPayload(event.data);
    if (dataOrder) return dataOrder;
    return buildKitchenOrderFromRealtimeData(event.data, event.timestamp);
  }

  return null;
};

const eventData = (event: KitchenSSEEvent) =>
  isRecord(event.payload)
    ? event.payload
    : isRecord(event.data)
      ? event.data
      : null;

const eventOrderId = (
  event: KitchenSSEEvent,
  payload: Record<string, unknown> | null,
): string | null => {
  const id = toOrderId(event.orderId ?? payload?.orderId);
  return id === null ? null : String(id);
};

export const useOrdersStore = defineStore("orders", () => {
  // State
  const orders = ref<KitchenOrder[]>([]);
  const stats = ref<KitchenStats>({
    pendingCount: 0,
    preparingCount: 0,
    readyCount: 0,
    completedToday: 0,
    averageCookingTime: 0,
    averageWaitingTime: 0,
    efficiency: 0,
    urgentOrders: 0,
  });
  const loading = ref(false);
  const error = ref<string | null>(null);
  const lastUpdated = ref<Date | null>(null);
  let latestFetch = 0;
  let boardRestaurant: string | undefined;
  let realtimeEventCount = 0;
  const itemTaps = new Map<string, ItemTap>();
  let replyCount = 0;
  // Orders already heard or shown, so catching up chimes only for the rest.
  const knownOrderIds = new Set<string>();
  let hasServerBaseline = false;
  /** Confirmed orders a later fetch turned up without any realtime event. */
  const missedOrders = ref<{ ids: string[] } | null>(null);

  // Computed
  const pendingOrders = computed(
    () => orders.value.filter((order) => order.status === "confirmed"), // CONFIRMED
  );

  const preparingOrders = computed(
    () => orders.value.filter((order) => order.status === "preparing"), // PREPARING
  );

  const readyOrders = computed(
    () => orders.value.filter((order) => order.status === "ready"), // READY
  );

  const urgentOrders = computed(() =>
    orders.value.filter((order) => order.priority === "urgent"),
  );

  const totalOrders = computed(() => orders.value.length);

  // One clock for waiting time and urgency: every card and the urgent tile.
  const settingsStore = useSettingsStore();
  const clock = ref(0);
  let clockTimer: ReturnType<typeof setInterval> | undefined;
  const syncClock = () => {
    clearInterval(clockTimer);
    if (document.hidden) return;
    clock.value++;
    clockTimer = setInterval(() => clock.value++, 30_000);
  };
  syncClock();
  document.addEventListener("visibilitychange", syncClock);
  onScopeDispose(() => {
    clearInterval(clockTimer);
    document.removeEventListener("visibilitychange", syncClock);
  });

  watchEffect(() => {
    void clock.value;
    const now = Date.now();
    const { urgentThreshold, warningThreshold } = settingsStore.settings;
    let urgent = 0;
    for (const order of orders.value) {
      const age = now - new Date(order.createdAt).getTime();
      if (Number.isNaN(age)) continue;
      const minutes = Math.max(0, Math.floor(age / 60_000));
      order.elapsedTime = minutes;
      order.priority =
        order.status === "ready" || minutes < warningThreshold
          ? "normal"
          : minutes < urgentThreshold
            ? "high"
            : "urgent";
      if (order.status !== "ready" && minutes >= urgentThreshold) urgent++;
    }
    stats.value.urgentOrders = urgent;
  });

  // Server or cached data may predate taps that are queued, in flight, or
  // answered after the request was sent: put those back on top of it.
  const overlayTaps = (list: KitchenOrder[], sentAt: number) => {
    const advance = (
      orderId: string | number,
      itemId: number,
      status: ItemStatus,
      at: string,
      orderStatus?: OrderStatus,
    ) => {
      const order = list.find((o) => sameOrderId(o.id, orderId));
      if (order) advanceItem(order, itemId, status, at, orderStatus);
    };

    for (const { type, orderId, itemId, timestamp } of offlineService
      .pendingActions.value) {
      if (!itemId || (type !== "start_cooking" && type !== "mark_ready"))
        continue;
      advance(
        orderId,
        itemId,
        type === "mark_ready" ? "ready" : "preparing",
        new Date(timestamp).toISOString(),
      );
    }

    for (const [key, tap] of itemTaps) {
      if (tap.confirmed !== undefined && tap.confirmed <= sentAt) {
        itemTaps.delete(key);
        continue;
      }
      advance(tap.orderId, tap.itemId, tap.status, tap.at, tap.orderStatus);
    }
  };

  /**
   * 從 API 獲取訂單資料
   */
  const fetchOrders = async (restaurantId: number | string) => {
    if (
      boardRestaurant !== undefined &&
      boardRestaurant !== String(restaurantId)
    )
      reset();
    boardRestaurant = String(restaurantId);
    const request = ++latestFetch;
    loading.value = true;
    error.value = null;

    // 綁定離線快取到本次請求的餐廳，避免共用裝置讀到其他餐廳的舊訂單
    offlineService.setActiveRestaurant(restaurantId);
    const scope = offlineService.currentRestaurantId;
    const current = () =>
      request === latestFetch && scope === offlineService.currentRestaurantId;

    try {
      let eventsBefore = realtimeEventCount;
      let sentAt = replyCount;
      let response = await kitchenApi.getOrders(restaurantId);
      if (!current()) return;
      // The response may predate an event applied while it was in flight, so
      // ask again. Only once: constant traffic must not keep this looping.
      if (eventsBefore !== realtimeEventCount) {
        eventsBefore = realtimeEventCount;
        sentAt = replyCount;
        response = await kitchenApi.getOrders(restaurantId);
        if (!current()) return;
      }

      if (response.success && response.data) {
        // 合併所有狀態的訂單
        const allOrders = [
          ...response.data.pending,
          ...response.data.preparing,
          ...response.data.ready,
        ];

        const missed = response.data.pending
          .map((order) => String(order.id))
          .filter((id) => !knownOrderIds.has(id));
        allOrders.forEach((order) => knownOrderIds.add(String(order.id)));
        if (hasServerBaseline && missed.length > 0) {
          missedOrders.value = { ids: missed };
        }
        hasServerBaseline = true;

        // Cache what the server said, before local taps are laid over it.
        offlineService.cacheOrders(allOrders, restaurantId);
        overlayTaps(allOrders, sentAt);
        orders.value = allOrders;
        stats.value = response.data.stats;
        lastUpdated.value = new Date();

        console.log(
          `Loaded ${allOrders.length} orders for restaurant ${restaurantId}`,
        );
      } else {
        throw new Error(response.error || "載入訂單失敗");
      }
    } catch (err: unknown) {
      if (!current()) return;
      const cachedOrders = offlineService.getCachedOrders(restaurantId);
      if (shouldQueueOfflineAction() && cachedOrders.length > 0) {
        overlayTaps(cachedOrders, -1);
        orders.value = cachedOrders;
        updateStats();
        lastUpdated.value = new Date();
        error.value = null;
        return;
      }

      // `error` is rendered, so it holds localized copy; the server's own text
      // stays in the log line below where it is useful for diagnosis.
      error.value = resolveUserFacingError(err, t).message;
      console.error("Failed to fetch orders:", err);
    } finally {
      if (request === latestFetch) loading.value = false;
    }
  };

  /**
   * 處理 SSE 事件
   *
   * Returns true when the event concerns an order the board should show but
   * does not hold (a pending order just confirmed), so the caller refetches it.
   */
  const handleSSEEvent = (event: KitchenSSEEvent): boolean => {
    let needsRefetch = false;
    realtimeEventCount++;
    // The event announces the order itself, so a later fetch must not.
    const data = eventData(event);
    const announcedId = eventOrderId(event, data);
    if (announcedId !== null && isKitchenBoardStatus(data?.status)) {
      knownOrderIds.add(announcedId);
    }
    switch (normalizeEventType(event.type)) {
      case "NEW_ORDER":
        handleNewOrder(event);
        break;
      case "ORDER_STATUS_UPDATE":
        needsRefetch = handleOrderStatusUpdate(event);
        break;
      case "ORDER_ITEM_STATUS_UPDATE":
        handleOrderStatusUpdate(event);
        break;
      case "ORDER_CANCELLED":
        handleOrderCancelled(event);
        break;
      case "PRIORITY_UPDATE":
        handlePriorityUpdate(event);
        break;
    }

    // 重新計算統計
    updateStats();
    return needsRefetch;
  };

  /**
   * 處理新訂單事件
   * 支援兩種格式：
   * 1. { type: 'NEW_ORDER', payload: { order: {...} } }
   * 2. { type: 'NEW_ORDER', payload: {...} } (直接是訂單物件)
   */
  const handleNewOrder = (event: KitchenSSEEvent) => {
    const newOrder = extractNewOrder(event);

    // 驗證是否為有效訂單物件
    if (!newOrder) {
      console.warn("Invalid order data in NEW_ORDER event", event);
      return;
    }

    // 檢查訂單是否已存在
    const existingOrderIndex = orders.value.findIndex((o) =>
      sameOrderId(o.id, newOrder.id),
    );

    // A pending order waits for the cashier; it reaches the board through the
    // ORDER_STATUS_UPDATE that confirms it.
    if (!isKitchenBoardStatus(newOrder.status)) {
      if (existingOrderIndex !== -1) orders.value.splice(existingOrderIndex, 1);
      return;
    }

    if (existingOrderIndex === -1) {
      orders.value.unshift(newOrder); // 新訂單插入到最前面
      console.log(`New order added: ${newOrder.orderNumber}`);
    } else {
      // 更新現有訂單
      orders.value[existingOrderIndex] = newOrder;
      console.log(`Existing order updated: ${newOrder.orderNumber}`);
    }
  };

  /**
   * 處理訂單狀態更新事件
   */
  const handleOrderStatusUpdate = (event: KitchenSSEEvent): boolean => {
    const payload = eventData(event);
    const orderId = eventOrderId(event, payload);
    if (orderId !== null && payload) {
      const { status, updatedAt, notes } = payload;
      const itemId = payload.itemId ?? payload.orderItemId;

      const orderIndex = orders.value.findIndex((o) =>
        sameOrderId(o.id, orderId),
      );
      if (orderIndex !== -1) {
        const order = orders.value[orderIndex];

        if (itemId) {
          // 更新特定項目狀態
          const itemIndex = order.items.findIndex(
            (i) => i.id === Number(itemId),
          );
          if (itemIndex !== -1) {
            order.items[itemIndex].status = status as ItemStatus;

            if (status === "preparing" && !order.items[itemIndex].startedAt) {
              order.items[itemIndex].startedAt = String(updatedAt);
            } else if (
              status === "ready" &&
              !order.items[itemIndex].completedAt
            ) {
              order.items[itemIndex].completedAt = String(updatedAt);
            }

            if (typeof notes === "string") {
              order.items[itemIndex].notes = notes;
            }

            console.log(
              `Order ${orderId} item ${itemId} status updated to ${status}`,
            );
          }
        }

        // Item events deliberately do not infer a parent status. The server
        // emits a separate ORDER_STATUS_UPDATE after applying its versioned
        // transition; treating an item event as authoritative was what moved
        // cards into a column that reverted after a refresh (#412).
        if (!itemId && isOrderStatus(status)) {
          order.status = status;
        }

        // 觸發響應式更新
        orders.value[orderIndex] = { ...order };
      }

      if (itemId) return false;
      // The event carries no items, so an order that just entered the board
      // (a pending order being confirmed) has to be fetched.
      if (orderIndex === -1) return isKitchenBoardStatus(status);
      // So does one whose items disagree with the new status (staff moved it).
      const statuses = orders.value[orderIndex].items.map((i) => i.status);
      if (status === "preparing") {
        return statuses.every((s) => s === "pending");
      }
      return (
        status === "ready" &&
        statuses.some((s) => s === "pending" || s === "preparing")
      );
    }
    return false;
  };

  /**
   * 處理訂單取消事件
   */
  const handleOrderCancelled = (event: KitchenSSEEvent) => {
    const payload = eventData(event);
    const orderId = eventOrderId(event, payload);
    if (orderId !== null) {
      const orderIndex = orders.value.findIndex((o) =>
        sameOrderId(o.id, orderId),
      );
      if (orderIndex !== -1) {
        // 移除已取消的訂單
        orders.value.splice(orderIndex, 1);
        console.log(`Order ${orderId} cancelled and removed`);
      }
    }
  };

  /**
   * 處理優先級更新事件
   */
  const handlePriorityUpdate = (event: KitchenSSEEvent) => {
    const payload = eventData(event);
    const orderId = eventOrderId(event, payload);
    if (orderId !== null && payload) {
      const { priority } = payload;

      const orderIndex = orders.value.findIndex((o) =>
        sameOrderId(o.id, orderId),
      );
      if (orderIndex !== -1) {
        if (
          priority === "normal" ||
          priority === "high" ||
          priority === "urgent"
        ) {
          orders.value[orderIndex].priority = priority;
          console.log(`Order ${orderId} priority updated to ${priority}`);
        }
      }
    }
  };

  /**
   * 重新計算統計資料
   */
  const updateStats = () => {
    stats.value = {
      pendingCount: pendingOrders.value.length,
      preparingCount: preparingOrders.value.length,
      readyCount: readyOrders.value.length,
      completedToday: stats.value.completedToday, // 保持原有值
      averageCookingTime: calculateAverageCookingTime(),
      averageWaitingTime: calculateAverageWaitingTime(),
      efficiency: stats.value.efficiency, // 保持原有值
      urgentOrders: urgentOrders.value.length,
    };
  };

  /**
   * 計算平均製作時間
   */
  const calculateAverageCookingTime = (): number => {
    let totalTime = 0;
    let count = 0;

    orders.value.forEach((order) => {
      order.items.forEach((item) => {
        if (item.startedAt && item.completedAt) {
          const startTime = new Date(item.startedAt).getTime();
          const endTime = new Date(item.completedAt).getTime();
          totalTime += (endTime - startTime) / 60000; // 轉換為分鐘
          count++;
        }
      });
    });

    return count ? Math.round(totalTime / count) : 0;
  };

  /**
   * 計算平均等待時間
   */
  const calculateAverageWaitingTime = (): number => {
    const waitingOrders = orders.value.filter(
      (order) =>
        order.status === "pending" ||
        order.status === "confirmed" ||
        order.status === "preparing",
    );

    if (waitingOrders.length === 0) return 0;

    const totalWaitingTime = waitingOrders.reduce(
      (sum, order) => sum + order.elapsedTime,
      0,
    );

    return Math.round(totalWaitingTime / waitingOrders.length);
  };

  const applyItemStatus = (
    orderId: string | number,
    itemId: number,
    status: ItemStatus,
    orderStatus?: OrderStatus,
  ) => {
    const orderIndex = orders.value.findIndex((o) =>
      sameOrderId(o.id, orderId),
    );
    if (orderIndex === -1) return;

    const order = orders.value[orderIndex];
    // Only the server response (or its realtime order event) may move a card
    // between columns (#412): callers pass orderStatus from a reply only.
    const now = new Date().toISOString();
    if (!advanceItem(order, itemId, status, now, orderStatus)) return;
    orders.value[orderIndex] = { ...order };
    updateStats();
  };

  const shouldQueueOfflineAction = () =>
    !offlineService.isOnline.value || !navigator.onLine;

  const findItem = (orderId: string | number, itemId: number) =>
    orders.value
      .find((o) => sameOrderId(o.id, orderId))
      ?.items.find((i) => i.id === itemId);

  /**
   * Returns true when only queued, false when the tap repeats one just made
   * (nothing sent), undefined once the server accepted it. "Done" tapped while
   * "Start" is in flight shows at once and is sent after it.
   */
  const moveItem = async (
    action: "start_cooking" | "mark_ready",
    restaurantId: number | string,
    orderId: string | number,
    itemId: number,
  ) => {
    const status = action === "mark_ready" ? "ready" : "preparing";
    if (shouldQueueOfflineAction()) {
      offlineService.queueAction(
        action,
        orderId,
        { restaurantId, status },
        itemId,
      );
      applyItemStatus(orderId, itemId, status);
      return true;
    }

    const key = `${orderId}:${itemId}`;
    const earlier = itemTaps.get(key);
    const inFlight = earlier && earlier.confirmed === undefined;
    if (earlier) {
      const advances = ITEM_RANK[status] > ITEM_RANK[earlier.status];
      if (!advances && inFlight) return false;
      if (advances && Date.now() - Date.parse(earlier.at) < DOUBLE_TAP_MS)
        return false;
    }

    const item = findItem(orderId, itemId);
    const before = item && {
      status: item.status,
      startedAt: item.startedAt,
      completedAt: item.completedAt,
    };
    const tap: ItemTap = {
      orderId,
      itemId,
      status,
      at: new Date().toISOString(),
      orderStatus: earlier?.orderStatus,
    };
    itemTaps.set(key, tap);
    applyItemStatus(orderId, itemId, status);

    const send = async () => {
      if (inFlight) {
        await earlier.done;
        tap.orderStatus = earlier.orderStatus;
      }
      return (
        action === "mark_ready"
          ? kitchenApi.markItemReady
          : kitchenApi.startCooking
      ).call(kitchenApi, restaurantId, orderId, itemId);
    };

    try {
      const sent = send();
      tap.done = sent.catch(() => undefined);
      const response = await sent;
      if (!response.success || !response.data) {
        throw new Error(
          response.error ||
            (action === "mark_ready" ? "標記完成失敗" : "開始製作失敗"),
        );
      }
      tap.orderStatus = response.data.orderStatus;
      tap.confirmed = ++replyCount;
      applyItemStatus(orderId, itemId, status, response.data.orderStatus);
    } catch (error: unknown) {
      // A later tap on this item may have taken the slot.
      if (itemTaps.get(key) === tap) itemTaps.delete(key);
      const current = findItem(orderId, itemId);
      if (before && current?.status === status) {
        Object.assign(current, before);
        updateStats();
      }
      // The reply may be all that was lost, or another screen was first.
      if (boardRestaurant !== undefined) void fetchOrders(restaurantId);
      console.error(`Failed to ${action}:`, error);
      throw error;
    }
  };

  /**
   * 開始製作訂單項目
   */
  const startCooking = (
    restaurantId: number | string,
    orderId: string | number,
    itemId: number,
  ) => moveItem("start_cooking", restaurantId, orderId, itemId);

  /**
   * 標記項目完成
   */
  const markReady = (
    restaurantId: number | string,
    orderId: string | number,
    itemId: number,
  ) => moveItem("mark_ready", restaurantId, orderId, itemId);

  /**
   * 批量開始製作訂單所有項目
   */
  const startAllItems = async (
    restaurantId: number | string,
    orderId: string | number,
  ) => {
    const order = orders.value.find((o) => sameOrderId(o.id, orderId));
    if (!order) return;

    const pendingItemIds = itemIdsToStart(order.items);

    if (pendingItemIds.length === 0) return;

    try {
      if (shouldQueueOfflineAction()) {
        pendingItemIds.forEach((itemId) => {
          offlineService.queueAction(
            "start_cooking",
            orderId,
            { restaurantId, status: "preparing" },
            itemId,
          );
          applyItemStatus(orderId, itemId, "preparing");
        });
        return;
      }

      const response = await kitchenApi.startAllItems(
        restaurantId,
        orderId,
        pendingItemIds,
      );

      if (!response.success) {
        throw new Error(response.error || "批量開始製作失敗");
      }
      await fetchOrders(restaurantId);
    } catch (error: unknown) {
      console.error("Failed to start all items:", error);
      throw error;
    }
  };

  /**
   * 批量標記訂單所有項目完成
   */
  const markAllReady = async (
    restaurantId: number | string,
    orderId: string | number,
  ) => {
    const order = orders.value.find((o) => sameOrderId(o.id, orderId));
    if (!order) return;

    const unfinishedItemIds = itemIdsToFinish(order.items);

    if (unfinishedItemIds.length === 0) return;

    try {
      if (shouldQueueOfflineAction()) {
        unfinishedItemIds.forEach((itemId) => {
          offlineService.queueAction(
            "mark_ready",
            orderId,
            { restaurantId, status: "ready" },
            itemId,
          );
          applyItemStatus(orderId, itemId, "ready");
        });
        return;
      }

      const response = await kitchenApi.markAllItemsReady(
        restaurantId,
        orderId,
        unfinishedItemIds,
      );

      if (!response.success) {
        throw new Error(response.error || "批量標記完成失敗");
      }
      await fetchOrders(restaurantId);
    } catch (error: unknown) {
      console.error("Failed to mark all ready:", error);
      throw error;
    }
  };

  /**
   * 根據 ID 獲取訂單
   */
  const getOrderById = (orderId: string | number) => {
    return orders.value.find((order) => sameOrderId(order.id, orderId));
  };

  /**
   * 清除錯誤狀態
   */
  const clearError = () => {
    error.value = null;
  };

  /**
   * 清空訂單列表（保留其他 store 狀態）
   */
  const clearOrders = () => {
    latestFetch++;
    loading.value = false;
    orders.value = [];
    updateStats();
  };

  /**
   * 公開方法：直接更新訂單狀態（支援 number 或 string ID）
   */
  const updateOrderStatus = (
    orderId: string | number,
    newStatus: OrderStatus,
  ) => {
    const orderIndex = orders.value.findIndex((o) =>
      sameOrderId(o.id, orderId),
    );
    if (orderIndex !== -1) {
      orders.value[orderIndex].status = newStatus;
      updateStats();
    }
  };

  /**
   * 別名：updateOrderStatusById (向後兼容)
   */
  const updateOrderStatusById = updateOrderStatus;

  /**
   * 公開方法：直接更新單個 item 狀態
   */
  const updateItemStatus = (
    orderId: string | number,
    itemId: number,
    newStatus: string | ItemStatus,
  ) => {
    const orderIndex = orders.value.findIndex((o) =>
      sameOrderId(o.id, orderId),
    );
    if (orderIndex !== -1) {
      const order = orders.value[orderIndex];
      const itemIndex = order.items.findIndex((i) => i.id === itemId);

      if (itemIndex !== -1) {
        order.items[itemIndex].status = newStatus as ItemStatus;

        // 更新時間戳
        const now = new Date().toISOString();
        if (newStatus === "preparing" && !order.items[itemIndex].startedAt) {
          order.items[itemIndex].startedAt = now;
        } else if (
          newStatus === "ready" &&
          !order.items[itemIndex].completedAt
        ) {
          order.items[itemIndex].completedAt = now;
        }

        // 觸發響應式更新
        orders.value[orderIndex] = { ...order };
        updateStats();
      }
    }
  };

  /**
   * 重置 store 狀態
   */
  const reset = () => {
    latestFetch++;
    boardRestaurant = undefined;
    knownOrderIds.clear();
    itemTaps.clear();
    hasServerBaseline = false;
    missedOrders.value = null;
    orders.value = [];
    stats.value = {
      pendingCount: 0,
      preparingCount: 0,
      readyCount: 0,
      completedToday: 0,
      averageCookingTime: 0,
      averageWaitingTime: 0,
      efficiency: 0,
      urgentOrders: 0,
    };
    loading.value = false;
    error.value = null;
    lastUpdated.value = null;
  };

  // Once queued actions are sent (or discarded), show what the server holds.
  watch(
    () => offlineService.pendingActions.value.length,
    (length, previous) => {
      if (previous > 0 && length === 0 && boardRestaurant !== undefined)
        void fetchOrders(boardRestaurant);
    },
  );

  return {
    // State
    orders,
    stats,
    loading,
    error,
    lastUpdated,
    missedOrders,

    // Computed
    pendingOrders,
    preparingOrders,
    readyOrders,
    urgentOrders,
    totalOrders,

    // Actions
    fetchOrders,
    handleSSEEvent,
    startCooking,
    markReady,
    startAllItems,
    markAllReady,
    getOrderById,
    clearError,
    clearOrders,
    updateOrderStatus,
    updateOrderStatusById,
    updateItemStatus,
    reset,
  };
});
