<template>
  <div class="flex items-center justify-between gap-3">
    <span class="min-w-0">{{ message }}</span>
    <button
      type="button"
      class="btn-ghost btn-sm shrink-0"
      data-testid="cart-undo"
      @click="undo"
    >
      {{ undoLabel }}
    </button>
  </div>
</template>

<script setup lang="ts">
defineProps<{ message: string; undoLabel: string }>();
const emit = defineEmits<{ undo: []; "close-toast": [] }>();

// Closing first would unmount this before the second event left it.
function undo() {
  emit("undo");
  emit("close-toast");
}
</script>
