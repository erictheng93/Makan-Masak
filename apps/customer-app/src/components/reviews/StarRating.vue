<template>
  <span
    class="inline-flex items-center gap-0.5"
    role="img"
    :aria-label="tWithParams('review.starLabel', { count: rounded })"
  >
    <StarIcon
      v-for="star in STAR_VALUES"
      :key="star"
      :class="[
        sizeClass,
        star <= rounded ? 'fill-current text-ios-orange' : 'text-ios-secondary',
      ]"
      aria-hidden="true"
    />
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { StarIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";

/**
 * Read-only star readout. Filled count is rounded rather than truncated so a
 * 4.6 average does not display as four stars alongside the number "4.6".
 */
const props = withDefaults(
  defineProps<{
    rating: number;
    sizeClass?: string;
  }>(),
  { sizeClass: "w-4 h-4" },
);

const { tWithParams } = useI18n();

const STAR_VALUES = [1, 2, 3, 4, 5] as const;

const rounded = computed(() =>
  Math.min(5, Math.max(0, Math.round(props.rating))),
);
</script>
