<template>
  <li class="flex items-start gap-3 py-3 text-sm">
    <img
      v-if="item.menuItem?.imageUrl"
      v-bind="thumb"
      :alt="getLocalizedMenuName(item.menuItem, currentLanguage)"
      class="h-12 w-12 shrink-0 rounded-xl object-cover"
      loading="lazy"
      decoding="async"
      @error="handleImageError"
    />
    <div class="min-w-0 flex-1">
      <p class="font-medium">
        {{
          item.menuItem
            ? getLocalizedMenuName(item.menuItem, currentLanguage)
            : t("orderItem.unknownItem")
        }}
        <span class="whitespace-nowrap text-ios-secondary"
          >× {{ item.quantity }}</span
        >
      </p>
      <p v-if="customizationText" class="text-xs text-ios-secondary">
        {{ customizationText }}
      </p>
      <p v-if="item.notes" class="text-xs text-ios-secondary">
        {{ t("orderItem.notes") }}{{ item.notes }}
      </p>
    </div>
    <span class="shrink-0 tabular-nums">{{
      formatPrice(item.totalPrice)
    }}</span>
  </li>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useCurrency } from "@/composables/useCurrency";
import { type OrderItem } from "@makanmasak/shared-types";
import { useI18n } from "@/composables/useI18n";
import { choicesText } from "@/utils/cart-line";
import { menuImageAttrs } from "@/utils/menu-image";
import { getLocalizedMenuName } from "@/utils/localized-menu-content";

const props = defineProps<{
  item: OrderItem;
  /** The order's currency; an order may belong to another shop. */
  currency?: string;
}>();

const { t, currentLanguage } = useI18n();
const { formatPrice } = useCurrency(
  props.currency ? () => props.currency : undefined,
);

const customizationText = computed(() =>
  choicesText(props.item.customizations),
);

// w-12 is 42px under the 14px mobile root, 48px above 768px. Order payloads
// carry no imageVariants yet, so this resolves to the plain imageUrl.
const thumb = computed(() =>
  menuImageAttrs(
    props.item.menuItem?.imageUrl,
    (props.item.menuItem as { imageVariants?: unknown } | undefined)
      ?.imageVariants,
    "(min-width: 769px) 48px, 42px",
    "thumbnail",
  ),
);

const handleImageError = (event: Event) => {
  const img = event.target as HTMLImageElement;
  img.style.display = "none";
};
</script>
