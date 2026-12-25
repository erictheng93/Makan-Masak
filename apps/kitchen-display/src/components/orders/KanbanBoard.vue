<script setup lang="ts">
import type { KitchenOrder } from "@/types";
import DragDropOrderBoard from "./DragDropOrderBoard.vue";

// Accept same props as DragDropOrderBoard and pass through
// This is the named component from the spec (Section 12 Core Components)
interface Props {
  pendingOrders: KitchenOrder[];
  preparingOrders: KitchenOrder[];
  readyOrders: KitchenOrder[];
  startOrder: (orderId: string | number) => Promise<void>;
  completeOrder: (orderId: string | number) => Promise<void>;
}

defineProps<Props>();

const emit = defineEmits<{
  "start-cooking": [orderId: string | number, itemId: number];
  "mark-ready": [orderId: string | number, itemId: number];
  "view-details": [order: KitchenOrder];
  "toggle-selection": [orderId: string | number];
}>();
</script>

<template>
  <div class="kanban-board h-full">
    <DragDropOrderBoard
      v-bind="$attrs"
      :pending-orders="pendingOrders"
      :preparing-orders="preparingOrders"
      :ready-orders="readyOrders"
      :start-order="startOrder"
      :complete-order="completeOrder"
      @start-cooking="
        (orderId, itemId) => emit('start-cooking', orderId, itemId)
      "
      @mark-ready="(orderId, itemId) => emit('mark-ready', orderId, itemId)"
      @view-details="(order) => emit('view-details', order)"
      @toggle-selection="(orderId) => emit('toggle-selection', orderId)"
    />
  </div>
</template>
