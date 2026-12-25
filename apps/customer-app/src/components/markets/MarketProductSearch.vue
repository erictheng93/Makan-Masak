<template>
  <section class="space-y-3">
    <h2
      data-testid="market-product-search-title"
      class="text-base font-semibold"
    >
      {{ t("markets.search.title") }}
    </h2>
    <!-- The market page's shortcuts into this search. -->
    <slot />

    <form class="space-y-2" @submit.prevent="submitSearch">
      <div class="relative">
        <input
          v-model="query"
          data-testid="market-product-search-input"
          type="search"
          class="w-full !pr-12"
          :aria-label="t('markets.search.placeholder')"
          :placeholder="t('markets.search.placeholder')"
        />
        <button
          type="submit"
          class="btn-ghost btn-icon absolute right-0 top-1/2 -translate-y-1/2"
          :aria-label="t('markets.common.search')"
          :disabled="!canSearch"
        >
          <MagnifyingGlassIcon aria-hidden="true" />
        </button>
      </div>

      <div data-testid="market-result-kind-control" class="ui-tabs">
        <button
          v-for="option in resultKindOptions"
          :key="option.value"
          type="button"
          :data-testid="`market-result-kind-${option.value}`"
          :aria-pressed="resultKind === option.value"
          @click="selectResultKind(option.value)"
        >
          {{ option.label }}
        </button>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn-secondary btn-sm"
          data-testid="market-product-filter-toggle"
          :aria-expanded="filtersOpen"
          aria-controls="market-product-filters"
          @click="filtersOpen = !filtersOpen"
        >
          <AdjustmentsHorizontalIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("discovery.filters") }}
        </button>
        <select
          v-if="resultKind !== 'vendor'"
          v-model="sortBy"
          data-testid="market-product-sort-select"
          :aria-label="
            tWithParams('markets.search.filterSort', { value: '' }).trim()
          "
          @change="searchIfReady"
        >
          <option value="relevance">
            {{ t("markets.search.sort.relevance") }}
          </option>
          <option value="price_asc">
            {{ t("markets.search.sort.price_asc") }}
          </option>
          <option value="price_desc">
            {{ t("markets.search.sort.price_desc") }}
          </option>
          <option value="popular">
            {{ t("markets.search.sort.popular") }}
          </option>
          <option value="open_now">
            {{ t("markets.search.sort.open_now") }}
          </option>
          <option v-if="userLocation" value="distance">
            {{ t("markets.search.sort.distance") }}
          </option>
        </select>
      </div>

      <div
        v-show="filtersOpen"
        id="market-product-filters"
        class="flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          data-testid="market-product-takeaway-filter"
          class="btn-secondary btn-sm"
          :aria-pressed="takeawayOnly"
          @click="
            takeawayOnly = !takeawayOnly;
            onFulfillmentFilterChange();
          "
        >
          {{ t("markets.search.takeawayOnly") }}
        </button>
        <button
          type="button"
          data-testid="market-product-delivery-filter"
          class="btn-secondary btn-sm"
          :aria-pressed="deliveryOnly"
          @click="
            deliveryOnly = !deliveryOnly;
            onFulfillmentFilterChange();
          "
        >
          {{ t("markets.search.deliveryOnly") }}
        </button>
        <button
          type="button"
          data-testid="market-product-use-location"
          class="btn-secondary btn-sm"
          :disabled="locating"
          @click="useCurrentLocation"
        >
          <MapPinIcon class="h-4 w-4" aria-hidden="true" />
          {{
            locating
              ? t("markets.common.locating")
              : t("markets.common.nearest")
          }}
        </button>
        <select
          v-if="
            resultKind !== 'service' &&
            resultKind !== 'vendor' &&
            categoryOptions.length > 0
          "
          v-model="selectedCategory"
          data-testid="market-product-category-select"
          :aria-label="t('markets.search.allCategories')"
          @change="searchIfReady"
        >
          <option value="">{{ t("markets.search.allCategories") }}</option>
          <option
            v-for="category in categoryOptions"
            :key="category"
            :value="category"
          >
            {{ category }}
          </option>
        </select>
        <select
          v-if="
            (resultKind === 'all' || resultKind === 'service') &&
            serviceTypeOptions.length > 0
          "
          v-model="selectedServiceType"
          data-testid="market-service-type-select"
          :aria-label="t('markets.search.allServices')"
          @change="onServiceTypeChange"
        >
          <option value="">{{ t("markets.search.allServices") }}</option>
          <option
            v-for="option in serviceTypeOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }} {{ option.count }}
          </option>
        </select>
      </div>
    </form>

    <div
      v-if="hasActiveFilters"
      data-testid="market-product-search-summary"
      class="flex flex-wrap items-center gap-2"
    >
      <span v-for="label in activeFilterLabels" :key="label" class="badge">
        {{ label }}
      </span>
      <button
        type="button"
        data-testid="market-product-clear-filters"
        class="btn-ghost btn-sm"
        @click="clearFilters"
      >
        {{ t("markets.common.clearFilters") }}
      </button>
    </div>

    <div
      v-if="error"
      role="alert"
      class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
    >
      <p class="text-sm text-ios-red">{{ error }}</p>
      <button type="button" class="btn-secondary" @click="submitSearch">
        {{ t("common.retry") }}
      </button>
    </div>

    <!-- Results stay on screen while the next ones load. -->
    <div
      v-if="loading && combinedResultCount === 0"
      aria-busy="true"
      :aria-label="t('markets.search.searching')"
      class="space-y-3"
    >
      <div v-for="n in 3" :key="n" class="ui-skeleton h-24"></div>
    </div>
    <div
      v-else-if="hasSearched && combinedResultCount === 0 && !error"
      data-testid="market-product-empty-state"
      class="ui-panel ui-empty-state"
    >
      <MagnifyingGlassIcon aria-hidden="true" />
      <h3>{{ emptyStateTitle }}</h3>
      <p>{{ emptyStateDescription }}</p>
      <div class="mt-2 flex flex-wrap justify-center gap-2">
        <button
          v-if="resultKind !== 'vendor'"
          type="button"
          data-testid="market-empty-browse-vendors"
          class="btn-secondary btn-sm"
          @click="browseFallback('vendor')"
        >
          {{ t("markets.search.viewVendorList") }}
        </button>
        <button
          v-if="resultKind !== 'service'"
          type="button"
          data-testid="market-empty-browse-services"
          class="btn-secondary btn-sm"
          @click="browseFallback('service')"
        >
          {{ t("markets.search.viewAvailableServices") }}
        </button>
      </div>
    </div>
    <template v-else-if="combinedResultCount > 0">
      <p class="text-sm text-ios-secondary" role="status">
        {{
          tWithParams("markets.search.resultCount", {
            shown: combinedResultCount,
            total: combinedTotal,
          })
        }}
      </p>
      <ResultList>
        <article
          v-for="vendor in vendorResults"
          :key="vendor.restaurantId"
          class="flex flex-col gap-2 p-4"
        >
          <div>
            <h3 class="font-semibold leading-snug">{{ vendor.name }}</h3>
            <p class="text-sm text-ios-secondary">
              {{ vendorMeta(vendor) }}
            </p>
          </div>
          <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span class="badge">{{ t("markets.search.vendorTag") }}</span>
            <span class="badge" :class="{ 'badge-success': vendor.isOpen }">
              {{
                vendor.isOpen
                  ? t("markets.common.open")
                  : t("markets.common.closed")
              }}
            </span>
            <span
              class="flex flex-wrap gap-x-2 text-xs text-ios-secondary"
              :data-testid="`vendor-result-services-${vendor.restaurantId}`"
            >
              <span v-if="vendor.supportsTakeaway">{{
                t("markets.common.takeawayAvailable")
              }}</span>
              <span v-if="vendor.supportsDelivery">{{
                t("markets.common.deliveryAvailable")
              }}</span>
            </span>
            <span
              data-testid="vendor-result-access"
              class="flex flex-wrap gap-x-2 text-xs text-ios-secondary"
            >
              <span>{{
                (vendor.availableMenuItemCount ?? 0) > 0
                  ? tWithParams("markets.common.menuItemCount", {
                      count: vendor.availableMenuItemCount,
                    })
                  : t("markets.common.noMenuItems")
              }}</span>
              <span>{{
                (vendor.publicServiceItemCount ?? 0) > 0
                  ? tWithParams("markets.common.serviceCount", {
                      count: vendor.publicServiceItemCount,
                    })
                  : t("markets.common.noServices")
              }}</span>
            </span>
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              v-if="(vendor.availableMenuItemCount ?? 0) > 0"
              type="button"
              data-testid="vendor-result-open-menu"
              class="btn-secondary btn-sm"
              @click="$emit('selectVendor', vendor)"
            >
              {{ t("markets.common.viewMenu") }}
            </button>
            <button
              v-if="(vendor.publicServiceItemCount ?? 0) > 0"
              type="button"
              data-testid="vendor-result-open-services"
              class="btn-secondary btn-sm"
              @click="$emit('selectVendorServices', vendor)"
            >
              {{ t("markets.common.viewServices") }}
            </button>
          </div>
        </article>
        <DishResultCard
          v-for="dish in results"
          :key="dish.menuItemId"
          :dish="dish"
          hide-market
          @select="$emit('select', dish)"
          @takeaway="$emit('takeaway', dish)"
        />
        <article
          v-for="service in serviceResults"
          :key="service.serviceItemId"
          class="flex flex-col gap-2 p-4"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h3 class="font-semibold leading-snug">{{ service.name }}</h3>
              <p class="text-sm text-ios-secondary">
                {{ serviceMeta(service) }}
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
              {{
                service.isOpen
                  ? t("markets.search.openNow")
                  : t("markets.search.closedNow")
              }}
            </span>
            <span
              v-if="service.tags.length > 0"
              class="text-xs text-ios-secondary"
            >
              {{ service.tags.slice(0, 4).join(" · ") }}
            </span>
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="service-result-open"
              class="btn-secondary btn-sm"
              @click="$emit('selectService', service)"
            >
              {{ t("markets.common.viewServices") }}
            </button>
            <button
              v-if="service.requiresBooking"
              type="button"
              data-testid="service-result-booking"
              class="btn-ghost btn-sm"
              @click="openServiceBooking(service)"
            >
              {{ t("markets.search.bookDirect") }}
            </button>
            <a
              v-else-if="safeExternalHref(service.bookingUrl)"
              :href="safeExternalHref(service.bookingUrl)!"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="service-result-booking-url"
              class="btn-ghost btn-sm"
            >
              {{ t("markets.search.openBooking") }}
            </a>
          </div>
        </article>
      </ResultList>
      <button
        v-if="hasMoreResults"
        type="button"
        data-testid="market-product-load-more"
        class="btn-secondary w-full"
        :disabled="loading"
        @click="loadMore"
      >
        {{
          loading ? t("markets.common.loading") : t("markets.common.loadMore")
        }}
      </button>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import {
  AdjustmentsHorizontalIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
} from "@heroicons/vue/24/outline";
import ResultList from "@/components/discovery/ResultList.vue";
import DishResultCard from "@/components/discovery/DishResultCard.vue";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import {
  discoveryApi,
  type DishSearchResult,
  type MarketSearchScopeMetadata,
  type RestaurantListItem,
  type ServiceTypeFacet,
  type ServiceSearchResult,
} from "@/services/discoveryApi";
import { safeExternalHref } from "@/utils/safeExternalHref";

