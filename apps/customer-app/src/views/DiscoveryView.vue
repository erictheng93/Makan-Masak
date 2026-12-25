<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('discovery.title')" wide @back="$router.back()">
      <template #actions>
        <router-link
          to="/markets"
          data-testid="discovery-market-directory-link"
          class="btn-ghost btn-sm shrink-0"
        >
          {{ t("markets.directory.title") }}
        </router-link>
      </template>
    </AppBar>

    <main
      class="mx-auto w-full max-w-lg space-y-4 px-4 py-4 md:max-w-3xl md:px-6 lg:max-w-6xl lg:px-8"
    >
      <SearchBar
        v-model="store.searchQuery"
        :keywords="store.popularKeywords"
        @search="searchAndSync($event)"
        @clear="clearSearchAndSync"
      />

      <div class="flex flex-wrap items-center gap-2">
        <FilterPanel
          :filters="store.filters"
          :cities="cities"
          :districts="districts"
          :categories="categoryOptions"
          :service-types="serviceTypeOptions"
          @update:filters="updateFiltersAndSync($event)"
        />
        <div
          v-if="marketOptions.length > 0"
          role="group"
          :aria-label="t('discovery.chooseMarket')"
          class="ui-tabs min-w-0 flex-shrink"
        >
          <button
            v-for="market in marketOptions"
            :key="market.id"
            type="button"
            data-testid="discovery-market-chip"
            :aria-pressed="isSelectedMarket(market)"
            @click="toggleMarketFilter(market)"
          >
            {{ market.name }}
          </button>
        </div>
      </div>

      <div
        v-if="store.error"
        role="alert"
        class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
      >
        <p class="text-sm text-ios-red">{{ t(store.error) }}</p>
        <button type="button" class="btn-secondary" @click="retryDiscovery">
          {{ t("common.retry") }}
        </button>
      </div>

      <!-- Results stay on screen while the next ones load. -->
      <div
        v-if="store.loading && !hasRows"
        data-testid="discovery-skeleton"
        aria-busy="true"
        :aria-label="t('markets.common.loading')"
        class="space-y-3"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-24"></div>
      </div>

      <template v-else-if="store.isSearchMode && hasRows">
        <p class="text-sm text-ios-secondary" role="status">
          {{ tWithParams("discovery.resultsCount", { count: store.total }) }}
        </p>
        <ResultList>
          <DishResultCard
            v-for="dish in store.dishResults"
            :key="dish.menuItemId"
            :dish="dish"
            @select="onDishSelect"
            @takeaway="onDishTakeaway"
          />
          <article
            v-for="service in store.serviceResults"
            :key="service.serviceItemId"
            class="flex flex-col gap-2 p-4"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <h3 class="font-semibold leading-snug">{{ service.name }}</h3>
                <p class="text-sm text-ios-secondary">
                  {{ service.restaurantName }}
                </p>
              </div>
              <span
                v-if="servicePriceLabel(service)"
                class="shrink-0 font-semibold tabular-nums"
              >
                {{ servicePriceLabel(service) }}
              </span>
            </div>
            <p
              v-if="service.description"
              class="line-clamp-2 text-sm text-ios-secondary"
            >
              {{ service.description }}
            </p>
            <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span class="badge">{{ t("markets.search.serviceTag") }}</span>
              <span class="text-xs text-ios-secondary">
                {{ serviceOpeningHoursLabel(service) }}
              </span>
              <span
                v-if="service.tags.length > 0"
                class="text-xs text-ios-secondary"
              >
                {{ service.tags.slice(0, 4).join(" · ") }}
              </span>
            </p>
            <RouterLink
              v-if="serviceMarketContextUrl(service)"
              :to="serviceMarketContextUrl(service)"
              data-testid="service-market-link"
              class="ui-link inline-flex min-h-11 flex-wrap items-center gap-x-1 self-start"
            >
              {{ serviceStallLabel(service, true) }}
            </RouterLink>
            <p
              v-else-if="serviceStallLabel(service)"
              class="text-xs text-ios-secondary"
            >
              {{ serviceStallLabel(service) }}
            </p>
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="select-service"
                class="btn-secondary btn-sm"
                @click="onServiceSelect(service)"
              >
                {{ t("markets.common.viewServices") }}
              </button>
              <button
                v-if="service.requiresBooking"
                type="button"
                data-testid="discovery-service-booking"
                class="btn-ghost btn-sm"
                @click="onServiceBooking(service)"
              >
                {{ t("markets.search.bookDirect") }}
              </button>
              <a
                v-else-if="safeExternalHref(service.bookingUrl)"
                :href="safeExternalHref(service.bookingUrl)!"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="discovery-service-booking-url"
                class="btn-ghost btn-sm"
              >
                {{ t("markets.search.openBooking") }}
              </a>
            </div>
          </article>
        </ResultList>
      </template>

      <template v-else-if="!store.isSearchMode && hasRows">
        <section v-if="popularDishes.length > 0" class="space-y-2">
          <h2 class="text-base font-semibold">
            {{ t("discovery.popularDishes") }}
          </h2>
          <ResultList>
            <DishResultCard
              v-for="dish in popularDishes"
              :key="dish.menuItemId"
              :dish="dish"
              @select="onDishSelect"
              @takeaway="onDishTakeaway"
            />
          </ResultList>
        </section>
        <section v-if="shops.length > 0" class="space-y-2">
          <h2 class="text-base font-semibold">
            {{
              store.restaurantResults.length > 0
                ? t("discovery.restaurants")
                : t("discovery.popularRestaurants")
            }}
          </h2>
          <ResultList>
            <RestaurantCard
              v-for="r in shops"
              :key="r.restaurantId"
              :restaurant="r"
              @select="onRestaurantSelect"
              @takeaway="onRestaurantTakeaway"
              @reserve="onRestaurantReservation"
            />
          </ResultList>
        </section>
      </template>

      <div
        v-else-if="!store.error && (store.searchQuery || hasFilters)"
        class="ui-panel ui-empty-state"
      >
        <MagnifyingGlassIcon aria-hidden="true" />
        <h2>
          {{
            store.searchQuery
              ? tWithParams("discovery.noResultsFor", {
                  query: store.searchQuery,
                })
              : t("discovery.noResults")
          }}
        </h2>
        <button
          type="button"
          class="btn-secondary mt-2"
          data-testid="discovery-clear-filters"
          @click="clearDiscoveryFilters"
        >
          {{ t("markets.common.clearFilters") }}
        </button>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { MagnifyingGlassIcon } from "@heroicons/vue/24/outline";
