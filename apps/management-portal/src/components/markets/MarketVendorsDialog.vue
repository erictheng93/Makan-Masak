<script setup lang="ts">
import { ref, watch } from "vue";
import { useToast } from "vue-toastification";
import { MagnifyingGlassIcon } from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { marketsApi } from "@/services/api";
import type {
  Market,
  MarketCatalogGapVendor,
  MarketVendorCandidate,
  MarketVendorImportResult,
} from "@/types";
import {
  buildMarketVendorImportTemplate,
  parseMarketVendorImport,
  type MarketVendorImportParseError,
} from "@/utils/marketVendorImport";
import { useI18n } from "@/i18n";

const props = defineProps<{ market: Market | null }>();
const emit = defineEmits<{ close: []; changed: [] }>();

const { t } = useI18n();
const toast = useToast();
const adminDashboardBaseUrl = (
  import.meta.env.VITE_ADMIN_DASHBOARD_URL || ""
).replace(/\/$/, "");

const vendorSearchQuery = ref("");
const searchedQuery = ref("");
const vendorCandidates = ref<MarketVendorCandidate[]>([]);
const selectedVendorCandidate = ref<MarketVendorCandidate | null>(null);
const searchingVendors = ref(false);
const changingVendor = ref(false);
const vendorStallNumber = ref("");
const vendorIsPrimary = ref(false);
const vendorImportText = ref("");
const importingVendors = ref(false);
const vendorImportResult = ref<MarketVendorImportResult | null>(null);
const vendorImportErrors = ref<MarketVendorImportParseError[]>([]);

watch(
  () => props.market?.id,
  (id, previous) => {
    // 同一個市場重開時，保留貼上的 CSV
    if (!id || id === previous) return;
    vendorSearchQuery.value = "";
    searchedQuery.value = "";
    vendorCandidates.value = [];
    selectedVendorCandidate.value = null;
    vendorStallNumber.value = "";
    vendorIsPrimary.value = false;
    vendorImportText.value = "";
    vendorImportResult.value = null;
    vendorImportErrors.value = [];
  },
  { immediate: true },
);

async function searchVendorCandidates() {
  if (!props.market) return;
  const query = vendorSearchQuery.value.trim();
  if (query.length < 2) {
    searchedQuery.value = "";
    vendorCandidates.value = [];
    selectedVendorCandidate.value = null;
    return;
  }

  searchingVendors.value = true;
  try {
    const response = await marketsApi.listVendorCandidates({
      q: query,
      marketId: props.market.id,
      limit: 10,
    });
    searchedQuery.value = query;
    vendorCandidates.value = response.restaurants;
    if (
      selectedVendorCandidate.value &&
      !response.restaurants.some(
        (restaurant) => restaurant.id === selectedVendorCandidate.value?.id,
      )
    ) {
      selectedVendorCandidate.value = null;
    }
  } finally {
    searchingVendors.value = false;
  }
}

async function changeVendor(action: "attach" | "remove") {
  const market = props.market;
  const vendor = selectedVendorCandidate.value;
  if (!market || !vendor || changingVendor.value) return;
  changingVendor.value = true;
  try {
    if (action === "attach") {
      await marketsApi.addVendor(market.id, {
        restaurantId: vendor.id,
        stallNumber: vendorStallNumber.value.trim() || null,
        isPrimary: vendorIsPrimary.value,
      });
      toast.success(t("markets.toast.vendorAttached", { name: vendor.name }));
      vendorStallNumber.value = "";
      vendorIsPrimary.value = false;
    } else {
      await marketsApi.removeVendor(market.id, vendor.id);
      toast.success(t("markets.toast.vendorRemoved", { name: vendor.name }));
    }
    selectedVendorCandidate.value = null;
    emit("changed");
    await searchVendorCandidates();
  } finally {
    changingVendor.value = false;
  }
}

function loadVendorImportTemplate() {
  vendorImportText.value = buildMarketVendorImportTemplate();
  vendorImportResult.value = null;
  vendorImportErrors.value = [];
}

async function importVendors(dryRun: boolean) {
  if (!props.market) return;

  const parsed = parseMarketVendorImport(vendorImportText.value);
  vendorImportErrors.value = parsed.errors;
  vendorImportResult.value = null;
  if (parsed.errors.length > 0) return;

  importingVendors.value = true;
  try {
    vendorImportResult.value = await marketsApi.importVendors(props.market.id, {
      dryRun,
      vendors: parsed.vendors,
    });
    if (dryRun) {
      toast.success(t("markets.toast.previewReady"));
      return;
    }
    toast.success(t("markets.toast.imported"));
    emit("changed");
  } finally {
    importingVendors.value = false;
  }
}

function adminDashboardHref(
  path: "/dashboard/menu" | "/dashboard/settings",
  vendor: MarketCatalogGapVendor,
  query: Record<string, string> = {},
) {
  const params = new URLSearchParams({
    adminRestaurantId: vendor.restaurantId,
    adminRestaurantName: vendor.name,
    ...query,
  });

  return `${adminDashboardBaseUrl}${path}?${params.toString()}`;
}

