<template>
  <div v-if="authStore.isAdminRole" ref="selectorRef" class="relative min-w-0">
    <button
      type="button"
      class="btn-secondary w-full"
      :aria-expanded="isOpen"
      @click="toggleDropdown"
    >
      <Store class="hidden h-4 w-4 text-ios-secondary sm:block" />
      <span class="min-w-0 max-w-32 truncate">
        {{ authStore.selectedRestaurantName || t("platform.selectRestaurant") }}
      </span>
      <ChevronDown class="h-4 w-4 shrink-0 text-ios-secondary" />
    </button>

    <div v-if="isOpen" class="ui-menu absolute right-0 z-50 mt-1 w-72">
      <input
        v-model="searchText"
        type="search"
        :aria-label="t('platform.searchRestaurants')"
        :placeholder="t('platform.searchRestaurants')"
        class="input mb-1.5"
      />
      <div class="max-h-72 overflow-y-auto">
        <p
          v-if="isLoadingList || filteredRestaurants.length === 0"
          class="px-4 py-3 text-center text-sm text-ios-secondary"
        >
          {{ t(isLoadingList ? "platform.loading" : "platform.noResults") }}
        </p>
        <button
          v-for="restaurant in filteredRestaurants"
          v-else
          :key="restaurant.id"
          type="button"
          class="ui-menu-item justify-between"
          :aria-current="authStore.restaurantId === String(restaurant.id)"
          @click="handleSelect(restaurant)"
        >
          <span class="truncate">{{ restaurant.name }}</span>
          <span v-if="restaurant.isActive === false" class="badge">
            {{ t("platform.inactive") }}
          </span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { api, unwrapApiList } from "@/services/api";
import { Store, ChevronDown } from "lucide-vue-next";

interface RestaurantItem {
  id: number | string;
  name: string;
  isActive?: boolean;
}

const { t } = useI18n();
const router = useRouter();
const authStore = useAuthStore();

const isOpen = ref(false);
const searchText = ref("");
const restaurants = ref<RestaurantItem[]>([]);
const isLoadingList = ref(false);
const selectorRef = ref<HTMLElement | null>(null);

const filteredRestaurants = computed(() => {
  if (!searchText.value) return restaurants.value;
  const query = searchText.value.toLowerCase();
  return restaurants.value.filter((r) => r.name.toLowerCase().includes(query));
});

const toggleDropdown = () => {
  isOpen.value = !isOpen.value;
  if (isOpen.value && restaurants.value.length === 0) {
    fetchRestaurants();
  }
};

const fetchRestaurants = async () => {
  isLoadingList.value = true;
  try {
    const response = await api.get<RestaurantItem[]>("/restaurants");
    if (response.data.success && response.data.data) {
      // Handle both direct array and nested {success, data: [...]} response formats
      const payload = response.data.data;
      restaurants.value = unwrapApiList<RestaurantItem>(payload);
    }
  } catch (error) {
    console.error("Failed to fetch restaurants:", error);
  } finally {
    isLoadingList.value = false;
  }
};

const handleSelect = (restaurant: RestaurantItem) => {
  authStore.selectRestaurant(String(restaurant.id), restaurant.name);
  isOpen.value = false;
  searchText.value = "";
  router.push("/dashboard");
};

const handleClickOutside = (event: Event) => {
  if (selectorRef.value && !selectorRef.value.contains(event.target as Node)) {
    isOpen.value = false;
  }
};

onMounted(() => {
  document.addEventListener("click", handleClickOutside);
});

onUnmounted(() => {
  document.removeEventListener("click", handleClickOutside);
});
</script>
