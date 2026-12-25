<template>
  <button
    type="button"
    data-testid="cart-btn"
    class="btn-ghost btn-icon relative"
    :aria-label="`${t('cart.title')} (${count})`"
  >
    <ShoppingBagIcon aria-hidden="true" />
    <span
      v-if="count > 0"
      data-testid="cart-count"
      class="absolute right-0 top-0 min-w-5 rounded-full bg-primary-600 px-1 text-xs font-semibold leading-5 tabular-nums text-white"
    >
      {{ count }}
    </span>
  </button>
</template>

<script setup lang="ts">
import { ShoppingBagIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";

/** The cart in the app bar, with how much is in it. */
defineProps<{ count: number }>();

const { t } = useI18n();
</script>
