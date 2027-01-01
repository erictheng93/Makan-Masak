<template>
  <AppDialog
    open
    :title="`${t('ingredients.editRecipe')}: ${menuItemName}`"
    size="lg"
    persistent
    @close="close"
  >
    <label class="label" for="recipe-search">
      {{ t("ingredients.addIngredientToRecipe") }}
    </label>
    <input
      id="recipe-search"
      v-model="searchQuery"
      type="search"
      autofocus
      :placeholder="t('ingredients.searchIngredient')"
      class="w-full"
      @input="searchIngredients"
    />
    <ul v-if="searchResults.length > 0" class="mt-1 max-h-40 overflow-y-auto">
      <li v-for="ing in searchResults" :key="ing.id">
        <button type="button" class="ui-menu-item" @click="addIngredient(ing)">
          {{ ing.name }} ({{ ing.unit }})
          <span v-if="ing.category" class="text-ios-secondary">{{
            ing.category
          }}</span>
        </button>
      </li>
    </ul>

    <div class="mt-4 divide-y divide-ios-separator">
      <div
        v-for="(entry, index) in entries"
        :key="entry.ingredientId"
        class="flex flex-wrap items-center gap-2 py-2"
      >
        <span class="min-w-32 flex-1 break-words text-sm font-medium">{{
          entry.ingredientName
        }}</span>
        <input
          :id="`recipe-quantity-${entry.ingredientId}`"
          v-model.number="entry.quantityPerServing"
          :aria-invalid="checked && !hasQuantity(entry)"
          type="number"
          step="0.01"
          min="0.01"
          class="w-24"
          :aria-label="`${entry.ingredientName} ${t('ingredients.quantity')}`"
          :placeholder="t('ingredients.quantity')"
        />
        <input
          v-model="entry.unit"
          type="text"
          class="w-20"
          :aria-label="`${entry.ingredientName} ${t('ingredients.unit')}`"
          :placeholder="t('ingredients.unit')"
        />
        <label class="flex min-h-11 items-center gap-2 text-sm">
          <input v-model="entry.isOptional" type="checkbox" />
          {{ t("ingredients.optional") }}
        </label>
        <button
          type="button"
          class="btn-ghost btn-icon"
          :aria-label="`${t('common.delete')} ${entry.ingredientName}`"
          @click="removeEntry(index)"
        >
          <TrashIcon class="h-4 w-4" aria-hidden="true" />
        </button>
        <p
          v-if="checked && !hasQuantity(entry)"
          class="ui-field-error w-full"
          role="alert"
        >
          {{ t("ingredients.recipeQuantityRequired") }}
        </p>
      </div>
    </div>

    <p
      v-if="entries.length === 0"
      class="py-6 text-center text-sm text-ios-secondary"
    >
      {{ t("ingredients.noRecipeEntries") }}
    </p>

    <p
      v-if="error"
      data-testid="recipe-save-error"
      role="alert"
      class="ui-field-error"
    >
      {{ error }}
    </p>

    <template #footer>
      <button type="button" class="btn-secondary" @click="close">
        {{ t("common.cancel") }}
      </button>
      <button
        type="button"
        class="btn-primary"
        :disabled="saving"
        @click="handleSave"
      >
        {{ saving ? t("common.submitting") : t("common.save") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { TrashIcon } from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { useI18n } from "@/i18n";
import type {
  IngredientDefinitionResponse,
  RecipeEntryResponse,
} from "@makanmasak/shared-types";

const { t } = useI18n();

/**
 * `submitting` and `error` are owned by the parent, matching BulkImportDialog:
 * the parent is what learns the outcome of the PUT. Held locally, `saving` was
 * reset in a `finally` that ran the moment the synchronous `emit` returned, so
 * the button never reflected the in-flight request (double-click sent two PUTs)
 * and a rejection showed nothing at all. The API rejects two things a user
 * reaches through this dialog — a quantity left at its default 0
 * (`quantityPerServing` must be positive) and a hand-edited unit that no longer
 * matches the stock unit (RECIPE_UNIT_MISMATCH) — and both used to fail with no
 * signal but the dialog not closing.
 */
const props = withDefaults(
  defineProps<{
    menuItemId: number;
    menuItemName: string;
    initialEntries: RecipeEntryResponse[];
    availableIngredients: IngredientDefinitionResponse[];
    submitting?: boolean;
    error?: string;
  }>(),
  { submitting: false, error: "" },
);

const emit = defineEmits<{
  close: [];
  save: [
    entries: {
      ingredientId: number;
      quantityPerServing: number;
      unit: string;
      isOptional: boolean;
    }[],
  ];
}>();

const saving = computed(() => props.submitting);
const searchQuery = ref("");
const searchResults = ref<IngredientDefinitionResponse[]>([]);

const entries = ref(
  props.initialEntries.map((e) => ({
    ingredientId: e.ingredientId,
    ingredientName: e.ingredientName,
    quantityPerServing: e.quantityPerServing,
    unit: e.unit,
    isOptional: e.isOptional,
  })),
);

function searchIngredients() {
  if (!searchQuery.value.trim()) {
    searchResults.value = [];
    return;
  }
  const query = searchQuery.value.toLowerCase();
  const existingIds = new Set(entries.value.map((e) => e.ingredientId));
  searchResults.value = props.availableIngredients
    .filter(
      (ing) =>
        !existingIds.has(ing.id) &&
        (ing.name.toLowerCase().includes(query) ||
          (ing.category && ing.category.toLowerCase().includes(query))),
    )
    .slice(0, 10);
}

function addIngredient(ing: IngredientDefinitionResponse) {
  entries.value.push({
    ingredientId: ing.id,
    ingredientName: ing.name,
    quantityPerServing: 0,
    unit: ing.unit,
    isOptional: false,
  });
  searchQuery.value = "";
  searchResults.value = [];
  void focusQuantity(ing.id);
}

/** Set by a refused save, so a new row is not in error before it is typed in. */
const checked = ref(false);
const hasQuantity = (entry: { quantityPerServing: number }) =>
  Number(entry.quantityPerServing) > 0;

async function focusQuantity(ingredientId: number) {
  await nextTick();
  document.getElementById(`recipe-quantity-${ingredientId}`)?.focus();
}

function removeEntry(index: number) {
  entries.value.splice(index, 1);
}

const opened = JSON.stringify(entries.value);
const mayDiscard = useDiscardGuard();
async function close() {
  if (props.submitting) return;
  if (await mayDiscard(JSON.stringify(entries.value) !== opened)) emit("close");
}

function handleSave() {
  const missing = entries.value.find((entry) => !hasQuantity(entry));
  checked.value = !!missing;
  if (missing) {
    void focusQuantity(missing.ingredientId);
    return;
  }
  emit(
    "save",
    entries.value.map((e) => ({
      ingredientId: e.ingredientId,
      quantityPerServing: e.quantityPerServing,
      unit: e.unit,
      isOptional: e.isOptional,
    })),
  );
}
</script>
