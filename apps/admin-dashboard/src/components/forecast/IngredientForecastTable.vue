<template>
  <section class="ui-panel">
    <ul v-if="isCompact" class="divide-y divide-ios-separator px-4">
      <li v-for="item in items" :key="item.ingredientId" class="py-3 text-sm">
        <div class="flex justify-between gap-3 font-semibold">
          <span>{{ item.ingredientName }}</span>
          <span class="tabular-nums">
            {{ item.predictedQuantity }} {{ item.unit }}
          </span>
        </div>
        <dl class="mt-1 flex flex-wrap gap-x-4 text-xs text-ios-secondary">
          <div class="flex gap-1">
            <dt>{{ t("ingredients.currentStock") }}</dt>
            <dd>{{ item.currentStock ?? "-" }}</dd>
          </div>
          <div class="flex gap-1">
            <dt>{{ t("forecast.gap") }}</dt>
            <dd :class="gapColor(item)">{{ gapText(item) }}</dd>
          </div>
          <div class="flex gap-1">
            <dt>{{ t("forecast.confidence") }}</dt>
            <dd :class="confidenceColor(item.confidence)">
              {{ Math.round(item.confidence * 100) }}%
            </dd>
          </div>
        </dl>
        <button
          type="button"
          class="ui-link"
          :aria-expanded="expandedIds.has(item.ingredientId)"
          @click="toggleExpand(item.ingredientId)"
        >
          {{
            expandedIds.has(item.ingredientId)
              ? t("common.hideDetails")
              : t("common.showDetails")
          }}
        </button>
        <div
          v-if="expandedIds.has(item.ingredientId)"
          class="text-xs text-ios-secondary"
        >
          <p class="font-medium">{{ t("forecast.contributingItems") }}:</p>
          <ul class="grid gap-x-4 sm:grid-cols-2">
            <li
              v-for="contrib in item.contributingItems"
              :key="contrib.menuItemId"
            >
              {{ contrib.menuItemName }}: {{ contrib.quantity }}
              {{ item.unit }}
            </li>
          </ul>
        </div>
      </li>
    </ul>
    <div v-else class="ui-table-scroll">
      <table>
        <thead>
          <tr>
            <th>{{ t("ingredients.name") }}</th>
            <th>{{ t("ingredients.unit") }}</th>
            <th class="!text-end">{{ t("forecast.predictedQuantity") }}</th>
            <th class="!text-end">{{ t("ingredients.currentStock") }}</th>
            <th class="!text-end">{{ t("forecast.gap") }}</th>
            <th class="!text-end">{{ t("forecast.confidence") }}</th>
            <th class="!text-end">{{ t("forecast.details") }}</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="item in items" :key="item.ingredientId">
            <tr>
              <td class="font-medium">{{ item.ingredientName }}</td>
              <td class="text-ios-secondary">{{ item.unit }}</td>
              <td class="!text-end font-semibold tabular-nums">
                {{ item.predictedQuantity }}
              </td>
              <td class="!text-end tabular-nums">
                {{ item.currentStock ?? "-" }}
              </td>
              <td class="!text-end tabular-nums" :class="gapColor(item)">
                {{ gapText(item) }}
              </td>
              <td
                class="!text-end tabular-nums"
                :class="confidenceColor(item.confidence)"
              >
                {{ Math.round(item.confidence * 100) }}%
              </td>
              <td class="!text-end">
                <button
                  type="button"
                  class="ui-link"
                  :aria-expanded="expandedIds.has(item.ingredientId)"
                  @click="toggleExpand(item.ingredientId)"
                >
                  {{
                    expandedIds.has(item.ingredientId)
                      ? t("common.hideDetails")
                      : t("common.showDetails")
                  }}
                </button>
              </td>
            </tr>
            <tr v-if="expandedIds.has(item.ingredientId)">
              <td colspan="7" class="text-xs text-ios-secondary">
                <p class="font-medium">
                  {{ t("forecast.contributingItems") }}:
                </p>
                <ul class="grid gap-x-4 sm:grid-cols-2">
                  <li
                    v-for="contrib in item.contributingItems"
                    :key="contrib.menuItemId"
                  >
                    {{ contrib.menuItemName }}: {{ contrib.quantity }}
                    {{ item.unit }}
                  </li>
                </ul>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "@/i18n";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { confidenceColor } from "./confidenceColor";
import type { IngredientForecastItem } from "@makanmasak/shared-types";

const { t } = useI18n();
const isCompact = useIsCompactViewport();

defineProps<{
  items: IngredientForecastItem[];
}>();

const expandedIds = ref(new Set<number>());

function toggleExpand(id: number) {
  if (expandedIds.value.has(id)) {
    expandedIds.value.delete(id);
  } else {
    expandedIds.value.add(id);
  }
}

const gapColor = (item: IngredientForecastItem) =>
  item.gap != null && item.gap > 0 ? "text-ios-red" : "text-ios-secondary";
const gapText = (item: IngredientForecastItem) =>
  item.gap != null && item.gap > 0 ? `+${item.gap}` : "-";
</script>
