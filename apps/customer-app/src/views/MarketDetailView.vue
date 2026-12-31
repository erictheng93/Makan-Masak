<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="store.selectedMarket?.name || t('markets.detail.fallbackTitle')"
      wide
      back-testid="market-detail-back"
      @back="goBack"
    >
      <template #actions>
        <button
          v-if="store.selectedMarket"
          type="button"
          data-testid="market-favorite-toggle"
          class="btn-ghost btn-icon"
          :aria-pressed="isFavorite"
          @click="toggleFavorite"
        >
          <SolidHeartIcon
            v-if="isFavorite"
            class="h-5 w-5 text-primary-600"
            aria-hidden="true"
          />
          <HeartIcon v-else class="h-5 w-5" aria-hidden="true" />
          <span class="sr-only">{{
            isFavorite
              ? t("markets.detail.following")
              : t("markets.detail.follow")
          }}</span>
        </button>
        <CartButton
          v-if="marketCartItemCount > 0"
          :count="marketCartItemCount"
          @click="basketOpen = true"
        />
      </template>
      <nav
        v-if="store.selectedMarket"
        class="ui-tabs mb-2"
        :aria-label="t('markets.detail.exploreTitle')"
      >
        <a
          v-for="(section, index) in SECTIONS"
          :key="section.id"
          :href="`#${section.id}`"
          :aria-current="
            index === (activeSection ?? 0) ? 'location' : undefined
          "
          @click="navigateSection($event, index)"
          >{{ t(section.labelKey) }}</a
        >
      </nav>
    </AppBar>

    <main
      class="mx-auto w-full max-w-lg space-y-6 px-4 py-4 md:max-w-3xl md:px-6 lg:max-w-6xl lg:px-8"
      :class="{ 'pb-32 lg:pb-4': marketCartItemCount > 0 }"
    >
      <div
        v-if="store.loading"
        aria-busy="true"
        :aria-label="t('markets.common.loading')"
        class="space-y-3"
      >
        <div class="ui-skeleton h-16"></div>
        <div v-for="n in 3" :key="n" class="ui-skeleton h-28"></div>
      </div>
      <LoadError
        v-else-if="store.errors.Detail"
        class="ui-panel"
        :title="t(store.errors.Detail)"
        @retry="loadMarket"
      />
      <template v-else-if="store.selectedMarket">
        <div class="space-y-3">
          <MarketDetailHero
            :market="store.selectedMarket"
            :vendor-count="store.marketVendorCount"
          />
          <p
            v-if="isPublicSetupIncomplete"
            data-testid="market-public-readiness-notice"
            class="text-sm text-ios-secondary"
          >
            {{ t("markets.detail.readinessTitle") }} ·
            {{ t("markets.detail.readinessDesc") }}
          </p>
          <p
            v-if="isCatalogSyncing"
            data-testid="market-catalog-syncing-notice"
            class="text-sm text-ios-secondary"
          >
            {{ t("markets.detail.syncingTitle") }} ·
            {{
              tWithParams("markets.detail.syncingDesc", {
                coverage: catalogCoverageLabel,
              })
            }}
          </p>
        </div>

        <div id="market-products" class="scroll-mt-32 space-y-3">
          <MarketProductSearch
            :key="marketSearchKey"
            :market-id="store.selectedMarket.id"
            :initial-query="marketSearchState.q"
            :initial-category="marketSearchState.categoryName"
            :initial-service-type="marketSearchState.serviceType"
            :initial-result-kind="marketSearchState.resultKind"
            :initial-takeaway="marketSearchState.takeaway"
            :initial-delivery="marketSearchState.delivery"
            :initial-sort-by="marketSearchState.sortBy"
            :initial-lat="marketSearchState.lat"
            :initial-lng="marketSearchState.lng"
            :initial-radius-km="marketSearchState.radiusKm"
            @select="openDishVendor"
            @select-vendor="openVendor"
            @select-vendor-services="openVendorServices"
            @select-service="openServiceVendor"
            @search-state-change="syncMarketSearchState"
            @takeaway="startDishTakeaway"
          >
            <div
              v-if="hasExplorationShortcuts"
              data-testid="market-exploration-shortcuts"
              role="group"
              :aria-label="t('markets.detail.exploreTitle')"
              class="flex flex-wrap gap-2"
            >
              <button
                v-for="facet in menuItemCategoryFacets"
                :key="facet.categoryName"
                type="button"
                :data-testid="`market-dish-facet-${facet.categoryName}`"
                class="btn-secondary btn-sm"
                @click="applyDishCategoryShortcut(facet.categoryName)"
              >
                {{ facet.categoryName }}
                <span class="text-ios-secondary">{{ facet.count }}</span>
              </button>
              <button
                v-for="facet in productCategoryFacets"
                :key="facet.categoryName"
                type="button"
                :data-testid="`market-product-facet-${facet.categoryName}`"
                class="btn-secondary btn-sm"
                @click="applyProductCategoryShortcut(facet.categoryName)"
              >
                {{ facet.categoryName }}
                <span class="text-ios-secondary">{{ facet.count }}</span>
              </button>
              <button
                v-for="facet in serviceTypeFacets"
                :key="facet.serviceType"
                type="button"
                :data-testid="`market-service-facet-${facet.serviceType}`"
                class="btn-secondary btn-sm"
                @click="applyServiceTypeShortcut(facet.serviceType)"
              >
                {{ serviceTypeLabel(facet.serviceType) }}
                <span class="text-ios-secondary">{{ facet.count }}</span>
              </button>
            </div>
          </MarketProductSearch>
        </div>

        <VendorListInMarket
          id="market-vendors"
          class="scroll-mt-32"
          :vendors="store.vendors"
          :loading="store.vendorsLoading"
          :error="store.errors.Vendors"
          :query="vendorQuery"
          :takeaway-only="takeawayOnly"
          :delivery-only="deliveryOnly"
          :has-more="store.hasMoreVendors"
          @update:query="onQueryChange"
          @update:takeaway-only="onTakeawayOnlyChange"
          @update:delivery-only="onDeliveryOnlyChange"
          @select-vendor="openVendor"
          @select-services="openVendorServices"
          @takeaway="startTakeaway"
          @contact-vendor="openContactProfile"
          @use-location="sortVendorsByLocation"
          @load-more="loadMoreVendors"
          @retry="loadVendors"
        />

        <div id="market-maps" class="scroll-mt-32 space-y-4">
          <StallMapInMarket
            :vendors="store.vendors"
            :layout="store.selectedMarket.mapLayout"
            @select-vendor="openVendor"
          />
          <MarketLocationMap
            :market="store.selectedMarket"
            :vendors="store.vendors"
          />
        </div>
      </template>
    </main>

    <CartBar
      v-if="marketCartItemCount > 0"
      data-testid="market-cart-open"
      :label="t('markets.detail.cartTitle')"
      :count="marketCartItemCount"
      :amount="formatPrice(marketCartSubtotal)"
      @open="basketOpen = true"
    />

    <AppDialog
      :open="basketOpen && marketCartItemCount > 0"
      :title="t('markets.detail.cartTitle')"
      form
      persistent
      data-testid="market-cart-summary"
      @close="basketOpen = false"
      @submit="submitMarketCheckout"
    >
      <template v-if="marketCart">
        <!-- Takes the focus: in the phone field it would raise the keyboard
             over the basket. -->
        <p
          tabindex="-1"
          autofocus
          class="text-sm text-ios-secondary focus:outline-none"
        >
          {{
            tWithParams("markets.detail.cartSummary", {
              vendors: marketCart.vendors.length,
              items: marketCartItemCount,
            })
          }}
        </p>
        <ul class="divide-y divide-ios-separator">
          <li
            v-for="vendor in marketCart.vendors"
            :key="vendor.restaurantId"
            class="py-3"
          >
            <p class="flex items-baseline justify-between gap-3">
              <span class="text-sm font-semibold">{{ vendor.name }}</span>
              <span class="shrink-0 text-xs text-ios-secondary">
                {{
                  tWithParams("markets.detail.vendorItemCount", {
                    count: vendorItemCount(vendor),
                  })
                }}
              </span>
            </p>
            <p class="text-sm text-ios-secondary">
              {{
                vendor.items
                  .map((item) =>
                    getLocalizedMenuName(item.menuItem, currentLanguage),
                  )
                  .join(t("format.listSeparator"))
              }}
            </p>
          </li>
        </ul>
        <dl
          class="flex items-baseline justify-between gap-3 pt-2 text-lg font-semibold"
        >
          <dt>{{ t("cart.subtotal") }}</dt>
          <dd class="tabular-nums">{{ formatPrice(marketCartSubtotal) }}</dd>
        </dl>
        <p class="pb-3 text-xs text-ios-secondary">
          {{ t("markets.detail.cartSubtotalNote") }}
        </p>

        <label class="label" for="market-checkout-phone">
          {{ t("markets.detail.phoneLastDigits") }}
        </label>
        <input
          id="market-checkout-phone"
          v-model="marketCheckoutPhoneLastDigits"
          :disabled="marketCheckoutsDisabled"
          :aria-describedby="
            marketCheckoutsDisabled ? 'market-checkout-unavailable' : undefined
          "
          type="tel"
          inputmode="numeric"
          maxlength="3"
          pattern="[0-9]{3}"
          data-testid="market-checkout-phone"
          class="w-full"
        />
        <p
          v-if="marketCheckoutsDisabled"
          id="market-checkout-unavailable"
          data-testid="market-checkout-unavailable-hint"
          class="mt-1.5 text-xs text-ios-secondary"
        >
          {{ t("markets.detail.checkoutDisabledHint") }}
        </p>
        <p
          v-else-if="marketCart.vendors.length < 2"
          class="mt-1.5 text-xs text-ios-secondary"
        >
          {{ t("markets.detail.checkoutMinVendors") }}
        </p>
      </template>
      <template #footer>
        <!-- Greyed and inert rather than hidden while the API has market
             checkouts switched off: hiding the basket's only action makes the
             feature look absent, and letting the request through only produces
             a refusal. -->
        <button
          type="button"
          data-testid="market-checkout-submit"
          class="btn-primary btn-lg w-full"
          :data-disabled="marketCheckoutsDisabled ? 'true' : undefined"
          :aria-disabled="marketCheckoutsDisabled ? 'true' : undefined"
          :disabled="!canSubmitMarketCheckout"
          @click="submitMarketCheckout"
        >
          {{
            marketCheckoutsDisabled
              ? t("markets.common.checkoutUnavailable")
              : isSubmittingMarketCheckout
                ? t("markets.detail.submitting")
                : t("markets.detail.submit")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="selectedContactVendor !== null"
      :title="selectedContactVendor?.name ?? ''"
      @close="closeContactProfile"
    >
      <p class="mb-3 text-sm text-ios-secondary">
        {{ t("markets.detail.contactTitle") }}
      </p>
      <div v-if="contactLoading" aria-busy="true" class="space-y-2">
        <div class="ui-skeleton h-11"></div>
        <div class="ui-skeleton h-11"></div>
      </div>
      <div v-else-if="contactFailed" role="alert" class="space-y-3">
        <p class="text-sm text-ios-red">
          {{ t("markets.loadContactFailed") }}
        </p>
        <button
          v-if="selectedContactVendor"
          type="button"
          class="btn-secondary"
          @click="openContactProfile(selectedContactVendor)"
        >
          {{ t("common.retry") }}
        </button>
      </div>
      <template v-else>
        <template v-if="contactProfile?.faqs.length">
          <input
            v-model="faqQuery"
            type="search"
            class="mb-2 w-full"
            :aria-label="t('markets.detail.faqPlaceholder')"
            :placeholder="t('markets.detail.faqPlaceholder')"
          />
          <div class="divide-y divide-ios-separator">
            <details v-for="faq in filteredFaqs" :key="faq.id">
              <summary class="cursor-pointer py-3 text-sm font-medium">
                {{ faq.question }}
              </summary>
              <p class="pb-3 text-sm text-ios-secondary">{{ faq.answer }}</p>
            </details>
          </div>
          <p
            v-if="filteredFaqs.length === 0"
            class="py-3 text-sm text-ios-secondary"
          >
            {{ t("markets.detail.faqEmpty") }}
          </p>
        </template>
        <p v-else class="text-sm text-ios-secondary">
          {{ t("markets.detail.faqNone") }}
        </p>

        <div class="mt-4 flex flex-wrap gap-2">
          <a
            v-for="channel in availableContactChannels"
            :key="channel.key"
            :href="channel.url"
            target="_blank"
            rel="noopener noreferrer"
            class="btn-secondary flex-1"
          >
            {{ channel.label }}
          </a>
        </div>
        <p
          v-if="availableContactChannels.length === 0"
          class="mt-3 text-sm text-ios-secondary"
        >
          {{ t("markets.detail.contactNone") }}
        </p>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
} from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { HeartIcon } from "@heroicons/vue/24/outline";
import { HeartIcon as SolidHeartIcon } from "@heroicons/vue/24/solid";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import AppBar from "@/components/AppBar.vue";
import CartBar from "@/components/CartBar.vue";
import CartButton from "@/components/CartButton.vue";
import MarketDetailHero from "@/components/markets/MarketDetailHero.vue";
import MarketProductSearch from "@/components/markets/MarketProductSearch.vue";
import StallMapInMarket from "@/components/markets/StallMapInMarket.vue";
import VendorListInMarket from "@/components/markets/VendorListInMarket.vue";
import { useMarketCartStore, type MarketCartVendor } from "@/stores/marketCart";
import { useMarketsStore } from "@/stores/markets";
import { discoveryApi } from "@/services/discoveryApi";
import type {
  DishSearchResult,
  SearchFilters,
  ServiceSearchResult,
} from "@/services/discoveryApi";
import type { MarketVendor } from "@/services/marketsApi";
import {
  restaurantContactApi,
  type RestaurantContactProfile,
} from "@/services/restaurantContactApi";
import { applyMarketSeoMeta } from "@/utils/seoMeta";
import {
  isFavoriteMarket,
  recordRecentMarket,
  syncRecentMarketVisit,
  setFavoriteMarket,
  toggleFavoriteMarket,
} from "@/utils/marketEngagement";
import {
  shopMenuItemQuery,
  shopMenuReturnQuery,
  shopMenuServiceQuery,
  shopMenuServicesQuery,
} from "@/utils/shopMenuDeepLink";
import { useCategoryScrollSpy } from "@/composables/useCategoryScrollSpy";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import { hasCustomerSession, useFollowing } from "@/composables/useFollowing";
import { getLocalizedMenuName } from "@/utils/localized-menu-content";
import { useFeatureAvailability } from "@/composables/useFeatureAvailability";
import { orderApi, type MarketCheckoutResponse } from "@/services/orderApi";
import { parseUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const route = useRoute();
const router = useRouter();
const toast = useToast();
const store = useMarketsStore();
const marketCartStore = useMarketCartStore();
// The basket's own currency: every vendor in one checkout must share it.
const { formatPrice } = useCurrency(
  () => marketCart.value?.vendors[0]?.currency,
);
const { t, tWithParams, currentLanguage } = useI18n();
const { isDisabled } = useFeatureAvailability();
const marketCheckoutsDisabled = computed(() => isDisabled("marketCheckouts"));
const MarketLocationMap = defineAsyncComponent(
  () => import("@/components/markets/MarketLocationMap.vue"),
);
const vendorQuery = ref(firstQueryString(route.query.vendorQ));
const takeawayOnly = ref(queryBoolean(route.query.vendorTakeaway));
const deliveryOnly = ref(queryBoolean(route.query.vendorDelivery));
const initialVendorLocation =
  firstQueryString(route.query.vendorSortBy) === "distance" &&
  queryNumber(route.query.vendorLat) != null &&
  queryNumber(route.query.vendorLng) != null
    ? {
        lat: queryNumber(route.query.vendorLat) as number,
        lng: queryNumber(route.query.vendorLng) as number,
        radiusKm: queryNumber(route.query.vendorRadiusKm) ?? 2,
      }
    : null;
const vendorLocation = ref<{
  lat: number;
  lng: number;
  radiusKm: number;
} | null>(initialVendorLocation);
const selectedContactVendor = ref<MarketVendor | null>(null);
const contactProfile = ref<RestaurantContactProfile | null>(null);
const contactLoading = ref(false);
const contactFailed = ref(false);
const basketOpen = ref(false);
const SECTIONS = [
  { id: "market-products", labelKey: "markets.detail.findFood" },
  { id: "market-vendors", labelKey: "customerNavigation.vendors" },
  { id: "market-maps", labelKey: "customerNavigation.maps" },
];
const { activeCategoryId: activeSection, scrollToCategory: scrollToSection } =
  useCategoryScrollSpy(
    () => SECTIONS.map((_, index) => index),
    (index) => SECTIONS[index].id,
  );
const faqQuery = ref("");
const following = useFollowing();
const localFavorite = ref(false);
// Signed in, the server's follow list is the truth; anonymous favorites stay local.
const isFavorite = computed(() =>
  hasCustomerSession() && store.selectedMarket
    ? following.isFollowing("market", store.selectedMarket.id)
    : localFavorite.value,
);
// Empty, not "000": the submit button stays disabled until three digits are
// actually typed (see canSubmitMarketCheckout), so the recovery credential is
// always one the customer chose. A prefilled placeholder that happens to pass
// validation gets submitted untouched by most people.
const marketCheckoutPhoneLastDigits = ref("");
const isSubmittingMarketCheckout = ref(false);
const marketCheckoutResult = ref<MarketCheckoutResponse | null>(null);
let queryTimer: ReturnType<typeof setTimeout> | undefined;
type MarketSearchState = {
  q: string;
  categoryName: string;
  serviceType: NonNullable<SearchFilters["serviceType"]> | "";
  resultKind: MarketSearchResultKind;
  takeaway: boolean;
  delivery: boolean;
  sortBy: MarketSearchSort;
  lat?: number;
  lng?: number;
  radiusKm?: number;
};
type MarketSearchResultKind =
  | "all"
  | "menu_item"
  | "product"
  | "service"
  | "vendor";
type MarketSearchSort =
  | "relevance"
  | "price_asc"
  | "price_desc"
  | "popular"
  | "open_now"
  | "distance";

function firstQueryString(value: unknown) {
  if (Array.isArray(value)) {
    return value.find((item) => typeof item === "string") ?? "";
  }
  return typeof value === "string" ? value : "";
}

function queryBoolean(value: unknown) {
  return firstQueryString(value) === "true";
}

function queryNumber(value: unknown) {
  const rawValue = firstQueryString(value);
  if (!rawValue) return undefined;

  const numberValue = Number(rawValue);
  return Number.isFinite(numberValue) ? numberValue : undefined;
}

function isSortBy(value: string): value is MarketSearchState["sortBy"] {
  return [
    "relevance",
    "price_asc",
    "price_desc",
    "popular",
    "open_now",
    "distance",
  ].includes(value);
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

function isMarketSearchResultKind(
  value: string,
): value is MarketSearchResultKind {
  return ["all", "menu_item", "product", "service", "vendor"].includes(value);
}

function marketSearchStateFromQuery(): MarketSearchState {
  const sortBy = firstQueryString(route.query.sortBy);
  const serviceType = firstQueryString(route.query.serviceType);
  const resultKind = firstQueryString(route.query.resultKind);
  const lat = queryNumber(route.query.lat);
  const lng = queryNumber(route.query.lng);
  const radiusKm = queryNumber(route.query.radiusKm);
  return {
    q: firstQueryString(route.query.q),
    categoryName: firstQueryString(route.query.categoryName),
    serviceType: isServiceType(serviceType) ? serviceType : "",
    resultKind: isMarketSearchResultKind(resultKind) ? resultKind : "all",
    takeaway: queryBoolean(route.query.takeaway),
    delivery: queryBoolean(route.query.delivery),
    sortBy: isSortBy(sortBy) ? sortBy : "relevance",
    ...(lat != null ? { lat } : {}),
    ...(lng != null ? { lng } : {}),
    ...(radiusKm != null ? { radiusKm } : {}),
  };
}

const marketSearchState = ref<MarketSearchState>(marketSearchStateFromQuery());
const marketSearchKey = ref(0);
const returnContext = computed(() => {
  const path = firstQueryString(route.query.returnPath).trim();
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;

  const label =
    firstQueryString(route.query.returnLabel).trim() ||
    t("markets.detail.previousPage");
  return { path, label };
});
const menuItemCategoryFacets = computed(
  () =>
    store.explorationSummary?.menuItemCategories ??
    (store.explorationSummary?.dishCategories ?? []).filter(
      (facet) => facet.catalogType !== "product",
    ),
);
const productCategoryFacets = computed(
  () =>
    store.explorationSummary?.productCategories ??
    (store.explorationSummary?.dishCategories ?? []).filter(
      (facet) => facet.catalogType === "product",
    ),
);
const serviceTypeFacets = computed(() =>
  (store.explorationSummary?.serviceTypes ?? []).filter(
    (
      facet,
    ): facet is typeof facet & {
      serviceType: NonNullable<SearchFilters["serviceType"]>;
    } => isServiceType(facet.serviceType),
  ),
);
const hasExplorationShortcuts = computed(
  () =>
    menuItemCategoryFacets.value.length > 0 ||
    productCategoryFacets.value.length > 0 ||
    serviceTypeFacets.value.length > 0,
);
const catalogCoverage = computed(() => store.selectedMarket?.catalogCoverage);
const searchableProductCount = computed(
  () => catalogCoverage.value?.searchableProductCount ?? 0,
);
const publicServiceCount = computed(
  () => catalogCoverage.value?.publicServiceCount ?? 0,
);
const hasSearchableCatalogCoverage = computed(
  () => searchableProductCount.value > 0 || publicServiceCount.value > 0,
);
const isCatalogSyncing = computed(
  () => hasSearchableCatalogCoverage.value && !hasExplorationShortcuts.value,
);
const catalogCoverageLabel = computed(() => {
  const labels: string[] = [];
  if (searchableProductCount.value > 0) {
    labels.push(
      tWithParams("markets.detail.coverageProducts", {
        count: searchableProductCount.value,
      }),
    );
  }
  if (publicServiceCount.value > 0) {
    labels.push(
      tWithParams("markets.detail.coverageServices", {
        count: publicServiceCount.value,
      }),
    );
  }
  return labels.join(t("format.listSeparator"));
});
const isPublicSetupIncomplete = computed(
  () => store.selectedMarket?.publicReadiness?.ready === false,
);
const marketCart = computed(() => marketCartStore.cartForMarket(slug()));
const marketCartItemCount = computed(() =>
  marketCart.value ? marketCartStore.itemCountForCart(marketCart.value) : 0,
);
const marketCartSubtotal = computed(() =>
  marketCart.value ? marketCartStore.subtotalForCart(marketCart.value) : 0,
);
const canSubmitMarketCheckout = computed(
  () =>
    !marketCheckoutsDisabled.value &&
    !!marketCart.value &&
    marketCart.value.vendors.length >= 2 &&
    /^\d{3}$/.test(marketCheckoutPhoneLastDigits.value) &&
    !isSubmittingMarketCheckout.value &&
    !marketCheckoutResult.value,
);

const slug = () => String(route.params.slug);

function loadVendors() {
  store.loadVendors(slug(), vendorFilters());
}

function vendorFilters() {
  return {
    q: vendorQuery.value || undefined,
    takeaway: takeawayOnly.value || undefined,
    delivery: deliveryOnly.value || undefined,
    ...(vendorLocation.value
      ? {
          sortBy: "distance" as const,
          lat: vendorLocation.value.lat,
          lng: vendorLocation.value.lng,
          radiusKm: vendorLocation.value.radiusKm,
        }
      : {}),
  };
}

function loadMoreVendors() {
  store.loadMoreVendors(slug(), vendorFilters());
}

function onQueryChange(value: string) {
  vendorQuery.value = value;
  syncVendorQueryState();
  if (queryTimer) clearTimeout(queryTimer);
  queryTimer = setTimeout(loadVendors, 250);
}

function onTakeawayOnlyChange(value: boolean) {
  takeawayOnly.value = value;
  syncVendorQueryState();
  loadVendors();
}

function onDeliveryOnlyChange(value: boolean) {
  deliveryOnly.value = value;
  syncVendorQueryState();
  loadVendors();
}

function sortVendorsByLocation() {
  const onFailure = () => {
    toast.error(t("markets.directory.locationFailed"));
    vendorLocation.value = null;
    syncVendorQueryState();
    loadVendors();
  };
  if (!navigator.geolocation) return onFailure();

  navigator.geolocation.getCurrentPosition(
    (position) => {
      vendorLocation.value = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        radiusKm: 2,
      };
      syncVendorQueryState();
      loadVendors();
    },
    onFailure,
    { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 },
  );
}

function syncVendorQueryState() {
  router.replace({
    query: {
      ...currentMarketQuery(),
      ...marketDirectoryReturnQuery(),
    },
  });
}

function currentMarketQuery() {
  const query = { ...route.query };
  for (const key of [
    "q",
    "categoryName",
    "serviceType",
    "resultKind",
    "takeaway",
    "delivery",
    "sortBy",
    "lat",
    "lng",
    "radiusKm",
    "vendorQ",
    "vendorTakeaway",
    "vendorDelivery",
    "vendorSortBy",
    "vendorLat",
    "vendorLng",
    "vendorRadiusKm",
  ]) {
    delete query[key];
  }

  const state = marketSearchState.value;
  if (state.q) query.q = state.q;
  if (state.categoryName) query.categoryName = state.categoryName;
  if (state.serviceType) query.serviceType = state.serviceType;
  if (state.resultKind !== "all") query.resultKind = state.resultKind;
  if (state.takeaway) query.takeaway = "true";
  if (state.delivery) query.delivery = "true";
  if (state.sortBy !== "relevance") query.sortBy = state.sortBy;
  if (state.sortBy === "distance" && state.lat != null) {
    query.lat = String(state.lat);
  }
  if (state.sortBy === "distance" && state.lng != null) {
    query.lng = String(state.lng);
  }
  if (state.sortBy === "distance" && state.radiusKm != null) {
    query.radiusKm = String(state.radiusKm);
  }

  const vendorSearch = vendorQuery.value.trim();
  if (vendorSearch) query.vendorQ = vendorSearch;
  if (takeawayOnly.value) query.vendorTakeaway = "true";
  if (deliveryOnly.value) query.vendorDelivery = "true";
  if (vendorLocation.value) {
    query.vendorSortBy = "distance";
    query.vendorLat = String(vendorLocation.value.lat);
    query.vendorLng = String(vendorLocation.value.lng);
    query.vendorRadiusKm = String(vendorLocation.value.radiusKm);
  }

  return query;
}

function openVendor(vendor: { restaurantId: string }) {
  if (vendorIsClosedToday(vendor)) {
    toast.error(t("markets.vendors.notOpenToday"));
    return;
  }
  router.push({
    name: "ShopMenu",
    params: { restaurantId: vendor.restaurantId },
    query: marketReturnQuery(),
  });
}

function openVendorServices(vendor: { restaurantId: string }) {
  if (vendorIsClosedToday(vendor)) {
    toast.error(t("markets.vendors.notOpenToday"));
    return;
  }
  router.push({
    name: "ShopMenu",
    params: { restaurantId: vendor.restaurantId },
    query: {
      ...shopMenuServicesQuery(),
      ...marketReturnQuery(),
    },
  });
}

function vendorIsClosedToday(vendor: {
  restaurantId: string;
  isOpen?: boolean;
}) {
  const listed = store.vendors.find(
    (entry) => entry.restaurantId === vendor.restaurantId,
  );
  return vendor.isOpen === false || listed?.isOpen === false;
}

async function startTakeaway(vendor: MarketVendor) {
  if (vendorIsClosedToday(vendor)) {
    toast.error(t("markets.vendors.notOpenToday"));
    return;
  }
  await startTakeawayForRestaurant(vendor.restaurantId, marketReturnQuery());
}

async function startDishTakeaway(dish: DishSearchResult) {
  await startTakeawayForRestaurant(dish.restaurantId, {
    ...shopMenuItemQuery(dish),
    ...marketReturnQuery(),
  });
}

async function startTakeawayForRestaurant(
  restaurantId: string,
  query: Record<string, string> = {},
) {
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
  }
}

function openDishVendor(dish: DishSearchResult) {
  router.push({
    name: "ShopMenu",
    params: { restaurantId: dish.restaurantId },
    query: {
      ...shopMenuItemQuery(dish),
      ...marketReturnQuery(),
    },
  });
}

function openServiceVendor(service: ServiceSearchResult) {
  router.push({
    name: "ShopMenu",
    params: { restaurantId: service.restaurantId },
    query: {
      ...shopMenuServiceQuery(service),
      ...marketReturnQuery(),
    },
  });
}

function syncMarketSearchState(state: MarketSearchState) {
  marketSearchState.value = state;
  router.replace({
    query: {
      ...currentMarketQuery(),
      ...marketDirectoryReturnQuery(),
    },
  });
}

function applyDishCategoryShortcut(categoryName: string) {
  syncShortcutSearchState({
    q: "",
    categoryName,
    serviceType: "",
    resultKind: "menu_item",
    takeaway: false,
    delivery: false,
    sortBy: "relevance",
    lat: undefined,
    lng: undefined,
    radiusKm: undefined,
  });
}

function applyProductCategoryShortcut(categoryName: string) {
  syncShortcutSearchState({
    q: "",
    categoryName,
    serviceType: "",
    resultKind: "product",
    takeaway: false,
    delivery: false,
    sortBy: "relevance",
    lat: undefined,
    lng: undefined,
    radiusKm: undefined,
  });
}

function applyServiceTypeShortcut(
  serviceType: NonNullable<SearchFilters["serviceType"]>,
) {
  syncShortcutSearchState({
    q: "",
    categoryName: "",
    serviceType,
    resultKind: "service",
    takeaway: false,
    delivery: false,
    sortBy: "relevance",
    lat: undefined,
    lng: undefined,
    radiusKm: undefined,
  });
}

function syncShortcutSearchState(state: MarketSearchState) {
  syncMarketSearchState(state);
  marketSearchKey.value += 1;
}

function serviceTypeLabel(
  serviceType: NonNullable<SearchFilters["serviceType"]>,
) {
  return t(`markets.serviceType.${serviceType}`);
}

function marketReturnQuery() {
  return shopMenuReturnQuery({
    path: currentMarketPath(),
    label: store.selectedMarket?.name ?? t("markets.detail.fallbackTitle"),
  });
}

function currentMarketPath() {
  const query = {
    ...currentMarketQuery(),
    ...marketDirectoryReturnQuery(),
  };
  const searchParams = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (typeof value === "string") searchParams.set(key, value);
  });
  const queryString = searchParams.toString();
  return `/markets/${slug()}${queryString ? `?${queryString}` : ""}`;
}

