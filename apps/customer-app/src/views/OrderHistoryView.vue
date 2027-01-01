<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('orderHistory.title')" @back="router.push('/')">
      <template #actions>
        <router-link
          to="/profile"
          class="btn-ghost btn-icon"
          :aria-label="t('orderHistory.personalCenter')"
        >
          <UserCircleIcon aria-hidden="true" />
        </router-link>
      </template>
    </AppBar>

    <main class="mx-auto w-full max-w-md space-y-4 px-4 py-6">
      <div
        v-if="hasFilters || orders.length > 0"
        class="grid grid-cols-2 gap-2 sm:grid-cols-3"
      >
        <div class="col-span-2 sm:col-span-1">
          <label class="label" for="history-status">{{
            t("orderHistory.statusFilter")
          }}</label>
          <select
            id="history-status"
            v-model="filters.status"
            class="w-full"
            @change="applyFilters"
          >
            <option value="">{{ t("orderHistory.allStatus") }}</option>
            <option v-for="status in STATUSES" :key="status" :value="status">
              {{ statusText(status) }}
            </option>
          </select>
        </div>
        <div class="min-w-0">
          <label class="label" for="history-from">{{
            t("orderHistory.startDate")
          }}</label>
          <input
            id="history-from"
            v-model="filters.dateFrom"
            type="date"
            class="w-full min-w-0"
            @change="applyFilters"
          />
        </div>
        <div class="min-w-0">
          <label class="label" for="history-to">{{
            t("orderHistory.endDate")
          }}</label>
          <input
            id="history-to"
            v-model="filters.dateTo"
            type="date"
            class="w-full min-w-0"
            @change="applyFilters"
          />
        </div>
      </div>

      <div
        v-if="isLoading && orders.length === 0"
        class="space-y-3"
        aria-busy="true"
      >
        <div v-for="row in 4" :key="row" class="ui-skeleton h-20" />
      </div>

      <LoadError
        v-else-if="loadFailed"
        class="ui-panel"
        :title="t('orderHistory.loadFailed')"
        :hint="t('orderHistory.loadFailedDesc')"
        @retry="loadOrders"
      />

      <div v-else-if="orders.length === 0" class="ui-panel ui-empty-state">
        <ClipboardDocumentListIcon aria-hidden="true" />
        <template v-if="hasFilters">
          <h2 class="text-base font-semibold">
            {{ t("orderHistory.noMatches") }}
          </h2>
          <button type="button" class="btn-secondary" @click="resetFilters">
            {{ t("orderHistory.resetFilter") }}
          </button>
        </template>
        <template v-else>
          <h2 class="text-base font-semibold">
            {{ t("orderHistory.noOrders") }}
          </h2>
          <p>{{ t("orderHistory.noOrdersDesc") }}</p>
          <router-link to="/menu" class="btn-primary">
            {{ t("orderHistory.startOrdering") }}
          </router-link>
        </template>
      </div>

      <template v-else>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-ghost btn-sm"
          @click="resetFilters"
        >
          {{ t("orderHistory.resetFilter") }}
        </button>

        <ul class="ui-panel divide-y divide-ios-separator">
          <li v-for="order in orders" :key="order.id" class="p-4">
            <div class="relative flex items-start gap-3">
              <div class="min-w-0 flex-1">
                <h2 class="truncate text-base font-semibold">
                  <router-link
                    :to="`/orders/${order.id}`"
                    class="after:absolute after:inset-0"
                    >{{
                      order.restaurant?.name ?? order.orderNumber
                    }}</router-link
                  >
                </h2>
                <p v-if="itemsLine(order)" class="truncate text-sm">
                  {{ itemsLine(order) }}
                </p>
                <p class="truncate text-xs text-ios-secondary">
                  {{ formatDateTime(order.createdAt) }} ·
                  {{ order.orderNumber }}
                  <template v-if="order.table">
                    · {{ t("orderHistory.table") }}{{ order.table.number }}
                  </template>
                </p>
              </div>
              <div class="flex shrink-0 flex-col items-end gap-1">
                <p class="text-sm font-semibold tabular-nums">
                  {{ formatPriceIn(order.totalAmount, order.currency) }}
                </p>
                <span :class="orderStatusBadge(order.status)">{{
                  statusText(order.status, order)
                }}</span>
                <p
                  v-if="order.status !== 'cancelled'"
                  class="text-xs text-ios-secondary"
                >
                  {{
                    order.paymentStatus === "completed"
                      ? t("orderHistory.paid")
                      : t("orderHistory.unpaid")
                  }}
                </p>
              </div>
            </div>

            <button
              v-if="order.status === 'pending'"
              type="button"
              class="btn-ghost btn-sm -ml-3 mt-1 text-ios-red"
              :disabled="cancellingIds.has(order.id)"
              @click="cancelOrder(order.id)"
            >
              {{
                cancellingIds.has(order.id)
                  ? t("common.loading")
                  : t("orderTracking.cancelOrder")
              }}
            </button>
            <OrderReviewSection
              :order-id="order.id"
              :order-status="order.status"
              :items="order.items"
              variant="inset"
            />
          </li>
        </ul>
      </template>

      <nav
        v-if="pagination.totalPages > 1"
        class="flex items-center justify-between gap-3"
      >
        <button
          type="button"
          class="btn-secondary btn-icon"
          :aria-label="t('orderHistory.prevPage')"
          :disabled="pagination.page === 1"
          @click="changePage(pagination.page - 1)"
        >
          <ChevronLeftIcon class="h-5 w-5" aria-hidden="true" />
        </button>
        <span class="text-center text-sm text-ios-secondary">
          {{
            tWithParams("orderHistory.pageInfo", {
              current: pagination.page,
              total: pagination.totalPages,
              count: pagination.total,
            })
          }}
        </span>
        <button
          type="button"
          class="btn-secondary btn-icon"
          :aria-label="t('orderHistory.nextPage')"
          :disabled="pagination.page === pagination.totalPages"
          @click="changePage(pagination.page + 1)"
        >
          <ChevronRightIcon class="h-5 w-5" aria-hidden="true" />
        </button>
      </nav>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { useI18n } from "@/composables/useI18n";
