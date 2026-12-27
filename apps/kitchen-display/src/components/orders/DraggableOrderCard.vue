<template>
  <div
    class="cursor-grab active:cursor-grabbing"
    :class="{ 'opacity-50': isDragging }"
    :data-order-id="order.id"
    :data-status="statusType"
  >
    <OrderCard
      :order="order"
      :status-type="statusType"
      @start-cooking="
        (orderId, itemId) => $emit('start-cooking', orderId, itemId)
      "
      @mark-ready="(orderId, itemId) => $emit('mark-ready', orderId, itemId)"
      @view-details="$emit('view-details', order)"
    />
  </div>
</template>

<script setup lang="ts">
import type { KitchenOrder } from "@/types";
import OrderCard from "./OrderCard.vue";

// Props
interface Props {
  order: KitchenOrder;
  statusType: "pending" | "preparing" | "ready";
  isDragging?: boolean;
  isDragOver?: boolean;
}

withDefaults(defineProps<Props>(), {
  isDragging: false,
  isDragOver: false,
});

// Emits
defineEmits<{
  "start-cooking": [orderId: string | number, itemId: number];
  "mark-ready": [orderId: string | number, itemId: number];
  "view-details": [order: KitchenOrder];
}>();
</script>
