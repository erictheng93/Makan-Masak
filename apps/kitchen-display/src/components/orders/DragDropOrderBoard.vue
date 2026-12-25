<template>
  <div class="drag-drop-board grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-0">
    <div class="ui-tabs !w-full md:hidden" role="group">
      <button
        v-for="column in columns"
        :key="column.status"
        type="button"
        class="flex-1"
        :aria-pressed="selectedStatus === column.status"
        @click="selectedStatus = column.status"
      >
        {{ t(column.title) }}
        <span class="tabular-nums">{{ column.orders.length }}</span>
      </button>
    </div>

    <section
      v-for="column in columns"
      :key="column.status"
      :class="selectedStatus !== column.status && 'hidden md:flex'"
      class="flex min-w-0 flex-col md:border-ios-separator md:px-3 md:first-of-type:pl-0 md:last-of-type:pr-0 md:[&:not(:first-of-type)]:border-l"
    >
      <h2
        class="hidden items-baseline gap-2 border-b border-ios-separator pb-2 text-xl font-bold md:flex"
      >
        {{ t(column.title) }}
        <span class="ml-auto text-2xl tabular-nums">
          {{ column.orders.length }}
        </span>
      </h2>

      <div
        :ref="(el) => (columnElements[column.status] = el as HTMLElement)"
        :class="[
          'order-list min-h-24 flex-1 space-y-3 overflow-y-auto rounded-2xl py-3',
          {
            'ring-2 ring-inset ring-primary-600':
              dragOverColumn === column.status,
          },
        ]"
        :data-status="column.status"
      >
        <DraggableOrderCard
          v-for="order in column.orders"
          :key="`${column.status}-${order.id}`"
          :order="order"
          :status-type="column.status"
          :is-dragging="sameOrderId(draggedOrderId, order.id)"
          :is-drag-over="dragOverColumn === column.status"
          @start-cooking="handleStartCooking"
          @mark-ready="handleMarkReady"
          @view-details="handleViewDetails"
        />

        <div v-if="column.orders.length === 0" class="ui-empty-state">
          <component :is="column.icon" aria-hidden="true" />
          <p>{{ t(column.empty) }}</p>
          <p>{{ t(column.hint) }}</p>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, nextTick } from "vue";
import { useSortable } from "@vueuse/integrations/useSortable";
import type { MoveEvent, SortableEvent } from "sortablejs";
import { useToast } from "vue-toastification";
import { Clock, Flame, CheckCircle } from "lucide-vue-next";
import { useI18n } from "@/i18n";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const { t } = useI18n();
import type { KitchenOrder } from "@/types";
import { sameOrderId } from "@/utils/orderId";
import DraggableOrderCard from "./DraggableOrderCard.vue";

type BoardOrderStatus = "pending" | "preparing" | "ready";

// Props
interface Props {
  pendingOrders: KitchenOrder[];
  preparingOrders: KitchenOrder[];
  readyOrders: KitchenOrder[];
  // Resolve only once the move happened, or with true when it is only queued.
  startOrder: (orderId: string | number) => Promise<boolean | void>;
  completeOrder: (orderId: string | number) => Promise<boolean | void>;
}

const props = defineProps<Props>();

// The DOM dataset only holds strings; map it back to the order's own id so
// emitted ids keep their type (text UUIDs in production, integers in legacy).
const resolveDraggedOrderId = (raw: string | undefined) => {
  if (!raw) return null;
  const order = [
    ...props.pendingOrders,
    ...props.preparingOrders,
    ...props.readyOrders,
  ].find((candidate) => sameOrderId(candidate.id, raw));
  return order ? order.id : raw;
};

// Emits
const emit = defineEmits<{
  "start-cooking": [orderId: string | number, itemId: number];
  "mark-ready": [orderId: string | number, itemId: number];
  "view-details": [order: KitchenOrder];
}>();

const toast = useToast();
const selectedStatus = ref<BoardOrderStatus>("pending");

const columns = computed(() => [
  {
    status: "pending" as const,
    title: "kanban.pendingColumn",
    empty: "kanban.pendingEmpty",
    hint: "kanban.pendingEmptyHint",
    icon: Clock,
    orders: props.pendingOrders,
  },
  {
    status: "preparing" as const,
    title: "kanban.preparingColumn",
    empty: "kanban.preparingEmpty",
    hint: "kanban.preparingEmptyHint",
    icon: Flame,
    orders: props.preparingOrders,
  },
  {
    status: "ready" as const,
    title: "kanban.readyColumn",
    empty: "kanban.readyEmpty",
    hint: "kanban.readyEmptyHint",
    icon: CheckCircle,
    orders: props.readyOrders,
  },
]);