function marketDirectoryReturnQuery() {
  if (!returnContext.value) return {};

  return {
    returnPath: returnContext.value.path,
    returnLabel: returnContext.value.label,
  };
}

function navigateSection(event: MouseEvent, index: number) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  const anchor = event.currentTarget as HTMLAnchorElement;
  // Replacing adds no Back step. The router scrolls to the very top of the
  // target, under the bar; scrollIntoView afterwards honours scroll-margin.
  void Promise.resolve(
    router.replace({ hash: anchor.hash, query: route.query }),
  ).then(() => requestAnimationFrame(() => scrollToSection(index)));
}

function goBack() {
  if (returnContext.value) {
    router.push(returnContext.value.path);
    return;
  }

  router.back();
}

function refreshFavoriteState() {
  localFavorite.value = store.selectedMarket
    ? isFavoriteMarket(store.selectedMarket.id)
    : false;
}

async function toggleFavorite() {
  // Captured: the store drops the market when the page is left mid-request.
  const market = store.selectedMarket;
  if (!market) return;
  if (!hasCustomerSession()) {
    localFavorite.value = toggleFavoriteMarket(market);
    return;
  }

  const request = following.toggle("market", market.id);
  setFavoriteMarket(market, following.isFollowing("market", market.id));
  try {
    await request;
  } catch (error) {
    setFavoriteMarket(market, following.isFollowing("market", market.id));
    toast.error(t("markets.detail.favoriteSyncFailed"));
    console.error("Failed to sync market favorite:", error);
  }
}

