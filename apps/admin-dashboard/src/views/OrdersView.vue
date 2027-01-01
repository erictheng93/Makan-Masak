<template>
  <div class="ui-page" data-testid="admin-orders-page">
    <header class="ui-page-heading">
      <h1>{{ t("nav.orders") }}</h1>
      <button type="button" class="btn-secondary" @click="refreshOrders">
        <ArrowPathIcon class="h-4 w-4" />
        {{ t("orders.refresh") }}
      </button>
    </header>

    <!-- 訂單統計：GET /orders/stats 只開給 role 0/1，其他角色只會看到假的 0 -->
    <dl
      v-if="canViewStats"
      class="ui-stat-strip"
      data-testid="admin-orders-stats"
    >
      <div v-for="(count, key) in stats" :key="key" class="ui-stat">
        <dt>{{ t(`orders.stats.${key}`) }}</dt>
        <dd
          class="ui-stat-value"
          :class="{ 'text-ios-orange': key === 'pending' && count }"
        >
          {{ count ?? "–" }}
        </dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="relative min-w-60 flex-1">
          <MagnifyingGlassIcon
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
          />
          <input
            v-model="searchQuery"
            type="search"
            data-testid="admin-orders-search"
            :placeholder="t('orders.searchPlaceholder')"
            :aria-label="t('orders.searchPlaceholder')"
            class="w-full pl-10"
          />
        </div>
        <select
          v-model="statusFilter"
          data-testid="admin-orders-status-filter"
          :aria-label="t('orders.columns.status')"
        >
          <option value="">{{ t("orders.filter.allStatus") }}</option>
          <option v-for="status in STATUSES" :key="status" :value="status">
            {{ getStatusText(status) }}
          </option>
        </select>
        <select
          v-model="typeFilter"
          data-testid="admin-orders-type-filter"
          :aria-label="t('orders.columns.type')"
        >
          <option value="">{{ t("orders.filter.allTypes") }}</option>
          <option v-for="type in TYPES" :key="type" :value="type">
            {{ getTypeText(type) }}
          </option>
        </select>
        <select
          v-model="sourceFilter"
          data-testid="admin-orders-source-filter"
          :aria-label="t('orders.columns.source')"
        >
          <option value="">{{ t("orders.filter.allSources") }}</option>
          <option v-for="source in SOURCES" :key="source" :value="source">
            {{ getSourceText(source) }}
          </option>
        </select>
      </div>

      <div
        v-if="isLoading && !filteredOrders.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="!filteredOrders.length && orderStore.error"
        :title="t('orderStore.fetchFailed')"
        :hint="orderStore.error"
        @retry="refreshOrders"
      />

      <div v-else-if="!filteredOrders.length" class="ui-empty-state">
        <ShoppingBagIcon />
        <h2>{{ t("orders.empty.title") }}</h2>
        <p>{{ t("orders.empty.subtitle") }}</p>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-secondary mt-2"
          data-testid="admin-orders-clear-filters"
          @click="clearFilters"
        >
          {{ t("orders.filter.clear") }}
        </button>
      </div>

      <!-- 手機與平板：一張訂單一格 -->
      <ul
        v-else-if="isCompact"
        data-testid="admin-orders-list"
        class="divide-y divide-ios-separator border-t border-ios-separator"
        :class="switching && 'opacity-50'"
        :aria-busy="switching"
        :inert="switching || undefined"
      >
        <li v-for="order in filteredOrders" :key="order.id" class="p-4">
          <div class="flex items-center justify-between gap-3">
            <button
              type="button"
              class="ui-link min-w-0 truncate text-start"
              :data-testid="`admin-order-view-${order.id}`"
              @click="viewOrderDetails(order)"
            >
              {{ getOrderNumber(order) }}
            </button>
            <span :class="orderStatusBadge(order.status)">
              {{ getStatusText(order.status) }}
            </span>
            <span v-if="isPartiallyRefunded(order)" class="badge badge-warning">
              {{ t("orders.partiallyRefunded") }}
            </span>
          </div>
          <div class="flex items-baseline justify-between gap-3 text-sm">
            <p class="min-w-0 truncate">
              <span
                class="font-medium"
                :data-testid="`admin-order-table-${order.id}`"
                >{{ getPlace(order) }}</span
              >
              <span class="text-ios-secondary">
                · {{ getCustomerName(order) }}
              </span>
            </p>
            <span class="font-semibold tabular-nums">
              {{ formatPrice(order.totalAmount) }}
            </span>
          </div>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ formatDateTime(order.createdAt) }} ·
            {{ getSourceText(order.orderSource ?? "direct") }}
          </p>
          <div class="mt-3 flex gap-2 empty:hidden">
            <button
              v-if="canUpdateStatus(order.status)"
              type="button"
              class="flex-1"
              :class="
                order.status === 'pending' ? 'btn-primary' : 'btn-secondary'
              "
              :data-testid="`admin-order-update-${order.id}`"
              :disabled="rowActions.isPending(order.id)"
              @click="updateOrderStatus(order)"
            >
              {{ getNextStepText(order.status) }}
            </button>
            <button
              v-if="canRefund(order)"
              type="button"
              class="btn-secondary flex-1"
              :data-testid="`admin-order-refund-${order.id}`"
              :disabled="rowActions.isPending(order.id)"
              @click="refundOrder(order)"
            >
              {{
                working[order.id] === "refund"
                  ? t("common.processing")
                  : t("orders.actions.refund")
              }}
            </button>
            <button
              v-if="canCancel(order.status)"
              type="button"
              class="btn-secondary text-ios-red"
              :data-testid="`admin-order-cancel-${order.id}`"
              :disabled="rowActions.isPending(order.id)"
              @click="cancelOrder(order)"
            >
              {{
                working[order.id] === "cancel"
                  ? t("common.processing")
                  : t("orders.actions.cancel")
              }}
            </button>
          </div>
        </li>
      </ul>

      <div
        v-else
        data-testid="admin-orders-list"
        class="ui-table-scroll"
        :class="switching && 'opacity-50'"
        :aria-busy="switching"
        :inert="switching || undefined"
      >
        <table>
          <thead>
            <tr>
              <th>{{ t("orders.columns.orderNumber") }}</th>
              <th>
                {{ t("orders.columns.tableNumber") }} /
                {{ t("orders.columns.type") }}
              </th>
              <th>{{ t("orders.columns.customer") }}</th>
              <th>{{ t("orders.columns.source") }}</th>
              <th>{{ t("orders.columns.status") }}</th>
              <th class="text-end">{{ t("orders.columns.total") }}</th>
              <th>{{ t("orders.columns.orderTime") }}</th>
              <th>
                <span class="sr-only">{{ t("orders.columns.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="order in filteredOrders" :key="order.id">
              <td>
                <button
                  type="button"
                  class="ui-link max-w-52 truncate text-start"
                  :title="t('orders.actions.view')"
                  :data-testid="`admin-order-view-${order.id}`"
                  @click="viewOrderDetails(order)"
                >
                  {{ getOrderNumber(order) }}
                </button>
              </td>
              <td :data-testid="`admin-order-table-${order.id}`">
                {{ getPlace(order) }}
              </td>
              <td class="max-w-40 truncate">{{ getCustomerName(order) }}</td>
              <td class="text-ios-secondary">
                {{ getSourceText(order.orderSource ?? "direct") }}
              </td>
              <td>
                <span :class="orderStatusBadge(order.status)">
                  {{ getStatusText(order.status) }}
                </span>
                <span
                  v-if="isPartiallyRefunded(order)"
                  class="badge badge-warning ms-1"
                >
                  {{ t("orders.partiallyRefunded") }}
                </span>
              </td>
              <td class="text-end font-medium">
                {{ formatPrice(order.totalAmount) }}
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ formatDateTime(order.createdAt) }}
              </td>
              <td>
                <div class="flex items-center justify-end gap-1">
                  <button
                    v-if="canUpdateStatus(order.status)"
                    type="button"
                    class="btn-sm"
                    :class="
                      order.status === 'pending'
                        ? 'btn-primary'
                        : 'btn-secondary'
                    "
                    :data-testid="`admin-order-update-${order.id}`"
                    :disabled="rowActions.isPending(order.id)"
                    @click="updateOrderStatus(order)"
                  >
                    {{ getNextStepText(order.status) }}
                  </button>
                  <button
                    v-if="canRefund(order)"
                    type="button"
                    class="btn-secondary btn-sm"
                    :data-testid="`admin-order-refund-${order.id}`"
                    :disabled="rowActions.isPending(order.id)"
                    @click="refundOrder(order)"
                  >
                    {{
                      working[order.id] === "refund"
                        ? t("common.processing")
                        : t("orders.actions.refund")
                    }}
                  </button>
                  <button
                    v-if="canCancel(order.status)"
                    type="button"
                    class="btn-ghost btn-sm text-ios-red"
                    :data-testid="`admin-order-cancel-${order.id}`"
                    :disabled="rowActions.isPending(order.id)"
                    @click="cancelOrder(order)"
                  >
                    {{
                      working[order.id] === "cancel"
                        ? t("common.processing")
                        : t("orders.actions.cancel")
                    }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ListPagination
        class="border-t border-ios-separator"
        :page="orderStore.pagination.page"
        :pages="orderStore.pagination.totalPages"
        :total="orderStore.pagination.total"
        test-id="admin-orders"
        @change="goToPage"
      />
    </section>

    <!-- 訂單詳情 -->
    <AppDialog
      :open="selectedOrder !== null"
      :title="
        selectedOrder
          ? `${t('orders.orderDetail')} ${getOrderNumber(selectedOrder)}`
          : ''
      "
      size="lg"
      @close="selectedOrder = null"
    >
      <div v-if="selectedOrder" class="space-y-6">
        <dl class="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
          <div>
            <dt class="text-ios-secondary">
              {{ t("orders.detail.orderStatus") }}
            </dt>
            <dd class="mt-1">
              <span :class="orderStatusBadge(selectedOrder.status)">
                {{ getStatusText(selectedOrder.status) }}
              </span>
              <span
                v-if="isPartiallyRefunded(selectedOrder)"
                class="badge badge-warning ms-1"
              >
                {{ t("orders.partiallyRefunded") }}
              </span>
            </dd>
          </div>
          <div>
            <dt class="text-ios-secondary">
              {{ t("orders.detail.orderType") }}
            </dt>
            <dd class="mt-1 font-medium">
              {{ getTypeText(getOrderType(selectedOrder)) }}
            </dd>
          </div>
          <div v-if="getOrderType(selectedOrder) === 'dine_in'">
            <dt class="text-ios-secondary">
              {{ t("orders.columns.tableNumber") }}
            </dt>
            <dd class="mt-1 font-medium">{{ getPlace(selectedOrder) }}</dd>
          </div>
          <div class="min-w-0">
            <dt class="text-ios-secondary">
              {{ t("orders.detail.customerName") }}
            </dt>
            <dd class="mt-1 font-medium [overflow-wrap:anywhere]">
              {{ getCustomerName(selectedOrder) }}
            </dd>
          </div>
        </dl>

        <section v-if="getOrderType(selectedOrder) === 'delivery'">
          <h3 class="mb-2 text-sm font-semibold">
            {{ t("orders.detail.deliveryInfo") }}
          </h3>
          <dl class="space-y-2 text-sm">
            <div
              v-for="[label, value] in deliveryRows(selectedOrder)"
              :key="label"
              class="flex gap-4"
            >
              <dt class="w-20 shrink-0 text-ios-secondary">{{ label }}</dt>
              <dd class="min-w-0 [overflow-wrap:anywhere]">{{ value }}</dd>
            </div>
          </dl>
        </section>

        <section>
          <div class="flex items-center justify-between gap-3">
            <h3 class="text-sm font-semibold">
              {{ t("orders.detail.orderItems") }}
            </h3>
            <button
              v-if="canEditItems(selectedOrder)"
              type="button"
              class="btn-ghost btn-sm"
              data-testid="toggle-item-edit"
              @click="isEditingItems = !isEditingItems"
            >
              {{
                isEditingItems ? t("orders.edit.done") : t("orders.edit.title")
              }}
            </button>
          </div>

          <OrderItemsEditor
            v-if="isEditingItems && canEditItems(selectedOrder)"
            :order="selectedOrder"
            @updated="onOrderItemsUpdated"
          />
          <ul v-else class="divide-y divide-ios-separator">
            <li
              v-for="item in selectedOrder.items"
              :key="item.id"
              class="flex items-center gap-3 text-sm"
            >
              <span class="w-8 shrink-0 tabular-nums text-ios-secondary">
                {{ item.quantity }}×
              </span>
              <div class="min-w-0 flex-1">
                <button
                  type="button"
                  class="ui-link text-start"
                  @click="navigateToMenuItem(item)"
                >
                  {{ getMenuItemName(item) }}
                </button>
                <p v-if="item.notes" class="pb-3 text-ios-secondary">
                  {{ item.notes }}
                </p>
              </div>
              <span class="font-medium tabular-nums">
                {{ formatPrice(item.unitPrice * item.quantity) }}
              </span>
            </li>
          </ul>
        </section>

        <dl class="space-y-2 border-t border-ios-separator pt-4 text-sm">
          <div
            v-if="selectedOrder.deliveryInfo?.deliveryFee"
            class="flex justify-between text-ios-secondary"
          >
            <dt>{{ t("orders.detail.deliveryFee") }}</dt>
            <dd class="tabular-nums">
              {{ formatPrice(selectedOrder.deliveryInfo.deliveryFee) }}
            </dd>
          </div>
          <div class="flex justify-between text-lg font-semibold">
            <dt>{{ t("orders.detail.totalAmount") }}</dt>
            <dd class="tabular-nums">
              {{ formatPrice(selectedOrder.totalAmount) }}
            </dd>
          </div>
        </dl>
      </div>

      <template
        v-if="selectedOrder && canUpdateStatus(selectedOrder.status)"
        #footer
      >
        <button
          type="button"
          class="btn-primary"
          data-testid="admin-order-detail-update"
          :disabled="rowActions.isPending(selectedOrder.id)"
          @click="updateOrderStatus(selectedOrder)"
        >
          {{ getNextStepText(selectedOrder.status) }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted, watch } from "vue";
import { api } from "@/services/api";
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import {
  CANCELLABLE_ORDER_STATUSES,
  ROLE_STATUS_PERMISSIONS,
} from "@makanmasak/shared-types";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { useAuthStore } from "@/stores/auth";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useRowWrites } from "@/composables/useRowWrites";
import { useOrderStore } from "@/stores/order";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useLiveOrderRefresh } from "@/composables/useLiveOrderRefresh";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import OrderItemsEditor from "@/components/orders/OrderItemsEditor.vue";
import type { Order, OrderItem, OrderStatus } from "@/types";
import {
  MagnifyingGlassIcon,
  ArrowPathIcon,
  ShoppingBagIcon,
} from "@heroicons/vue/24/outline";