import AppBar from "@/components/AppBar.vue";
import ResultList from "@/components/discovery/ResultList.vue";
import { useI18n } from "@/composables/useI18n";
import { useDiscoveryStore } from "@/stores/discovery";
import SearchBar from "@/components/discovery/SearchBar.vue";
import FilterPanel from "@/components/discovery/FilterPanel.vue";
import DishResultCard from "@/components/discovery/DishResultCard.vue";
import RestaurantCard from "@/components/discovery/RestaurantCard.vue";
import type {
  DishSearchResult,
  RestaurantListItem,
  SearchFilters,
  ServiceSearchResult,
  ServiceTypeFacet,
} from "@/services/discoveryApi";
import { discoveryApi } from "@/services/discoveryApi";
import { marketsApi, type MarketListItem } from "@/services/marketsApi";
import {
  shopMenuItemQuery,
  shopMenuReturnQuery,
  shopMenuServiceQuery,
} from "@/utils/shopMenuDeepLink";
import { useCurrency } from "@/composables/useCurrency";
import { safeExternalHref } from "@/utils/safeExternalHref";

const { t, tWithParams } = useI18n();
const router = useRouter();
const toast = useToast();
const route = useRoute();
const store = useDiscoveryStore();
const { formatPriceIn } = useCurrency();
const marketOptions = ref<MarketListItem[]>([]);
const marketAreas = ref<{ city: string; districts: string[] }[]>([]);
const categoryOptions = ref<string[]>([]);
const serviceTypeOptions = ref<ServiceTypeFacet[]>([]);

