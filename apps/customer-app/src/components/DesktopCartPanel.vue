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
          <li v-for="item in items" :key="item.id" class="py-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0 flex-1">
                <!-- line-clamp rather than truncate: see CartItemCard, the
                     bilingual form must not lose its Chinese half. -->
                <p class="line-clamp-2 text-sm font-medium">
                  {{ nameOf(item) }}
                </p>
                <p
                  v-if="item.customizations"
                  class="mt-0.5 text-xs text-ios-secondary"
                >
                  {{ choicesText(item.customizations) }}
                </p>
              </div>
              <button
                type="button"
                class="btn-ghost btn-icon -mr-3 -mt-2.5"
                :aria-label="`${t('cart.remove')} ${nameOf(item)}`"
                @click="$emit('remove-item', item.id)"
              >
                <XMarkIcon aria-hidden="true" />
              </button>
            </div>
            <div class="mt-2 flex items-center justify-between">
              <div class="ui-stepper" role="group" :aria-label="nameOf(item)">
                <button
                  type="button"
                  :aria-label="t('customizationLimits.decrease')"
                  @click="$emit('update-quantity', item.id, item.quantity - 1)"
                >
                  <MinusIcon aria-hidden="true" />
                </button>
                <output>{{ item.quantity }}</output>
                <button
                  type="button"
                  :aria-label="t('customizationLimits.increase')"
                  @click="$emit('update-quantity', item.id, item.quantity + 1)"
                >
                  <PlusIcon aria-hidden="true" />
                </button>
              </div>
              <span class="text-sm font-semibold tabular-nums">
                {{ formatPrice(item.totalPrice) }}
              </span>
            </div>
          </li>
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
import {
  MinusIcon,
  PlusIcon,
  ShoppingBagIcon,
  XMarkIcon,
} from "@heroicons/vue/24/outline";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import { choicesText } from "@/utils/cart-line";
import { getLocalizedMenuName } from "@/utils/localized-menu-content";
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
}>();

const { t, currentLanguage } = useI18n();
const { formatPrice } = useCurrency();
const nameOf = (item: CartItem) =>
  getLocalizedMenuName(item.menuItem, currentLanguage?.value);
</script>
