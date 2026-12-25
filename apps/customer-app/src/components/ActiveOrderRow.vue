<template>
  <router-link
    v-if="found"
    :to="found.to"
    data-testid="active-order-row"
    class="ui-panel flex items-center gap-3 p-4"
  >
    <span class="min-w-0 flex-1">
      <span class="block text-sm font-semibold">{{
        t("home.activeOrder")
      }}</span>
      <span class="block truncate text-xs text-ios-secondary">{{
        found.order.restaurant?.name
      }}</span>
    </span>
    <span :class="orderStatusBadge(found.order.status)">
      {{ t(`orderTracking.status.${found.order.status}`) }}
    </span>
    <ChevronRightIcon
      class="h-5 w-5 shrink-0 text-ios-tertiary"
      aria-hidden="true"
    />
  </router-link>
</template>

<script setup lang="ts">
import { onMounted, shallowRef, watch } from "vue";
import type { RouteLocationRaw } from "vue-router";
import { ChevronRightIcon } from "@heroicons/vue/24/outline";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import type { Order } from "@makanmasak/shared-types";
import { useI18n } from "@/composables/useI18n";
import { customerOrderApi } from "@/services/customerOrderApi";
import { orderApi } from "@/services/orderApi";
import { useAuthStore } from "@/stores/auth";

/**
 * The way back to an order still under way, from what the device already has:
 * a guest token per order, or the signed-in diner's own order list.
 */
const props = defineProps<{
  /** On a shop's own page, only that shop's order. */
  restaurantId?: string;
}>();

const UNFINISHED = ["pending", "confirmed", "preparing", "ready"];
const RECENT_MS = 12 * 60 * 60 * 1000;
const TOKEN_PREFIX = "guest_auth_token:";

const { t } = useI18n();
const authStore = useAuthStore();
const found = shallowRef<{ order: Order; to: RouteLocationRaw } | null>(null);

// Order ids are UUIDv7: the first 48 bits are when the order was made.
const madeAt = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-7/i.test(id)
    ? parseInt(id.slice(0, 8) + id.slice(9, 13), 16)
    : 0;

const wanted = (order: Order) =>
  UNFINISHED.includes(order.status) &&
  (!props.restaurantId || order.restaurantId === props.restaurantId);

const guestOrderIds = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith(TOKEN_PREFIX))
    .map((key) => key.slice(TOKEN_PREFIX.length))
    .filter((id) => Date.now() - madeAt(id) < RECENT_MS)
    .sort()
    .reverse()
    // shortcut: asks for the three newest at most; enough for one evening.
    .slice(0, 3);

const guestRoute = (order: Order): RouteLocationRaw => {
  const params = {
    restaurantId: order.restaurantId,
    orderId: String(order.id),
  };
  return order.tableId
    ? { name: "OrderTracking", params: { ...params, tableId: order.tableId } }
    : { name: "ShopOrderTracking", params };
};

const load = async () => {
  for (const id of guestOrderIds()) {
    // An expired or foreign credential only means "nothing to show for it".
    const order = await orderApi.getGuestOrder(id).catch(() => null);
    if (order && wanted(order)) {
      found.value = { order, to: guestRoute(order) };
      return;
    }
  }
  if (!authStore.isAuthenticated) return;
  const mine = await customerOrderApi
    .getMyOrders({ limit: 5 })
    .catch(() => null);
  const order = mine?.orders.find(
    (item) => wanted(item) && Date.now() - madeAt(String(item.id)) < RECENT_MS,
  );
  if (order) found.value = { order, to: `/orders/${order.id}` };
};

onMounted(load);
// The member session comes back after the first paint.
watch(
  () => authStore.isAuthenticated,
  (signedIn) => signedIn && !found.value && load(),
);
</script>
