<template>
  <div
    class="customer-floating-cart fixed inset-x-4 z-40 mx-auto max-w-lg lg:hidden"
  >
    <button
      type="button"
      class="btn-primary btn-lg w-full justify-between shadow-card-lg"
      @click="$emit('open')"
    >
      <span class="flex items-center gap-3">
        {{ label }}
        <span
          class="min-w-7 rounded-full bg-white/20 px-2 text-sm leading-7 tabular-nums"
        >
          {{ count }}
        </span>
      </span>
      <span class="tabular-nums">{{ amount }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
/** The way to the cart, always under the thumb. Computers show the cart itself. */
defineProps<{ label: string; count: number; amount: string }>();
defineEmits<{ open: [] }>();
</script>
