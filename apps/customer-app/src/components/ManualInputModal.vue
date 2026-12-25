<template>
  <AppDialog
    :open="show"
    :title="t('manualInput.title')"
    size="sm"
    form
    persistent
    @close="$emit('update:show', false)"
    @submit="handleConfirm"
  >
    <label for="restaurant-name" class="label">
      {{ t("manualInput.restaurantName") }}
    </label>
    <input
      id="restaurant-name"
      v-model="searchQuery"
      autofocus
      :aria-invalid="!!error"
      :aria-describedby="error ? 'restaurant-search-error' : undefined"
      data-testid="restaurant-search-input"
      type="search"
      enterkeyhint="search"
      :placeholder="t('manualInput.restaurantNamePlaceholder')"
      class="w-full"
      autocomplete="off"
      @input="selectedRestaurant = null"
    />
    <p
      v-if="error"
      id="restaurant-search-error"
      role="alert"
      class="ui-field-error"
    >
      {{ error }}
    </p>

    <div
      v-if="selectedRestaurant"
      class="mt-3 flex items-center gap-3 rounded-2xl bg-ios-blue-soft py-2 pl-3"
    >
      <CheckIcon class="h-5 w-5 shrink-0 text-ios-blue" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm font-semibold">
          {{ selectedRestaurant.name }}
        </p>
        <p
          v-if="publicDistrict(selectedRestaurant.district)"
          class="truncate text-xs text-ios-secondary"
        >
          {{ publicDistrict(selectedRestaurant.district) }}
        </p>
      </div>
      <button
        type="button"
        class="btn-ghost btn-icon"
        :aria-label="`${t('cart.remove')} ${selectedRestaurant.name}`"
        @click="resetForm"
      >
        <XMarkIcon class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>

    <p v-else-if="isSearching" class="mt-3 text-sm text-ios-secondary">
      {{ t("manualInput.searching") }}
    </p>

    <ul
      v-else-if="searchResults.length > 0"
      class="mt-2 divide-y divide-ios-separator"
    >
      <li v-for="restaurant in searchResults" :key="restaurant.restaurantId">
        <button
          type="button"
          data-testid="restaurant-search-result"
          class="flex min-h-14 w-full items-center gap-3 py-2 text-left"
          @click="selectRestaurant(restaurant)"
        >
          <img
            v-if="restaurant.imageUrl"
            :src="restaurant.imageUrl"
            alt=""
            class="h-10 w-10 shrink-0 rounded-xl object-cover"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-medium">
              {{ restaurant.name }}
            </span>
            <span
              v-if="publicDistrict(restaurant.district)"
              class="block truncate text-xs text-ios-secondary"
            >
              {{ publicDistrict(restaurant.district) }}
            </span>
          </span>
        </button>
      </li>
    </ul>

    <p
      v-else-if="!error && searchQuery.trim().length >= 2"
      class="mt-3 text-sm text-ios-secondary"
      role="status"
    >
      {{ t("manualInput.noResults") }}
    </p>

    <p class="mt-4 text-xs text-ios-secondary">
      <span class="font-semibold">{{ t("manualInput.helpTitle") }}</span>
      {{ t("manualInput.helpDesc") }}
    </p>

    <template #footer>
      <button
        type="button"
        class="btn-secondary"
        :disabled="loading"
        @click="$emit('update:show', false)"
      >
        {{ t("common.cancel") }}
      </button>
      <button
        type="submit"
        data-testid="confirm-manual-input-btn"
        class="btn-primary"
        :disabled="!selectedRestaurant || loading"
      >
        {{ loading ? t("manualInput.verifying") : t("common.confirm") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { CheckIcon, XMarkIcon } from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useI18n } from "@/composables/useI18n";
import { menuApi } from "@/services/menuApi";

const { t } = useI18n();

interface RestaurantResult {
  restaurantId: string;
  name: string;
  type: string | null;
  district: string | null;
  imageUrl: string | null;
}

// Props
const props = defineProps<{
  show: boolean;
  loading?: boolean;
}>();

// Emits
const emits = defineEmits<{
  "update:show": [value: boolean];
  "restaurant-selected": [data: { restaurantId: string }];
}>();

function publicDistrict(district: string | null): string | null {
  const value = district?.trim();
  return value && !value.toLowerCase().startsWith("onboarding-") ? value : null;
}

// State
const searchQuery = ref("");
const searchResults = ref<RestaurantResult[]>([]);
const selectedRestaurant = ref<RestaurantResult | null>(null);
const isSearching = ref(false);
const error = ref("");

watch(
  () => (selectedRestaurant.value ? "" : searchQuery.value),
  (value, _, onCleanup) => {
    const query = value.trim();
    error.value = "";
    searchResults.value = [];
    isSearching.value = query.length >= 2;
    if (!isSearching.value) return;

    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const results = await menuApi.searchRestaurants(query);
        if (!stale) searchResults.value = results;
      } catch {
        if (!stale) error.value = t("messages.networkError");
      } finally {
        if (!stale) isSearching.value = false;
      }
    }, 300);
    onCleanup(() => {
      clearTimeout(timer);
      stale = true;
    });
  },
);

const selectRestaurant = (restaurant: RestaurantResult) => {
  selectedRestaurant.value = restaurant;
  searchQuery.value = restaurant.name;
  error.value = "";
};

// Methods
const handleConfirm = () => {
  if (!selectedRestaurant.value) {
    error.value = t("manualInput.restaurantRequired");
    return;
  }

  emits("restaurant-selected", {
    restaurantId: selectedRestaurant.value.restaurantId,
  });
  emits("update:show", false);
};

// 重置表單
const resetForm = () => {
  searchQuery.value = "";
  searchResults.value = [];
  selectedRestaurant.value = null;
  isSearching.value = false;
  error.value = "";
};

watch(
  () => props.show,
  (show) => {
    if (!show) resetForm();
  },
);
</script>
