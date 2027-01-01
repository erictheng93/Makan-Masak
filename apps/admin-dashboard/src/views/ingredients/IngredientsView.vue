<template>
  <div class="ui-page">
    <div class="ui-page-heading">
      <div>
        <h1>{{ t("ingredients.title") }}</h1>
        <p>{{ t("ingredients.subtitle") }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          class="btn-secondary"
          data-testid="open-recipes"
          @click="openRecipes"
        >
          {{ t("ingredients.recipes") }}
        </button>
        <button type="button" class="btn-secondary" @click="openBulkImport">
          {{ t("common.import") }}
        </button>
        <button type="button" class="btn-primary" @click="showForm = true">
          <PlusIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("ingredients.addIngredient") }}
        </button>
      </div>
    </div>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="relative min-w-56 flex-1">
          <MagnifyingGlassIcon
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            v-model="searchQuery"
            type="search"
            :placeholder="t('common.search')"
            :aria-label="t('common.search')"
            class="w-full !pl-10"
            @input="debouncedLoad"
          />
        </div>
        <select
          v-model="categoryFilter"
          :aria-label="t('ingredients.category')"
          @change="reload"
        >
          <option value="">{{ t("ingredients.allCategories") }}</option>
          <option v-for="cat in categories" :key="cat" :value="cat">
            {{ cat }}
          </option>
        </select>
        <label class="flex min-h-11 items-center gap-2 text-sm">
          {{ t("ingredients.lowStockOnly") }}
          <input
            v-model="lowStockOnly"
            type="checkbox"
            role="switch"
            class="ui-switch"
            data-testid="low-stock-filter"
            @change="reload"
          />
        </label>
      </div>

      <LoadError
        v-if="loadError"
        :title="t('ingredients.loadFailed')"
        :hint="loadError"
        @retry="loadIngredients"
      />

      <div
        v-else-if="loading && !ingredients.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-12" />
      </div>

      <div v-else-if="!ingredients.length" class="ui-empty-state">
        <ArchiveBoxIcon aria-hidden="true" />
        <h2>
          {{
            t(
              hasFilters
                ? "ingredients.empty.filteredTitle"
                : "ingredients.empty.title",
            )
          }}
        </h2>
        <p class="text-sm text-ios-secondary">
          {{
            t(
              hasFilters
                ? "ingredients.empty.filteredDescription"
                : "ingredients.empty.description",
            )
          }}
        </p>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-secondary mt-2"
          @click="clearFilters"
        >
          {{ t("ingredients.empty.clearFilters") }}
        </button>
        <button
          v-else
          type="button"
          class="btn-secondary mt-2"
          @click="showForm = true"
        >
          {{ t("ingredients.addIngredient") }}
        </button>
      </div>

      <!-- A filter reload keeps the old rows up: say that they are stale. -->
      <div
        v-else
        data-testid="ingredient-results"
        :aria-busy="loading"
        :class="loading && 'opacity-60'"
      >
        <IngredientTable
          :items="ingredients"
          @edit="editIngredient"
          @delete="confirmDelete"
          @adjust="openAdjust"
        />
      </div>

      <ListPagination
        class="border-t border-ios-separator"
        :page="page"
        :pages="Math.ceil(total / limit)"
        :total="total"
        test-id="admin-ingredients"
        @change="goToPage"
      />
    </section>

    <IngredientForm
      v-if="showForm"
      :ingredient="editingIngredient"
      :submitting="saving"
      :error="saveError"
      @close="closeForm"
      @save="handleSave"
    />

    <BulkImportDialog
      v-if="showBulkImport"
      :submitting="bulkImporting"
      :error="importError"
      @close="showBulkImport = false"
      @import="handleBulkImport"
    />

    <!-- Dish picker for recipe editing: without it menu_item_ingredients has no
         writer and every ingredient forecast comes back empty. Below the
         editor, which opens on top of it. -->
    <AppDialog
      :open="showRecipes"
      :title="t('ingredients.recipes')"
      style="z-index: 30"
      @close="closeRecipes"
    >
      <p
        v-if="recipeError"
        data-testid="recipe-error"
        role="alert"
        class="ui-field-error py-2"
      >
        {{ recipeError }}
      </p>
      <div
        v-if="recipesLoading"
        class="space-y-2"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-11" />
      </div>
      <p
        v-else-if="menuItems.length === 0 && !recipeError"
        class="py-6 text-center text-sm text-ios-secondary"
      >
        {{ t("ingredients.noMenuItems") }}
      </p>
      <ul v-else-if="menuItems.length > 0">
        <li v-for="item in menuItems" :key="item.id">
          <button
            type="button"
            class="ui-menu-item justify-between"
            :data-testid="`edit-recipe-${item.id}`"
            :disabled="loadingRecipeId !== null"
            :aria-busy="loadingRecipeId === item.id"
            @click="editRecipe(item)"
          >
            <span>{{ item.name }}</span>
            <span
              v-if="loadingRecipeId === item.id"
              class="text-xs text-ios-secondary"
              role="status"
            >
              {{ t("common.loading") }}
            </span>
            <span
              v-else-if="missingRecipeIds.has(item.id)"
              class="badge badge-warning"
            >
              {{ t("ingredients.noRecipe") }}
            </span>
          </button>
        </li>
      </ul>
    </AppDialog>

    <StockAdjustDialog
      v-if="adjustingIngredient"
      :ingredient="adjustingIngredient"
      :submitting="adjusting"
      :error="adjustError"
      @close="adjustingIngredient = undefined"
      @submit="handleAdjust"
    />

    <RecipeEditor
      v-if="editingRecipeFor"
      :key="editingRecipeFor.id"
      :menu-item-id="editingRecipeFor.id"
      :menu-item-name="editingRecipeFor.name"
      :initial-entries="recipeEntries"
      :available-ingredients="recipeIngredients"
      :submitting="savingRecipe"
      :error="recipeSaveError"
      @close="editingRecipeFor = undefined"
      @save="handleSaveRecipe"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import {
  ArchiveBoxIcon,
  MagnifyingGlassIcon,
  PlusIcon,
} from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { useAuthStore } from "@/stores/auth";
import { ingredientApi } from "@/services/ingredientApi";
import { useRowWrites } from "@/composables/useRowWrites";
import { removeRow } from "@/utils/removeRow";
import { markErrorHandled } from "@/utils/errorHandler";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import IngredientTable from "@/components/ingredients/IngredientTable.vue";
import IngredientForm from "@/components/ingredients/IngredientForm.vue";
import BulkImportDialog from "@/components/ingredients/BulkImportDialog.vue";
import RecipeEditor from "@/components/ingredients/RecipeEditor.vue";
import StockAdjustDialog from "@/components/ingredients/StockAdjustDialog.vue";
import type {
  IngredientFormPayload,
  RecipeEntryResponse,
  ManualStockMovementReason,
} from "@makanmasak/shared-types";
import type {
  IngredientDefinitionResponse,
  CreateIngredientRequest,
} from "@makanmasak/shared-types";

