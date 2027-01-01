<template>
  <!-- Phones and tablets: one block per ingredient. -->
  <ul
    v-if="isCompact"
    class="divide-y divide-ios-separator border-t border-ios-separator"
  >
    <li v-for="item in items" :key="item.id" class="p-4">
      <div class="flex items-baseline justify-between gap-3">
        <span class="min-w-0 break-words text-sm font-semibold">{{
          item.name
        }}</span>
        <span
          class="whitespace-nowrap text-sm font-semibold tabular-nums"
          :class="isLowStock(item) && 'text-ios-orange'"
          :data-stock-state="stockState(item)"
        >
          {{ item.currentStock ?? "-" }} {{ item.unit }}
          <span v-if="isLowStock(item)" class="badge badge-warning ms-1">
            {{ t("ingredients.lowStock") }}
          </span>
        </span>
      </div>
      <p class="mt-1 text-xs text-ios-secondary">
        {{ details(item) }}
      </p>
      <div class="mt-3 flex gap-2">
        <button
          type="button"
          class="btn-secondary flex-1"
          :data-testid="`adjust-stock-${item.id}`"
          @click="$emit('adjust', item)"
        >
          {{ t("ingredients.adjustStock") }}
        </button>
        <button
          type="button"
          class="btn-secondary btn-icon"
          :aria-label="`${t('common.edit')} ${item.name}`"
          @click="$emit('edit', item)"
        >
          <PencilIcon class="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="btn-secondary btn-icon text-ios-red"
          :aria-label="`${t('common.delete')} ${item.name}`"
          @click="$emit('delete', item)"
        >
          <TrashIcon class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  </ul>

  <div v-else class="ui-table-scroll">
    <table>
      <thead>
        <tr>
          <th>{{ t("ingredients.name") }}</th>
          <th>{{ t("ingredients.category") }}</th>
          <th>{{ t("ingredients.supplier") }}</th>
          <th class="!text-end">{{ t("ingredients.costPerUnit") }}</th>
          <th class="!text-end">{{ t("ingredients.currentStock") }}</th>
          <th class="!text-end">{{ t("ingredients.minStock") }}</th>
          <th>
            <span class="sr-only">{{ t("common.actions") }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="item in items" :key="item.id">
          <td class="font-medium">{{ item.name }}</td>
          <td class="text-ios-secondary">{{ item.category || "-" }}</td>
          <td class="text-ios-secondary">{{ item.supplier || "-" }}</td>
          <td class="whitespace-nowrap !text-end">
            {{
              item.costPerUnit != null ? formatUnitCost(item.costPerUnit) : "-"
            }}
          </td>
          <td
            class="whitespace-nowrap !text-end font-medium"
            :class="isLowStock(item) && 'text-ios-orange'"
            :data-stock-state="stockState(item)"
          >
            <!-- Colour alone would say nothing to a colour-blind owner. -->
            <span v-if="isLowStock(item)" class="badge badge-warning me-2">
              {{ t("ingredients.lowStock") }}
            </span>
            {{ item.currentStock ?? "-" }} {{ item.unit }}
          </td>
          <td class="whitespace-nowrap !text-end text-ios-secondary">
            {{ item.minStockLevel ?? "-" }}
          </td>
          <td>
            <div class="flex items-center justify-end gap-1">
              <button
                type="button"
                class="btn-secondary btn-sm"
                :data-testid="`adjust-stock-${item.id}`"
                @click="$emit('adjust', item)"
              >
                {{ t("ingredients.adjustStock") }}
              </button>
              <button
                type="button"
                class="btn-ghost btn-icon"
                :title="t('common.edit')"
                :aria-label="`${t('common.edit')} ${item.name}`"
                @click="$emit('edit', item)"
              >
                <PencilIcon class="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="btn-ghost btn-icon"
                :title="t('common.delete')"
                :aria-label="`${t('common.delete')} ${item.name}`"
                @click="$emit('delete', item)"
              >
                <TrashIcon class="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup lang="ts">
import { PencilIcon, TrashIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useCurrency } from "@/composables/useCurrency";
import { getCurrencyConfig } from "@makanmasak/utils/currency";
import type { IngredientDefinitionResponse } from "@makanmasak/shared-types";

const { t } = useI18n();

defineProps<{
  items: IngredientDefinitionResponse[];
}>();

const { currencyCode } = useCurrency();
const isCompact = useIsCompactViewport();

defineEmits<{
  edit: [item: IngredientDefinitionResponse];
  delete: [item: IngredientDefinitionResponse];
  adjust: [item: IngredientDefinitionResponse];
}>();

/**
 * A unit cost is a rate, not a payable amount: NT$12.5 a kg must not read as
 * NT$13. Stored as cents, so two decimals is all it can hold.
 */
function formatUnitCost(amount: number): string {
  const config = getCurrencyConfig(currencyCode.value)!;
  const figure = new Intl.NumberFormat(config.locale, {
    minimumFractionDigits: config.decimals,
    maximumFractionDigits: 2,
  }).format(amount);
  const space = config.space ? " " : "";
  return config.position === "before"
    ? `${config.symbol}${space}${figure}`
    : `${figure}${space}${config.symbol}`;
}

/**
 * At or below the threshold counts as low. The old strict `<` rendered an
 * ingredient sitting exactly on its minimum in green, which reads as healthy
 * at the moment it stops being so.
 */
function isLowStock(item: IngredientDefinitionResponse): boolean {
  return (
    item.currentStock != null &&
    item.minStockLevel != null &&
    item.currentStock <= item.minStockLevel
  );
}

function stockState(item: IngredientDefinitionResponse) {
  if (item.currentStock == null) return "unknown";
  return isLowStock(item) ? "low" : "ok";
}

/** The cost, minimum, category and supplier that exist, on one line. */
function details(item: IngredientDefinitionResponse): string {
  return [
    item.category,
    item.supplier,
    item.costPerUnit != null
      ? `${t("ingredients.costPerUnit")} ${formatUnitCost(item.costPerUnit)}`
      : null,
    item.minStockLevel != null
      ? `${t("ingredients.minStock")} ${item.minStockLevel}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
</script>
