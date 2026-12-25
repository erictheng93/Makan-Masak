<template>
  <section class="ui-panel p-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h2 class="text-base font-semibold">
          {{ t("menu.imageImport.title") }}
        </h2>
        <p class="mt-1 text-sm text-ios-secondary">
          {{ t("menu.imageImport.temporaryNotice") }}
        </p>
      </div>
      <label class="btn-secondary btn-sm cursor-pointer">
        <PhotoIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("menu.imageImport.selectImages") }}
        <input
          class="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          multiple
          @change="selectImages"
        />
      </label>
    </div>

    <p v-if="uploadError" class="mt-3 text-sm text-ios-red" role="alert">
      {{ uploadError }}
    </p>
    <div class="mt-4 grid gap-6 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <div class="min-w-0">
        <h3 class="mb-2 text-sm font-semibold">
          {{ t("menu.imageImport.sourceImages") }}
        </h3>
        <div v-if="sourceImages.length" class="grid grid-cols-2 gap-2">
          <img
            v-for="src in sourceImages"
            :key="src"
            :src="src"
            :alt="t('menu.imageImport.sourceImagesAlt')"
            class="max-h-72 w-full rounded-lg object-contain"
          />
        </div>
        <p v-else class="text-sm text-ios-secondary">
          {{ t("menu.imageImport.emptySource") }}
        </p>
      </div>

      <div class="min-w-0 space-y-4">
        <div>
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">{{ t("menu.form.category") }}</h3>
            <button
              type="button"
              data-testid="image-menu-import-add-category"
              class="btn-ghost btn-sm"
              @click="addCategory"
            >
              {{ t("menu.addCategory") }}
            </button>
          </div>
          <div class="space-y-2">
            <div
              v-for="category in draftCategories"
              :key="category.key"
              class="flex flex-wrap items-center gap-2"
            >
              <input
                v-model="category.name"
                :aria-label="t('menu.form.categoryName')"
                :placeholder="t('menu.form.categoryName')"
                class="min-w-0 flex-1"
              />
              <button
                type="button"
                class="btn-ghost btn-icon"
                :aria-label="t('common.delete')"
                @click="removeCategory(category.key)"
              >
                <TrashIcon class="h-4 w-4" aria-hidden="true" />
              </button>
              <p
                v-if="categoryErrors[category.key]"
                class="ui-field-error w-full"
              >
                {{ errorText(categoryErrors[category.key]) }}
              </p>
            </div>
          </div>
        </div>

        <div>
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">
              {{ t("menu.imageImport.items") }}
            </h3>
            <button
              type="button"
              data-testid="image-menu-import-add-item"
              class="btn-ghost btn-sm"
              @click="addItem"
            >
              {{ t("menu.addItem") }}
            </button>
          </div>
          <div class="divide-y divide-ios-separator">
            <div
              v-for="(item, index) in draftItems"
              :key="item.id"
              class="space-y-3 py-3"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs text-ios-secondary">{{
                  t("menu.imageImport.row", { number: index + 1 })
                }}</span>
                <button
                  type="button"
                  class="btn-ghost btn-icon"
                  :aria-label="t('common.delete')"
                  @click="removeItem(item.id)"
                >
                  <TrashIcon class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="label"
                  >{{ t("menu.form.itemName")
                  }}<input v-model="item.name" class="mt-1.5 w-full" /><span
                    v-if="errors[item.id]?.name"
                    class="ui-field-error block"
                    >{{ errorText(errors[item.id]?.name) }}</span
                  ></label
                >
                <label class="label"
                  >{{ t("menu.imageImport.price", { symbol: currencySymbol })
                  }}<input
                    v-model="item.price"
                    :data-testid="`image-import-price-${item.id}`"
                    :inputmode="decimals > 0 ? 'decimal' : 'numeric'"
                    class="mt-1.5 w-full"
                  /><span
                    v-if="errors[item.id]?.price"
                    :data-testid="`image-import-price-error-${item.id}`"
                    class="ui-field-error block"
                    >{{ errorText(errors[item.id]?.price) }}</span
                  ></label
                >
                <label class="label"
                  >{{ t("menu.form.category")
                  }}<select v-model="item.categoryKey" class="mt-1.5 w-full">
                    <option value="">
                      {{ t("menu.form.selectCategory") }}
                    </option>
                    <option
                      v-for="category in categoryOptions"
                      :key="category.key"
                      :value="category.key"
                    >
                      {{ category.name }}
                    </option></select
                  ><span
                    v-if="errors[item.id]?.categoryKey"
                    class="ui-field-error block"
                    >{{ errorText(errors[item.id]?.categoryKey) }}</span
                  ></label
                >
                <label class="label"
                  >{{ t("menu.form.sortOrder")
                  }}<input
                    v-model="item.sortOrder"
                    inputmode="numeric"
                    class="mt-1.5 w-full"
                  /><span
                    v-if="errors[item.id]?.sortOrder"
                    class="ui-field-error block"
                    >{{ errorText(errors[item.id]?.sortOrder) }}</span
                  ></label
                >
              </div>
              <label class="label"
                >{{ t("menu.form.description")
                }}<textarea
                  v-model="item.description"
                  rows="2"
                  class="mt-1.5 w-full"
                />
              </label>
              <label class="flex items-center justify-between gap-4 text-sm"
                >{{ t("menu.available")
                }}<input
                  v-model="item.isAvailable"
                  type="checkbox"
                  role="switch"
                  class="ui-switch"
              /></label>
            </div>
          </div>
        </div>
        <p v-if="publishError" class="text-sm text-ios-red" role="alert">
          {{ publishError }}
        </p>
        <button
          type="button"
          data-testid="image-menu-import-publish"
          class="btn-secondary"
          :disabled="isPublishing || !sourceImages.length || !draftItems.length"
          @click="publish"
        >
          {{
            isPublishing
              ? t("menu.imageImport.publishing")
              : t("menu.imageImport.publish")
          }}
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "@/i18n";
import { PhotoIcon, TrashIcon } from "@heroicons/vue/24/outline";
import { useCurrency } from "@/composables/useCurrency";
import type { CategoryData } from "@/composables/useMenuManagement";
import type {
  ImageAssistedMenuItemDraft,
  ImageAssistedMenuErrorCode,
  ImageAssistedMenuItemErrors,
  ImageMenuCategoryErrors,
  ImageMenuCategoryDraft,
} from "@/utils/imageAssistedMenuImport";

