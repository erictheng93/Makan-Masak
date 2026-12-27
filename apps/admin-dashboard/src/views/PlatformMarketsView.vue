<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("pages.platformMarkets") }}</h1>
      <button
        type="button"
        class="btn-secondary"
        :disabled="isLoading"
        @click="loadMarkets"
      >
        <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("platformMarkets.refresh") }}
      </button>
      <p>{{ t("platformMarkets.subtitle") }}</p>
    </header>

    <div class="ui-tabs">
      <button
        type="button"
        :aria-pressed="view === 'markets'"
        @click="view = 'markets'"
      >
        {{ t("platformMarkets.tabs.markets") }}
      </button>
      <a
        href="#market-operations"
        data-testid="market-operations-link"
        :aria-current="view === 'operations' ? 'page' : undefined"
        @click.prevent="view = 'operations'"
      >
        {{ t("platformMarkets.tabs.operations", { count: pendingCount }) }}
      </a>
    </div>

    <div
      v-if="returnedMarket"
      data-testid="returned-market-reindex-notice"
      class="ui-panel ui-toolbar justify-between p-4 text-sm"
    >
      <p class="min-w-60 flex-1">
        {{
          t("platformMarkets.reindex.returned", { name: returnedMarket.name })
        }}
      </p>
      <button
        type="button"
        data-testid="returned-market-reindex"
        class="btn-primary"
        :disabled="isReindexingDiscovery"
        @click="reindexDiscovery"
      >
        {{
          isReindexingDiscovery
            ? t("platformMarkets.reindex.busy")
            : t("platformMarkets.reindex.action")
        }}
      </button>
    </div>

    <div v-show="view === 'markets'" class="ui-page">
      <dl class="ui-stat-strip">
        <div v-for="stat in summary" :key="stat.key" class="ui-stat">
          <dt>{{ t(`platformMarkets.stats.${stat.key}`) }}</dt>
          <dd class="ui-stat-value" :class="stat.tone">{{ stat.value }}</dd>
        </div>
      </dl>

      <section v-if="areaReadiness.length > 0" class="ui-panel p-4">
        <div class="ui-toolbar justify-between">
          <h2 class="text-base font-semibold">
            {{ t("platformMarkets.areas.title") }}
          </h2>
          <button
            type="button"
            data-testid="export-area-readiness"
            class="btn-ghost btn-sm"
            :disabled="isLoading"
            @click="downloadAreaReadinessCsv"
          >
            <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
            {{ t("platformMarkets.export.areas") }}
          </button>
        </div>
        <p class="text-xs text-ios-secondary">
          {{ t("platformMarkets.areas.hint") }}
        </p>
        <ul class="divide-y divide-ios-separator">
          <li
            v-for="area in areaReadiness.slice(0, 6)"
            :key="`${area.city}-${area.district}`"
            role="button"
            tabindex="0"
            data-testid="area-readiness-row"
            class="ui-toolbar cursor-pointer justify-between py-3 text-sm"
            :aria-pressed="isSelectedArea(area)"
            @click="selectArea(area)"
            @keydown.enter.prevent="selectArea(area)"
            @keydown.space.prevent="selectArea(area)"
          >
            <div class="min-w-60 flex-1">
              <h3
                class="font-medium"
                :class="isSelectedArea(area) && 'text-primary-600'"
              >
                {{ area.city }} · {{ area.district }}
              </h3>
              <p class="text-xs text-ios-secondary">
                {{
                  t("platformMarkets.areas.summary", {
                    markets: area.marketCount,
                    vendors: area.vendorCount,
                    products: area.searchableProductCount,
                    services: area.publicServiceCount,
                    score: area.averageReadinessScore,
                  })
                }}
              </p>
            </div>
            <span class="badge badge-warning">
              {{
                t("platformMarkets.areas.total", {
                  count: area.totalCatalogGapVendors,
                })
              }}
            </span>
            <div class="ui-toolbar !gap-2">
              <button
                v-for="gap in areaGaps(area)"
                :key="gap.testid"
                type="button"
                :data-testid="gap.testid"
                class="btn-secondary btn-sm"
                @click.stop="selectAreaGap(area, gap.filter)"
              >
                {{ t(gap.label, { count: gap.count }) }}
              </button>
            </div>
          </li>
        </ul>
      </section>

      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4 pb-0">
          <h2 class="text-base font-semibold">
            {{ t("platformMarkets.table.listTitle") }}
          </h2>
          <div class="ui-toolbar !gap-1">
            <button
              type="button"
              data-testid="export-catalog-gaps"
              class="btn-ghost btn-sm"
              :disabled="isLoading || catalogGapRowCount === 0"
              @click="downloadCatalogGapCsv"
            >
              <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("platformMarkets.export.gaps") }}
            </button>
            <button
              type="button"
              data-testid="export-vendor-import-worklist"
              class="btn-ghost btn-sm"
              :disabled="isLoading || vendorImportWorklistRowCount === 0"
              @click="downloadVendorImportWorklistCsv"
            >
              <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("platformMarkets.export.worklist") }}
            </button>
          </div>
        </div>

        <div class="ui-toolbar p-4">
          <div class="relative min-w-60 flex-1">
            <MagnifyingGlassIcon
              class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
              aria-hidden="true"
            />
            <input
              v-model="query"
              type="search"
              data-testid="platform-market-query"
              class="w-full pl-10"
              :placeholder="t('platformMarkets.search')"
              :aria-label="t('platformMarkets.search')"
            />
          </div>
          <select
            v-model="readinessFilter"
            data-testid="market-readiness-filter"
            class="w-full sm:w-56"
            :aria-label="t('platformMarkets.filters.label')"
          >
            <option
              v-for="option in filterOptions"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </select>
          <div
            v-if="selectedArea"
            data-testid="selected-area-filter"
            class="ui-toolbar w-full text-sm text-ios-secondary"
          >
            <span>
              {{ t("platformMarkets.selectedArea", { ...selectedArea }) }}
            </span>
            <button
              type="button"
              data-testid="clear-area-filter"
              class="btn-ghost btn-sm"
              @click="clearArea"
            >
              {{ t("platformMarkets.clearArea") }}
            </button>
          </div>
        </div>

        <p v-if="marketQrError" role="alert" class="px-4 pb-3 text-ios-red">
          {{ marketQrError }}
        </p>
        <div v-if="loadError" role="alert" class="ui-toolbar px-4 pb-4 text-sm">
          <span class="text-ios-red">
            {{ t("platformMarkets.errors.load") }}
          </span>
          <button
            type="button"
            class="btn-secondary btn-sm"
            @click="loadMarkets"
          >
            {{ t("platformMarkets.refresh") }}
          </button>
        </div>

        <div v-if="isLoading && !markets.length" class="space-y-3 p-4">
          <div v-for="row in 4" :key="row" class="ui-skeleton h-12" />
        </div>
        <div
          v-else-if="!filteredMarkets.length && !loadError"
          class="ui-empty-state"
        >
          <MapPinIcon aria-hidden="true" />
          <h3>{{ t("platformMarkets.empty.title") }}</h3>
          <p>{{ t("platformMarkets.empty.hint") }}</p>
          <button
            v-if="query || readinessFilter !== 'all' || selectedArea"
            type="button"
            class="btn-secondary"
            @click="clearFilters"
          >
            {{ t("platformMarkets.clearFilters") }}
          </button>
        </div>
        <ul v-else-if="isCompact" class="divide-y divide-ios-separator">
          <li
            v-for="row in rows"
            :key="row.market.id"
            class="space-y-2 p-4 text-sm"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="font-semibold">{{ row.market.name }}</p>
                <p class="text-xs text-ios-secondary">
                  {{ row.market.city }} · {{ row.market.district }} ·
                  {{
                    t("platformMarkets.table.vendorCount", {
                      count: row.market.vendorCount ?? 0,
                    })
                  }}
                </p>
              </div>
              <span :class="`badge ${row.tone}`">{{ row.status }}</span>
            </div>
            <p class="text-ios-secondary">
              <span data-testid="catalog-priority" class="font-medium">
                {{
                  t("platformMarkets.table.priority", { score: row.priority })
                }}
              </span>
              · {{ row.gaps }}
            </p>
            <MarketRowActions
              :market="row.market"
              :busy="generatingMarketQrId === row.market.id"
              :deletable="canDeleteMarkets"
              :deleting="deletingMarket"
              @details="detailsId = row.market.id"
              @qr="downloadMarketQr(row.market)"
              @poster="printMarketQrPoster(row.market)"
              @broadcast="broadcastMarket = row.market"
              @delete="deleteMarket(row.market)"
              @edit="startEditing(row.market)"
            />
          </li>
        </ul>
        <div v-else class="ui-table-scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t("platformMarkets.table.market") }}</th>
                <th>{{ t("platformMarkets.table.area") }}</th>
                <th class="!text-end">
                  {{ t("platformMarkets.table.vendors") }}
                </th>
                <th>{{ t("platformMarkets.table.completeness") }}</th>
                <th>{{ t("platformMarkets.table.missing") }}</th>
                <th class="!text-end">
                  {{ t("platformMarkets.table.actions") }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.market.id">
                <td>
                  <p class="font-medium">{{ row.market.name }}</p>
                  <p class="text-xs text-ios-secondary">
                    /{{ row.market.slug }}
                  </p>
                </td>
                <td class="whitespace-nowrap">
                  {{ row.market.city }} · {{ row.market.district }}
                </td>
                <td class="!text-end">{{ row.market.vendorCount ?? 0 }}</td>
                <td>
                  <span :class="`badge ${row.tone}`">{{ row.status }}</span>
                  <p
                    data-testid="catalog-priority"
                    class="mt-1 whitespace-nowrap text-xs text-ios-secondary"
                  >
                    {{
                      t("platformMarkets.table.priority", {
                        score: row.priority,
                      })
                    }}
                  </p>
                </td>
                <td class="min-w-40 text-ios-secondary">{{ row.gaps }}</td>
                <td>
                  <MarketRowActions
                    :market="row.market"
                    :busy="generatingMarketQrId === row.market.id"
                    :deletable="canDeleteMarkets"
                    :deleting="deletingMarket"
                    class="justify-end"
                    @details="detailsId = row.market.id"
                    @qr="downloadMarketQr(row.market)"
                    @poster="printMarketQrPoster(row.market)"
                    @broadcast="broadcastMarket = row.market"
                    @delete="deleteMarket(row.market)"
                    @edit="startEditing(row.market)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <MarketOperationsPanel
      v-show="view === 'operations'"
      id="market-operations"
      :index-status="discoveryIndexStatus"
      :status-error="discoveryIndexStatusError"
      :is-reindexing="isReindexingDiscovery"
      :reindex-result="discoveryReindexResult"
      :reindex-error="discoveryReindexError"
      :reload="loadMarkets"
      @reindex="reindexDiscovery"
      @edit="startEditing"
      @pending="pendingCount = $event"
    />

    <MarketDetailsDialog
      :market="detailsMarket"
      :is-reindexing="isReindexingDiscovery"
      @close="detailsId = null"
      @reindex="reindexDiscovery"
      @edit="editFromDetails"
      @manage="
        (vendor, target) => manageVendorGap(vendor, target, detailsMarket!)
      "
    />

    <MarketEditorDialog
      v-model:tab="editorTab"
      :market="editingMarket"
      :is-reindexing="isReindexingDiscovery"
      :stale-notice="staleNotice"
      :reload="loadMarkets"
      @close="editingMarket = null"
      @reindex="reindexDiscovery"
      @stale="markSearchIndexStale"
      @manage="
        (vendor, target) => manageVendorGap(vendor, target, editingMarket!)
      "
    />

    <!-- 市集推播（#335）：元件與店家後台共用，差別由 scopeType 決定。 -->
    <AppDialog
      :open="!!broadcastMarket"
      :title="
        broadcastMarket
          ? t('platformMarkets.broadcast.title', { name: broadcastMarket.name })
          : ''
      "
      size="lg"
      persistent
      data-testid="market-broadcast-panel"
      @close="broadcastMarket = null"
    >
      <template v-if="broadcastMarket">
        <p class="mb-4 text-sm text-ios-secondary">
          {{ t("platformMarkets.broadcast.hint") }}
        </p>
        <BroadcastComposer scope-type="market" :scope-id="broadcastMarket.id" />
      </template>
      <template #footer>
        <button
          type="button"
          data-testid="close-market-broadcast"
          class="btn-secondary"
          @click="broadcastMarket = null"
        >
          {{ t("platformMarkets.broadcast.close") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
} from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import BroadcastComposer from "@/components/broadcasts/BroadcastComposer.vue";
import MarketDetailsDialog, {
  type EditorTab,
} from "@/components/markets/MarketDetailsDialog.vue";
import MarketEditorDialog from "@/components/markets/MarketEditorDialog.vue";
import MarketOperationsPanel from "@/components/markets/MarketOperationsPanel.vue";
import MarketRowActions from "@/components/markets/MarketRowActions.vue";
import { buildMarketQrPosterHtml } from "@/components/markets/marketQrPoster";
import { readinessSummary } from "@/components/markets/marketGaps";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useAsyncAction } from "@/composables/useAsyncAction";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import {
  marketsService,
  type MarketAreaReadinessSummary,
  type MarketCatalogGapVendor,
  type MarketListItem,
} from "@/services/marketsService";
import {
  discoveryService,
  type DiscoveryIndexStatus,
  type DiscoveryReindexResult,
} from "@/services/discoveryService";
import { useAuthStore } from "@/stores/auth";
import {
  filterMarketsByReadiness,
  hasMapLayoutGap,
  marketCatalogGapPriority,
  marketHasNoSearchableCatalog,
  marketHasNoVendors,
  marketReadinessStats,
  sortMarketsByCatalogPriority,
  type MarketReadinessFilter,
} from "@/utils/marketPublicReadinessWorkbench";
import {
  buildMarketCatalogGapCsv,
  buildMarketVendorImportWorklistCsv,
  countMarketCatalogGapRows,
  countMarketVendorImportWorklistRows,
  marketCatalogGapCsvFilename,
  marketVendorImportWorklistCsvFilename,
} from "@/utils/marketCatalogGapExport";
import {
  buildMarketAreaReadinessCsv,
  marketAreaReadinessCsvFilename,
} from "@/utils/marketAreaReadinessExport";
import { useI18n } from "@/i18n";

type MarketAreaKey = Pick<MarketAreaReadinessSummary, "city" | "district">;

const FILTERS: MarketReadinessFilter[] = [
  "all",
  "ready",
  "blocked",
  "missingProducts",
  "missingServices",
  "missingStalls",
  "missingMaps",
  "missingEntrypoints",
  "emptyVendors",
  "emptyCatalog",
  "unknown",
];

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const { confirm } = useConfirmModal();
const toast = useToast();
const { t, locale } = useI18n();
const isCompact = useIsCompactViewport();

const markets = ref<MarketListItem[]>([]);
const areaReadiness = ref<MarketAreaReadinessSummary[]>([]);
const selectedArea = ref<MarketAreaKey | null>(areaFromQuery());
const isLoading = ref(true);
const loadError = ref(false);
const view = ref<"markets" | "operations">("markets");
const pendingCount = ref(0);
const isReindexingDiscovery = ref(false);
const discoveryIndexStatus = ref<DiscoveryIndexStatus | null>(null);
const discoveryIndexStatusError = ref("");
const discoveryReindexResult = ref<DiscoveryReindexResult | null>(null);
const discoveryReindexError = ref("");
const query = ref(firstQueryString(route.query.marketSlug) ?? "");
const readinessFilter = ref<MarketReadinessFilter>("all");
const editingMarket = ref<MarketListItem | null>(null);
const editorTab = ref<EditorTab>("profile");
const staleNotice = ref("");
const detailsId = ref<string | null>(null);
const broadcastMarket = ref<MarketListItem | null>(null);
const generatingMarketQrId = ref<string | null>(null);
const marketQrError = ref("");

const returnedMarketSlug = computed(() =>
  firstQueryString(route.query.marketSlug),
);
const returnedMarket = computed(() => {
  if (!returnedMarketSlug.value) return null;
  return (
    markets.value.find((market) => market.slug === returnedMarketSlug.value) ??
    null
  );
});
const areaFilteredMarkets = computed(() => {
  if (!selectedArea.value) return markets.value;

  return markets.value.filter(
    (market) =>
      market.city === selectedArea.value?.city &&
      market.district === selectedArea.value?.district,
  );
});
const filteredMarkets = computed(() =>
  sortMarketsByCatalogPriority(
    filterMarketsByReadiness(
      areaFilteredMarkets.value,
      readinessFilter.value,
      query.value,
    ),
  ),
);

const summary = computed(() => {
  const data = marketReadinessStats(markets.value);
  return [
    { key: "total", value: data.total, tone: "" },
    { key: "ready", value: data.ready, tone: "" },
    {
      key: "blocked",
      value: data.blocked,
      tone: data.blocked > 0 ? "text-ios-orange" : "",
    },
    { key: "score", value: `${data.averageScore}%`, tone: "" },
  ];
});
const filterOptions = computed(() =>
  FILTERS.map((value) => ({
    value,
    label: t("platformMarkets.filters.option", {
      label: t(`platformMarkets.filters.${value}`),
      count: filterMarketsByReadiness(areaFilteredMarkets.value, value).length,
    }),
  })),
);
const rows = computed(() =>
  filteredMarkets.value.map((market) => ({
    market,
    priority: marketCatalogGapPriority(market),
    status: readinessSummary(t, market.publicReadiness),
    tone: !market.publicReadiness
      ? ""
      : market.publicReadiness.ready
        ? "badge-success"
        : "badge-warning",
    gaps: gapLine(market),
  })),
);
const detailsMarket = computed(
  () => markets.value.find((market) => market.id === detailsId.value) ?? null,
);
const catalogGapRowCount = computed(() =>
  countMarketCatalogGapRows(filteredMarkets.value),
);
const vendorImportWorklistRowCount = computed(() =>
  countMarketVendorImportWorklistRows(filteredMarkets.value),
);

/** The first two gaps by name; the rest are behind the details button. */
function gapLine(market: MarketListItem) {
  const coverage = market.catalogCoverage;
  const counted = (
    [
      ["products", coverage?.vendorsMissingSearchableProducts],
      ["services", coverage?.vendorsMissingPublicServices],
      ["bookingUrls", coverage?.vendorsMissingBookingUrls],
      ["stallNumbers", coverage?.vendorsMissingStallNumbers],
      ["mapPositions", coverage?.vendorsMissingMapPositions],
      ["entrypoints", coverage?.vendorsMissingSearchEntrypoints],
    ] as const
  ).flatMap(([key, count]) =>
    count
      ? [
          t("platformMarkets.gaps.count", {
            label: t(`platformMarkets.gaps.${key}`),
            count,
          }),
        ]
      : [],
  );
  const all = [
    ...(marketHasNoVendors(market)
      ? [t("platformMarkets.issues.vendors")]
      : []),
    ...(marketHasNoSearchableCatalog(market)
      ? [t("platformMarkets.issues.products")]
      : []),
    ...counted,
    ...(hasMapLayoutGap(market)
      ? [t("platformMarkets.details.noMapLayout")]
      : []),
    ...(market.publicReadiness?.issues ?? [])
      .filter((issue) => !["vendors", "products", "map"].includes(issue.key))
      .map((issue) => t(`platformMarkets.issues.${issue.key}`)),
  ];
  if (!all.length) return "-";
  const list = all.slice(0, 2).join(t("platformMarkets.table.separator"));
  return all.length > 2
    ? t("platformMarkets.table.more", { list, count: all.length })
    : list;
}

function areaGaps(area: MarketAreaReadinessSummary) {
  return (
    [
      ["missing-products", "missingProducts", "missingProducts", true],
      ["missing-services", "missingServices", "missingServices", true],
      ["empty-vendors", "emptyVendors", "emptyVendors", false],
      ["empty-catalog", "emptyCatalog", "emptyCatalog", false],
    ] as const
  )
    .map(([testid, filter, label, always]) => ({
      testid: `area-gap-${testid}`,
      filter,
      label: `platformMarkets.areas.${label}`,
      count: {
        missingProducts: area.vendorsMissingSearchableProducts,
        missingServices: area.vendorsMissingPublicServices,
        emptyVendors: area.marketsWithoutVendors,
        emptyCatalog: area.marketsWithoutSearchableCatalog,
      }[filter],
      always,
    }))
    .filter((gap) => gap.always || gap.count);
}

function clearFilters() {
  query.value = "";
  readinessFilter.value = "all";
  if (selectedArea.value) clearArea();
}

async function loadMarkets() {
  isLoading.value = true;
  loadError.value = false;
  try {
    const [marketRows, areaRows] = await Promise.all([
      marketsService.listPlatformReadiness(),
      marketsService.listAreaReadiness(),
    ]);
    markets.value = marketRows;
    areaReadiness.value = areaRows;
  } catch (error) {
    console.error("Failed to load markets:", error);
    loadError.value = true;
  } finally {
    isLoading.value = false;
  }
}

async function loadDiscoveryIndexStatus() {
  discoveryIndexStatusError.value = "";
  try {
    discoveryIndexStatus.value = await discoveryService.getIndexStatus();
  } catch (error) {
    console.error("Failed to load discovery index status:", error);
    discoveryIndexStatus.value = null;
    discoveryIndexStatusError.value = t("platformMarkets.index.statusFailed");
  }
}

async function reindexDiscovery() {
  discoveryReindexError.value = "";
  discoveryReindexResult.value = null;
  isReindexingDiscovery.value = true;
  try {
    discoveryReindexResult.value = await discoveryService.reindex();
    staleNotice.value = "";
    toast.success(t("platformMarkets.reindex.done"));
    await Promise.all([loadMarkets(), loadDiscoveryIndexStatus()]);
    clearReturnedMarketReindexPrompt();
  } catch (error) {
    console.error("Failed to reindex discovery:", error);
    discoveryReindexError.value = t("platformMarkets.reindex.failed");
    toast.error(discoveryReindexError.value);
  } finally {
    isReindexingDiscovery.value = false;
  }
}

function markSearchIndexStale(message: string) {
  staleNotice.value = message;
  discoveryReindexResult.value = null;
  discoveryReindexError.value = "";
}

function startEditing(market: MarketListItem, tab: EditorTab = "profile") {
  editorTab.value = tab;
  staleNotice.value = "";
  editingMarket.value = market;
}

/** Support admins read only; the API refuses their writes anyway. */
const canDeleteMarkets = computed(
  () => authStore.user?.adminTier !== "support",
);

const { run: runDeleteMarket, pending: deletingMarket } = useAsyncAction(
  async (market: MarketListItem) => {
    await marketsService.deleteMarket(market.id);
    await loadMarkets();
  },
);

async function deleteMarket(market: MarketListItem) {
  const confirmed = await confirm({
    title: t("platformMarkets.delete.title", { name: market.name }),
    message: t("platformMarkets.delete.message"),
    confirmLabel: t("platformMarkets.delete.confirm"),
  });
  if (confirmed) await runDeleteMarket(market);
}

function editFromDetails(tab: EditorTab) {
  const market = detailsMarket.value;
  if (!market) return;
  detailsId.value = null;
  startEditing(market, tab);
}

onMounted(() => {
  loadMarkets();
  loadDiscoveryIndexStatus();
});

function isSelectedArea(area: MarketAreaKey) {
  return (
    selectedArea.value?.city === area.city &&
    selectedArea.value?.district === area.district
  );
}

function selectArea(area: MarketAreaKey) {
  selectedArea.value = { city: area.city, district: area.district };
  syncAreaQuery();
}

function selectAreaGap(area: MarketAreaKey, filter: MarketReadinessFilter) {
  readinessFilter.value = filter;
  selectArea(area);
}

function clearArea() {
  selectedArea.value = null;
  syncAreaQuery();
}

function areaFromQuery(): MarketAreaKey | null {
  const city = firstQueryString(route.query.areaCity);
  const district = firstQueryString(route.query.areaDistrict);

  return city && district ? { city, district } : null;
}

function firstQueryString(value: unknown) {
  if (Array.isArray(value)) {
    return value.find((item) => typeof item === "string");
  }

  return typeof value === "string" ? value : undefined;
}

function syncAreaQuery() {
  const {
    areaCity: _areaCity,
    areaDistrict: _areaDistrict,
    ...query
  } = route.query;

  router.replace({
    query: selectedArea.value
      ? {
          ...query,
          areaCity: selectedArea.value.city,
          areaDistrict: selectedArea.value.district,
        }
      : query,
  });
}

function clearReturnedMarketReindexPrompt() {
  if (!returnedMarketSlug.value) return;

  const { marketSlug: _marketSlug, ...query } = route.query;
  router.replace({ query });
}

function manageVendorGap(
  vendor: MarketCatalogGapVendor,
  target: "products" | "services",
  market: MarketListItem,
) {
  authStore.selectRestaurant(vendor.restaurantId, vendor.name);
  if (target === "products") {
    router.push({
      name: "Menu",
      query: {
        source: "market-gap",
        gap: "products",
        marketName: market.name,
        marketSlug: market.slug,
        areaCity: market.city,
        areaDistrict: market.district,
      },
    });
    return;
  }

  router.push({
    name: "Settings",
    query: {
      source: "market-gap",
      gap: "services",
      tab: "contact",
      section: "services",
      marketName: market.name,
      marketSlug: market.slug,
      areaCity: market.city,
      areaDistrict: market.district,
    },
  });
}

function downloadCatalogGapCsv() {
  downloadCsv(
    buildMarketCatalogGapCsv(filteredMarkets.value),
    marketCatalogGapCsvFilename(),
  );
}

function downloadVendorImportWorklistCsv() {
  downloadCsv(
    buildMarketVendorImportWorklistCsv(filteredMarkets.value),
    marketVendorImportWorklistCsvFilename(),
  );
}

function downloadAreaReadinessCsv() {
  downloadCsv(
    buildMarketAreaReadinessCsv(areaReadiness.value),
    marketAreaReadinessCsvFilename(),
  );
}

async function downloadMarketQr(market: MarketListItem) {
  generatingMarketQrId.value = market.id;
  marketQrError.value = "";

  try {
    const qr = await marketsService.generateMarketQr({
      slug: market.slug,
      name: market.name,
    });
    if (!qr.downloadUrl) {
      marketQrError.value = t("platformMarkets.qr.noLink");
      return;
    }

    const link = document.createElement("a");
    link.href = qr.downloadUrl;
    link.download = `market-qr-${market.slug}.png`;
    link.click();
  } catch (error) {
    console.error("Failed to generate market QR:", error);
    marketQrError.value = t("platformMarkets.qr.failed");
  } finally {
    generatingMarketQrId.value = null;
  }
}

async function printMarketQrPoster(market: MarketListItem) {
  generatingMarketQrId.value = market.id;
  marketQrError.value = "";

  try {
    const qr = await marketsService.generateMarketQr({
      slug: market.slug,
      name: market.name,
    });
    if (!qr.downloadUrl) {
      marketQrError.value = t("platformMarkets.qr.noImage");
      return;
    }

    const posterWindow = window.open("", "_blank", "width=900,height=1200");
    if (!posterWindow) {
      marketQrError.value = t("platformMarkets.qr.popup");
      return;
    }

    posterWindow.document.write(
      buildMarketQrPosterHtml(market, qr.downloadUrl, {
        lang: locale.value,
        pageTitle: t("platformMarkets.poster.pageTitle", { name: market.name }),
        eyebrow: t("platformMarkets.poster.eyebrow"),
        cta: t("platformMarkets.poster.cta"),
      }),
    );
    posterWindow.document.close();
    posterWindow.focus();
    posterWindow.print();
  } catch (error) {
    console.error("Failed to print market QR poster:", error);
    marketQrError.value = t("platformMarkets.qr.posterFailed");
  } finally {
    generatingMarketQrId.value = null;
  }
}

function downloadCsv(csv: string, filename: string) {
  const blob = new Blob([`\uFEFF${csv}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
</script>