const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
const authStore = useAuthStore();
const restaurantId = computed(() => authStore.restaurantId || "");

const loading = ref(false);
const ingredients = ref<IngredientDefinitionResponse[]>([]);
const categories = ref<string[]>([]);
const total = ref(0);
const page = ref(1);
const limit = 50;
const searchQuery = ref("");
const categoryFilter = ref("");
const lowStockOnly = ref(false);
const showForm = ref(false);
const showBulkImport = ref(false);
const bulkImporting = ref(false);
const importError = ref("");
const saving = ref(false);
const saveError = ref("");
const loadError = ref("");

function openBulkImport() {
  importError.value = "";
  showBulkImport.value = true;
}

const hasFilters = computed(
  () => !!(searchQuery.value || categoryFilter.value || lowStockOnly.value),
);

function reload() {
  page.value = 1;
  return loadIngredients();
}

function clearFilters() {
  searchQuery.value = "";
  categoryFilter.value = "";
  lowStockOnly.value = false;
  return reload();
}

function goToPage(next: number) {
  page.value = next;
  return loadIngredients();
}

const adjustingIngredient = ref<IngredientDefinitionResponse | undefined>();
const adjusting = ref(false);
const adjustError = ref("");

function openAdjust(item: IngredientDefinitionResponse) {
  adjustError.value = "";
  adjustingIngredient.value = item;
}

async function handleAdjust(input: {
  delta: number;
  reason: ManualStockMovementReason;
  note: string | null;
}) {
  const target = adjustingIngredient.value;
  if (!restaurantId.value || !target || adjusting.value) return;
  adjusting.value = true;
  adjustError.value = "";
  try {
    const saved = await writes.track(() =>
      ingredientApi.adjustStock(restaurantId.value, target.id, input),
    );
    adjustingIngredient.value = undefined;
    toast.success(t("ingredients.toast.stockAdjusted"));
    // Only the low-stock filter can drop a row whose stock moved.
    if (!patchRow(saved) || lowStockOnly.value) void loadIngredients();
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to adjust stock:", error);
    // INGREDIENT_STOCK_CONFLICT means someone else moved the stock between
    // this dialog opening and submitting; nothing was written, and the owner
    // needs to re-read the figure rather than retry blindly.
    adjustError.value = resolveUserFacingError(error, t, {
      codeKeys: {
        INGREDIENT_STOCK_CONFLICT: "ingredients.stockConflict",
      },
      fallbackKey: "ingredients.adjustFailed",
    }).message;
  } finally {
    adjusting.value = false;
  }
}