// State
const columnElements: Partial<Record<BoardOrderStatus, HTMLElement>> = {};
const draggedOrderId = ref<string | number | null>(null);
const dragOverColumn = ref<string | null>(null);
let nextSiblingBeforeDrag: SortableEvent["item"]["nextSibling"] = null;
const NEXT_STATUS: Partial<Record<BoardOrderStatus, BoardOrderStatus>> = {
  pending: "preparing",
  preparing: "ready",
};

// Drag and Drop Setup
const setupSortable = () => {
  Object.values(columnElements).forEach((element) => {
    useSortable(element, [], {
      group: "kitchen-orders",
      animation: 200,
      ghostClass: "sortable-ghost",
      dragClass: "sortable-drag",
      chosenClass: "sortable-chosen",
      // A short press before a touch drag, so swiping still scrolls.
      delay: 200,
      delayOnTouchOnly: true,
      touchStartThreshold: 5,
      forceFallback: true,
      fallbackClass: "sortable-fallback",

      // Fires before Sortable touches the DOM, so a rejected move can go back.
      onChoose: (evt: SortableEvent) => {
        nextSiblingBeforeDrag = evt.item.nextSibling;
      },

      onStart: (evt: SortableEvent) => {
        const orderId = resolveDraggedOrderId(evt.item.dataset.orderId);
        draggedOrderId.value = orderId;
        document.body.classList.add("dragging-order");
      },

      onEnd: (evt: SortableEvent) => {
        draggedOrderId.value = null;
        dragOverColumn.value = null;
        document.body.classList.remove("dragging-order");

        const orderId = resolveDraggedOrderId(evt.item.dataset.orderId);
        const newStatus = evt.to.dataset.status as
          | "pending"
          | "preparing"
          | "ready";
        const oldStatus = evt.from.dataset.status as
          | "pending"
          | "preparing"
          | "ready";

        if (newStatus !== oldStatus && orderId) {
          const sibling = nextSiblingBeforeDrag;
          const putBack = () => {
            evt.from.insertBefore(
              evt.item,
              sibling?.parentNode === evt.from ? sibling : null,
            );
          };
          if (NEXT_STATUS[oldStatus] === newStatus) {
            void handleStatusChange(orderId, newStatus).then(async () => {
              // Still where it was dropped means the order did not move.
              await nextTick();
              if (evt.item.parentNode === evt.to) putBack();
            });
          } else {
            // Items never move backwards or skip a step, so put the card back.
            putBack();
            toast.warning(t("kanban.moveNotAllowed"));
          }
        }
      },

      onMove: (evt: MoveEvent) => {
        const targetStatus = evt.to.dataset.status;
        dragOverColumn.value = targetStatus || null;
        return true;
      },
    });
  });
};

// Methods
const handleStatusChange = async (
  orderId: string | number,
  newStatus: BoardOrderStatus,
) => {
  const starting = newStatus === "preparing";
  try {
    if (await (starting ? props.startOrder : props.completeOrder)(orderId)) {
      toast.info(t("kitchen.queuedOffline"));
      return;
    }
    toast.success(
      t(starting ? "kanban.orderStarted" : "kanban.orderCompleted"),
    );
  } catch (error: unknown) {
    console.error("Status change failed:", error);
    toast.error(
      `${t(starting ? "kitchen.batchStartFailed" : "kitchen.batchCompleteFailed")}：${resolveUserFacingError(error, t).message}`,
    );
  }
};

const handleStartCooking = (orderId: string | number, itemId: number) => {
  emit("start-cooking", orderId, itemId);
};

const handleMarkReady = (orderId: string | number, itemId: number) => {
  emit("mark-ready", orderId, itemId);
};

const handleViewDetails = (order: KitchenOrder) => {
  emit("view-details", order);
};

// Lifecycle
onMounted(async () => {
  await nextTick();
  setupSortable();
});
</script>

<style scoped>
@media (min-width: 768px) {
  /* Each column scrolls by itself, so its heading and count stay put. */
  .order-list {
    max-height: calc(100dvh - 9rem);
  }
}

:global(body.dragging-order),
:global(body.dragging-order *) {
  cursor: grabbing !important;
}

:global(.sortable-ghost) {
  opacity: 0.4;
}

:global(.sortable-drag) {
  box-shadow: var(--shadow-float);
}

:global(.sortable-fallback) {
  opacity: 0.85;
}
</style>
