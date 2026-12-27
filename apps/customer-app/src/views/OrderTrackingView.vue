<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('orderTracking.title')"
      :subtitle="barSubtitle"
      back-testid="back-to-menu"
      @back="router.push(backRoute)"
    />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div v-if="isLoading" class="space-y-6" aria-busy="true">
        <p class="sr-only">{{ t("orderTracking.loadingOrder") }}</p>
        <div class="ui-skeleton h-72" />
        <div class="ui-skeleton h-48" />
      </div>

      <div v-else-if="error" class="ui-panel ui-empty-state" role="alert">
        <ExclamationTriangleIcon aria-hidden="true" />
        <h2 class="text-base font-semibold">
          {{ t("orderTracking.loadFailed") }}
        </h2>
        <p>{{ loadErrorMessage }}</p>
        <button type="button" class="btn-primary" @click="() => refetch()">
          {{ t("orderTracking.reload") }}
        </button>
      </div>

      <template v-else-if="order">
        <section class="ui-panel p-4">
          <div role="status" aria-live="polite">
            <span
              data-testid="order-status-title"
              :class="orderStatusBadge(order.status)"
              >{{ statusTitle(order.status) }}</span
            >
            <h2 class="mt-3 text-xl font-semibold">{{ statusSentence }}</h2>
          </div>
          <p v-if="estimatedTime" class="mt-1 text-sm text-ios-secondary">
            {{
              tWithParams("orderTracking.estimatedMinutes", {
                minutes: estimatedTime,
              })
            }}
          </p>

          <div v-if="showCallNumber" class="mt-4">
            <p class="text-xs text-ios-secondary">
              {{
                order.pickupNumber
                  ? t("orderTracking.pickupNumber")
                  : t("order.orderNumber")
              }}
            </p>
            <p class="break-all text-3xl font-semibold tabular-nums">
              {{ order.pickupNumber || order.orderNumber }}
            </p>
          </div>

          <ol data-testid="order-timeline" class="mt-4">
            <TimelineItem
              v-for="step in orderTimeline"
              :key="step.status"
              :title="step.title"
              :status="step.completed ? 'completed' : 'pending'"
              :current="step.current"
              :timestamp="step.completed ? step.time : null"
            />
          </ol>
        </section>

        <section class="ui-panel p-4">
          <h2 class="text-base font-semibold">
            {{ t("orderTracking.orderedItems") }}
          </h2>
          <ul class="divide-y divide-ios-separator">
            <OrderItemCard
              v-for="item in order.items"
              :key="item.id"
              :item="item"
              :currency="order.currency"
            />
          </ul>
          <p
            v-if="order.notes"
            class="border-t border-ios-separator py-3 text-sm"
          >
            <span class="block text-xs text-ios-secondary">{{
              t("orderTracking.orderNotes")
            }}</span>
            {{ order.notes }}
          </p>

          <dl class="space-y-2 border-t border-ios-separator pt-3 text-sm">
            <div class="flex justify-between gap-3 text-ios-secondary">
              <dt>{{ t("common.subtotal") }}</dt>
              <dd class="tabular-nums">
                {{ formatPrice(order.subtotal ?? 0) }}
              </dd>
            </div>
            <div
              v-if="(order.serviceCharge ?? 0) > 0"
              class="flex justify-between gap-3 text-ios-secondary"
            >
              <dt>{{ t("cart.serviceCharge") }}</dt>
              <dd class="tabular-nums">
                {{ formatPrice(order.serviceCharge ?? 0) }}
              </dd>
            </div>
            <div
              v-if="(order.taxAmount ?? 0) > 0"
              class="flex justify-between gap-3 text-ios-secondary"
            >
              <dt>{{ t("cart.tax") }}</dt>
              <dd class="tabular-nums">
                {{ formatPrice(order.taxAmount ?? 0) }}
              </dd>
            </div>
            <div
              v-if="(order.deliveryInfo?.deliveryFee ?? 0) > 0"
              data-testid="order-delivery-fee"
              class="flex justify-between gap-3 text-ios-secondary"
            >
              <dt>{{ t("shopCart.deliveryFee") }}</dt>
              <dd class="tabular-nums">
                {{ formatPrice(order.deliveryInfo?.deliveryFee ?? 0) }}
              </dd>
            </div>
            <div
              v-for="coupon in order.appliedCoupons ?? []"
              :key="coupon.couponId"
              class="flex justify-between gap-3 text-ios-green-deep"
            >
              <dt>{{ coupon.name }} ({{ coupon.code }})</dt>
              <dd class="tabular-nums">
                -{{ formatPrice(coupon.discountAmount) }}
              </dd>
            </div>
            <div
              v-if="
                !order.appliedCoupons?.length && (order.discountAmount ?? 0) > 0
              "
              class="flex justify-between gap-3 text-ios-green-deep"
            >
              <dt>{{ t("cart.discount") }}</dt>
              <dd class="tabular-nums">
                -{{ formatPrice(order.discountAmount ?? 0) }}
              </dd>
            </div>
            <div class="flex justify-between gap-3 text-base font-semibold">
              <dt>{{ t("common.total") }}</dt>
              <dd data-testid="order-total" class="tabular-nums">
                {{ formatPrice(order.totalAmount) }}
              </dd>
            </div>
          </dl>
        </section>

        <section class="ui-panel p-4">
          <h2 class="text-base font-semibold">
            {{ t("orderTracking.orderDetails") }}
          </h2>
          <dl class="mt-2 space-y-2 text-sm">
            <div
              v-for="[label, value] in details"
              :key="label"
              class="flex justify-between gap-3"
            >
              <dt class="shrink-0 text-ios-secondary">{{ label }}</dt>
              <dd class="min-w-0 break-all text-end">{{ value }}</dd>
            </div>
          </dl>
        </section>

        <!--
          評價：放在訂單詳情之後、操作按鈕之前。餐點與金額都讀過了才問感想，
          而且訂單一送達就會停在這一頁，是最自然的入口。
        -->
        <OrderReviewSection
          :order-id="order.id"
          :order-status="order.status"
          :items="order.items"
          variant="card"
        />

        <div class="space-y-3">
          <button
            v-if="menuRoute"
            type="button"
            data-testid="continue-ordering"
            class="btn-primary btn-lg w-full"
            @click="router.push(menuRoute)"
          >
            {{ t("orderTracking.continueOrdering") }}
          </button>
          <button
            v-if="canCancelOrder"
            type="button"
            class="btn-ghost btn-lg w-full text-ios-red"
            :disabled="isCancelling"
            @click="handleCancelOrder"
          >
            {{ t("orderTracking.cancelOrder") }}
          </button>
        </div>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { getGuestOrderToken } from "@/utils/guest-order-tokens";
