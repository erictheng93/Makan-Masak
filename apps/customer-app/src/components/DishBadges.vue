<template>
  <ul
    v-if="labels.length || item.spiceLevel > 0"
    class="flex flex-wrap gap-1.5"
  >
    <li v-if="item.spiceLevel > 0">
      <span
        class="badge"
        role="img"
        :aria-label="`${t('menu.spiceLevel')} ${item.spiceLevel}`"
      >
        <FireIcon
          v-for="level in item.spiceLevel"
          :key="level"
          class="h-3.5 w-3.5 text-ios-red"
          aria-hidden="true"
        />
      </span>
    </li>
    <li v-for="label in labels" :key="label" class="badge">{{ label }}</li>
  </ul>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { FireIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";
import type { MenuItem } from "@makanmasak/shared-types";

/** How hot a dish is and who can eat it, on the card and in its sheet. */
const props = defineProps<{ item: MenuItem }>();
const { t } = useI18n();

const labels = computed(() => {
  const { vegetarian, vegan, halal, glutenFree } = props.item.dietaryInfo ?? {};
  return [
    vegetarian && t("menu.vegetarian"),
    vegan && t("menu.vegan"),
    halal && t("menu.halal"),
    glutenFree && t("menu.glutenFree"),
  ].filter((label): label is string => Boolean(label));
});
</script>