const showRecipes = ref(false);
const recipesLoading = ref(false);
const menuItems = ref<{ id: number; name: string }[]>([]);
const missingRecipeIds = ref<Set<number>>(new Set());
const editingRecipeFor = ref<{ id: number; name: string } | undefined>();
const recipeEntries = ref<RecipeEntryResponse[]>([]);
const recipeIngredients = ref<IngredientDefinitionResponse[]>([]);
const recipeError = ref("");
const recipeSaveError = ref("");
const savingRecipe = ref(false);

async function openRecipes() {
  if (!restaurantId.value) return;
  showRecipes.value = true;
  recipesLoading.value = true;
  recipeError.value = "";
  try {
    const [items, missing, allIngredients] = await Promise.all([
      ingredientApi.listMenuItems(restaurantId.value),
      ingredientApi.getMissingRecipes(restaurantId.value),
      ingredientApi.listAll(restaurantId.value),
    ]);
    menuItems.value = items;
    missingRecipeIds.value = new Set(missing.map((m) => m.id));
    recipeIngredients.value = allIngredients;
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to load menu items for recipes:", error);
    menuItems.value = [];
    recipeIngredients.value = [];
    recipeError.value = resolveUserFacingError(error, t, {
      fallbackKey: "common.loadFailed",
    }).message;
  } finally {
    recipesLoading.value = false;
  }
}

const loadingRecipeId = ref<number | null>(null);
// Only the last dish asked for may open: a late reply must not take its place.
let latestRecipe = 0;

function closeRecipes() {
  latestRecipe++;
  loadingRecipeId.value = null;
  showRecipes.value = false;
}

async function editRecipe(item: { id: number; name: string }) {
  if (!restaurantId.value) return;
  const request = ++latestRecipe;
  loadingRecipeId.value = item.id;
  editingRecipeFor.value = undefined;
  recipeError.value = "";
  recipeSaveError.value = "";
  try {
    const entries = await ingredientApi.getRecipe(restaurantId.value, item.id);
    if (request !== latestRecipe) return;
    recipeEntries.value = entries;
    editingRecipeFor.value = item;
  } catch (error) {
    markErrorHandled(error);
    if (request !== latestRecipe) return;
    console.error("Failed to load recipe:", error);
    recipeError.value = resolveUserFacingError(error, t, {
      fallbackKey: "common.loadFailed",
    }).message;
  } finally {
    if (request === latestRecipe) loadingRecipeId.value = null;
  }
}

async function handleSaveRecipe(
  entries: {
    ingredientId: number;
    quantityPerServing: number;
    unit: string;
    isOptional: boolean;
  }[],
) {
  if (!restaurantId.value || !editingRecipeFor.value) return;
  const menuItemId = editingRecipeFor.value.id;
  savingRecipe.value = true;
  recipeSaveError.value = "";
  try {
    await ingredientApi.setRecipe(restaurantId.value, menuItemId, {
      ingredients: entries,
    });
    editingRecipeFor.value = undefined;
    toast.success(t("ingredients.toast.recipeSaved"));
    // An empty save removes the recipe, so the badge has to be able to come
    // back as well as go away.
    const next = new Set(missingRecipeIds.value);
    if (entries.length > 0) next.delete(menuItemId);
    else next.add(menuItemId);
    missingRecipeIds.value = next;
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to save recipe:", error);
    // The editor stays open on failure, so the message has to render inside it
    // — the panel's own error sits behind the modal. Both rejections a user can
    // reach here are fixable in place: a quantity still at 0, or a unit edited
    // away from the stock unit.
    recipeSaveError.value = resolveUserFacingError(error, t, {
      fallbackKey: "ingredients.recipeSaveFailed",
    }).message;
  } finally {
    savingRecipe.value = false;
  }
}
const editingIngredient = ref<IngredientDefinitionResponse | undefined>();

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function debouncedLoad() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    page.value = 1;
    loadIngredients();
  }, 300);
}

const writes = useRowWrites<number>();
let latestLoad = 0;

function patchRow(saved: IngredientDefinitionResponse | undefined): boolean {
  const index = ingredients.value.findIndex((row) => row.id === saved?.id);
  if (!saved || index < 0) return false;
  ingredients.value[index] = saved;
  return true;
}