import { computed, onMounted, onUnmounted, watch } from "vue";
import { useRouter } from "vue-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/vue-query";
import { useToast } from "vue-toastification";
import { useWebSocket } from "@/composables/useWebSocket";
import { useI18n } from "@/composables/useI18n";
import TimelineItem from "@/components/TimelineItem.vue";
import OrderItemCard from "@/components/OrderItemCard.vue";
import AppBar from "@/components/AppBar.vue";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import OrderReviewSection from "@/components/reviews/OrderReviewSection.vue";
import { orderApi } from "@/services/orderApi";
import { hasCustomerAccessToken } from "@/services/customerAccessToken";
import { formatDateTime } from "@/utils/format";
import { useCurrency } from "@/composables/useCurrency";
import { orderFulfillment } from "@/utils/order-fulfillment";
import { isRecord } from "@/utils/unknown";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { ExclamationTriangleIcon } from "@heroicons/vue/24/outline";
import {
  RealtimeEventType,
  type OrderStatus,
  type RealtimeEvent,
} from "@makanmasak/shared-types";

// /orders/:id (opened from the history) passes only the order id.
const props = defineProps<{
  restaurantId?: string;
  tableId?: number;
  orderId: string;
  isShopOrder?: boolean;
}>();

const router = useRouter();
const toast = useToast();
const { t, tWithParams } = useI18n();
// The order's own currency, not the last visited shop's.
const { formatPrice } = useCurrency(() => order.value?.currency);
const queryClient = useQueryClient();

const { confirm } = useConfirmModal();
const menuRoute = computed(() => {
  if (!props.restaurantId) {
    const restaurantId = order.value?.restaurantId;
    return restaurantId
      ? `/restaurant/${restaurantId}/shop/order-type`
      : undefined;
  }
  return props.isShopOrder
    ? `/restaurant/${props.restaurantId}/shop/menu`
    : `/restaurant/${props.restaurantId}/table/${props.tableId}`;
});
const backRoute = computed(() =>
  props.restaurantId ? menuRoute.value! : "/orders",
);

