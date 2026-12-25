<template>
  <section class="ui-panel">
    <div class="p-4">
      <h2 class="text-base font-semibold">
        {{ t("forecast.accuracyReport") }}
      </h2>
      <p class="text-xs text-ios-secondary">
        {{ t("forecast.accuracyDescription") }}
      </p>
    </div>
    <div v-if="loading && items.length === 0" class="space-y-3 p-4 pt-0">
      <div v-for="n in 5" :key="n" class="ui-skeleton h-10" />
    </div>
    <div v-else-if="items.length === 0" class="ui-empty-state">
      <p>{{ t("forecast.noAccuracyData") }}</p>
    </div>
    <div v-else class="ui-table-scroll">
      <table class="max-sm:!text-xs max-sm:[&_:is(th,td)]:!px-2">
        <thead>
          <tr>
            <th>{{ t("forecast.menuItem") }}</th>
            <th class="!text-end">{{ t("forecast.predicted") }}</th>
            <th class="!text-end">{{ t("forecast.actual") }}</th>
            <th class="!text-end">{{ t("forecast.deviation") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in items" :key="item.menuItemId">
            <td class="font-medium">{{ item.menuItemName }}</td>
            <td class="!text-end tabular-nums">{{ item.predicted }}</td>
            <td class="!text-end tabular-nums">{{ item.actual }}</td>
            <td
              class="!text-end font-medium tabular-nums"
              :class="deviationColor(item.deviation)"
            >
              {{ item.deviation.toFixed(1) }}%
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";
import type { ForecastAccuracyItem } from "@makanmasak/shared-types";

const { t } = useI18n();

defineProps<{
  items: ForecastAccuracyItem[];
  loading: boolean;
}>();

function deviationColor(deviation: number): string {
  if (deviation <= 10) return "";
  if (deviation <= 25) return "text-ios-orange";
  return "text-ios-red";
}
</script>
