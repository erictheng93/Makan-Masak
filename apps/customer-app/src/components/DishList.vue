<template>
  <!--
    Dishes: one panel with a row per dish on a phone, separate cards in two
    columns from 768px. Featured: a row to swipe, a grid where a mouse is used.
  -->
  <div
    :class="
      featured
        ? 'scrollbar-hide -mx-4 -mb-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-4 md:-mx-6 md:scroll-px-6 md:px-6 lg:mx-0 lg:mb-0 lg:grid lg:grid-cols-4 lg:gap-4 lg:overflow-visible lg:p-0'
        : 'divide-y divide-ios-separator rounded-2xl bg-white shadow-card md:grid md:grid-cols-2 md:gap-4 md:divide-y-0 md:rounded-none md:bg-transparent md:shadow-none'
    "
  >
    <!-- Links lead to the dish in its category, not to its copy up here. -->
    <MenuItemCard
      v-for="(item, index) in items"
      :id="featured ? undefined : menuItemElementId(item.id)"
      :key="item.id"
      :item="item"
      :is-featured="featured"
      :screen-position="
        firstPosition === undefined ? undefined : firstPosition + index
      "
      :ordering-disabled="orderingDisabled"
      :class="
        featured
          ? 'w-[168px] shrink-0 snap-start rounded-2xl bg-white shadow-card lg:w-auto'
          : 'md:rounded-2xl md:bg-white md:shadow-card'
      "
      @add-to-cart="$emit('add-to-cart', $event)"
      @view-details="$emit('view-details', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import MenuItemCard from "@/components/MenuItemCard.vue";
import { menuItemElementId } from "@/utils/shopMenuDeepLink";
import type { MenuItem } from "@makanmasak/shared-types";

defineProps<{
  items: MenuItem[];
  featured?: boolean;
  /** Place of the first dish on the first screen; omit further down. */
  firstPosition?: number;
  orderingDisabled?: boolean;
}>();
defineEmits<{
  "add-to-cart": [data: { item: MenuItem; quantity: number }];
  "view-details": [item: MenuItem];
}>();
</script>