const guestRealtimeCacheKey = `makanmakan_guest_realtime_token:${props.restaurantId}:${props.isShopOrder ? "shop" : props.tableId}:${props.orderId}`;
const guestQrCacheKey = `makanmakan_table_qr:${props.restaurantId}:${props.tableId}`;
// This order's own guest token always wins; the legacy "latest" one only
// counts when there is no customer session to read the order with.
const usesGuestAccess = () =>
  !!getGuestOrderToken(props.orderId, false) ||
  (!hasCustomerAccessToken() && !!getGuestOrderToken(props.orderId));
const shouldUseRealtime = computed(
  () => usesGuestAccess() || hasCustomerAccessToken(),
);

const readGuestRealtimeCache = () => {
  const raw = localStorage.getItem(guestRealtimeCacheKey);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as {
      token: string;
      expiresAt: string;
      wsUrl?: string;
    };
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      localStorage.removeItem(guestRealtimeCacheKey);
      return null;
    }
    return parsed;
  } catch {
    localStorage.removeItem(guestRealtimeCacheKey);
    return null;
  }
};

const clearGuestRealtimeCache = () => {
  localStorage.removeItem(guestRealtimeCacheKey);
};

const getRealtimeUrl = async () => {
  // Minted fresh on every (re)connect and never cached: it belongs to whoever
  // is signed in right now.
  if (!usesGuestAccess()) {
    return (await orderApi.getCustomerRealtimeToken(String(props.orderId)))
      .wsUrl;
  }

  const cached = readGuestRealtimeCache();
  if (cached?.wsUrl) {
    return cached.wsUrl;
  }

  const guestToken = getGuestOrderToken(props.orderId);
  // A group member reaches a table order by invite link, never scans the
  // table QR, and holds only the order's guest token (#396).
  const useGuestToken =
    props.isShopOrder ||
    (!!guestToken && !localStorage.getItem(guestQrCacheKey));
  const response = useGuestToken
    ? await orderApi.getGuestRealtimeToken({
        restaurantId: props.restaurantId!,
        orderId: String(props.orderId),
        guestToken: guestToken ?? undefined,
      })
    : await getTableGuestRealtimeToken();

  localStorage.setItem(
    guestRealtimeCacheKey,
    JSON.stringify({
      token: response.token,
      expiresAt: response.expiresAt,
      wsUrl: response.wsUrl,
    }),
  );

  return response.wsUrl;
};

const getTableGuestRealtimeToken = async () => {
  const qrCode = localStorage.getItem(guestQrCacheKey);
  if (!qrCode) {
    throw new Error("Missing signed table QR code");
  }

  return orderApi.getGuestRealtimeToken({
    restaurantId: props.restaurantId!,
    tableId: String(props.tableId),
    orderId: String(props.orderId),
    qrCode,
  });
};

const cachedOrderStatus = () => {
  const current = queryClient.getQueryData(["order", props.orderId]);
  return isRecord(current) ? current.status : undefined;
};

// This page is connected to its order's customer room, which receives four
// order events: a status change, a cancellation (by staff or by the diner), a
// runner setting off, and a staff edit of the lines or total, republished as
// NEW_ORDER.
const handleWebSocketMessage = (message: RealtimeEvent) => {
  if (message.type === RealtimeEventType.ORDER_CANCELLED) {
    if (message.data.orderId !== props.orderId) {
      return;
    }
    const alreadyShown = cachedOrderStatus() === "cancelled";
    void queryClient.invalidateQueries({ queryKey: ["order", props.orderId] });
    // The diner's own cancel button confirms with toast.orderCancelled, and
    // that same cancellation is echoed here.
    if (!alreadyShown && !isCancelling.value) {
      toast.info(t("toast.orderCancelledByRestaurant"));
    }
    return;
  }

  if (message.type === RealtimeEventType.NEW_ORDER) {
    if (message.data.orderId !== props.orderId) {
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ["order", props.orderId] });
    toast.info(t("toast.orderUpdatedByRestaurant"));
    return;
  }

  if (message.type === RealtimeEventType.ORDER_DELIVERY_CLAIMED) {
    if (message.data.orderId === props.orderId) {
      void queryClient.invalidateQueries({
        queryKey: ["order", props.orderId],
      });
    }
    return;
  }

  if (message.type !== RealtimeEventType.ORDER_STATUS_UPDATE) {
    return;
  }

  if (message.data.orderId !== props.orderId) {
    return;
  }

  queryClient.setQueryData(["order", props.orderId], (current: unknown) => {
    if (!isRecord(current)) {
      return current;
    }

    return {
      ...current,
      status: message.data.status,
      updatedAt: new Date(message.timestamp).toISOString(),
    };
  });

  // The patch above carries `status` and nothing else, so every per-step
  // timestamp the timeline reads (`confirmedAt`, `preparingAt`, `readyAt`,
  // `deliveredAt`) stayed undefined for the whole live session -- the times
  // only appeared if the diner happened to reload. Refetch so the rendered
  // order is the server's, not a locally patched copy of it.
  // No toast: the status region at the top of the page announces the change.
  void queryClient.invalidateQueries({ queryKey: ["order", props.orderId] });
};