const { t } = useI18n();
const toast = useToast();
const { formatPrice } = useCurrency();
const { formatDateTime } = useDateFormatter();
const router = useRouter();
const authStore = useAuthStore();
const { confirm: confirmModal } = useConfirmModal();
const orderStore = useOrderStore();

// 響應式數據
const searchQuery = ref("");
const statusFilter = ref("");
const typeFilter = ref("");
const sourceFilter = ref("");
const STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "delivered",
  "paid",
  "refunded",
  "cancelled",
];
const TYPES = ["dine_in", "takeaway", "delivery"];
const SOURCES = [
  "direct",
  "market_checkout",
  "uber_eats",
  "foodpanda",
  "grabfood",
];
const hasFilters = computed(() =>
  Boolean(
    searchQuery.value ||
    statusFilter.value ||
    typeFilter.value ||
    sourceFilter.value,
  ),
);
const clearFilters = () => {
  searchQuery.value = "";
  statusFilter.value = "";
  typeFilter.value = "";
  sourceFilter.value = "";
};
const isCompact = useIsCompactViewport();
const selectedOrder = ref<Order | null>(null);
// Follow the row across refetches; keep the last one if it leaves the page.
watch(
  () => orderStore.orders.find((o) => o.id === selectedOrder.value?.id),
  (row) => {
    if (row) selectedOrder.value = row as Order;
  },
);
const rowActions = useRowWrites<string>();
const working = ref<Record<string, "cancel" | "refund">>({});
const isLoading = computed(() => orderStore.isLoading || waiting.value);
const isEditingItems = ref(false);

