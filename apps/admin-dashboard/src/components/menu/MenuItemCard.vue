<template>
  <!-- Phone: one short row; the page scrolls. -->
  <div
    v-if="compact"
    :data-testid="`admin-menu-item-${item.id}`"
    :class="highlighted && 'bg-primary-50'"
  >
    <div class="flex items-center gap-2 p-3">
      <div class="min-w-0 flex-1" @click="$emit('edit', item)">
        <h3 class="line-clamp-2 text-sm font-semibold text-ios-text">
          {{ item.name }}
        </h3>
        <div class="mt-0.5 flex flex-wrap items-center gap-1.5">
          <span class="text-sm tabular-nums text-ios-text">
            {{ formatPrice(item.price) }}
          </span>
          <span v-if="stateKey" :class="stateClass">{{ t(stateKey) }}</span>
          <span v-if="item.isFeatured" class="badge">
            {{ t("menu.featured") }}
          </span>
        </div>
      </div>
      <OptimizedImage
        v-if="item.imageUrl"
        :src="item.imageUrl"
        :alt="item.name"
        :width="128"
        :height="128"
        format="auto"
        fit="cover"
        :lazy="true"
        :fade-in="true"
        image-class="h-14 w-14 shrink-0 rounded-xl object-cover"
      />
      <input
        type="checkbox"
        role="switch"
        class="ui-switch shrink-0"
        :checked="item.isAvailable"
        :aria-label="`${item.name} ${t('menu.available')}`"
        :data-testid="`admin-menu-item-toggle-${item.id}`"
        @change="toggle"
      />
      <button
        type="button"
        :aria-label="t('menu.moreActions')"
        :aria-expanded="actionsOpen"
        :data-testid="`admin-menu-item-more-${item.id}`"
        class="btn-ghost btn-icon"
        @click.stop="actionsOpen = !actionsOpen"
      >
        <EllipsisHorizontalIcon class="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
    <div v-if="actionsOpen" class="flex gap-2 px-3 pb-3">
      <button
        type="button"
        :data-testid="`admin-menu-item-edit-${item.id}`"
        class="btn-secondary flex-1"
        @click.stop="$emit('edit', item)"
      >
        <PencilIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("common.edit") }}
      </button>
      <button
        type="button"
        :data-testid="`admin-menu-item-delete-${item.id}`"
        class="btn-secondary flex-1 text-ios-red"
        @click.stop="$emit('delete', item)"
      >
        <TrashIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("common.delete") }}
      </button>
    </div>
  </div>

  <article
    v-else
    :data-testid="`admin-menu-item-${item.id}`"
    class="ui-panel flex h-full flex-col overflow-hidden"
    :class="highlighted && 'ring-2 ring-primary-500'"
  >
    <div
      v-if="item.imageUrl"
      class="cursor-pointer"
      :class="!isOrderable(item) && 'opacity-40'"
      @click="$emit('edit', item)"
    >
      <OptimizedImage
        :src="item.imageUrl"
        :alt="item.name"
        :width="600"
        :height="400"
        format="auto"
        fit="cover"
        :lazy="true"
        :fade-in="true"
        image-class="h-40 w-full object-cover"
      />
    </div>

    <div class="cursor-pointer p-4 pb-1" @click="$emit('edit', item)">
      <div class="flex items-start justify-between gap-3">
        <h3 class="line-clamp-2 min-w-0 text-base font-semibold text-ios-text">
          {{ item.name }}
        </h3>
        <span
          class="whitespace-nowrap text-base font-semibold tabular-nums text-ios-text"
        >
          {{ formatPrice(item.price) }}
        </span>
      </div>
      <p
        v-if="item.description"
        class="mt-1 line-clamp-1 text-xs text-ios-secondary"
      >
        {{ item.description }}
      </p>
      <p class="mt-1 flex flex-wrap gap-x-3 text-xs text-ios-secondary">
        <span v-if="categoryName">{{ categoryName }}</span>
        <span v-if="item.orderCount">
          {{ item.orderCount }} {{ t("menu.metrics.sold") }}
        </span>
        <span v-if="item.favoriteCount" data-testid="favorite-count">
          {{ item.favoriteCount }} {{ t("menu.metrics.saved") }}
        </span>
        <span v-if="item.rating" class="inline-flex items-center gap-0.5">
          <StarIcon class="h-3 w-3" aria-hidden="true" />
          {{ item.rating.toFixed(1) }}
        </span>
        <span v-if="item.inventoryCount != null" data-testid="inventory-count">
          {{ t("menu.form.inventory") }} {{ item.inventoryCount }}
        </span>
      </p>
    </div>

    <div class="mt-auto flex items-center gap-1 py-2 pe-4 ps-2">
      <button
        type="button"
        :data-testid="`admin-menu-item-edit-${item.id}`"
        class="btn-ghost btn-icon"
        :title="t('common.edit')"
        :aria-label="t('common.edit')"
        @click="$emit('edit', item)"
      >
        <PencilIcon class="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        :data-testid="`admin-menu-item-delete-${item.id}`"
        class="btn-ghost btn-icon"
        :title="t('common.delete')"
        :aria-label="t('common.delete')"
        @click="$emit('delete', item)"
      >
        <TrashIcon class="h-4 w-4" aria-hidden="true" />
      </button>
      <span class="ms-auto flex items-center gap-2">
        <span v-if="item.isFeatured" class="badge">
          {{ t("menu.featured") }}
        </span>
        <span v-if="stateKey" :class="stateClass">{{ t(stateKey) }}</span>
        <input
          type="checkbox"
          role="switch"
          class="ui-switch ms-1"
          :checked="item.isAvailable"
          :title="t('menu.available')"
          :aria-label="`${item.name} ${t('menu.available')}`"
          :data-testid="`admin-menu-item-toggle-${item.id}`"
          @change="toggle"
        />
      </span>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import OptimizedImage from "@/components/OptimizedImage.vue";
import {
  PencilIcon,
  TrashIcon,
  EllipsisHorizontalIcon,
  StarIcon,
} from "@heroicons/vue/24/outline";
import { isOrderable } from "./availability";
import type { MenuItemData } from "@/composables/useMenuManagement";

const { t } = useI18n();
const { formatPrice } = useCurrency();

const props = defineProps<{
  item: MenuItemData;
  categoryName?: string;
  highlighted?: boolean;
  compact?: boolean;
}>();

const actionsOpen = ref(false);

// Only what differs from normal is said. Switched off and counted down to
// zero are different problems: the switch cannot fix the second one.
const stateKey = computed(() => {
  if (!props.item.isAvailable) return "menu.soldOut";
  return isOrderable(props.item) ? "" : "menu.outOfStock";
});
const stateClass = computed(() =>
  props.item.isAvailable ? "badge badge-warning" : "badge badge-danger",
);

const emit = defineEmits<{
  edit: [item: MenuItemData];
  "toggle-status": [item: MenuItemData];
  delete: [item: MenuItemData];
}>();

const toggle = (event: Event) => {
  // The item, not the DOM, says where the switch stands.
  (event.target as HTMLInputElement).checked = props.item.isAvailable;
  emit("toggle-status", props.item);
};
</script>