const props = withDefaults(
  defineProps<{
    marketId: string;
    categories?: string[];
    autoLoad?: boolean;
    initialQuery?: string;
    initialCategory?: string;
    initialServiceType?: ServiceTypeFilter | "";
    initialResultKind?: ResultKind;
    initialTakeaway?: boolean;
    initialDelivery?: boolean;
    initialSortBy?: MarketProductSort;
    initialLat?: number;
    initialLng?: number;
    initialRadiusKm?: number;
  }>(),
  {
    categories: () => [],
    autoLoad: true,
    initialQuery: "",
    initialCategory: "",
    initialServiceType: "",
    initialResultKind: "all",
    initialTakeaway: false,
    initialDelivery: false,
    initialSortBy: "relevance",
    initialLat: undefined,
    initialLng: undefined,
    initialRadiusKm: undefined,
  },
);

const emit = defineEmits<{
  select: [dish: DishSearchResult];
  takeaway: [dish: DishSearchResult];
  selectService: [service: ServiceSearchResult];
  selectVendor: [vendor: RestaurantListItem];
  selectVendorServices: [vendor: RestaurantListItem];
  searchStateChange: [
    state: {
      q: string;
      categoryName: string;
      serviceType: ServiceTypeFilter | "";
      resultKind: ResultKind;
      takeaway: boolean;
      delivery: boolean;
      sortBy: MarketProductSort;
      lat?: number;
      lng?: number;
      radiusKm?: number;
    },
  ];
}>();