/**
 * #273. Editing is offered on exactly the statuses the API will accept, so the
 * button never opens an editor whose every action 400s. Roles 0 and 1 match the
 * route's requireRole: changing what a customer is charged is an owner-level
 * action, like cancel and refund beside it.
 */
const MODIFIABLE_ORDER_STATUSES: OrderStatus[] = ["pending", "confirmed"];

const canEditItems = (order: Order | null): boolean =>
  !!order &&
  MODIFIABLE_ORDER_STATUSES.includes(order.status) &&
  (authStore.user?.role === 0 || authStore.user?.role === 1);

/**
 * The server owns the recomputed totals and the new version, so the modal is
 * re-pointed at what it returned rather than patched field by field.
 */
const onOrderItemsUpdated = (order: Order) => {
  selectedOrder.value = order;
};

const getOrderNumber = (order: Order) => order.orderNumber ?? order.id;
/** Where the food goes: the table, or how it leaves the shop. */
const getPlace = (order: Order) =>
  order.table?.number ??
  (order.tableId ? String(order.tableId) : getTypeText(getOrderType(order)));
const getCustomerName = (order: Order) =>
  order.customerInfo?.name || t("orders.defaultCustomer");
const getOrderType = (order: Order) => {
  if (order.deliveryInfo?.type) {
    return order.deliveryInfo.type;
  }

  if (order.orderType === "table" || order.orderType === "seat") {
    return "dine_in";
  }

  if (order.orderType === "shop") {
    return "takeaway";
  }

  return order.tableId ? "dine_in" : "takeaway";
};

