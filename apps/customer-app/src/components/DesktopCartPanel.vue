<template>
  <!--
    self-stretch: the menu row is items-start, which would size this aside to
    the panel itself and leave the sticky child no room to stick. --app-bar is
    the height of the bar on top, where a page has more in it than usual.
  -->
  <aside class="w-[300px] shrink-0 self-stretch">
    <div
      class="ui-panel sticky top-[var(--app-bar,8rem)] flex max-h-[calc(100vh-var(--app-bar,8rem)-1.5rem)] flex-col p-5"
    >
      <h2 class="flex items-center justify-between text-base font-semibold">
        {{ t("shopCart.title") }}
        <span v-if="itemCount > 0" class="badge tabular-nums">
          {{ itemCount }}
        </span>
      </h2>

      <div v-if="items.length === 0" class="ui-empty-state">
        <ShoppingBagIcon aria-hidden="true" />
        <h3>{{ t("shopCart.empty") }}</h3>
        <p>{{ t("shopCart.emptyHint") }}</p>
      </div>
      <template v-else>
        <ul
          class="-mx-5 mt-2 min-h-0 divide-y divide-ios-separator overflow-y-auto px-5"
        >
          <CartItemCard
            v-for="item in items"
            :key="item.id"
            :item="item"
            @update-quantity="(id, qty) => $emit('update-quantity', id, qty)"
            @update-notes="(id, notes) => $emit('update-notes', id, notes)"
            @remove="$emit('remove-item', $event)"
          />
        </ul>

        <div
          class="flex items-baseline justify-between border-t border-ios-separator pt-4"
        >
          <span class="text-sm text-ios-secondary">
            {{ t("shopCart.subtotal") }}
          </span>
          <span class="text-lg font-semibold tabular-nums">
            {{ formatPrice(subtotal) }}
          </span>
        </div>
        <button
          type="button"
          class="btn-primary btn-lg mt-4 w-full shrink-0"
          @click="$emit('checkout')"
        >
          {{ t("shopCart.confirmOrder") }}
        </button>
      </template>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { ShoppingBagIcon } from "@heroicons/vue/24/outline";
import CartItemCard from "@/components/CartItemCard.vue";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import type { CartItem } from "@makanmasak/shared-types";

defineProps<{
  items: CartItem[];
  itemCount: number;
  subtotal: number;
}>();
defineEmits<{
  checkout: [];
  "remove-item": [id: string];
  "update-quantity": [id: string, quantity: number];
  "update-notes": [id: string, notes: string];
}>();

const { t } = useI18n();
const { formatPrice } = useCurrency();
</script>
