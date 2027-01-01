<template>
  <AppDialog
    open
    :title="t('ingredients.bulkImport')"
    persistent
    @close="close"
  >
    <div class="space-y-3">
      <p id="bulk-help" class="text-sm text-ios-secondary">
        {{ t("ingredients.bulkImportDesc") }} CSV
        {{ t("ingredients.bulkImportFormat") }}: name, unit, category,
        costPerUnit, supplier, minStockLevel, currentStock
      </p>
      <textarea
        v-model="csvContent"
        rows="10"
        class="w-full font-mono"
        autofocus
        :aria-label="t('ingredients.bulkImport')"
        aria-describedby="bulk-help"
        :placeholder="t('ingredients.bulkImportExample')"
      />
      <p v-if="parseError || error" class="text-sm text-ios-red" role="alert">
        {{ parseError || error }}
      </p>
      <p v-if="parsed.length > 0" class="text-sm text-ios-green" role="status">
        {{ t("ingredients.bulkImportParsed", { count: parsed.length }) }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="close">
        {{ t("common.cancel") }}
      </button>
      <button
        type="button"
        class="btn-primary"
        :disabled="importing || parsed.length === 0"
        @click="handleImport"
      >
        {{ importing ? t("common.submitting") : t("common.import") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { useI18n } from "@/i18n";
import type { CreateIngredientRequest } from "@makanmasak/shared-types";

const { t } = useI18n();

/**
 * `submitting` is owned by the parent because the parent is what learns the
 * outcome. Held locally it was set true on click and never reset, so a
 * rejected import (a CSV pasted with its header row is enough) left the button
 * disabled on "submitting..." forever, recoverable only by closing the dialog.
 */
const props = withDefaults(
  defineProps<{ submitting?: boolean; error?: string }>(),
  { submitting: false, error: "" },
);

const emit = defineEmits<{
  close: [];
  import: [ingredients: CreateIngredientRequest[]];
}>();

const csvContent = ref("");
const parseError = ref("");
const parsed = ref<CreateIngredientRequest[]>([]);
const importing = computed(() => props.submitting);

const NUMBER_COLUMNS = [
  [3, "ingredients.costPerUnit"],
  [5, "ingredients.minStock"],
  [6, "ingredients.currentStock"],
] as const;

function isHeader([name = "", unit = ""]: string[]) {
  return (
    ["name", t("ingredients.name").toLowerCase()].includes(
      name.toLowerCase(),
    ) &&
    ["unit", t("ingredients.unit").toLowerCase()].includes(unit.toLowerCase())
  );
}

watch(csvContent, (val) => {
  parseError.value = "";
  parsed.value = [];
  if (!val.trim()) return;

  try {
    const lines = val.split("\n");
    const results: CreateIngredientRequest[] = [];
    let header = true;

    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      // Pasted from a spreadsheet the cells are tab separated.
      const cols = lines[i]
        .split(lines[i].includes("\t") ? "\t" : ",")
        .map((c) => c.trim());
      if (header) {
        header = false;
        if (isHeader(cols)) continue;
      }
      if (cols.length < 2) {
        parseError.value = t("ingredients.bulkImportLineError", {
          line: i + 1,
        });
        return;
      }
      for (const [index, labelKey] of NUMBER_COLUMNS) {
        if (cols[index] && !Number.isFinite(Number(cols[index]))) {
          parseError.value = t("ingredients.bulkImportNumberError", {
            line: i + 1,
            column: t(labelKey),
          });
          return;
        }
      }
      results.push({
        name: cols[0],
        unit: cols[1],
        category: cols[2] || undefined,
        costPerUnit: cols[3] ? Number(cols[3]) : undefined,
        supplier: cols[4] || undefined,
        minStockLevel: cols[5] ? Number(cols[5]) : undefined,
        currentStock: cols[6] ? Number(cols[6]) : undefined,
      });
    }

    parsed.value = results;
  } catch {
    parseError.value = t("ingredients.bulkImportParseError");
  }
});

const mayDiscard = useDiscardGuard();
async function close() {
  if (props.submitting) return;
  if (await mayDiscard(!!csvContent.value.trim())) emit("close");
}

function handleImport() {
  emit("import", parsed.value);
}
</script>
