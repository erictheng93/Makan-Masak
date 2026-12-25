<template>
  <section class="ui-panel">
    <div class="ui-toolbar justify-between p-4">
      <h2 class="text-base font-semibold">
        {{ t("forecast.procurementList") }}
      </h2>
      <button type="button" class="btn-secondary" @click="exportCSV">
        {{ t("forecast.exportCSV") }}
      </button>
    </div>

    <p
      v-if="groupedItems.length === 0"
      class="p-4 pt-0 text-sm text-ios-secondary"
    >
      {{ t("forecast.noProcurementData") }}
    </p>

    <div v-else class="space-y-4 p-4 pt-0 text-sm">
      <div v-for="group in groupedItems" :key="group.supplier">
        <h3 class="font-semibold">
          {{ group.supplier || t("forecast.noSupplier") }}
        </h3>
        <ul class="divide-y divide-ios-separator">
          <li
            v-for="item in group.items"
            :key="item.ingredientId"
            class="flex justify-between gap-3 py-2"
          >
            <span class="min-w-0 flex-1">{{ item.ingredientName }}</span>
            <span class="tabular-nums text-ios-red">
              {{ item.gap }} {{ item.unit }}
            </span>
            <span class="w-24 text-end tabular-nums text-ios-secondary">
              {{
                item.estimatedCost != null
                  ? formatPrice(item.estimatedCost)
                  : "-"
              }}
            </span>
          </li>
        </ul>
        <p class="border-t border-ios-separator pt-2 text-end">
          {{ t("forecast.subtotal") }}: {{ formatPrice(group.totalCost) }}
        </p>
      </div>
      <p
        class="border-t-2 border-ios-separator pt-3 text-end text-base font-semibold"
      >
        {{ t("forecast.totalEstimatedCost") }}: {{ formatPrice(totalCost) }}
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { computed } from "vue";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { toCsv } from "@/utils/csv";
import type { IngredientForecastItem } from "@makanmasak/shared-types";

const { t } = useI18n();
const { formatPrice } = useCurrency();

const props = defineProps<{
  items: IngredientForecastItem[];
  ingredientDetails: Map<
    number,
    { supplier: string | null; costPerUnit: number | null }
  >;
}>();

interface ProcurementItem {
  ingredientId: number;
  ingredientName: string;
  unit: string;
  gap: number;
  estimatedCost: number | null;
}

interface ProcurementGroup {
  supplier: string;
  items: ProcurementItem[];
  totalCost: number;
}

const procurementItems = computed<ProcurementItem[]>(() =>
  props.items
    .filter((item) => item.gap != null && item.gap > 0)
    .map((item) => {
      const details = props.ingredientDetails.get(item.ingredientId);
      const costPerUnit = details?.costPerUnit;
      return {
        ingredientId: item.ingredientId,
        ingredientName: item.ingredientName,
        unit: item.unit,
        gap: item.gap!,
        estimatedCost: costPerUnit != null ? costPerUnit * item.gap! : null,
      };
    }),
);

const groupedItems = computed<ProcurementGroup[]>(() => {
  const groups = new Map<string, ProcurementItem[]>();
  for (const item of procurementItems.value) {
    const details = props.ingredientDetails.get(item.ingredientId);
    const supplier = details?.supplier || "";
    if (!groups.has(supplier)) groups.set(supplier, []);
    groups.get(supplier)!.push(item);
  }
  return Array.from(groups.entries()).map(([supplier, items]) => ({
    supplier,
    items,
    totalCost: items.reduce((sum, i) => sum + (i.estimatedCost || 0), 0),
  }));
});

const totalCost = computed(() =>
  groupedItems.value.reduce((sum, g) => sum + g.totalCost, 0),
);

function exportCSV() {
  // 供應商與食材名稱是使用者自填的自由文字，手寫引號會被值裡的 " 逃逸掉，
  // 而 = + - @ 開頭的值在 Excel 會被當公式執行 —— 一律交給 toCsv 處理。
  const headers = [
    "Supplier",
    "Ingredient",
    "Quantity",
    "Unit",
    "Estimated Cost",
  ];
  const rows = procurementItems.value.map((item) => {
    const details = props.ingredientDetails.get(item.ingredientId);
    return [
      details?.supplier || "",
      item.ingredientName,
      item.gap,
      item.unit,
      item.estimatedCost?.toFixed(2) || "",
    ];
  });

  const csvContent = toCsv([headers, ...rows]);

  const blob = new Blob(["\uFEFF" + csvContent], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `procurement-${toLocalDateStr(new Date())}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
</script>