async function loadIngredients() {
  if (!restaurantId.value) return;
  const request = ++latestLoad;
  loading.value = true;
  loadError.value = "";
  try {
    const result = await writes.read(() =>
      ingredientApi.list(restaurantId.value, {
        page: page.value,
        limit,
        search: searchQuery.value || undefined,
        category: categoryFilter.value || undefined,
        lowStock: lowStockOnly.value || undefined,
      }),
    );
    if (request !== latestLoad) return;
    ingredients.value = result.items;
    total.value = result.total;
  } catch (error) {
    if (request !== latestLoad) return;
    markErrorHandled(error);
    console.error("Failed to load ingredients:", error);
    loadError.value = resolveUserFacingError(error, t, {
      fallbackKey: "common.loadFailed",
    }).message;
  } finally {
    if (request === latestLoad) loading.value = false;
  }
}

async function loadCategories() {
  if (!restaurantId.value) return;
  try {
    categories.value = await ingredientApi.getCategories(restaurantId.value);
  } catch (error) {
    console.error("Failed to load categories:", error);
  }
}

function editIngredient(item: IngredientDefinitionResponse) {
  editingIngredient.value = item;
  showForm.value = true;
}

function closeForm() {
  showForm.value = false;
  editingIngredient.value = undefined;
  saveError.value = "";
}

async function handleSave(data: IngredientFormPayload) {
  if (!restaurantId.value || saving.value) return;
  saving.value = true;
  saveError.value = "";
  const editing = editingIngredient.value;
  try {
    let saved: IngredientDefinitionResponse | undefined;
    if (editing) {
      // Editing: null is meaningful here, it clears the column.
      saved = await writes.track(() =>
        ingredientApi.update(restaurantId.value, editing.id, data),
      );
    } else {
      // Creating: the form emits undefined rather than null for blank optional
      // fields precisely because createIngredientSchema rejects null, so the
      // payload satisfies CreateIngredientRequest on this branch.
      saved = await writes.track(() =>
        ingredientApi.create(
          restaurantId.value,
          data as CreateIngredientRequest,
        ),
      );
    }
    closeForm();
    toast.success(t("ingredients.toast.saved"));
    let patched = false;
    if (editing) patched = patchRow(saved);
    // A new row's place is only known here while everything is on one page.
    else if (saved && total.value < limit) {
      // Code-point order, as the server sorts names.
      const next = ingredients.value.findIndex((row) => row.name > saved.name);
      ingredients.value.splice(
        next < 0 ? ingredients.value.length : next,
        0,
        saved,
      );
      total.value++;
      patched = true;
    }
    // Filtered membership is the server's call; refresh behind the rows.
    if (!patched || hasFilters.value) void loadIngredients();
    void loadCategories();
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to save ingredient:", error);
    saveError.value = resolveUserFacingError(error, t, {
      fallbackKey: "ingredients.saveFailed",
    }).message;
  } finally {
    saving.value = false;
  }
}

async function confirmDelete(item: IngredientDefinitionResponse) {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("common.delete"),
    message: t("ingredients.confirmDelete", { name: item.name }),
    confirmLabel: t("common.delete"),
  });
  if (!confirmed) return;
  const restore = removeRow(ingredients.value, item.id);
  total.value--;
  try {
    await writes.track(() => ingredientApi.remove(restaurantId.value, item.id));
    toast.success(t("ingredients.toast.deleted", { name: item.name }));
    // Other pages exist: pull the next rows up behind the ones shown.
    if (total.value > ingredients.value.length) {
      page.value = Math.min(page.value, Math.ceil(total.value / limit));
      void loadIngredients();
    }
  } catch (error) {
    restore();
    total.value++;
    console.error("Failed to delete ingredient:", error);
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "ingredients.deleteFailed",
      }).message,
    );
  }
}

async function handleBulkImport(items: CreateIngredientRequest[]) {
  if (!restaurantId.value) return;
  bulkImporting.value = true;
  importError.value = "";
  try {
    await ingredientApi.bulkImport(restaurantId.value, items);
    showBulkImport.value = false;
    toast.success(t("ingredients.toast.imported", { count: items.length }));
    await loadIngredients();
    await loadCategories();
  } catch (error) {
    markErrorHandled(error);
    console.error("Failed to bulk import:", error);
    importError.value = resolveUserFacingError(error, t, {
      fallbackKey: "ingredients.bulkImportFailed",
    }).message;
  } finally {
    // Always clears, so a rejected import leaves the dialog usable instead of
    // stuck on "submitting...".
    bulkImporting.value = false;
  }
}

onMounted(() => {
  loadIngredients();
  loadCategories();
});
</script>
