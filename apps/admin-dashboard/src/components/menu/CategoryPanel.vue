<template>
  <div>
    <!-- Phone: one scrollable row instead of a tall panel -->
    <div v-if="compact" class="flex items-center gap-2">
      <div
        role="group"
        :aria-label="t('menu.categoryPanel.title')"
        data-testid="category-chip-row"
        class="ui-tabs min-w-0 flex-1"
      >
        <button
          type="button"
          data-testid="category-chip-all"
          :aria-pressed="selectedCategoryId === null"
          @click="emit('select', null)"
        >
          {{ t("menu.categoryPanel.allItems") }}
        </button>
        <button
          v-for="category in localCategories"
          :key="category.id"
          type="button"
          data-testid="category-chip"
          :data-category-id="category.id"
          :aria-pressed="selectedCategoryId === category.id"
          @click="emit('select', category.id)"
        >
          {{ category.name }}
        </button>
      </div>
      <button
        type="button"
        data-testid="manage-categories-btn"
        :aria-label="t('menu.manageCategories')"
        :aria-expanded="managing"
        class="btn-secondary btn-icon"
        @click="managing = !managing"
      >
        <Cog6ToothIcon class="h-5 w-5" aria-hidden="true" />
      </button>
    </div>

    <div
      v-if="!compact || managing"
      class="ui-panel p-2"
      :class="compact && 'mt-3'"
    >
      <div class="flex items-center justify-between gap-2 p-2">
        <h2 class="text-base font-semibold">
          {{ t("menu.categoryPanel.title") }}
        </h2>
        <button
          type="button"
          class="btn-ghost btn-sm"
          data-testid="add-category-btn"
          @click="$emit('add-category')"
        >
          <PlusIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("menu.categoryPanel.add") }}
        </button>
      </div>

      <button
        type="button"
        class="ui-nav-item"
        :aria-current="selectedCategoryId === null ? 'page' : undefined"
        @click="$emit('select', null)"
      >
        <span class="flex-1">{{ t("menu.categoryPanel.allItems") }}</span>
        <span class="tabular-nums">{{ totalItems }}</span>
      </button>

      <VueDraggable
        v-model="localCategories"
        handle=".drag-handle"
        ghost-class="opacity-40"
        :animation="200"
        @end="handleReorder"
      >
        <div
          v-for="(category, index) in localCategories"
          :key="category.id"
          class="flex flex-wrap items-center"
          data-testid="category-row"
          :data-category-id="category.id"
          :data-hidden="isHidden(category) ? 'true' : 'false'"
        >
          <span
            class="drag-handle flex shrink-0 cursor-grab text-ios-tertiary"
            aria-hidden="true"
          >
            <Bars3Icon class="h-4 w-4" />
          </span>
          <button
            type="button"
            class="ui-nav-item !min-w-32 flex-1 !gap-2 !px-2"
            :aria-current="
              selectedCategoryId === category.id ? 'page' : undefined
            "
            @click="emit('select', category.id)"
          >
            <span class="min-w-0 flex-1">
              <span class="block break-words">{{ category.name }}</span>
              <!-- A hidden category stays listed, or it could never be shown again (#83). -->
              <span
                v-if="isHidden(category)"
                data-testid="category-hidden-badge"
                class="block text-xs font-normal text-ios-orange"
              >
                {{ t("menu.categoryPanel.hidden") }}
                <span class="sr-only">{{
                  t("menu.categoryPanel.hiddenHint")
                }}</span>
              </span>
              <span
                v-else-if="soldOutCount(category.id)"
                class="block text-xs font-normal text-ios-secondary"
              >
                {{
                  t("menu.categoryPanel.soldOutCount", {
                    count: soldOutCount(category.id),
                  })
                }}
              </span>
            </span>
            <span class="tabular-nums">
              {{ getItemsInCategory(category.id).length }}
            </span>
          </button>
          <div class="ms-auto flex items-center">
            <button
              type="button"
              class="btn-ghost btn-icon"
              :data-testid="`admin-category-edit-${category.id}`"
              :title="t('common.edit')"
              :aria-label="t('common.edit')"
              @click="emit('edit-category', category)"
            >
              <PencilIcon class="h-4 w-4" aria-hidden="true" />
            </button>
            <!-- Dragging needs a pointer; these reach keyboard and touch. -->
            <RowActions
              :index="index"
              :length="localCategories.length"
              :up-testid="`category-up-${category.id}`"
              :down-testid="`category-down-${category.id}`"
              :remove-testid="`admin-category-delete-${category.id}`"
              :remove-busy="deletingId === category.id"
              @move="move(index, $event)"
              @remove="emit('delete-category', category)"
            />
          </div>
        </div>
      </VueDraggable>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick } from "vue";
import { useI18n } from "@/i18n";
import { VueDraggable } from "vue-draggable-plus";
import {
  PlusIcon,
  PencilIcon,
  Bars3Icon,
  Cog6ToothIcon,
} from "@heroicons/vue/24/outline";
import { isOrderable } from "./availability";
import RowActions from "./RowActions.vue";
import type {
  CategoryData,
  MenuItemData,
} from "@/composables/useMenuManagement";

const { t } = useI18n();

const props = defineProps<{
  categories: CategoryData[];
  /** Null while the menu is unknown: a count of 0 would be a claim. */
  menuItems: MenuItemData[] | null;
  selectedCategoryId: number | null;
  compact?: boolean;
  deletingId?: number | null;
}>();

const emit = defineEmits<{
  select: [categoryId: number | null];
  "add-category": [];
  "edit-category": [category: CategoryData];
  "delete-category": [category: CategoryData];
  reorder: [categories: CategoryData[]];
}>();

const managing = ref(false);

// Local writable copy for VueDraggable v-model (props are readonly)
const localCategories = ref<CategoryData[]>([]);
watch(
  () => props.categories,
  (newVal) => {
    localCategories.value = [...newVal];
  },
  { immediate: true, deep: true },
);

const totalItems = computed(() => props.menuItems?.length);

const getItemsInCategory = (categoryId: number) => {
  return (props.menuItems ?? []).filter(
    (item) => item.categoryId === categoryId,
  );
};

/**
 * A category is "hidden" when either flag is off. `isVisible` is what the
 * category form toggles; `isActive` is set elsewhere but has the same effect on
 * the customer menu, so both render the same de-emphasised state (#83).
 * Exposed as `data-hidden` on the row so tests assert state, not styling.
 */
const isHidden = (category: CategoryData) =>
  category.isVisible === false || category.isActive === false;

const soldOutCount = (categoryId: number) =>
  getItemsInCategory(categoryId).filter((item) => !isOrderable(item)).length;

const move = async (index: number, delta: number) => {
  const next = [...localCategories.value];
  const [moved] = next.splice(index, 1);
  next.splice(index + delta, 0, moved!);
  localCategories.value = next;
  const pressed = document.activeElement as HTMLElement | null;
  handleReorder();
  // The row moved in the DOM, which drops focus.
  await nextTick();
  pressed?.focus();
};

// Called after drag-and-drop ends — emit the new order
const handleReorder = () => {
  emit("reorder", [...localCategories.value]);
};
</script>
