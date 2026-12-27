<template>
  <AppDialog
    :open="show"
    :title="table !== undefined ? `${t('orders.table')} ${table}` : typeLabel"
    size="lg"
    @close="emit('close')"
  >
    <p
      class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ios-secondary"
    >
      <span v-if="table !== undefined" class="badge">{{ typeLabel }}</span>
      <span>{{ order.orderNumber }}</span>
      <span>{{ formatTime(order.createdAt) }}</span>
      <span :class="{ 'font-bold text-ios-red': order.priority === 'urgent' }">
        {{ t("orders.waiting") }}
        {{ formatElapsedTime(order.elapsedTime) }}
      </span>
    </p>

    <ul
      class="mt-4 divide-y divide-ios-separator border-t border-ios-separator"
    >
      <li
        v-for="item in order.items"
        :key="item.id"
        class="flex flex-wrap items-center justify-end gap-3 py-3"
      >
        <div class="min-w-[10rem] flex-1 [overflow-wrap:anywhere]">
          <p class="flex flex-wrap items-center gap-2 text-lg font-semibold">
            <span>{{ item.quantity }}× {{ item.name }}</span>
            <span :class="orderStatusBadge(item.status)">
              {{ getItemStatusText(item.status) }}
            </span>
          </p>
          <p v-if="item.customizations?.length">
            {{ item.customizations.join("、") }}
          </p>
          <p v-if="item.notes" class="font-semibold text-ios-orange">
            {{ item.notes }}
          </p>
          <p
            v-if="item.startedAt || item.completedAt"
            class="mt-1 flex gap-3 text-xs text-ios-secondary"
          >
            <span v-if="item.startedAt">
              {{ t("orders.startTimestamp") }} {{ formatTime(item.startedAt) }}
            </span>
            <span v-if="item.completedAt">
              {{ t("orders.completeTimestamp") }}
              {{ formatTime(item.completedAt) }}
            </span>
          </p>
        </div>
        <button
          v-if="item.status === 'pending'"
          type="button"
          class="btn-secondary btn-lg"
          @click="updateItemStatus(item.id, 'preparing')"
        >
          {{ t("orders.startItem") }}
        </button>
        <button
          v-else-if="item.status === 'preparing'"
          type="button"
          class="btn-secondary btn-lg"
          @click="updateItemStatus(item.id, 'ready')"
        >
          {{ t("orders.completeItem") }}
        </button>
      </li>
    </ul>

    <p
      v-if="order.notes"
      class="flex items-start gap-2 border-t border-ios-separator pt-3 font-semibold text-ios-orange"
    >
      <MessageSquare class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      {{ order.notes }}
    </p>
    <p
      v-if="!hasUncompletedItems"
      class="mt-3 flex items-center gap-2 font-semibold text-ios-green"
    >
      <CheckIcon class="h-5 w-5" aria-hidden="true" />
      {{ t("orders.completeAll") }}
    </p>

    <template v-if="hasUncompletedItems" #footer>
      <button
        type="button"
        class="btn-primary btn-lg w-full"
        data-testid="order-details-bulk"
        @click="markAllComplete"
      >
        {{ hasPendingItems ? t("orders.startAll") : t("batch.completeAll") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { CheckIcon, MessageSquare } from "lucide-vue-next";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import { tableLabel } from "@/utils/table";
import { useI18n } from "@/i18n";
import type { KitchenOrder, ItemStatus } from "@/types";

const { t, locale } = useI18n();

interface Props {
  order: KitchenOrder;
  show: boolean;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  close: [];
  "update-status": [
    orderId: string | number,
    itemId: number,
    status: ItemStatus,
  ];
}>();

// Computed
const table = computed(() => tableLabel(props.order.tableName));
const typeLabel = computed(() =>
  t(
    {
      dine_in: "orderType.dineIn",
      takeaway: "orderType.takeaway",
      delivery: "orderType.delivery",
    }[props.order.deliveryInfo?.type ?? "dine_in"],
  ),
);

const hasUncompletedItems = computed(() => {
  return props.order.items.some(
    (item) => item.status !== "ready" && item.status !== "completed",
  );
});

const hasPendingItems = computed(() =>
  props.order.items.some((item) => item.status === "pending"),
);

// Methods
const formatTime = (dateString: string) => {
  const date = new Date(dateString);
  return date.toLocaleTimeString(locale.value, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
};

const formatElapsedTime = (minutes: number) => {
  if (minutes < 60) {
    return `${minutes}${t("time.minutes")}`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}${t("time.hour")}${remainingMinutes}${t("time.min")}`;
};

const getItemStatusText = (status: ItemStatus) => {
  const texts: Record<string, string> = {
    pending: t("itemStatus.pending"),
    preparing: t("itemStatus.preparing"),
    ready: t("itemStatus.completed"),
    completed: t("itemStatus.served"),
  };
  return texts[status] ?? t("itemStatus.unknown");
};

const updateItemStatus = (itemId: number, status: ItemStatus) => {
  emit("update-status", props.order.id, itemId, status);
};

const markAllComplete = () => {
  props.order.items
    .filter((item) => item.status !== "ready" && item.status !== "completed")
    .forEach((item) => {
      emit(
        "update-status",
        props.order.id,
        item.id,
        item.status === "pending" ? "preparing" : "ready",
      );
    });
};
</script>
