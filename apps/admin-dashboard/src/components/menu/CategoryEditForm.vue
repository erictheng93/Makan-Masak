<template>
  <AppDialog
    open
    :title="isEditing ? t('menu.editCategory') : t('menu.addCategory')"
    size="sm"
    form
    persistent
    data-category-form
    data-testid="admin-category-form"
    @close="cancel"
    @submit="handleSubmit"
  >
    <div class="space-y-4">
      <div>
        <label class="label" for="category-name">
          {{ t("menu.form.categoryName") }} *
        </label>
        <input
          id="category-name"
          v-model="form.name"
          data-testid="admin-category-name-input"
          type="text"
          required
          autofocus
          :placeholder="t('menu.form.categoryNamePlaceholder')"
          class="w-full"
        />
        <p
          v-if="duplicateCategoryName"
          role="status"
          class="mt-1 text-sm text-ios-orange"
        >
          {{ t("menu.form.duplicateCategory") }}
        </p>
      </div>

      <div class="grid grid-cols-[1fr_6rem] gap-3">
        <div>
          <label class="label" for="category-name-en">
            {{ t("menu.form.nameEn") }}
          </label>
          <input
            id="category-name-en"
            v-model="form.nameEn"
            data-testid="admin-category-name-en-input"
            type="text"
            class="w-full"
          />
        </div>
        <div>
          <label class="label" for="category-sort">
            {{ t("menu.form.sortOrder") }}
          </label>
          <input
            id="category-sort"
            v-model.number="form.sortOrder"
            data-testid="admin-category-sort-order-input"
            type="number"
            min="0"
            class="w-full"
          />
        </div>
      </div>

      <div>
        <label class="label" for="category-description">
          {{ t("menu.form.description") }}
        </label>
        <input
          id="category-description"
          v-model="form.description"
          data-testid="admin-category-description-input"
          type="text"
          :placeholder="t('menu.form.descriptionPlaceholder')"
          class="w-full"
        />
      </div>

      <!-- Without this a hidden category could never be shown again (#83). -->
      <label class="flex items-center justify-between gap-4">
        <span class="min-w-0">
          <span class="block text-sm font-medium">
            {{ t("menu.form.categoryVisible") }}
          </span>
          <span class="block text-xs text-ios-secondary">
            {{
              form.isVisible
                ? t("menu.form.categoryVisibleHint")
                : t("menu.form.categoryHiddenHint")
            }}
          </span>
        </span>
        <input
          v-model="form.isVisible"
          type="checkbox"
          role="switch"
          class="ui-switch"
          data-testid="admin-category-visible-toggle"
          :aria-label="t('menu.form.categoryVisible')"
        />
      </label>
    </div>

    <template #footer>
      <button
        type="button"
        data-testid="admin-category-cancel"
        class="btn-secondary"
        @click="cancel"
      >
        {{ t("common.cancel") }}
      </button>
      <button
        type="submit"
        data-testid="admin-category-submit"
        :disabled="saving"
        :aria-busy="saving"
        class="btn-primary"
      >
        {{
          saving
            ? t("common.saving")
            : isEditing
              ? t("menu.form.update")
              : t("menu.form.add")
        }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useDiscardGuard } from "./discardGuard";
import { useI18n } from "@/i18n";
import type { CategoryData } from "@/composables/useMenuManagement";

const { t } = useI18n();

const props = defineProps<{
  editingCategory?: CategoryData | null;
  categories?: CategoryData[];
  saving?: boolean;
  /** Puts a new category after the existing ones. */
  nextSortOrder?: number;
}>();

const emit = defineEmits<{
  save: [
    form: {
      name: string;
      nameEn: string;
      description: string;
      sortOrder: number;
      isVisible: boolean;
    },
    editingId?: number,
  ];
  cancel: [];
}>();

const form = ref({
  name: "",
  nameEn: "",
  description: "",
  sortOrder: 0,
  isVisible: true,
});

const duplicateCategoryName = computed(() => {
  const name = form.value.name.trim().toLowerCase();
  return (
    name &&
    props.categories?.some(
      (category) =>
        category.id !== props.editingCategory?.id &&
        category.name.trim().toLowerCase() === name,
    )
  );
});

const isEditing = ref(false);
let opened = "";
const mayDiscard = useDiscardGuard();
const cancel = async () => {
  if (props.saving) return;
  if (await mayDiscard(JSON.stringify(form.value) !== opened)) emit("cancel");
};

watch(
  () => props.editingCategory,
  (cat) => {
    if (cat) {
      isEditing.value = true;
      form.value = {
        name: cat.name,
        nameEn: cat.nameEn || "",
        description: cat.description || "",
        sortOrder: cat.sortOrder,
        // Only an explicit false means hidden — an older payload that omits the
        // flag must not silently hide the category on the next save.
        isVisible: cat.isVisible !== false,
      };
    } else {
      isEditing.value = false;
      form.value = {
        name: "",
        nameEn: "",
        description: "",
        sortOrder: props.nextSortOrder ?? 0,
        isVisible: true,
      };
    }
    opened = JSON.stringify(form.value);
  },
  { immediate: true },
);

const handleSubmit = () => {
  if (props.saving) return;
  emit("save", { ...form.value }, props.editingCategory?.id);
};
</script>