function vendorItemCount(vendor: MarketCartVendor) {
  return vendor.items.reduce((total, item) => total + item.quantity, 0);
}

async function submitMarketCheckout() {
  if (!marketCart.value || !canSubmitMarketCheckout.value) return;

  isSubmittingMarketCheckout.value = true;
  try {
    const checkoutMarketSlug = marketCart.value.marketSlug;
    const checkout = await orderApi.createMarketCheckout({
      marketSlug: checkoutMarketSlug,
      guestName: "Guest",
      phoneLastDigits: marketCheckoutPhoneLastDigits.value,
      vendors: marketCart.value.vendors.map((vendor) => ({
        restaurantId: vendor.restaurantId,
        items: vendor.items.map((item) => ({
          menuItemId: item.menuItem.id,
          quantity: item.quantity,
          customizations: item.customizations,
          notes: item.notes,
        })),
      })),
    });

    marketCheckoutResult.value = checkout;
    marketCartStore.clearMarket(checkoutMarketSlug);
    toast.success(t("markets.detail.checkoutSuccess"));
    router.push({
      name: "MarketCheckoutTracking",
      params: {
        slug: checkoutMarketSlug,
        checkoutId: checkout.checkout.id,
      },
    });
  } catch (error) {
    console.error("Market checkout failed:", error);
    const { code } = parseUserFacingError(error);
    if (code === "VENDOR_NOT_OPEN_TODAY" && marketCart.value) {
      for (const restaurantId of closedVendorIdsFrom(error)) {
        marketCartStore.removeVendor(marketCart.value.marketSlug, restaurantId);
      }
      toast.error(t("markets.detail.vendorNotOpenToday"));
      return;
    }
    toast.error(
      t(
        code === "MARKET_VENDOR_ACTIVE_ORDER_EXISTS"
          ? "markets.checkout.vendorActiveOrder"
          : "markets.detail.checkoutFailed",
      ),
    );
  } finally {
    isSubmittingMarketCheckout.value = false;
  }
}