const selectedMarket = computed(() => {
  const { marketId, marketSlug } = store.filters;
  return marketOptions.value.find(
    (market) =>
      (marketSlug && market.slug === marketSlug) ||
      (marketId && market.id === marketId),
  );
});
const selectedMarketName = computed(() => {
  return selectedMarket.value?.name ?? "";
});
const selectedCity = computed(() => store.filters.city);
const cities = computed(() => marketAreas.value.map((area) => area.city));
const districts = computed(() => {
  const areas = selectedCity.value
    ? marketAreas.value.filter((area) => area.city === selectedCity.value)
    : marketAreas.value;

  return Array.from(new Set(areas.flatMap((area) => area.districts))).sort(
    (left, right) => left.localeCompare(right, "zh-Hant"),
  );
});

const hasFilters = computed(() => Object.values(store.filters).some(Boolean));
// Unfiltered popular picks only stand in while nothing narrows the list.
const popularDishes = computed(() =>
  store.hasResults || hasFilters.value ? [] : store.popularDishes.slice(0, 5),
);
const shops = computed(() => {
  if (store.restaurantResults.length > 0) return store.restaurantResults;
  return store.hasResults || hasFilters.value ? [] : store.popularRestaurants;
});
const hasRows = computed(() =>
  store.isSearchMode
    ? store.dishResults.length + store.serviceResults.length > 0
    : popularDishes.value.length + shops.value.length > 0,
);

function onDishSelect(dish: DishSearchResult) {
  router.push({
    name: "ShopMenu",
    params: { restaurantId: dish.restaurantId },
    query: {
      ...shopMenuItemQuery(dish),
      ...shopMenuReturnQuery({
        path: route.fullPath,
        label: discoveryReturnLabel.value,
      }),
    },
  });
}

function onRestaurantSelect(restaurant: RestaurantListItem) {
  router.push({
    name: "ShopMenu",
    params: { restaurantId: restaurant.restaurantId },
    query: shopMenuReturnQuery({
      path: route.fullPath,
      label: discoveryReturnLabel.value,
    }),
  });
}

function onRestaurantReservation(restaurant: RestaurantListItem) {
  router.push({
    name: "Reservation",
    params: { restaurantId: restaurant.restaurantId },
  });
}

function onServiceSelect(service: ServiceSearchResult) {
  router.push({
    name: "ShopMenu",
    params: { restaurantId: service.restaurantId },
    query: {
      ...shopMenuServiceQuery(service),
      ...shopMenuReturnQuery({
        path: route.fullPath,
        label: discoveryReturnLabel.value,
      }),
    },
  });
}

function onServiceBooking(service: ServiceSearchResult) {
  router.push({
    name: "ServiceBooking",
    params: {
      restaurantId: service.restaurantId,
      serviceItemId: String(service.serviceItemId),
    },
  });
}

const discoveryReturnLabel = computed(
  () => selectedMarketName.value || t("discovery.searchResults"),
);

function servicePriceLabel(service: ServiceSearchResult) {
  if (service.priceLabel) return service.priceLabel;
  if (typeof service.priceCents === "number") {
    // Service results span restaurants: price each in its own currency.
    return formatPriceIn(service.priceCents / 100, service.currency);
  }
  return "";
}

function serviceStallLabel(service: ServiceSearchResult, inMarket = false) {
  const vendor = service.marketVendor;
  return [
    inMarket
      ? tWithParams("discovery.atMarket", { name: vendor?.marketName ?? "" })
      : "",
    vendor?.stallNumber
      ? tWithParams("markets.common.stallWithNumber", {
          number: vendor.stallNumber,
        })
      : "",
    vendor?.locationLabel,
  ]
    .filter(Boolean)
    .join(" · ");
}

function serviceOpeningHoursLabel(service: ServiceSearchResult) {
  if (service.openingHoursStatus === "unavailable") {
    return t("discovery.hoursUnavailable");
  }
  return service.isOpen ? t("discovery.open") : t("discovery.closed");
}

function serviceMarketContextUrl(service: ServiceSearchResult) {
  const marketVendor = service.marketVendor;
  if (!marketVendor?.marketName) return "";
  return (
    marketVendor.marketUrl ||
    (marketVendor.marketSlug ? `/markets/${marketVendor.marketSlug}` : "")
  );
}