const getSourceText = (source: string) => {
  const texts: Record<string, string> = {
    uber_eats: "Uber Eats",
    foodpanda: "Foodpanda",
    grabfood: "GrabFood",
    market_checkout: t("orders.source.marketCheckout"),
    direct: t("orders.source.direct"),
  };
  return texts[source] || source;
};
const getMenuItemName = (item: OrderItem) =>
  item.menuItem?.name || `#${item.menuItemId}`;

const deliveryRows = ({ deliveryInfo }: Order): Array<[string, string]> =>
  (
    [
      [t("orders.detail.address"), deliveryInfo?.address],
      [t("orders.detail.phone"), deliveryInfo?.phone],
      [t("orders.detail.notes"), deliveryInfo?.instructions],
    ] as Array<[string, string | undefined]>
  ).filter((row): row is [string, string] => Boolean(row[1]));

const navigateToMenuItem = (item: OrderItem) => {
  if (item.menuItemId) {
    selectedOrder.value = null;
    router.push({
      path: "/dashboard/menu",
      query: { highlightItem: String(item.menuItemId) },
    });
  }
};

// 計算屬性
type OrderCount = "pending" | "preparing" | "completed" | "cancelled";
const unknownStats = (): Record<OrderCount, number | null> => ({
  pending: null,
  preparing: null,
  completed: null,
  cancelled: null,
});
const stats = ref(unknownStats());