const { formatPriceIn } = useCurrency();
const { t, tWithParams } = useI18n();
const router = useRouter();
const query = ref(props.initialQuery);
const takeawayOnly = ref(props.initialTakeaway);
const deliveryOnly = ref(props.initialDelivery);
const normalizedInitialResultKind =
  props.initialServiceType && props.initialResultKind === "all"
    ? "service"
    : props.initialResultKind;
const selectedCategory = ref(
  normalizedInitialResultKind === "service" ? "" : props.initialCategory,
);
const selectedServiceType = ref<ServiceTypeFilter | "">(
  props.initialServiceType,
);
const resultKind = ref<ResultKind>(normalizedInitialResultKind);
const initialLocation =
  props.initialLat != null && props.initialLng != null
    ? { lat: props.initialLat, lng: props.initialLng }
    : null;
const sortBy = ref<MarketProductSort>(
  (normalizedInitialResultKind === "vendor" &&
    props.initialSortBy !== "distance") ||
    (props.initialSortBy === "distance" && !initialLocation)
    ? "relevance"
    : props.initialSortBy,
);
const userLocation = ref<{ lat: number; lng: number } | null>(initialLocation);
const radiusKm = ref(props.initialRadiusKm ?? 2);
const locating = ref(false);
const filtersOpen = ref(false);
const loadedCategories = ref<string[]>([]);
const loadedServiceTypes = ref<ServiceTypeFacet[]>([]);
const results = ref<DishSearchResult[]>([]);
const serviceResults = ref<ServiceSearchResult[]>([]);
const vendorResults = ref<RestaurantListItem[]>([]);
const total = ref(0);
const serviceTotal = ref(0);
const vendorTotal = ref(0);
const marketSearchScope = ref<MarketSearchScopeMetadata | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);
const hasSearched = ref(false);
const page = ref(1);
const pageSize = 20;
type ServiceTypeFilter =
  | "general"
  | "booking"
  | "pickup"
  | "delivery"
  | "consultation"
  | "rental"
  | "activity";
