<template>
  <div class="flex items-center justify-between gap-4">
    <span>{{ message }}</span>
    <button
      type="button"
      class="btn-secondary btn-sm shrink-0"
      data-testid="undo-toast-action"
      @click="$emit('undo')"
    >
      {{ label }}
    </button>
  </div>
</template>

<script setup lang="ts">
defineProps<{ message: string; label: string }>();
defineEmits<{ undo: [] }>();
</script>
