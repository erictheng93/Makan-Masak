<template>
  <div
    v-if="loading"
    class="space-y-2 px-4 pb-4"
    role="status"
    :aria-label="t('common.loading')"
  >
    <div v-for="n in 5" :key="n" class="ui-skeleton h-11" />
  </div>

  <div v-else-if="!orders.length" class="ui-empty-state">
    <ShoppingCart aria-hidden="true" />
    <p>{{ t("dashboard.recentOrdersPanel.empty") }}</p>
  </div>

  <ul v-else class="divide-y divide-ios-separator px-4 pb-2">
    <li v-for="order in orders.slice(0, 5)" :key="order.id" class="py-2">
      <div class="flex items-center justify-between gap-3">
        <button
          type="button"
          class="ui-link min-w-0 truncate text-start"
          @click="$emit('orderClick', order)"
        >
          #{{ order.orderNumber }}
        </button>
        <span :class="orderStatusBadge(order.status)">
          {{ recentOrderStatusLabel(order.status, t) }}
        </span>
      </div>
      <div class="flex items-baseline justify-between gap-3">
        <p class="min-w-0 text-xs text-ios-secondary">
          <template v-if="order.tableNumber">
            {{ t("dashboard.recentOrdersPanel.table") }}
            {{ order.tableNumber }} ·
          </template>
          {{ formatTime(new Date(order.createdAt)) }} ·
          {{ formatRelativeTime(new Date(order.createdAt)) }}
        </p>
        <span class="text-sm font-semibold tabular-nums">
          {{ formatPrice(order.total) }}
        </span>
      </div>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { ShoppingCart } from "lucide-vue-next";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import type { OrderStatus } from "@/types";
import { recentOrderStatusLabel } from "@/utils/recentOrderStatusLabel";

interface RecentOrder {
  id: string;
  orderNumber: string;
  tableNumber: string;
  status: OrderStatus;
  total: number;
  createdAt: string;
}

withDefaults(defineProps<{ orders?: RecentOrder[]; loading?: boolean }>(), {
  orders: () => [],
  loading: false,
});

defineEmits<{ orderClick: [order: RecentOrder] }>();

const { t } = useI18n();
const { formatPrice } = useCurrency();
// createdAt is an ISO datetime, and formatTime reads a string as an "HH:mm"
// time of day, so it has to be a Date before it goes in.
const { formatTime, formatRelativeTime } = useDateFormatter();
</script>