const readinessRows = (result: MarketVendorImportResult) => {
  const c = result.catalogReadiness;
  if (!c) return [];
  return [
    ["searchableItems", c.searchableProductCount],
    ["publicServices", c.publicServiceCount],
    ["missingItems", c.vendorsMissingSearchableProducts],
    ["missingServices", c.vendorsMissingPublicServices],
    ["missingStalls", c.vendorsMissingStallNumbers],
    ["noEntrypoint", c.vendorsMissingSearchEntrypoints],
  ] as const;
};
</script>

<template>
  <AppDialog
    :open="market !== null"
    :title="market ? t('markets.vendors.title', { name: market.name }) : ''"
    size="lg"
    persistent
    @close="emit('close')"
  >
    <div class="space-y-8">
      <section class="space-y-3">
        <h3 class="text-base font-semibold">{{ t("markets.vendors.one") }}</h3>
        <div class="flex gap-2">
          <input
            v-model="vendorSearchQuery"
            type="search"
            class="min-w-0 flex-1"
            :placeholder="t('markets.vendors.searchPlaceholder')"
            :aria-label="t('markets.vendors.searchPlaceholder')"
            autofocus
            @keyup.enter="searchVendorCandidates"
          />
          <button
            type="button"
            class="btn-secondary shrink-0"
            :disabled="searchingVendors"
            @click="searchVendorCandidates"
          >
            <MagnifyingGlassIcon class="h-4 w-4" aria-hidden="true" />
            {{ t("markets.vendors.search") }}
          </button>
        </div>
        <p class="text-xs text-ios-secondary">
          {{ t("markets.vendors.searchHint") }}
        </p>

        <div
          v-if="searchingVendors"
          class="ui-skeleton h-14"
          role="status"
          :aria-label="t('common.loading')"
        />
        <p
          v-else-if="searchedQuery && !vendorCandidates.length"
          class="text-sm text-ios-secondary"
          role="status"
        >
          {{ t("markets.vendors.noMatch") }}
        </p>
        <ul
          v-else-if="vendorCandidates.length"
          class="divide-y divide-ios-separator"
        >
          <li v-for="candidate in vendorCandidates" :key="candidate.id">
            <label class="flex cursor-pointer items-center gap-3 py-2">
              <input
                v-model="selectedVendorCandidate"
                type="radio"
                name="market-vendor"
                :value="candidate"
              />
              <span class="min-w-0">
                <span class="block text-sm font-medium">
                  {{ candidate.name }}
                </span>
                <span class="block text-xs text-ios-secondary">
                  {{ candidate.city }} {{ candidate.district }} ·
                  {{ candidate.address }}
                </span>
              </span>
            </label>
          </li>
        </ul>

        <div v-if="selectedVendorCandidate" class="space-y-3">
          <div>
            <label for="vendor-stall" class="label">
              {{ t("markets.stallNumber") }}
            </label>
            <input
              id="vendor-stall"
              v-model="vendorStallNumber"
              class="input"
            />
          </div>
          <label class="flex min-h-11 items-center gap-2 text-sm">
            <input v-model="vendorIsPrimary" type="checkbox" />
            {{ t("markets.primary") }}
          </label>
          <div class="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              class="btn-ghost text-ios-red"
              :disabled="changingVendor"
              @click="changeVendor('remove')"
            >
              {{ t("markets.vendors.remove") }}
            </button>
            <button
              type="button"
              class="btn-primary"
              :disabled="changingVendor"
              @click="changeVendor('attach')"
            >
              {{ t("markets.vendors.attach") }}
            </button>
          </div>
        </div>
      </section>

      <section class="space-y-3">
        <h3 class="text-base font-semibold">
          {{ t("markets.import.title") }}
        </h3>
        <div>
          <label for="vendor-csv" class="label">
            {{ t("markets.import.label") }}
          </label>
          <textarea
            id="vendor-csv"
            v-model="vendorImportText"
            data-testid="market-vendor-import-text"
            class="input min-h-32 font-mono"
            spellcheck="false"
            aria-describedby="vendor-csv-hint"
            placeholder="restaurantId,name,address,district,city,stallNumber,isPrimary,phone,email,latitude,longitude"
          />
          <p id="vendor-csv-hint" class="mt-1 text-xs text-ios-secondary">
            {{ t("markets.import.hint") }}
          </p>
        </div>
        <div class="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            class="btn-ghost mr-auto"
            @click="loadVendorImportTemplate"
          >
            {{ t("markets.import.template") }}
          </button>
          <button
            type="button"
            data-testid="market-vendor-import-preview"
            class="btn-secondary"
            :disabled="importingVendors"
            @click="importVendors(true)"
          >
            {{ t("markets.import.preview") }}
          </button>
          <button
            type="button"
            data-testid="market-vendor-import-submit"
            class="btn-primary"
            :disabled="
              importingVendors ||
              !vendorImportResult?.dryRun ||
              (vendorImportResult.blockingIssueCount ?? 0) > 0
            "
            @click="importVendors(false)"
          >
            {{
              importingVendors
                ? t("markets.import.importing")
                : t("markets.import.submit")
            }}
          </button>
        </div>

        <ul
          v-if="vendorImportErrors.length > 0"
          data-testid="market-vendor-import-errors"
          class="space-y-1 text-sm text-ios-red"
          role="alert"
        >
          <li v-for="(error, index) in vendorImportErrors" :key="index">
            {{
              t(`markets.import.errors.${error.code}`, {
                header: error.header ?? "",
                row: error.row ?? 0,
              })
            }}
          </li>
        </ul>

        <div
          v-if="vendorImportResult"
          data-testid="market-vendor-import-result"
          class="space-y-2 border-t border-ios-separator pt-3 text-sm"
          role="status"
        >
          <p>
            {{
              vendorImportResult.dryRun
                ? t("markets.import.wouldCreate", {
                    restaurants: vendorImportResult.wouldCreateRestaurants ?? 0,
                    vendors: vendorImportResult.wouldAttachVendors ?? 0,
                  })
                : t("markets.import.created", {
                    restaurants: vendorImportResult.createdRestaurants ?? 0,
                    vendors: vendorImportResult.attachedVendors ?? 0,
                  })
            }}
          </p>
          <p>
            {{
              t("markets.import.skipped", { count: vendorImportResult.skipped })
            }}
          </p>
          <p v-if="vendorImportResult.publicReadiness">
            {{
              t(
                `markets.import.${vendorImportResult.publicReadiness.ready ? "pageReady" : "pageNeedsSetup"}`,
                { score: vendorImportResult.publicReadiness.score },
              )
            }}
          </p>
          <p v-if="vendorImportResult.issueCount" class="text-ios-orange">
            {{
              t("markets.import.issues", {
                count: vendorImportResult.issueCount,
                blocking: vendorImportResult.blockingIssueCount ?? 0,
                warning: vendorImportResult.warningIssueCount ?? 0,
              })
            }}
          </p>
          <ul
            v-if="vendorImportResult.issues?.length"
            class="list-disc space-y-1 pl-5 text-xs text-ios-secondary"
          >
            <li
              v-for="issue in vendorImportResult.issues.slice(0, 5)"
              :key="`${issue.index}-${issue.code}`"
            >
              {{
                t("markets.import.row", {
                  row: issue.index + 1,
                  message: issue.message,
                })
              }}
            </li>
          </ul>

          <div
            v-if="vendorImportResult.catalogReadiness"
            data-testid="market-vendor-catalog-readiness"
            class="space-y-3 pt-2"
          >
            <div>
              <h4 class="font-semibold">
                {{ t("markets.import.readiness.title") }}
              </h4>
              <p class="text-xs text-ios-secondary">
                {{ t("markets.import.readiness.hint") }}
              </p>
            </div>
            <dl class="grid gap-x-8 sm:grid-cols-2">
              <div
                v-for="[key, value] in readinessRows(vendorImportResult)"
                :key="key"
                class="flex justify-between gap-3 py-1"
                :data-testid="`market-readiness-${key}`"
              >
                <dt class="text-ios-secondary">
                  {{ t(`markets.import.readiness.${key}`) }}
                </dt>
                <dd class="font-semibold tabular-nums">{{ value }}</dd>
              </div>
            </dl>
            <div
              v-if="
                vendorImportResult.catalogReadiness
                  .missingSearchEntrypointVendors.length > 0
              "
            >
              <p class="font-medium text-ios-orange">
                {{ t("markets.import.readiness.unsearchable") }}
              </p>
              <ul class="divide-y divide-ios-separator">
                <li
                  v-for="vendor in vendorImportResult.catalogReadiness.missingSearchEntrypointVendors.slice(
                    0,
                    5,
                  )"
                  :key="vendor.restaurantId"
                  class="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>
                    {{ vendor.name }}
                    <span v-if="vendor.stallNumber">
                      ({{ vendor.stallNumber }})
                    </span>
                  </span>
                  <span class="flex flex-wrap gap-2">
                    <a
                      :href="adminDashboardHref('/dashboard/menu', vendor)"
                      target="_blank"
                      rel="noopener noreferrer"
                      :data-testid="`manage-products-${vendor.restaurantId}`"
                      class="btn-secondary btn-sm"
                    >
                      {{ t("markets.import.readiness.products") }}
                    </a>
                    <a
                      :href="
                        adminDashboardHref('/dashboard/settings', vendor, {
                          tab: 'contact',
                        })
                      "
                      target="_blank"
                      rel="noopener noreferrer"
                      :data-testid="`manage-services-${vendor.restaurantId}`"
                      class="btn-secondary btn-sm"
                    >
                      {{ t("markets.import.readiness.services") }}
                    </a>
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>
    </div>
  </AppDialog>
</template>
