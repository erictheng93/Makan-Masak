<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('markets.directory.title')" wide @back="$router.back()" />

    <main
      class="mx-auto w-full max-w-lg space-y-6 px-4 py-4 md:max-w-3xl md:px-6 lg:max-w-6xl lg:px-8"
    >
      <section class="space-y-2">
        <form
          data-testid="markets-search-form"
          class="relative"
          @submit.prevent="reloadList"
        >
          <input
            v-model="query"
            :aria-label="t('markets.common.search')"
            data-testid="markets-search-input"
            type="search"
            class="w-full !pr-12"
            :placeholder="t('markets.directory.searchPlaceholder')"
          />
          <button
            type="submit"
            class="btn-ghost btn-icon absolute right-0 top-1/2 -translate-y-1/2"
            :aria-label="t('markets.common.search')"
          >
            <MagnifyingGlassIcon aria-hidden="true" />
          </button>
        </form>
        <div class="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
          <select
            v-model="city"
            :aria-label="t('markets.directory.allCities')"
            data-testid="markets-city-select"
            class="w-full sm:w-auto"
            @change="onCityChange"
          >
            <option value="">{{ t("markets.directory.allCities") }}</option>
            <option
              v-for="area in marketAreas"
              :key="area.city"
              :value="area.city"
            >
              {{ area.city }}
            </option>
          </select>
          <select
            v-model="district"
            :aria-label="t('markets.directory.allDistricts')"
            data-testid="markets-district-select"
            class="w-full sm:w-auto"
            @change="reloadList"
          >
            <option value="">{{ t("markets.directory.allDistricts") }}</option>
            <option v-for="item in districts" :key="item" :value="item">
              {{ item }}
            </option>
          </select>
          <select
            v-model="marketType"
            :aria-label="t('markets.directory.allTypes')"
            data-testid="markets-type-select"
            class="w-full sm:w-auto"
            @change="reloadList"
          >
            <option value="">{{ t("markets.directory.allTypes") }}</option>
            <option
              v-for="option in MARKET_TYPE_OPTIONS"
              :key="option.value"
              :value="option.value"
            >
              {{ t(option.labelKey) }}
            </option>
          </select>
          <button
            type="button"
            data-testid="markets-nearby"
            class="btn-secondary btn-sm"
            :disabled="locating"
            @click="loadNearby"
          >
            <MapPinIcon class="h-4 w-4" aria-hidden="true" />
            {{
              locating
                ? t("markets.common.locating")
                : t("markets.directory.findNearby")
            }}
          </button>
        </div>
      </section>

      <!-- The list stays while the next one loads. -->
      <div
        v-if="store.loading && store.markets.length === 0"
        data-testid="markets-skeleton"
        aria-busy="true"
        :aria-label="t('markets.common.loading')"
        class="space-y-3"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-40"></div>
      </div>
      <template v-else>
        <section v-if="favoriteMarkets.length > 0" class="space-y-2">
          <h2 class="text-base font-semibold">
            {{ t("markets.directory.favorites") }}
          </h2>
          <ResultList>
            <MarketCard
              v-for="market in favoriteMarkets"
              :key="`favorite-${market.id}`"
              :market="market"
              @select="openMarket"
            />
          </ResultList>
        </section>

        <section v-if="recentMarkets.length > 0" class="space-y-2">
          <h2 class="text-base font-semibold">
            {{ t("markets.directory.recentVisits") }}
          </h2>
          <ResultList>
            <MarketCard
              v-for="market in recentMarkets"
              :key="`recent-${market.id}`"
              :market="market"
              @select="openMarket"
            />
          </ResultList>
        </section>

        <section v-if="recentCheckouts.length > 0" class="space-y-2">
          <h2 class="text-base font-semibold">
            {{ t("markets.directory.recentOrders") }}
          </h2>
          <!-- Kept visible but inert while the API has market checkouts
               switched off. The tracking screen this opens does nothing but
               read /market-checkouts, so following the link would land the
               user on a refusal; dropping the list instead would silently
               lose orders they already placed. -->
          <div class="ui-panel divide-y divide-ios-separator">
            <button
              v-for="checkout in recentCheckouts"
              :key="checkout.id"
              type="button"
              data-testid="recent-market-checkout"
              :data-disabled="marketCheckoutsDisabled ? 'true' : undefined"
              :aria-disabled="marketCheckoutsDisabled ? 'true' : undefined"
              :disabled="marketCheckoutsDisabled"
              class="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-500/5"
              @click="openCheckout(checkout)"
            >
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-semibold">
                  {{ checkout.marketName }}
                </span>
                <span class="block text-xs text-ios-secondary">
                  <template v-if="marketCheckoutsDisabled">
                    {{ t("markets.common.checkoutUnavailable") }}
                  </template>
                  <template v-else>
                    {{
                      tWithParams("markets.directory.checkoutStallCount", {
                        count: checkout.childOrderCount,
                      })
                    }}
                    {{ marketCheckoutPaymentLabel(checkout.paymentStatus) }}
                  </template>
                </span>
              </span>
              <ChevronRightIcon
                v-if="!marketCheckoutsDisabled"
                class="h-5 w-5 shrink-0 text-ios-tertiary"
                aria-hidden="true"
              />
            </button>
          </div>
        </section>

        <p
          v-if="nearbyLocation && store.errors.Nearby"
          role="alert"
          class="text-sm text-ios-red"
        >
          {{ t(store.errors.Nearby) }}
        </p>
        <section v-if="store.nearbyMarkets.length > 0" class="space-y-2">
          <h2 class="text-base font-semibold">
            {{ t("markets.directory.nearby") }}
          </h2>
          <ResultList>
            <MarketCard
              v-for="market in store.nearbyMarkets"
              :key="`nearby-${market.id}`"
              :market="market"
              @select="openMarket"
            />
          </ResultList>
        </section>

        <section class="space-y-2">
          <h2 class="text-base font-semibold">
            {{ t("markets.directory.allMarkets") }}
            <span class="font-normal text-ios-secondary"
              >({{ store.markets.length }})</span
            >
          </h2>
          <div
            v-if="store.errors.List"
            role="alert"
            class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
          >
            <p class="text-sm text-ios-red">{{ t(store.errors.List) }}</p>
            <button
              type="button"
              data-testid="markets-retry"
              class="btn-secondary"
              @click="reloadList"
            >
              {{ t("common.retry") }}
            </button>
          </div>
          <ResultList v-if="store.markets.length > 0">
            <MarketCard
              v-for="market in store.markets"
              :key="market.id"
              :market="market"
              @select="openMarket"
            />
          </ResultList>
          <div
            v-if="!store.hasMarkets && !store.errors.List"
            data-testid="markets-empty-state"
            class="ui-panel ui-empty-state"
          >
            <MagnifyingGlassIcon aria-hidden="true" />
            <h3>
              {{
                query.trim()
                  ? tWithParams("markets.directory.emptyQuery", {
                      query: query.trim(),
                    })
                  : hasDirectoryFilters
                    ? t("markets.directory.emptyFiltered")
                    : t("markets.directory.emptyNoData")
              }}
            </h3>
            <p>
              {{
                hasDirectoryFilters
                  ? t("markets.directory.emptyFilteredDesc")
                  : t("markets.directory.emptyNoDataDesc")
              }}
            </p>
            <button
              v-if="hasDirectoryFilters"
              type="button"
              data-testid="markets-clear-filters"
              class="btn-secondary mt-2"
              @click="clearFilters"
            >
              {{ t("markets.common.clearFilters") }}
            </button>
          </div>
          <button
            v-if="store.hasMoreMarkets"
            type="button"
            data-testid="markets-load-more"
            class="btn-secondary w-full"
            :disabled="store.loading"
            @click="loadMoreMarkets"
          >
            {{
              store.loading
                ? t("markets.common.loading")
                : t("markets.directory.loadMoreMarkets")
            }}
          </button>
        </section>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import {
  ChevronRightIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
} from "@heroicons/vue/24/outline";
import AppBar from "@/components/AppBar.vue";
import ResultList from "@/components/discovery/ResultList.vue";
import MarketCard from "@/components/markets/MarketCard.vue";
import { useMarketsStore } from "@/stores/markets";
import {
  marketsApi,
  type MarketArea,
  type MarketListItem,
} from "@/services/marketsApi";
import {
  hydrateFavoriteMarketsFromIdentity,
  hydrateRecentMarketsFromIdentity,
  listFavoriteMarkets,
  listRecentMarkets,
} from "@/utils/marketEngagement";
import {
  listRecentMarketCheckouts,
  type StoredMarketCheckout,
} from "@/utils/marketCheckouts";
import { hasCustomerAccessToken } from "@/services/customerAccessToken";
import { orderApi } from "@/services/orderApi";
import { isMarketType, MARKET_TYPE_OPTIONS } from "@/utils/marketTypes";
import { useFeatureAvailability } from "@/composables/useFeatureAvailability";
import { useI18n } from "@/composables/useI18n";