const { connectionStatus, connect, disconnect } = useWebSocket({
  getUrl: getRealtimeUrl,
  onMessage: handleWebSocketMessage,
  onAuthFailure: clearGuestRealtimeCache,
});

// The order is read once on mount and the socket opens a moment later, so a
// status change in between reaches neither; the same goes for anything that
// happens while a dropped socket reconnects. Catch up whenever it comes up.
watch(connectionStatus, (status) => {
  if (status === "connected") {
    void queryClient.invalidateQueries({ queryKey: ["order", props.orderId] });
  }
});

const {
  data: order,
  isLoading,
  error,
  refetch,
} = useQuery({
  queryKey: ["order", props.orderId],
  queryFn: () =>
    usesGuestAccess()
      ? orderApi.getGuestOrder(props.orderId)
      : orderApi.getOrder(props.orderId),
  refetchInterval: false,
  refetchOnWindowFocus: true,
});

const { mutate: cancelOrder, isPending: isCancelling } = useMutation({
  // Same split as the order query above: a guest order is read, and must be
  // cancelled, through /guest-orders; a member's through /customers/me.
  mutationFn: () =>
    usesGuestAccess()
      ? orderApi.cancelGuestOrder(props.orderId)
      : orderApi.cancelOrder(props.orderId),
  onSuccess: () => {
    // Mark it cancelled before the refetch lands, so the realtime echo of this
    // same cancellation is not announced a second time.
    queryClient.setQueryData(["order", props.orderId], (current: unknown) =>
      isRecord(current) ? { ...current, status: "cancelled" } : current,
    );
    toast.success(t("toast.orderCancelled"));
    refetch();
  },
  onError: (error: unknown) => {
    // ORDER_NOT_CANCELLABLE is the one outcome worth naming: the generic 409
    // copy tells the customer to refresh and try again, which will never work
    // once the kitchen has started. Everything else falls to the shared
    // status/network copy, and the server's sentence goes to the console.
    console.error("取消訂單失敗:", error);
    toast.error(
      resolveUserFacingError(error, t, {
        codeKeys: {
          ORDER_NOT_CANCELLABLE: "toast.orderNotCancellable",
          ORDER_PAID_CANCEL_REQUIRES_STAFF:
            "orderAttempt.cancelPaidRequiresStaff",
        },
      }).message,
    );
  },
});

const canCancelOrder = computed(() => {
  return (
    order.value?.status === "pending" || order.value?.status === "confirmed"
  );
});

const statusOrder = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "delivered",
  "paid",
];
const knownStatuses = [...statusOrder, "cancelled", "refunded"];

// A shop URL says takeaway even before the order has said anything.
const fulfillment = computed(() =>
  orderFulfillment(
    props.isShopOrder ? { orderType: "shop", ...order.value } : order.value,
  ),
);
const onItsWay = computed(
  () => fulfillment.value === "delivery" && !!order.value?.deliveryStartTime,
);

const statusTitle = (status: OrderStatus) => {
  if (status === "delivered") {
    return fulfillment.value === "takeaway"
      ? t("orderTracking.takeaway.servedStatus")
      : t("orderTracking.status.served");
  }
  if (status === "ready" && onItsWay.value) {
    return t("orderTracking.delivery.outStatus");
  }
  return t(
    `orderTracking.status.${knownStatuses.includes(status) ? status : "unknown"}`,
  );
};