const props = defineProps<{
  categories: CategoryData[];
  sourceImages: string[];
  isPublishing: boolean;
  uploadError?: string;
  publishError?: string;
  errors: ImageAssistedMenuItemErrors;
  categoryErrors: ImageMenuCategoryErrors;
}>();
const { t } = useI18n();
const { currencySymbol, decimals } = useCurrency();
const emit = defineEmits<{
  selectImages: [files: File[]];
  publish: [
    value: {
      categories: ImageMenuCategoryDraft[];
      items: ImageAssistedMenuItemDraft[];
    },
  ];
}>();
let nextId = 1;
const draftCategories = ref<ImageMenuCategoryDraft[]>([]);
const draftItems = ref<ImageAssistedMenuItemDraft[]>([]);
const categoryOptions = computed(() => [
  ...props.categories.map((category) => ({
    key: `existing-${category.id}`,
    name: category.name,
  })),
  ...draftCategories.value.filter((category) => category.name.trim()),
]);
const errorText = (
  code?: ImageAssistedMenuErrorCode | "categoryNameRequired",
) =>
  code
    ? t(`menu.imageImport.validation.${code}`, {
        symbol: currencySymbol.value,
        decimals: decimals.value,
      })
    : "";
const selectImages = (event: Event) => {
  const input = event.target as HTMLInputElement;
  emit("selectImages", Array.from(input.files ?? []));
  input.value = "";
};
const addCategory = () =>
  draftCategories.value.push({
    key: `new-${nextId++}`,
    name: "",
    sortOrder: props.categories.length + draftCategories.value.length,
  });
const removeCategory = (key: string) => {
  draftCategories.value = draftCategories.value.filter(
    (category) => category.key !== key,
  );
  draftItems.value.forEach((item) => {
    if (item.categoryKey === key) item.categoryKey = "";
  });
};
const addItem = () =>
  draftItems.value.push({
    id: `item-${nextId++}`,
    name: "",
    price: "",
    categoryKey: "",
    description: "",
    isAvailable: true,
    sortOrder: String(draftItems.value.length),
  });
const removeItem = (id: string) => {
  draftItems.value = draftItems.value.filter((item) => item.id !== id);
};
const publish = () =>
  emit("publish", {
    categories: draftCategories.value.map((category) => ({
      ...category,
      name: category.name.trim(),
    })),
    items: draftItems.value,
  });
</script>