const selectedFulfillmentType = () =>
  typeFilter.value
    ? (typeFilter.value as "dine_in" | "takeaway" | "delivery")
    : undefined;

const filteredOrders = computed(() => {
  return ([...orderStore.orders] as Order[]).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
});

const STATS_ROLES = [0, 1];
const canViewStats = computed(() =>
  STATS_ROLES.includes(authStore.user?.role ?? -1),
);

let statsRequestVersion = 0;
const refreshOrderStats = async () => {
  const requestVersion = ++statsRequestVersion;
  const restaurantId = authStore.restaurantId;
  const role = authStore.user?.role;
  if (!restaurantId || role === undefined || !STATS_ROLES.includes(role))
    return;

  try {
    const response = await api.get<{
      pendingOrders: number;
      preparingOrders: number;
      completedOrders: number;
      cancelledOrders: number;
    }>("/orders/stats", { params: { restaurantId: String(restaurantId) } });
    if (
      requestVersion !== statsRequestVersion ||
      restaurantId !== authStore.restaurantId
    )
      return;
    const data = response.data.data;
    if (!data) return;
    stats.value = {
      pending: data.pendingOrders ?? 0,
      preparing: data.preparingOrders ?? 0,
      completed: data.completedOrders ?? 0,
      cancelled: data.cancelledOrders ?? 0,
    };
  } catch (error) {
    console.error("Failed to load order statistics:", error);
  }
};