const statusSentence = computed(() => {
  const status = order.value?.status ?? "";
  const takeaway = fulfillment.value === "takeaway";
  if (status === "ready") {
    if (onItsWay.value) return t("orderTracking.delivery.outDesc");
    if (takeaway) return t("orderTracking.takeaway.readyDesc");
  }
  if (status === "delivered") {
    if (takeaway) return t("orderTracking.takeaway.servedDesc");
    if (fulfillment.value === "delivery") {
      return t("orderTracking.delivery.servedDesc");
    }
    return t("orderTracking.statusDesc.served");
  }
  return t(
    `orderTracking.statusDesc.${knownStatuses.includes(status) ? status : "unknown"}`,
  );
});

const estimatedTime = computed(() =>
  ["pending", "confirmed", "preparing"].includes(order.value?.status ?? "")
    ? order.value?.estimatedPrepTime || null
    : null,
);

const showCallNumber = computed(
  () =>
    fulfillment.value === "takeaway" &&
    !["delivered", "paid", "cancelled", "refunded"].includes(
      order.value?.status ?? "",
    ),
);

const orderTimeline = computed(() => {
  const current = order.value;
  if (!current) return [];
  const calledOff =
    current.status === "cancelled" || current.status === "refunded";
  const reached = statusOrder.indexOf(current.status);
  const takeaway = fulfillment.value === "takeaway";

  const steps = [
    ["pending", "orderTracking.timeline.created", current.createdAt],
    ["confirmed", "orderTracking.timeline.confirmed", current.confirmedAt],
    ["preparing", "orderTracking.timeline.preparing", current.preparingAt],
    [
      "ready",
      takeaway
        ? "orderTracking.takeaway.readyStep"
        : "orderTracking.timeline.ready",
      current.readyAt,
    ],
    [
      "delivered",
      takeaway
        ? "orderTracking.takeaway.servedStatus"
        : "orderTracking.timeline.served",
      current.deliveredAt,
    ],
  ] as const;

  const timeline = steps.map(([status, key, time], index) => ({
    status: status as string,
    title: t(key),
    time,
    completed: index === 0 || (calledOff ? !!time : reached >= index),
    // Handing the food over ends the order, so nothing is current after it.
    current: !calledOff && reached === index && index < steps.length - 1,
  }));

  if (!calledOff) return timeline;
  // A called-off order has no steps ahead of it, only the ones it got to.
  return [
    ...timeline.filter((step) => step.completed),
    {
      status: current.status as string,
      title: t(`orderTracking.timeline.${current.status}`),
      time: current.updatedAt,
      completed: true,
      current: true,
    },
  ];
});

const barSubtitle = computed(() => {
  if (shouldUseRealtime.value) {
    const key = {
      disconnected: "orderTracking.reconnecting",
      error: "orderTracking.connectionError",
    }[connectionStatus.value as string];
    if (key) return t(key);
  }
  // The number is what the diner quotes at the counter.
  return [
    !showCallNumber.value && order.value?.orderNumber,
    order.value?.restaurant?.name,
  ]
    .filter(Boolean)
    .join(" · ");
});

const loadErrorMessage = computed(
  () => resolveUserFacingError(error.value, t).message,
);

const details = computed((): Array<[string, string | number]> => {
  const current = order.value;
  if (!current) return [];
  const rows: Array<[string, string | number]> = [
    [t("order.orderNumber"), current.orderNumber],
    [t("orderTracking.orderTime"), formatDateTime(current.createdAt)],
  ];
  if (current.customerName) {
    rows.push([t("orderTracking.customerName"), current.customerName]);
  }
  if (current.table?.number) {
    rows.push([t("orderTracking.tableNumber"), current.table.number]);
  }
  const unpaid = current.paymentStatus === "pending";
  // "Not paid yet" on a cancelled order reads as a bill still owed.
  if (current.paymentStatus && !(unpaid && current.status === "cancelled")) {
    rows.push([
      t("orderTracking.paymentState"),
      t(`orderTracking.payment.${current.paymentStatus}`),
    ]);
  }
  return rows;
});

const handleCancelOrder = async () => {
  const confirmed = await confirm({
    type: "danger",
    title: t("orderTracking.confirmCancel"),
    message: t("orderTracking.confirmCancelMessage"),
    confirmLabel: t("orderTracking.confirmCancelBtn"),
    cancelLabel: t("orderTracking.keepOrder"),
  });
  if (confirmed) cancelOrder();
};

onMounted(() => {
  if (shouldUseRealtime.value) {
    void connect();
  }
});

onUnmounted(() => {
  disconnect();
});
</script>