const router = useRouter();
const toast = useToast();
const route = useRoute();
const store = useMarketsStore();
const { t, tWithParams } = useI18n();
const { isDisabled } = useFeatureAvailability();
const marketCheckoutsDisabled = computed(() => isDisabled("marketCheckouts"));
const query = ref(firstQueryString(route.query.q));
const city = ref(firstQueryString(route.query.city));
const district = ref(firstQueryString(route.query.district));
const marketType = ref(marketTypeFromQuery(route.query.type));
const nearbyLocation = ref(nearbyLocationFromQuery());
const locating = ref(false);
const marketAreas = ref<MarketArea[]>([]);
const favoriteMarkets = ref<MarketListItem[]>([]);
const recentMarkets = ref<MarketListItem[]>([]);
const recentCheckouts = ref<StoredMarketCheckout[]>([]);
const hasDirectoryFilters = computed(
  () =>
    query.value.trim().length > 0 ||
    city.value.length > 0 ||
    district.value.length > 0 ||
    marketType.value.length > 0 ||
    nearbyLocation.value != null,
);

const districts = computed(() => {
  const areas =
    city.value === ""
      ? marketAreas.value
      : marketAreas.value.filter((area) => area.city === city.value);

  return Array.from(new Set(areas.flatMap((area) => area.districts))).sort(
    (left, right) => left.localeCompare(right, "zh-Hant"),
  );
});

