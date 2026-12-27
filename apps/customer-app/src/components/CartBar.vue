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
        <!-- A new number is a new element, so its animation plays again. -->
        <span
          :key="count"
          class="count min-w-7 rounded-full bg-white/20 px-2 text-sm leading-7 tabular-nums"
        >
          {{ count }}
        </span>
      </span>
      <span v-if="amount" class="tabular-nums">{{ amount }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
/** The way to the cart, always under the thumb. Computers show the cart itself. */
defineProps<{ label: string; count: number; amount?: string }>();
defineEmits<{ open: [] }>();
</script>

<style scoped>
.customer-floating-cart {
  animation: rise 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.count {
  animation: bump 0.35s ease-out;
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(100%);
  }
}

@keyframes bump {
  40% {
    transform: scale(1.35);
  }
}
</style>
