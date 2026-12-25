<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("platform.title") }}</h1>
      <p>{{ t("platform.description") }}</p>
    </header>

    <dl v-if="!isLoading && !loadError" class="ui-stat-strip !grid-cols-3">
      <div class="ui-stat">
        <dt>{{ t("platform.totalRestaurants") }}</dt>
        <dd class="ui-stat-value">{{ restaurants.length }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("platform.active") }}</dt>
        <dd class="ui-stat-value">{{ activeCount }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("platform.inactive") }}</dt>
        <dd class="ui-stat-value">{{ restaurants.length - activeCount }}</dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div class="p-4">
        <div class="relative">
          <Search
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            v-model="search"
            type="search"
            :placeholder="t('platform.search')"
            :aria-label="t('platform.search')"
            class="w-full pl-10"
          />
        </div>
      </div>

      <div v-if="loadError" class="ui-empty-state" role="alert">
        <AlertTriangle aria-hidden="true" />
        <h2>{{ t("platform.loadFailed") }}</h2>
        <button
          type="button"
          class="btn-secondary mt-2"
          @click="fetchRestaurants"
        >
          {{ t("common.retry") }}
        </button>
      </div>

      <div
        v-else-if="isLoading"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-14" />
      </div>

      <div v-else-if="!visible.length" class="ui-empty-state">
        <Store aria-hidden="true" />
        <template v-if="search">
          <h2>{{ t("platform.noMatch") }}</h2>
          <button type="button" class="btn-secondary mt-2" @click="search = ''">
            {{ t("platform.clearSearch") }}
          </button>
        </template>
        <template v-else>
          <h2>{{ t("platform.noRestaurants") }}</h2>
          <p>{{ t("platform.noRestaurantsDesc") }}</p>
        </template>
      </div>

      <ul
        v-else
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="restaurant in visible"
          :key="restaurant.id"
          class="flex items-center gap-3 p-4"
        >
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2">
              <p class="text-sm font-semibold [overflow-wrap:anywhere]">
                {{ restaurant.name }}
              </p>
              <span
                class="badge"
                :class="restaurant.isActive !== false && 'badge-success'"
              >
                {{
                  restaurant.isActive !== false
                    ? t("platform.active")
                    : t("platform.inactive")
                }}
              </span>
            </div>
            <p
              v-if="restaurant.address"
              class="text-xs text-ios-secondary [overflow-wrap:anywhere]"
            >
              {{ restaurant.address }}
            </p>
          </div>
          <button
            type="button"
            class="btn-secondary btn-sm shrink-0"
            :data-testid="`platform-manage-${restaurant.id}`"
            @click="manageRestaurant(restaurant)"
          >
            {{ t("platform.manage") }}
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { api, unwrapApiList } from "@/services/api";
import { Search, Store, AlertTriangle } from "lucide-vue-next";

interface RestaurantItem {
  id: number | string;
  name: string;
  address?: string;
  isActive?: boolean;
}

const { t } = useI18n();
const router = useRouter();
const authStore = useAuthStore();

const restaurants = ref<RestaurantItem[]>([]);
const isLoading = ref(true);
const loadError = ref(false);
const search = ref("");

const visible = computed(() => {
  const term = search.value.trim().toLowerCase();
  return restaurants.value.filter((r) =>
    `${r.name} ${r.address ?? ""}`.toLowerCase().includes(term),
  );
});

const activeCount = computed(
  () => restaurants.value.filter((r) => r.isActive !== false).length,
);

const fetchRestaurants = async () => {
  isLoading.value = true;
  loadError.value = false;
  try {
    const response = await api.get<RestaurantItem[]>("/restaurants");
    if (response.data.success && response.data.data) {
      // Handle both direct array and nested {success, data: [...]} response formats
      const payload = response.data.data;
      restaurants.value = unwrapApiList<RestaurantItem>(payload);
    } else {
      loadError.value = true;
    }
  } catch (error) {
    console.error("Failed to fetch restaurants:", error);
    loadError.value = true;
  } finally {
    isLoading.value = false;
  }
};

const manageRestaurant = (restaurant: RestaurantItem) => {
  authStore.selectRestaurant(String(restaurant.id), restaurant.name);
  router.push("/dashboard");
};

onMounted(() => {
  fetchRestaurants();
});
</script>