function reloadList() {
  syncDirectoryQuery();
  Promise.resolve(store.loadMarkets(loadMarketsInput()))
    .then(refreshMarketEngagementFromIdentity)
    .catch((error) => {
      console.error("Failed to load market directory:", error);
    });
}

async function refreshMarketEngagementFromIdentity() {
  try {
    await Promise.all([
      hydrateFavoriteMarketsFromIdentity(store.markets),
      hydrateRecentMarketsFromIdentity(store.markets),
    ]);
    favoriteMarkets.value = listFavoriteMarkets().map(storedMarketToListItem);
    recentMarkets.value = listRecentMarkets().map(storedMarketToListItem);
  } catch (error) {
    console.error("Failed to sync market engagement:", error);
  }
}

function loadMarketsInput() {
  return {
    q: query.value.trim() || undefined,
    city: city.value || undefined,
    district: district.value || undefined,
    type: marketType.value || undefined,
  };
}

function loadMoreMarkets() {
  Promise.resolve(store.loadMoreMarkets(loadMarketsInput())).then(
    refreshMarketEngagementFromIdentity,
  );
}

function onCityChange() {
  district.value = "";
  reloadList();
}

function clearFilters() {
  query.value = "";
  city.value = "";
  district.value = "";
  marketType.value = "";
  nearbyLocation.value = null;
  reloadList();
}

function firstQueryString(value: unknown) {
  if (Array.isArray(value)) {
    return value.find((item) => typeof item === "string") ?? "";
  }

  return typeof value === "string" ? value : "";
}

function queryNumber(value: unknown) {
  const rawValue = firstQueryString(value);
  if (!rawValue) return undefined;

  const numberValue = Number(rawValue);
  return Number.isFinite(numberValue) ? numberValue : undefined;
}

function marketTypeFromQuery(value: unknown) {
  const type = firstQueryString(value);
  return isMarketType(type) ? type : "";
}

function nearbyLocationFromQuery() {
  const lat = queryNumber(route.query.nearbyLat);
  const lng = queryNumber(route.query.nearbyLng);
  if (lat == null || lng == null) return null;

  return {
    lat,
    lng,
    radiusKm: queryNumber(route.query.nearbyRadiusKm) ?? 2,
  };
}

function syncDirectoryQuery() {
  router.replace({
    query: currentDirectoryQuery(),
  });
}

