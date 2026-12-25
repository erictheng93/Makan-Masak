<template>
  <article
    :data-testid="`kitchen-order-card-${order.id}`"
    class="kitchen-ticket ui-panel p-4"
    :class="{ 'opacity-45': isCancelled }"
  >
    <!-- Table and waiting time: what a cook reads from across the room. -->
    <div class="flex flex-wrap items-baseline justify-between gap-x-3">
      <h3
        class="min-w-0 text-4xl font-bold leading-tight [overflow-wrap:anywhere]"
      >
        <span v-if="table !== undefined" data-testid="kitchen-order-table">
          {{ t("orders.table") }} {{ table }}
        </span>
        <span v-else :data-order-type="orderType">{{ orderTypeLabel }}</span>
      </h3>
      <span
        class="ml-auto text-3xl font-bold tabular-nums"
        :class="{ 'text-ios-red': isUrgent }"
      >
        {{ formatElapsedTime(order.elapsedTime) }}
      </span>
    </div>

    <div
      class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ios-secondary"
    >
      <span v-if="isUrgent" class="badge badge-danger">
        {{ t("orders.urgent") }}
      </span>
      <span
        v-if="table !== undefined"
        class="badge"
        :data-order-type="orderType"
      >
        {{ orderTypeLabel }}
      </span>
      <span v-if="platformLabel" class="badge">{{ platformLabel }}</span>
      <span :class="{ 'line-through': isCancelled }">
        {{ order.orderNumber }}
      </span>
      <span class="ml-auto tabular-nums">
        {{ formatOrderTime(order.createdAt) }}
      </span>
      <span
        v-if="order.customerName && showCustomerNames"
        class="flex basis-full items-center gap-1.5"
      >
        <UserIcon class="h-4 w-4 shrink-0" aria-hidden="true" />
        {{ order.customerName }}
      </span>
    </div>

    <ul
      class="mt-3 divide-y divide-ios-separator border-t border-ios-separator"
    >
      <li
        v-for="item in order.items"
        :key="item.id"
        class="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 py-3"
      >
        <div class="min-w-[9rem] flex-1 [overflow-wrap:anywhere]">
          <p
            class="text-xl font-semibold leading-snug"
            :class="{ 'text-ios-secondary line-through': isDone(item) }"
          >
            <span class="tabular-nums">{{ item.quantity }}×</span>
            {{ item.name }}
          </p>
          <p v-if="item.customizations?.length" class="mt-0.5 text-base">
            {{ item.customizations.join("、") }}
          </p>
          <p
            v-if="item.notes"
            class="mt-0.5 text-base font-semibold text-ios-orange"
          >
            {{ item.notes }}
          </p>
          <p
            v-if="item.estimatedTime && showEstimatedTime && !isDone(item)"
            class="mt-0.5 flex items-center gap-1 text-sm text-ios-secondary"
          >
            <ClockIcon class="h-4 w-4" aria-hidden="true" />
            {{ item.estimatedTime }}{{ t("time.min") }}
          </p>
        </div>

        <button
          v-if="statusType !== 'ready' && item.status === 'pending'"
          type="button"
          class="btn-secondary btn-lg shrink-0"
          :data-testid="`kitchen-item-start-${order.id}-${item.id}`"
          :title="t('orders.startPreparing')"
          @click.stop="emit('start-cooking', order.id, item.id)"
        >
          {{ t("orders.startItem") }}
        </button>
        <button
          v-else-if="statusType !== 'ready' && item.status === 'preparing'"
          type="button"
          class="btn-secondary btn-lg shrink-0"
          :data-testid="`kitchen-item-ready-${order.id}-${item.id}`"
          :title="t('orders.markComplete')"
          @click.stop="emit('mark-ready', order.id, item.id)"
        >
          {{ t("orders.completeItem") }}
        </button>
        <span
          v-else-if="isDone(item)"
          class="flex shrink-0 items-center gap-1 text-sm font-semibold text-ios-secondary"
        >
          <CheckIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("orders.itemCompleted") }}
        </span>
      </li>
    </ul>

    <p
      v-if="order.notes"
      class="flex items-start gap-2 border-t border-ios-separator py-3 text-base font-semibold text-ios-orange"
    >
      <MessageSquare class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      {{ order.notes }}
    </p>

    <div
      v-if="order.deliveryInfo?.type === 'delivery'"
      class="space-y-1 border-t border-ios-separator py-3 text-sm"
    >
      <p
        v-for="[icon, text] in deliveryLines"
        :key="text"
        class="flex items-start gap-2"
      >
        <component
          :is="icon"
          class="mt-0.5 h-4 w-4 shrink-0 text-ios-secondary"
          aria-hidden="true"
        />
        {{ text }}
      </p>
    </div>

    <!-- Progress bar (preparing orders with estimated time) -->
    <div v-if="statusType === 'preparing' && order.estimatedTime" class="mb-3">
      <div class="mb-1 flex justify-between text-xs text-ios-secondary">
        <span>{{ t("orders.progress") }}</span>
        <span>{{ progress }}%</span>
      </div>
      <div class="h-1.5 w-full rounded-full bg-ios-bg">
        <div
          class="h-1.5 rounded-full bg-ios-blue"
          :style="{ width: `${progress}%` }"
        />
      </div>
    </div>

    <div class="flex items-center gap-3 border-t border-ios-separator pt-3">
      <button
        v-if="statusType === 'pending'"
        type="button"
        class="btn-primary btn-lg flex-1 !text-lg"
        :data-testid="`kitchen-order-start-${order.id}`"
        @click="handleStartAll"
      >
        <PlayIcon class="h-5 w-5" aria-hidden="true" />
        {{ t("orders.startPreparing") }}
      </button>
      <button
        v-else-if="statusType === 'preparing'"
        type="button"
        class="btn-primary btn-lg flex-1 !text-lg"
        :data-testid="`kitchen-order-ready-${order.id}`"
        @click="handleMarkAllReady"
      >
        <CheckIcon class="h-5 w-5" aria-hidden="true" />
        {{ t("orders.markCompleteBtn") }}
      </button>
      <p
        v-else
        data-status="awaiting-pickup"
        class="flex flex-1 items-center gap-2 text-lg font-semibold text-ios-green"
      >
        <ClockIcon class="h-5 w-5" aria-hidden="true" />
        {{ t("orders.awaitingPickup") }}
      </p>
      <button
        type="button"
        class="btn-ghost btn-icon"
        :title="t('orders.viewDetails')"
        :aria-label="t('orders.viewDetails')"
        @click="emit('view-details', order)"
      >
        <EyeIcon class="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import {
  UserIcon,
  ClockIcon,
  PlayIcon,
  CheckIcon,
  EyeIcon,
  MapPin,
  Phone,
  MessageSquare,
} from "lucide-vue-next";
import { computed } from "vue";
import { useI18n } from "@/i18n";
import { useSettingsStore } from "@/stores/settings";
import type { KitchenOrder, KitchenOrderItem } from "@/types";
import { itemIdsToFinish, itemIdsToStart } from "@/utils/items";
import { tableLabel } from "@/utils/table";
import { storeToRefs } from "pinia";