function firstQueryString(value: unknown) {
  if (Array.isArray(value)) {
    return value.find((item) => typeof item === "string") ?? "";
  }
  return typeof value === "string" ? value : "";
}

function queryBoolean(value: unknown) {
  const rawValue = firstQueryString(value);
  if (rawValue === "true") return true;
  if (rawValue === "false") return false;
  return undefined;
}

function isServiceType(
  value: string,
): value is NonNullable<SearchFilters["serviceType"]> {
  return [
    "general",
    "booking",
    "pickup",
    "delivery",
    "consultation",
    "rental",
    "activity",
  ].includes(value);
}

function filtersFromRouteQuery() {
  const serviceType = firstQueryString(route.query.serviceType);
  const marketSlug = firstQueryString(route.query.marketSlug) || undefined;
  return {
    city: firstQueryString(route.query.city) || undefined,
    district: firstQueryString(route.query.district) || undefined,
    marketId: marketSlug
      ? undefined
      : firstQueryString(route.query.marketId) || undefined,
    marketSlug,
    categoryName: firstQueryString(route.query.categoryName) || undefined,
    serviceType: isServiceType(serviceType) ? serviceType : undefined,
    openNow: queryBoolean(route.query.openNow),
    takeaway: queryBoolean(route.query.takeaway),
    delivery: queryBoolean(route.query.delivery),
  };
}

function queryFromFilters(filters = store.filters, query = store.searchQuery) {
  return {
    ...(filters.city ? { city: filters.city } : {}),
    ...(filters.district ? { district: filters.district } : {}),
    ...(filters.marketSlug
      ? { marketSlug: filters.marketSlug }
      : filters.marketId
        ? { marketId: filters.marketId }
        : {}),
    ...(filters.categoryName ? { categoryName: filters.categoryName } : {}),
    ...(filters.serviceType ? { serviceType: filters.serviceType } : {}),
    ...(filters.openNow ? { openNow: "true" } : {}),
    ...(filters.takeaway ? { takeaway: "true" } : {}),
    ...(filters.delivery ? { delivery: "true" } : {}),
    ...(query.trim() ? { q: query.trim() } : {}),
  };
}

function syncUrl(filters = store.filters, query = store.searchQuery) {
  router.replace({ query: queryFromFilters(filters, query) });
}

function hasDiscoverySearchScope(filters: SearchFilters, query: string) {
  return Boolean(
    query.trim() ||
    filters.marketId ||
    filters.marketSlug ||
    filters.categoryName ||
    filters.city ||
    filters.district ||
    filters.serviceType,
  );
}

function searchAndSync(query: string) {
  store.searchDishes(query);
  syncUrl(store.filters, query);
}

function retryDiscovery() {
  const retryPopular =
    store.popularLoadFailed || store.error === "discovery.popularFailed";
  const retryResults =
    store.resultsLoadFailed ||
    (store.error !== null && store.error !== "discovery.popularFailed");
  if (retryPopular) store.loadPopular();
  if (retryResults) {
    if (store.isSearchMode) store.searchDishes(store.searchQuery);
    else store.browseRestaurants();
  }
}

function clearSearchAndSync() {
  store.clearSearch();
  syncUrl(store.filters, "");
}

function clearDiscoveryFilters() {
  store.filters = {};
  store.clearSearch();
  store.browseRestaurants();
  syncUrl({}, "");
}

function updateFiltersAndSync(filters: SearchFilters) {
  const nextFilters = { ...store.filters, ...filters };
  store.updateFilters(filters);
  syncUrl(nextFilters, store.searchQuery);
}

// One request at a time: a second tap must not push the page twice.
let startingTakeaway = false;

async function startTakeaway(
  restaurantId: string,
  query: Record<string, string> = {},
) {
  if (startingTakeaway) return;
  startingTakeaway = true;
  try {
    const result = await discoveryApi.getTakeawayEligibility(restaurantId);
    if (!result.eligible) {
      toast.error(t("discovery.takeawayUnavailable"));
      return;
    }
    router.push({
      name: "OrderTypeLanding",
      params: { restaurantId },
      query: { qr: result.shopQrCode, ...query },
    });
  } catch (error) {
    console.error("Failed to start takeaway:", error);
    toast.error(t("discovery.takeawayUnavailable"));
  } finally {
    startingTakeaway = false;
  }
}