type ResultKind = "all" | "menu_item" | "product" | "service" | "vendor";
type MarketProductSort =
  | "relevance"
  | "price_asc"
  | "price_desc"
  | "popular"
  | "open_now"
  | "distance";
const RESULT_KINDS: ResultKind[] = [
  "all",
  "menu_item",
  "product",
  "service",
  "vendor",
];
const SERVICE_TYPES: ServiceTypeFilter[] = [
  "general",
  "booking",
  "pickup",
  "delivery",
  "consultation",
  "rental",
  "activity",
];
const resultKindOptions = computed(() =>
  RESULT_KINDS.map((value) => ({
    value,
    label: t(`markets.search.resultKind.${value}`),
  })),
);
const resultKindLabel = (kind: ResultKind) =>
  t(`markets.search.resultKind.${kind}`);
const serviceTypeLabel = (type: ServiceTypeFilter | string) =>
  SERVICE_TYPES.includes(type as ServiceTypeFilter)
    ? t(`markets.serviceType.${type}`)
    : String(type);
const sortLabel = (sort: MarketProductSort) => t(`markets.search.sort.${sort}`);

const combinedResultCount = computed(
  () =>
    vendorResults.value.length +
    results.value.length +
    serviceResults.value.length,
);
const combinedTotal = computed(
  () => vendorTotal.value + total.value + serviceTotal.value,
);
const hasMoreResults = computed(
  () =>
    vendorResults.value.length < vendorTotal.value ||
    results.value.length < total.value ||
    serviceResults.value.length < serviceTotal.value,
);
const categoryOptions = computed(() =>
  props.categories.length > 0 ? props.categories : loadedCategories.value,
);
const serviceTypeOptions = computed(() =>
  loadedServiceTypes.value.map((facet) => ({
    value: facet.serviceType,
    label: serviceTypeLabel(facet.serviceType),
    count: facet.count,
  })),
);
const shouldSearchCatalog = computed(
  () => resultKind.value !== "service" && resultKind.value !== "vendor",
);
const shouldSearchServices = computed(
  () => resultKind.value === "all" || resultKind.value === "service",
);
// Before anything is asked for, the stall list below already shows them all.
const shouldSearchVendors = computed(
  () =>
    resultKind.value === "vendor" ||
    (resultKind.value === "all" &&
      (query.value.trim().length > 0 || sortBy.value === "distance")),
);
const selectedCatalogType = computed<"menu_item" | "product" | undefined>(() =>
  resultKind.value === "menu_item" || resultKind.value === "product"
    ? resultKind.value
    : undefined,
);
const canSearch = computed(
  () =>
    props.marketId.length > 0 ||
    query.value.trim().length > 0 ||
    selectedCategory.value.length > 0,
);
const activeFilterLabels = computed(() => {
  const labels: string[] = [];
  const trimmed = query.value.trim();

  if (resultKind.value !== "all") {
    labels.push(
      tWithParams("markets.search.filterKind", {
        value: resultKindLabel(resultKind.value),
      }),
    );
  }
  if (trimmed.length > 0) {
    labels.push(
      tWithParams("markets.search.filterKeyword", { value: trimmed }),
    );
  }
  if (selectedCategory.value.length > 0) {
    labels.push(
      tWithParams("markets.search.filterCategory", {
        value: selectedCategory.value,
      }),
    );
  }
  const serviceType = selectedServiceType.value;
  if (serviceType !== "") {
    labels.push(
      tWithParams("markets.search.filterService", {
        value: serviceTypeLabel(serviceType),
      }),
    );
  }
  if (takeawayOnly.value) labels.push(t("markets.search.takeawayOnly"));
  if (deliveryOnly.value) labels.push(t("markets.search.deliveryOnly"));
  if (resultKind.value !== "vendor" && sortBy.value !== "relevance") {
    labels.push(
      tWithParams("markets.search.filterSort", {
        value: sortLabel(sortBy.value),
      }),
    );
  }

  return labels;
});
const hasActiveFilters = computed(() => activeFilterLabels.value.length > 0);
const hasSyncedMarketCatalog = computed(
  () => marketSearchScope.value?.hasSearchableCatalog === true,
);
const emptyStateTitle = computed(() => {
  if (hasActiveFilters.value) {
    return t("markets.search.emptyFiltered");
  }
  if (hasSyncedMarketCatalog.value) {
    return t("markets.search.emptySyncing");
  }
  return t("markets.search.emptyNoCatalog");
});
const emptyStateDescription = computed(() => {
  if (hasActiveFilters.value) {
    return t("markets.search.emptyFilteredDesc");
  }
  if (hasSyncedMarketCatalog.value) {
    return t("markets.search.emptySyncingDesc");
  }
  return t("markets.search.emptyNoCatalogDesc");
});