function closedVendorIdsFrom(error: unknown): string[] {
  const apiError = error as {
    details?: { restaurantIds?: unknown };
    response?: {
      data?: { error?: { details?: { restaurantIds?: unknown } } };
    };
  } | null;
  const details = apiError?.details ?? apiError?.response?.data?.error?.details;
  return Array.isArray(details?.restaurantIds)
    ? details.restaurantIds.filter((id): id is string => typeof id === "string")
    : [];
}

async function openContactProfile(vendor: MarketVendor) {
  selectedContactVendor.value = vendor;
  contactProfile.value = null;
  faqQuery.value = "";
  contactLoading.value = true;
  contactFailed.value = false;
  try {
    contactProfile.value = await restaurantContactApi.getContactProfile(
      vendor.restaurantId,
    );
  } catch (error) {
    console.error("Failed to load contact profile:", error);
    contactFailed.value = true;
  } finally {
    contactLoading.value = false;
  }
}

function closeContactProfile() {
  selectedContactVendor.value = null;
  contactProfile.value = null;
  faqQuery.value = "";
}

const contactChannelLabels: Record<string, string> = {
  line: "LINE",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  telegram: "Telegram",
};

const availableContactChannels = computed(() => {
  const channels = contactProfile.value?.messagingChannels ?? {};
  return Object.entries(channels)
    .filter(([, url]) => typeof url === "string" && url.length > 0)
    .map(([key, url]) => ({
      key,
      label: contactChannelLabels[key] ?? key,
      url,
    }));
});

const filteredFaqs = computed(() => {
  const query = faqQuery.value.trim().toLowerCase();
  const faqs = contactProfile.value?.faqs ?? [];
  if (!query) return faqs;

  return faqs.filter((faq) => {
    const haystack = [faq.question, faq.answer, ...faq.keywords]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
});

let disposed = false;

async function loadMarket() {
  // Start both requests together unless navigation immediately disposes the view.
  queueMicrotask(() => {
    if (!disposed) loadVendors();
  });
  await store.loadMarketDetail(slug());
  if (disposed) return;
  const market = store.selectedMarket;
  if (!market) return;
  marketCartStore.initializeMarket(market.slug, market.name);
  recordRecentMarket(market);
  void syncRecentMarketVisit(market).catch((error) => {
    console.error("Failed to sync recent market visit:", error);
  });
  refreshFavoriteState();
  if (hasCustomerSession()) void following.ensureLoaded();
  applyMarketSeoMeta({
    market,
    vendorCount: store.marketVendorCount,
    path: route.fullPath,
  });
}

onMounted(loadMarket);

onBeforeUnmount(() => {
  disposed = true;
  if (queryTimer) clearTimeout(queryTimer);
  closeContactProfile();
  store.resetSelectedMarket();
});
</script>