let searchTimer: ReturnType<typeof setTimeout> | undefined;
/** A filter or page change is loading: the rows on screen are the old ones. */
const switching = ref(false);
let latestSwitch = 0;
const goToPage = async (page: number) => {
  clearTimeout(searchTimer);
  const request = ++latestSwitch;
  switching.value = true;
  try {
    await orderStore.fetchOrders({
      page,
      limit: orderStore.pagination.limit,
      status: statusFilter.value
        ? [statusFilter.value as OrderStatus]
        : undefined,
      fulfillmentType: selectedFulfillmentType(),
      orderSource: sourceFilter.value || undefined,
      search: searchQuery.value.trim() || undefined,
    });
  } finally {
    if (request === latestSwitch) switching.value = false;
  }
};

const refreshOrders = () => Promise.all([goToPage(1), refreshOrderStats()]);

// POST /payments/refund is requireRole([0, 1]), but /dashboard/orders is
// also routed for role 3 (送菜員). Without the role check the button rendered
// for them and every click was a guaranteed 403 -- the same defect class this
// screen was just fixed for on the 更新 button.
const REFUND_ROLES = [0, 1];

const canRefund = (order: Order) => {
  const role = authStore.user?.role;
  return (
    order.status === "paid" &&
    // The endpoint refunds the whole payment, which a part refund rules out.
    !isPartiallyRefunded(order) &&
    Boolean(order.paymentTransactionId) &&
    role !== undefined &&
    REFUND_ROLES.includes(role)
  );
};

const isPartiallyRefunded = (order: Order) =>
  order.status !== "refunded" &&
  (order.paymentStatus === "partial_refunded" || (order.refundAmount ?? 0) > 0);