async function submitSearch() {
  if (!canSearch.value) return;

  page.value = 1;
  emitSearchState();
  await fetchResults({ append: false });
}

async function loadMore() {
  if (!hasMoreResults.value || loading.value) return;

  page.value += 1;
  await fetchResults({ append: true });
}

let latestRequest = 0;

async function fetchResults({ append }: { append: boolean }) {
  const trimmed = query.value.trim();
  if (!canSearch.value) return;

  const request = ++latestRequest;
  loading.value = true;
  error.value = null;
  hasSearched.value = true;

  try {
    const locationFilters =
      sortBy.value === "distance" && userLocation.value
        ? {
            lat: userLocation.value.lat,
            lng: userLocation.value.lng,
            radiusKm: radiusKm.value,
          }
        : {};
    const [response, serviceResponse, vendorResponse] = await Promise.all([
      shouldSearchCatalog.value
        ? discoveryApi.searchDishes({
            q: trimmed || undefined,
            marketId: props.marketId,
            ...(selectedCatalogType.value
              ? { catalogType: selectedCatalogType.value }
              : {}),
            categoryName: selectedCategory.value || undefined,
            ...(apiSortBy() ? { sortBy: apiSortBy() } : {}),
            ...locationFilters,
            takeaway: takeawayOnly.value ? true : undefined,
            ...(deliveryOnly.value ? { delivery: true } : {}),
            page: page.value,
            limit: pageSize,
          })
        : Promise.resolve({ results: [], total: 0 }),
      shouldSearchServices.value && (trimmed || props.marketId)
        ? discoveryApi.searchServices({
            q: trimmed || undefined,
            marketId: props.marketId,
            serviceType: selectedServiceType.value || undefined,
            ...(apiSortBy() ? { sortBy: apiSortBy() } : {}),
            ...locationFilters,
            ...(takeawayOnly.value ? { takeaway: true } : {}),
            ...(deliveryOnly.value ? { delivery: true } : {}),
            page: page.value,
            limit: pageSize,
          })
        : Promise.resolve({ results: [], total: 0 }),
      shouldSearchVendors.value && (trimmed || props.marketId)
        ? discoveryApi.browseRestaurants({
            q: trimmed || undefined,
            marketId: props.marketId,
            sortBy: sortBy.value === "distance" ? "distance" : "popular",
            ...locationFilters,
            ...(takeawayOnly.value ? { takeaway: true } : {}),
            ...(deliveryOnly.value ? { delivery: true } : {}),
            page: page.value,
            limit: pageSize,
          })
        : Promise.resolve({ results: [], total: 0 }),
    ]);
    if (request !== latestRequest) return;
    results.value = append
      ? [...results.value, ...response.results]
      : response.results;
    serviceResults.value = append
      ? [...serviceResults.value, ...serviceResponse.results]
      : serviceResponse.results;
    vendorResults.value = append
      ? [...vendorResults.value, ...vendorResponse.results]
      : vendorResponse.results;
    total.value = response.total;
    serviceTotal.value = serviceResponse.total;
    vendorTotal.value = vendorResponse.total;
    const responseMarketScope =
      "scope" in response ? response.scope?.market : null;
    const serviceMarketScope =
      "scope" in serviceResponse ? serviceResponse.scope?.market : null;
    marketSearchScope.value = responseMarketScope ?? serviceMarketScope ?? null;
  } catch (searchError) {
    if (request !== latestRequest) return;
    // The server detail no longer reaches the page, so keep it in the console.
    console.error("Market product search failed:", searchError);
    error.value = t("markets.search.searchFailed");
    if (append) {
      page.value -= 1;
    } else {
      results.value = [];
      serviceResults.value = [];
      vendorResults.value = [];
      total.value = 0;
      serviceTotal.value = 0;
      vendorTotal.value = 0;
      marketSearchScope.value = null;
    }
  } finally {
    if (request === latestRequest) loading.value = false;
  }
}

