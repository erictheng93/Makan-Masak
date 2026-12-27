<template>
  <section class="ui-panel">
    <ul v-if="isCompact" class="divide-y divide-ios-separator px-4">
      <li v-for="item in items" :key="item.menuItemId" class="py-3 text-sm">
        <div class="flex justify-between gap-3 font-semibold">
          <span>{{ item.menuItemName }}</span>
          <span class="tabular-nums">{{ Math.ceil(item.predicted) }}</span>
        </div>
        <dl class="mt-1 flex flex-wrap gap-x-4 text-xs text-ios-secondary">
          <div class="flex gap-1">
            <dt>{{ t("forecast.confidence") }}</dt>
            <dd :class="confidenceColor(item.confidence)">
              {{ Math.round(item.confidence * 100) }}%
            </dd>
          </div>
          <div class="flex gap-1">
            <dt>{{ t("forecast.trend") }}</dt>
            <dd class="flex items-center" :class="trendColors[item.trend]">
              <component
                :is="trendIcons[item.trend]"
                class="h-3 w-3"
                aria-hidden="true"
              />
              {{ Math.abs(item.trendPercent).toFixed(1) }}%
            </dd>
          </div>
          <div class="flex gap-1">
            <dt>{{ t("forecast.historicalAvg") }}</dt>
            <dd>{{ item.historicalAvg.toFixed(1) }}</dd>
          </div>
        </dl>
      </li>
    </ul>
    <div v-else class="ui-table-scroll">
      <table>
        <thead>
          <tr>
            <th>{{ t("forecast.menuItem") }}</th>
            <th class="!text-end">{{ t("forecast.predicted") }}</th>
            <th class="!text-end">{{ t("forecast.confidence") }}</th>
            <th class="!text-end">{{ t("forecast.trend") }}</th>
            <th class="!text-end">{{ t("forecast.historicalAvg") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in items" :key="item.menuItemId">
            <td class="font-medium">{{ item.menuItemName }}</td>
            <td class="!text-end font-semibold tabular-nums">
              {{ Math.ceil(item.predicted) }}
            </td>
            <td
              class="!text-end tabular-nums"
              :class="confidenceColor(item.confidence)"
            >
              {{ Math.round(item.confidence * 100) }}%
            </td>
            <td class="!text-end tabular-nums">
              <span
                class="inline-flex items-center gap-1"
                :class="trendColors[item.trend]"
              >
                <component
                  :is="trendIcons[item.trend]"
                  class="h-4 w-4"
                  aria-hidden="true"
                />
                {{ Math.abs(item.trendPercent).toFixed(1) }}%
              </span>
            </td>
            <td class="!text-end tabular-nums text-ios-secondary">
              {{ item.historicalAvg.toFixed(1) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowRight, ArrowUp } from "lucide-vue-next";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { confidenceColor } from "./confidenceColor";
import { useI18n } from "@/i18n";
import type { ForecastItemResult } from "@makanmasak/shared-types";

const { t } = useI18n();
const isCompact = useIsCompactViewport();

defineProps<{
  items: ForecastItemResult[];
}>();

const trendIcons = { up: ArrowUp, down: ArrowDown, stable: ArrowRight };
const trendColors = {
  up: "text-ios-green",
  down: "text-ios-red",
  stable: "text-ios-secondary",
};
</script>