function currentDirectoryQuery() {
  return {
    ...(query.value.trim() ? { q: query.value.trim() } : {}),
    ...(city.value ? { city: city.value } : {}),
    ...(district.value ? { district: district.value } : {}),
    ...(marketType.value ? { type: marketType.value } : {}),
    ...(nearbyLocation.value
      ? {
          nearbyLat: String(nearbyLocation.value.lat),
          nearbyLng: String(nearbyLocation.value.lng),
          nearbyRadiusKm: String(nearbyLocation.value.radiusKm),
        }
      : {}),
  };
}

function currentDirectoryPath() {
  const searchParams = new URLSearchParams();
  Object.entries(currentDirectoryQuery()).forEach(([key, value]) => {
    searchParams.set(key, value);
  });
  const queryString = searchParams.toString();
  return `/markets${queryString ? `?${queryString}` : ""}`;
}

async function loadAreas() {
  try {
    const response = await marketsApi.listAreas();
    marketAreas.value = response.areas;
  } catch (error) {
    console.error("Failed to load market area filters:", error);
  }
}

function loadNearby() {
  if (!navigator.geolocation) return;
  locating.value = true;
  navigator.geolocation.getCurrentPosition(
    (position) => {
      locating.value = false;
      nearbyLocation.value = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        radiusKm: 2,
      };
      syncDirectoryQuery();
      store.loadNearby(nearbyLocation.value);
    },
    () => {
      locating.value = false;
      toast.error(t("markets.directory.locationFailed"));
      reloadList();
    },
    { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 },
  );
}

function loadNearbyFromQuery() {
  if (!nearbyLocation.value) return;
  store.loadNearby(nearbyLocation.value);
}

function openMarket(market: MarketListItem) {
  router.push({
    name: "MarketDetail",
    params: { slug: market.slug },
    query: {
      returnPath: currentDirectoryPath(),
      returnLabel: t("markets.directory.title"),
    },
  });
}

function openCheckout(checkout: StoredMarketCheckout) {
  if (marketCheckoutsDisabled.value) return;

  router.push({
    name: "MarketCheckoutTracking",
    params: {
      slug: checkout.marketSlug,
      checkoutId: checkout.id,
    },
  });
}

onMounted(() => {
  favoriteMarkets.value = listFavoriteMarkets().map(storedMarketToListItem);
  recentMarkets.value = listRecentMarkets().map(storedMarketToListItem);
  void loadRecentCheckouts();
  loadAreas();
  loadNearbyFromQuery();
  reloadList();
});

async function loadRecentCheckouts() {
  if (!hasCustomerAccessToken()) {
    recentCheckouts.value = listRecentMarketCheckouts();
    return;
  }

  try {
    const checkouts = await orderApi.listMyMarketCheckouts();
    recentCheckouts.value = checkouts.map((checkout) => ({
      id: checkout.id,
      marketSlug: checkout.market.slug,
      marketName: checkout.market.name,
      childOrderCount: checkout.childOrderCount,
      totalAmount: checkout.subtotal,
      paymentStatus: checkout.paymentStatus,
      createdAt: checkout.createdAt,
      updatedAt: Date.parse(checkout.createdAt),
    }));
  } catch (error) {
    // The account list is the authoritative one once signed in; falling back to
    // the device list keeps the page useful when the request fails, but it
    // must stay visible in the console rather than looking like a clean load.
    console.error("Failed to load customer market checkouts:", error);
    recentCheckouts.value = listRecentMarketCheckouts();
  }
}

function marketCheckoutPaymentLabel(
  status: StoredMarketCheckout["paymentStatus"],
) {
  return t(`markets.checkoutStatus.${status}`);
}

function storedMarketToListItem(
  market: ReturnType<typeof listFavoriteMarkets>[number],
) {
  return {
    id: market.id,
    slug: market.slug,
    name: market.name,
    type: market.type ?? "night_market",
    description: null,
    city: market.city ?? "",
    district: market.district ?? "",
    address: market.address ?? "",
    latitude: 0,
    longitude: 0,
    bannerUrl: market.bannerUrl ?? null,
    logoUrl: market.logoUrl ?? null,
    tags: null,
    vendorCount: 0,
  } satisfies MarketListItem;
}
</script>