function searchIfReady() {
  if (hasSearched.value && canSearch.value) {
    submitSearch();
  }
}

function onFulfillmentFilterChange() {
  loadCategories();
  loadServiceTypes();
  searchIfReady();
}

function onServiceTypeChange() {
  if (selectedServiceType.value) {
    resultKind.value = "service";
    selectedCategory.value = "";
  }
  searchIfReady();
}

function selectResultKind(nextKind: ResultKind) {
  resultKind.value = nextKind;
  if (nextKind === "service" || nextKind === "vendor") {
    selectedCategory.value = "";
  }
  if (
    nextKind === "menu_item" ||
    nextKind === "product" ||
    nextKind === "vendor"
  ) {
    selectedServiceType.value = "";
  }
  if (nextKind === "vendor") {
    sortBy.value = "relevance";
  }
  loadCategories();
  loadServiceTypes();
  searchIfReady();
}

function clearFilters() {
  query.value = "";
  takeawayOnly.value = false;
  deliveryOnly.value = false;
  selectedCategory.value = "";
  selectedServiceType.value = "";
  resultKind.value = "all";
  sortBy.value = "relevance";
  loadCategories();
  loadServiceTypes();
  submitSearch();
}

function browseFallback(kind: "service" | "vendor") {
  query.value = "";
  takeawayOnly.value = false;
  deliveryOnly.value = false;
  selectedCategory.value = "";
  selectedServiceType.value = "";
  resultKind.value = kind;
  sortBy.value = "relevance";
  loadCategories();
  loadServiceTypes();
  submitSearch();
}

