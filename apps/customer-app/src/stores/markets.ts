import { defineStore } from "pinia";
import { computed, ref } from "vue";
import {
  marketsApi,
  type ListMarketsParams,
  type MarketDetail,
  type MarketExplorationSummary,
  type MarketListItem,
  type MarketVendor,
  type NearbyMarketsParams,
  type VendorFilters,
} from "@/services/marketsApi";

const DEFAULT_VENDOR_LIMIT = 20;
const DEFAULT_MARKET_LIMIT = 20;

export const useMarketsStore = defineStore("markets", () => {
  const markets = ref<MarketListItem[]>([]);
  const nearbyMarkets = ref<Array<MarketListItem & { distanceKm: number }>>([]);
  const selectedMarket = ref<MarketDetail | null>(null);
  const explorationSummary = ref<MarketExplorationSummary | null>(null);
  const vendors = ref<MarketVendor[]>([]);
  // The filtered list can arrive before the market summary.
  const marketVendorCount = ref(0);
  const filteredVendorCount = ref<number>();
  const vendorCount = computed(
    () => filteredVendorCount.value ?? marketVendorCount.value,
  );
  const vendorPage = ref(1);
  const vendorLimit = ref(DEFAULT_VENDOR_LIMIT);
  const total = ref(0);
  const page = ref(1);
  const marketLimit = ref(DEFAULT_MARKET_LIMIT);
  type RequestKind = "List" | "Nearby" | "Detail" | "Vendors";
  const pending = ref(new Map<RequestKind, symbol>());
  const vendorsLoading = computed(() => pending.value.has("Vendors"));
  const loading = computed(
    () =>
      pending.value.has("List") ||
      pending.value.has("Nearby") ||
      pending.value.has("Detail"),
  );
  /**
   * An i18n key, never prose — the views render it through `t()`. A server
   * message baked in here can only ever be in one language.
   */
  const errors = ref<Partial<Record<RequestKind, string>>>({});

  const hasMarkets = computed(
    () => markets.value.length > 0 || nearbyMarkets.value.length > 0,
  );
  const hasMoreMarkets = computed(() => markets.value.length < total.value);
  const hasMoreVendors = computed(
    () => vendors.value.length < vendorCount.value,
  );

  async function load<T>(
    kind: RequestKind,
    fetch: () => Promise<T>,
    apply: (response: T) => void,
  ) {
    const request = Symbol();
    pending.value.set(kind, request);
    delete errors.value[kind];
    try {
      const response = await fetch();
      if (pending.value.get(kind) === request) apply(response);
    } catch (e) {
      if (pending.value.get(kind) !== request) return;
      console.error(`Market ${kind} load failed:`, e);
      errors.value[kind] = `markets.load${kind}Failed`;
    } finally {
      if (pending.value.get(kind) === request) pending.value.delete(kind);
    }
  }

  function fetchMarkets(params: ListMarketsParams, append: boolean) {
    return load(
      "List",
      () =>
        marketsApi.listMarkets({
          ...params,
          page: params.page ?? 1,
          limit: params.limit ?? DEFAULT_MARKET_LIMIT,
        }),
      (response) => {
        if (append) markets.value.push(...response.markets);
        else markets.value = response.markets;
        total.value = response.total;
        page.value = response.page;
        marketLimit.value = response.limit;
      },
    );
  }

  const loadMarkets = (params: ListMarketsParams = {}) =>
    fetchMarkets(params, false);

  async function loadMoreMarkets(
    params: Omit<ListMarketsParams, "page" | "limit"> = {},
  ) {
    if (!hasMoreMarkets.value || loading.value) return;
    await fetchMarkets(
      { ...params, page: page.value + 1, limit: marketLimit.value },
      true,
    );
  }

  function loadNearby(params: NearbyMarketsParams) {
    return load(
      "Nearby",
      () => marketsApi.findNearby(params),
      (response) => {
        nearbyMarkets.value = response.markets;
      },
    );
  }

  function loadMarketDetail(slug: string) {
    selectedMarket.value = null;
    explorationSummary.value = null;
    filteredVendorCount.value = undefined;
    marketVendorCount.value = 0;
    return load(
      "Detail",
      () => marketsApi.getMarket(slug),
      (response) => {
        selectedMarket.value = response.market;
        marketVendorCount.value = response.vendorCount;
        explorationSummary.value = response.explorationSummary ?? null;
      },
    );
  }

  function fetchVendors(slug: string, filters: VendorFilters, append: boolean) {
    return load(
      "Vendors",
      () =>
        marketsApi.listVendors(slug, {
          ...filters,
          page: filters.page ?? 1,
          limit: filters.limit ?? DEFAULT_VENDOR_LIMIT,
        }),
      (response) => {
        if (append) vendors.value.push(...response.vendors);
        else vendors.value = response.vendors;
        filteredVendorCount.value = response.total;
        vendorPage.value = response.page;
        vendorLimit.value = response.limit;
      },
    );
  }

  const loadVendors = (slug: string, filters: VendorFilters = {}) =>
    fetchVendors(slug, filters, false);

  async function loadMoreVendors(
    slug: string,
    filters: Omit<VendorFilters, "page" | "limit"> = {},
  ) {
    if (!hasMoreVendors.value || vendorsLoading.value) return;
    await fetchVendors(
      slug,
      { ...filters, page: vendorPage.value + 1, limit: vendorLimit.value },
      true,
    );
  }

  function resetSelectedMarket() {
    delete errors.value.Detail;
    delete errors.value.Vendors;
    pending.value.delete("Detail");
    pending.value.delete("Vendors");
    selectedMarket.value = null;
    explorationSummary.value = null;
    vendors.value = [];
    marketVendorCount.value = 0;
    filteredVendorCount.value = undefined;
    vendorPage.value = 1;
    vendorLimit.value = DEFAULT_VENDOR_LIMIT;
  }

  return {
    markets,
    nearbyMarkets,
    selectedMarket,
    explorationSummary,
    vendors,
    vendorCount,
    marketVendorCount,
    hasMoreVendors,
    total,
    page,
    hasMoreMarkets,
    loading,
    vendorsLoading,
    errors,
    hasMarkets,
    loadMarkets,
    loadMoreMarkets,
    loadNearby,
    loadMarketDetail,
    loadVendors,
    loadMoreVendors,
    resetSelectedMarket,
  };
});