import { useCurrency } from "@/composables/useCurrency";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useToast } from "vue-toastification";
import OrderReviewSection from "@/components/reviews/OrderReviewSection.vue";
import { customerOrderApi } from "@/services/customerOrderApi";
import type { CustomerOrdersParams } from "@/services/customerOrderApi";
import type { Order } from "@makanmasak/shared-types";
import AppBar from "@/components/AppBar.vue";
import { formatDateTime } from "@/utils/format";
import { orderFulfillment } from "@/utils/order-fulfillment";
import { getLocalizedMenuName } from "@/utils/localized-menu-content";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardDocumentListIcon,
  UserCircleIcon,
} from "@heroicons/vue/24/outline";

const STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "delivered",
  "paid",
  "cancelled",
];

const router = useRouter();
const authStore = useAuthStore();
const { t, tWithParams, currentLanguage } = useI18n();
const { formatPriceIn } = useCurrency();
const { confirm: confirmModal } = useConfirmModal();
const toast = useToast();

const orders = ref<Order[]>([]);
const cancellingIds = ref(new Set<string>());
const isLoading = ref(false);
const loadFailed = ref(false);
const filters = reactive({
  status: "",
  dateFrom: "",
  dateTo: "",
});

const pagination = reactive({
  page: 1,
  limit: 20,
  total: 0,
  totalPages: 0,
});

// 載入訂單
const loadOrders = async () => {
  isLoading.value = true;
  loadFailed.value = false;

  try {
    const params: CustomerOrdersParams = {
      page: pagination.page,
      limit: pagination.limit,
    };

    if (filters.status) {
      params.status = filters.status;
    }
    if (filters.dateFrom) {
      // The diner's own day, not the UTC one.
      params.dateFrom = new Date(`${filters.dateFrom}T00:00:00`).toISOString();
    }
    if (filters.dateTo) {
      params.dateTo = new Date(`${filters.dateTo}T23:59:59.999`).toISOString();
    }

    const response = await customerOrderApi.getMyOrders(params);
    orders.value = response.orders;
    pagination.page = response.pagination.page;
    pagination.total = response.pagination.total;
    pagination.totalPages = response.pagination.totalPages;
  } catch (error) {
    console.error("Failed to load orders:", error);
    loadFailed.value = true;
    orders.value = [];
  } finally {
    isLoading.value = false;
  }
};

const hasFilters = computed(
  () => !!(filters.status || filters.dateFrom || filters.dateTo),
);

const applyFilters = () => {
  pagination.page = 1;
  void loadOrders();
};

const resetFilters = () => {
  filters.status = "";
  filters.dateFrom = "";
  filters.dateTo = "";
  applyFilters();
};

// 換頁
const changePage = (page: number) => {
  pagination.page = page;
  loadOrders();
};

// 取消訂單
const cancelOrder = async (orderId: string) => {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("orderHistory.cancelOrder"),
    message: t("orderHistory.confirmCancelOrder"),
    confirmLabel: t("orderHistory.cancelOrder"),
  });
  if (!confirmed || cancellingIds.value.has(orderId)) return;

  cancellingIds.value.add(orderId);
  try {
    await customerOrderApi.cancelOrder(orderId);
    toast.success(t("toast.orderCancelled"));
    const row = orders.value.find((order) => order.id === orderId);
    if (row) row.status = "cancelled";
  } catch (error) {
    console.error("Failed to cancel order:", error);
    toast.error(
      (error as { code?: unknown }).code === "ORDER_PAID_CANCEL_REQUIRES_STAFF"
        ? t("orderAttempt.cancelPaidRequiresStaff")
        : t("toast.cancelOrderFailed"),
    );
  } finally {
    cancellingIds.value.delete(orderId);
  }
};

const statusText = (status: string, order?: Order) => {
  if (status === "delivered" && orderFulfillment(order) === "takeaway") {
    return t("orderTracking.takeaway.servedStatus");
  }
  if (status === "delivered") return t("orderTracking.status.served");
  return t(
    `orderTracking.status.${[...STATUSES, "refunded"].includes(status) ? status : "unknown"}`,
  );
};

const itemsLine = (order: Order) =>
  (order.items ?? [])
    .flatMap((item) => {
      const name = item.menuItem
        ? getLocalizedMenuName(item.menuItem, currentLanguage?.value ?? "zh-TW")
        : item.name;
      return name ? [`${name} × ${item.quantity}`] : [];
    })
    .join("、");

// 初始化
onMounted(async () => {
  // 檢查登入狀態
  if (!authStore.isAuthenticated) {
    router.push("/login");
    return;
  }

  const isValid = await authStore.checkAuth();
  if (!isValid) {
    router.push("/login");
    return;
  }

  await loadOrders();
});
</script>