const refundOrder = (order: Order) =>
  rowActions.run(order.id, async () => {
    if (!order.paymentTransactionId) return;

    // A refund is terminal -- RefundService.processRefund completes it
    // synchronously and nothing in this UI can reverse it. Every other
    // money-adjacent action here confirms first.
    const confirmed = await confirmModal({
      type: "danger",
      title: t("orders.actions.refund"),
      message: t("orders.confirms.refundOrder", {
        number: getOrderNumber(order),
      }),
      confirmLabel: t("orders.confirms.refundOrderConfirm"),
    });
    if (!confirmed) return;

    working.value[order.id] = "refund";
    try {
      await api.post("/payments/refund", {
        transactionId: order.paymentTransactionId,
        reason: `Refund requested from order ${getOrderNumber(order)}`,
      });
      toast.success(t("cashier.alerts.refundRecorded"));
      await refetchOrdersAndStats();
    } catch (error) {
      // `error` is the raw AxiosError, whose .message is "Request failed with
      // status code 404" -- useless to a shop owner. Resolve the server's code
      // to a translated sentence instead.
      toast.error(
        resolveUserFacingError(error, t, {
          codeKeys: {
            MARKET_CHECKOUT_REFUND_UNASSIGNED: "orders.refundMarketUnassigned",
          },
          fallbackKey: "orders.refundFailed",
        }).message,
      );
    } finally {
      delete working.value[order.id];
    }
  });

// The stat cards are restaurant-wide and independent of list filters.
watch(searchQuery, (value, _, onCleanup) => {
  if (!value.trim()) return void goToPage(1);
  searchTimer = setTimeout(() => void goToPage(1), 300);
  onCleanup(() => clearTimeout(searchTimer));
});
watch([statusFilter, typeFilter, sourceFilter], () => void goToPage(1));

const viewOrderDetails = (order: Order) => {
  selectedOrder.value = order;
  // Opening a different order must not inherit the previous one's edit mode.
  isEditingItems.value = false;
};

const updateOrderStatus = async (order: Order) => {
  const nextStatus = getNextStatus(order.status);
  if (nextStatus) {
    // A dialog whose order left the list has no row for the store to patch.
    const detached = !orderStore.orders.some((o) => o.id === order.id);
    const success = await rowActions.run(order.id, () =>
      orderStore.updateOrderStatus(order.id, nextStatus as OrderStatus),
    );
    if (success === undefined) return;
    if (success && detached && selectedOrder.value?.id === order.id) {
      selectedOrder.value = {
        ...selectedOrder.value,
        status: nextStatus as OrderStatus,
      };
    }
    if (!success) {
      toast.error(orderStore.error || t("orders.updateFailed"));
      return;
    }
    toast.success(
      t("orders.advanced", {
        number: getOrderNumber(order),
        status: getStatusText(nextStatus),
      }),
    );
    // The stat cards are a restaurant-wide aggregate from the server, so
    // advancing an order changes them. The store only patches the row it
    // holds, which would leave 待處理 showing the pre-confirm count until the
    // next filter change.
    await refreshOrderStats();
  }
};

const cancelOrder = (order: Order) =>
  rowActions.run(order.id, async () => {
    // Cancelling a paid order only records the refund: staff return the money.
    const isPaid =
      order.paymentStatus === "completed" ||
      order.paymentStatus === "partial_refunded";
    const confirmed = await confirmModal({
      type: "danger",
      // The dismiss button is labelled 取消 by the modal itself, so titling the
      // dialog and its confirm button with orders.actions.cancel ("取消") too put
      // three identical labels on screen -- nothing but colour told the owner
      // which 取消 aborted the dialog and which cancelled the order.
      title: t("orders.confirms.cancelOrderTitle"),
      message: isPaid
        ? t(
            order.paymentMethod === "cash"
              ? "orders.confirms.cancelPaidOrderCash"
              : "orders.confirms.cancelPaidOrder",
            {
              number: getOrderNumber(order),
              amount: formatPrice(
                order.totalAmount - (order.refundAmount ?? 0),
              ),
            },
          )
        : t("orders.confirms.cancelOrder", { number: getOrderNumber(order) }),
      confirmLabel: t("orders.confirms.cancelOrderConfirm"),
    });
    if (!confirmed) return;
    working.value[order.id] = "cancel";
    try {
      if (!(await orderStore.cancelOrder(order.id))) {
        toast.error(orderStore.error || t("orderStore.cancelFailed"));
      } else {
        toast.success(
          t("orders.cancelledNotice", { number: getOrderNumber(order) }),
        );
        // With the socket up, the cancel event triggers the one refetch.
        if (isLive()) return;
      }
      await refetchOrdersAndStats();
    } finally {
      delete working.value[order.id];
    }
  });

