<template>
  <div class="flex-1 space-y-8" role="status">
    <div class="ui-skeleton h-11" />
    <div class="flex gap-3 overflow-hidden">
      <div
        v-for="n in 4"
        :key="n"
        class="ui-skeleton h-56 w-[168px] shrink-0 rounded-2xl"
      />
    </div>
    <div class="grid gap-4 md:grid-cols-2">
      <div v-for="n in 4" :key="n" class="ui-skeleton h-28 rounded-2xl" />
    </div>
    <span class="sr-only">{{ t("shopMenu.loadingMenu") }}</span>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from "@/composables/useI18n";

/** Outline of a menu while it loads: search, recommendations, dishes. */
const { t } = useI18n();
</script>