// Props
interface Props {
  order: KitchenOrder;
  statusType: "pending" | "preparing" | "ready";
}

const props = defineProps<Props>();

const { t, locale } = useI18n();

// Emits
const emit = defineEmits<{
  "start-cooking": [orderId: string | number, itemId: number];
  "mark-ready": [orderId: string | number, itemId: number];
  "view-details": [order: KitchenOrder];
}>();

// Settings
const settingsStore = useSettingsStore();
const { showEstimatedTime, showCustomerNames } = storeToRefs(settingsStore);

// Derived state
const isUrgent = computed(() => props.order.priority === "urgent");
const isCancelled = computed(() => props.order.status === "cancelled");
const table = computed(() => tableLabel(props.order.tableName));
const isDone = (item: KitchenOrderItem) =>
  item.status === "ready" || item.status === "completed";

const orderType = computed(() => props.order.deliveryInfo?.type ?? "dine_in");
const orderTypeLabel = computed(() =>
  t(
    {
      dine_in: "orderType.dineIn",
      takeaway: "orderType.takeaway",
      delivery: "orderType.delivery",
    }[orderType.value],
  ),
);

const PLATFORMS: Record<string, string> = {
  uber_eats: "platform.uberEats",
  foodpanda: "platform.foodpanda",
  grabfood: "platform.grabFood",
  market_checkout: "platform.marketCheckout",
};
const platformLabel = computed(() => {
  const source = props.order.orderSource ?? "direct";
  if (source === "direct") return "";
  return PLATFORMS[source] ? t(PLATFORMS[source]) : source;
});

const deliveryLines = computed(() => {
  const info = props.order.deliveryInfo;
  return [
    [MapPin, info?.address],
    [Phone, info?.phone],
    [MessageSquare, info?.instructions],
  ].filter((line): line is [typeof MapPin, string] => !!line[1]);
});

const progress = computed(() =>
  props.order.estimatedTime
    ? Math.min(
        100,
        Math.round((props.order.elapsedTime / props.order.estimatedTime) * 100),
      )
    : 0,
);

// Methods
const formatElapsedTime = (minutes: number) => {
  if (minutes < 60) {
    return `${minutes}${t("time.minutes")}`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}${t("time.hour")}${remainingMinutes}${t("time.min")}`;
};

const formatOrderTime = (dateString: string) => {
  const date = new Date(dateString);
  return date.toLocaleTimeString(locale.value, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};

const handleStartAll = () => {
  itemIdsToStart(props.order.items).forEach((itemId) => {
    emit("start-cooking", props.order.id, itemId);
  });
};

const handleMarkAllReady = () => {
  itemIdsToFinish(props.order.items).forEach((itemId) => {
    emit("mark-ready", props.order.id, itemId);
  });
};
</script>
