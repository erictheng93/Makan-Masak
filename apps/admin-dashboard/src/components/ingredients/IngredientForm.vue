<template>
  <AppDialog
    open
    :title="
      isEdit ? t('ingredients.editIngredient') : t('ingredients.addIngredient')
    "
    size="md"
    form
    persistent
    @close="close"
    @submit="handleSubmit"
  >
    <div class="space-y-4">
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="label" for="ingredient-name">
            {{ t("ingredients.name") }} *
          </label>
          <input
            id="ingredient-name"
            v-model="form.name"
            type="text"
            required
            autofocus
            class="w-full"
          />
        </div>
        <div>
          <label class="label" for="ingredient-unit">
            {{ t("ingredients.unit") }} *
          </label>
          <input
            id="ingredient-unit"
            v-model="form.unit"
            type="text"
            required
            :placeholder="t('ingredients.unitPlaceholder')"
            class="w-full"
          />
        </div>
        <div>
          <label class="label" for="ingredient-category">
            {{ t("ingredients.category") }}
          </label>
          <input
            id="ingredient-category"
            v-model="form.category"
            type="text"
            :placeholder="t('ingredients.categoryPlaceholder')"
            class="w-full"
          />
        </div>
        <div>
          <label class="label" for="ingredient-supplier">
            {{ t("ingredients.supplier") }}
          </label>
          <input
            id="ingredient-supplier"
            v-model="form.supplier"
            type="text"
            class="w-full"
          />
        </div>
      </div>
      <div class="grid gap-4 sm:grid-cols-3">
        <div>
          <label class="label" for="ingredient-costPerUnit">
            {{ t("ingredients.costPerUnit") }} ({{ currencySymbol }})
          </label>
          <input
            id="ingredient-costPerUnit"
            v-model.number="form.costPerUnit"
            type="number"
            step="0.01"
            min="0"
            class="w-full"
          />
        </div>
        <div>
          <label class="label" for="ingredient-currentStock">
            {{ t("ingredients.currentStock") }}
          </label>
          <input
            id="ingredient-currentStock"
            v-model.number="form.currentStock"
            type="number"
            step="0.01"
            :min="stockChanged ? 0 : undefined"
            class="w-full"
          />
        </div>
        <div>
          <label class="label" for="ingredient-minStock">
            {{ t("ingredients.minStock") }}
          </label>
          <input
            id="ingredient-minStock"
            v-model.number="form.minStockLevel"
            type="number"
            step="0.01"
            min="0"
            class="w-full"
          />
        </div>
      </div>
      <p v-if="error" class="ui-field-error" role="alert">{{ error }}</p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="close">
        {{ t("common.cancel") }}
      </button>
      <button type="submit" class="btn-primary" :disabled="submitting">
        {{ submitting ? t("common.submitting") : t("common.save") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, reactive } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/i18n";
import type {
  IngredientDefinitionResponse,
  CreateIngredientRequest,
  IngredientFormPayload,
} from "@makanmasak/shared-types";

const { t } = useI18n();

const props = defineProps<{
  ingredient?: IngredientDefinitionResponse;
  submitting?: boolean;
  error?: string;
}>();

const emit = defineEmits<{
  close: [];
  save: [data: IngredientFormPayload];
}>();

const isEdit = !!props.ingredient;
const { currencySymbol } = useCurrency();

// `|| undefined` treated a stored 0 as absent, so an ingredient at zero stock
// opened with a blank field -- precisely the case the owner is looking at.
// `?? undefined` keeps 0 and still maps null to "not set".
const form = reactive<CreateIngredientRequest>({
  name: props.ingredient?.name || "",
  unit: props.ingredient?.unit || "",
  category: props.ingredient?.category ?? undefined,
  costPerUnit: props.ingredient?.costPerUnit ?? undefined,
  supplier: props.ingredient?.supplier ?? undefined,
  minStockLevel: props.ingredient?.minStockLevel ?? undefined,
  currentStock: props.ingredient?.currentStock ?? undefined,
});

/**
 * Vue's `.number` modifier returns the raw string when the input is cleared,
 * so a blanked optional field went out as "" and the API rejected it. The
 * owner got "Validation failed" and no way to remove a cost or a minimum.
 *
 * Most optional edit fields map a blank to null so owners can clear them.
 * Stock is the exception: once its non-null ledger is active, a blank means
 * "leave unchanged" rather than creating an unauditable null balance.
 */
function optionalNumber(value: number | string | undefined) {
  if (value === "" || value === undefined || value === null) {
    return isEdit ? null : undefined;
  }
  return typeof value === "number" ? value : Number(value);
}

function optionalStock(value: number | string | undefined) {
  if (value === "" || value === undefined || value === null) return undefined;
  return typeof value === "number" ? value : Number(value);
}

// Stock can go negative through movements, so an untouched balance must not
// block the form. Nor is it sent: it would undo a movement made meanwhile.
const stockChanged = computed(
  () => optionalStock(form.currentStock) !== props.ingredient?.currentStock,
);

function handleSubmit() {
  if (props.submitting) return;
  emit("save", {
    ...form,
    costPerUnit: optionalNumber(form.costPerUnit),
    minStockLevel: optionalNumber(form.minStockLevel),
    currentStock: stockChanged.value
      ? optionalStock(form.currentStock)
      : undefined,
  });
}

const opened = JSON.stringify(form);
const mayDiscard = useDiscardGuard();
async function close() {
  if (props.submitting) return;
  if (await mayDiscard(JSON.stringify(form) !== opened)) emit("close");
}
</script>