function useCurrentLocation() {
  if (!navigator.geolocation || locating.value) return;

  locating.value = true;
  navigator.geolocation.getCurrentPosition(
    (position) => {
      locating.value = false;
      userLocation.value = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };
      radiusKm.value = 2;
      sortBy.value = "distance";
      submitSearch();
    },
    () => {
      locating.value = false;
      if (sortBy.value === "distance") {
        sortBy.value = "relevance";
      }
    },
    { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 },
  );
}

function emitSearchState() {
  emit("searchStateChange", {
    q: query.value.trim(),
    categoryName: selectedCategory.value,
    serviceType: selectedServiceType.value,
    resultKind: resultKind.value,
    takeaway: takeawayOnly.value,
    delivery: deliveryOnly.value,
    sortBy: sortBy.value,
    ...(sortBy.value === "distance" && userLocation.value
      ? {
          lat: userLocation.value.lat,
          lng: userLocation.value.lng,
          radiusKm: radiusKm.value,
        }
      : {}),
  });
}

async function loadCategories() {
  if (props.categories.length > 0) return;

  try {
    const response = await discoveryApi.listCategories({
      marketId: props.marketId,
      takeaway: takeawayOnly.value ? true : undefined,
      delivery: deliveryOnly.value ? true : undefined,
      ...(selectedCatalogType.value
        ? { catalogType: selectedCatalogType.value }
        : {}),
    });
    loadedCategories.value = response.categories;
  } catch (categoryError) {
    console.error("Failed to load market product categories:", categoryError);
  }
}

async function loadServiceTypes() {
  try {
    const response = await discoveryApi.listServiceTypes({
      marketId: props.marketId,
      takeaway: takeawayOnly.value ? true : undefined,
      delivery: deliveryOnly.value ? true : undefined,
    });
    loadedServiceTypes.value = response.serviceTypes;
  } catch (serviceTypeError) {
    console.error("Failed to load market service types:", serviceTypeError);
    loadedServiceTypes.value = [];
  }
}

function servicePriceLabel(service: ServiceSearchResult) {
  if (service.priceLabel) return service.priceLabel;
  if (typeof service.priceCents === "number") {
    // A market's vendors are separate restaurants: price each in its own.
    return formatPriceIn(service.priceCents / 100, service.currency);
  }
  return "";
}

function openServiceBooking(service: ServiceSearchResult) {
  router.push({
    name: "ServiceBooking",
    params: {
      restaurantId: service.restaurantId,
      serviceItemId: String(service.serviceItemId),
    },
  });
}

function distanceLabel(result: { distanceKm?: number }) {
  if (typeof result.distanceKm !== "number") return "";
  return `${result.distanceKm.toFixed(1)} km`;
}

function stallLabel(number?: string | null) {
  return number
    ? tWithParams("markets.common.stallWithNumber", { number })
    : "";
}

function vendorMeta(vendor: RestaurantListItem) {
  return [
    vendor.district || t("markets.common.unzoned"),
    stallLabel(vendor.marketVendor?.stallNumber),
    distanceLabel(vendor),
  ]
    .filter(Boolean)
    .join(" · ");
}

function serviceMeta(service: ServiceSearchResult) {
  return [
    service.restaurantName,
    stallLabel(service.marketVendor?.stallNumber),
    distanceLabel(service),
  ]
    .filter(Boolean)
    .join(" · ");
}

function apiSortBy() {
  return sortBy.value === "relevance" ? undefined : sortBy.value;
}

onMounted(loadCategories);
onMounted(loadServiceTypes);
onMounted(() => {
  if (props.autoLoad) {
    submitSearch();
  }
});

watch(
  () => props.marketId,
  () => {
    selectedCategory.value = "";
    selectedServiceType.value = "";
    resultKind.value = "all";
    loadedCategories.value = [];
    loadedServiceTypes.value = [];
    marketSearchScope.value = null;
    loadCategories();
    loadServiceTypes();
    if (props.autoLoad) {
      submitSearch();
    }
  },
);
</script>