function onDishTakeaway(dish: DishSearchResult) {
  startTakeaway(dish.restaurantId, shopMenuItemQuery(dish));
}

function onRestaurantTakeaway(restaurant: RestaurantListItem) {
  startTakeaway(restaurant.restaurantId);
}

function isSelectedMarket(market: MarketListItem) {
  return store.filters.marketSlug
    ? store.filters.marketSlug === market.slug
    : store.filters.marketId === market.id;
}

function toggleMarketFilter(market: MarketListItem) {
  const isSelected = isSelectedMarket(market);
  updateFiltersAndSync({
    marketId: undefined,
    marketSlug: isSelected ? undefined : market.slug,
  });
}

async function loadMarketOptions() {
  const [marketsOutcome, areasOutcome] = await Promise.allSettled([
    marketsApi.listMarkets({ limit: 20 }),
    marketsApi.listAreas(),
  ]);

  if (marketsOutcome.status === "fulfilled") {
    marketOptions.value = marketsOutcome.value.markets;
  } else {
    console.error("Failed to load discovery markets:", marketsOutcome.reason);
  }

  if (areasOutcome.status === "fulfilled") {
    marketAreas.value = areasOutcome.value.areas;
  } else {
    console.error(
      "Failed to load discovery market areas:",
      areasOutcome.reason,
    );
  }

  await loadSelectedMarketOption();
}

async function loadSelectedMarketOption() {
  const marketSlug = store.filters.marketSlug;
  if (
    !marketSlug ||
    marketOptions.value.some((market) => market.slug === marketSlug)
  ) {
    return;
  }

  try {
    const response = await marketsApi.getMarket(marketSlug);
    marketOptions.value = [response.market, ...marketOptions.value];
  } catch (error) {
    console.error("Failed to load selected discovery market:", error);
  }
}

async function loadCategoryOptions() {
  try {
    const response = await discoveryApi.listCategories({
      city: store.filters.city,
      district: store.filters.district,
      marketId: store.filters.marketSlug ? undefined : store.filters.marketId,
      marketSlug: store.filters.marketSlug,
      takeaway: store.filters.takeaway,
      delivery: store.filters.delivery,
    });
    categoryOptions.value = response.categories;
  } catch (error) {
    console.error("Failed to load discovery categories:", error);
  }
}

async function loadServiceTypeOptions() {
  try {
    const response = await discoveryApi.listServiceTypes({
      city: store.filters.city,
      district: store.filters.district,
      marketId: store.filters.marketSlug ? undefined : store.filters.marketId,
      marketSlug: store.filters.marketSlug,
      takeaway: store.filters.takeaway,
      delivery: store.filters.delivery,
    });
    serviceTypeOptions.value = response.serviceTypes;
  } catch (error) {
    console.error("Failed to load discovery service types:", error);
    serviceTypeOptions.value = [];
  }
}

onMounted(() => {
  store.loadPopular();
  const initialFilters = filtersFromRouteQuery();
  const initialQuery = firstQueryString(route.query.q);
  const hasInitialFilters = Object.values(initialFilters).some(
    (value) => value !== undefined,
  );

  if (hasInitialFilters) {
    store.filters = initialFilters;
  }
  if (initialQuery) {
    store.searchQuery = initialQuery;
  }

  if (hasDiscoverySearchScope(initialFilters, initialQuery)) {
    store.searchDishes(initialQuery);
  } else {
    store.browseRestaurants();
  }
  loadMarketOptions();
  loadCategoryOptions();
  loadServiceTypeOptions();
});

watch(
  () => [
    store.filters.city,
    store.filters.district,
    store.filters.marketId,
    store.filters.marketSlug,
    store.filters.takeaway,
    store.filters.delivery,
  ],
  () => {
    loadCategoryOptions();
    loadServiceTypeOptions();
  },
);
</script>