const canUpdateStatus = (status: string) => {
  const nextStatus = getNextStatus(status) as OrderStatus | null;
  const role = authStore.user?.role;
  return (
    nextStatus !== null &&
    role !== undefined &&
    Boolean(ROLE_STATUS_PERMISSIONS[role]?.includes(nextStatus))
  );
};

// Two things this used to get wrong, both of the same shape as the 更新 and
// 退款 buttons before they were fixed: it decided on its own what the server
// would accept, and it did not ask whether this role may cancel at all.
//
// The status list came from a hardcoded ["pending", "confirmed"] while the
// server's machine also allows preparing -> cancelled and ready -> cancelled.
// A customer who leaves once the kitchen has started left the owner no button,
// and the only remaining move was to push the order forward to paid -- which
// records revenue that never arrived and is terminal (#310). Deriving it from
// CANCELLABLE_ORDER_STATUSES means the button cannot narrow on its own again.
//
// The role check is the other half: ROLE_STATUS_PERMISSIONS grants "cancelled"
// to admin and owner only, but /dashboard/orders is also routed for chef,
// service crew and cashier. Without it the button rendered for all of them and
// every click was a guaranteed 403.
const canCancel = (status: string) => {
  const role = authStore.user?.role;
  return (
    CANCELLABLE_ORDER_STATUSES.includes(status) &&
    role !== undefined &&
    Boolean(ROLE_STATUS_PERMISSIONS[role]?.includes("cancelled"))
  );
};

const getNextStepText = (status: string) =>
  t(`orders.advance.${getNextStatus(status)}`);

const getNextStatus = (currentStatus: string) => {
  const statusFlow: Record<string, string> = {
    pending: "confirmed",
    confirmed: "preparing",
    preparing: "ready",
    ready: "delivered",
  };
  return statusFlow[currentStatus] || null;
};

const getStatusText = (status: string) => {
  const texts: Record<string, string> = {
    pending: t("orders.status.pending"),
    confirmed: t("orders.status.confirmed"),
    preparing: t("orders.status.preparing"),
    ready: t("orders.status.ready"),
    delivered: t("orders.status.delivered"),
    paid: t("orders.status.paid"),
    refunded: t("orders.status.refunded"),
    cancelled: t("orders.status.cancelled"),
  };
  return texts[status] || status;
};

const getTypeText = (type: string) => {
  const texts: Record<string, string> = {
    dine_in: t("orders.type.dineIn"),
    takeaway: t("orders.type.takeaway"),
    delivery: t("orders.type.delivery"),
  };
  return texts[type] || type;
};

// While the socket is up, order events drive the refetch and the poller drops
// to a 60s safety net (a failed broadcast leaves the socket looking healthy);
// with the socket down it polls every 30s as before.
const refetchOrdersAndStats = () =>
  Promise.all([orderStore.refetchOrders(), refreshOrderStats()]);
const { isLive, load, waiting } = useLiveOrderRefresh(refetchOrdersAndStats);
const ordersPoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  isLive,
  liveIntervalMs: 60_000,
  onTick: async () => {
    if (isLoading.value) return;
    await refetchOrdersAndStats();
  },
});

watch(
  () => authStore.restaurantId,
  (restaurantId) => {
    statsRequestVersion++;
    stats.value = unknownStats();
    if (restaurantId) void refreshOrders();
  },
);

// 生命周期
onMounted(() => {
  load(refreshOrders);
  ordersPoller.start();
});
onBeforeUnmount(() => ordersPoller.stop());
</script>
