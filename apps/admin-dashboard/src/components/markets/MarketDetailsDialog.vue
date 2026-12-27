<template>
  <AppDialog
    :open="!!market"
    :title="
      market ? t('platformMarkets.details.title', { name: market.name }) : ''
    "
    size="lg"
    data-testid="market-details"
    @close="emit('close')"
  >
    <div v-if="market" class="space-y-4 text-sm">
      <p class="text-ios-secondary">
        {{
          t("platformMarkets.details.counts", {
            products: market.catalogCoverage?.searchableProductCount ?? 0,
            services: market.catalogCoverage?.publicServiceCount ?? 0,
          })
        }}
        · {{ readinessSummary(t, market.publicReadiness) }}
      </p>

      <div
        v-if="market.publicReadiness?.issues.length"
        class="flex flex-wrap gap-2"
      >
        <span
          v-for="issue in market.publicReadiness.issues"
          :key="issue.key"
          class="badge"
        >
          {{ t(`platformMarkets.issues.${issue.key}`) }}
        </span>
      </div>

      <div v-if="marketHasNoVendors(market)" class="ui-toolbar justify-between">
        <p class="text-ios-red">
          {{ t("platformMarkets.details.seesNoVendors") }}
        </p>
        <button
          type="button"
          :data-testid="`import-vendors-${market.id}`"
          class="btn-secondary btn-sm"
          @click="emit('edit', 'import')"
        >
          {{ t("platformMarkets.details.importVendors") }}
        </button>
      </div>

      <div v-if="marketHasNoSearchableCatalog(market)" class="space-y-1">
        <div class="ui-toolbar justify-between">
          <p class="text-ios-red">
            {{ t("platformMarkets.details.seesNoCatalog") }}
          </p>
          <button
            type="button"
            :data-testid="`reindex-${market.id}`"
            class="btn-secondary btn-sm"
            :disabled="isReindexing"
            @click="emit('reindex')"
          >
            {{
              isReindexing
                ? t("platformMarkets.reindex.busy")
                : t("platformMarkets.details.reindex")
            }}
          </button>
        </div>
        <p class="text-ios-secondary">
          {{ t("platformMarkets.details.noSearch") }}
        </p>
      </div>

      <div v-if="hasMapLayoutGap(market)" class="ui-toolbar justify-between">
        <p>{{ t("platformMarkets.details.noMapLayout") }}</p>
        <button
          type="button"
          class="btn-secondary btn-sm"
          :data-testid="`manage-map-layout-${market.id}`"
          @click="emit('edit', 'profile')"
        >
          {{ t("platformMarkets.fix.mapLayout") }}
        </button>
      </div>

      <MarketGapGroups :groups="groups" />

      <p
        v-if="
          !market.publicReadiness?.issues.length &&
          !groups.length &&
          !hasMapLayoutGap(market) &&
          !marketHasNoVendors(market) &&
          !marketHasNoSearchableCatalog(market)
        "
        class="text-ios-secondary"
      >
        {{ t("platformMarkets.details.complete") }}
      </p>
    </div>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import type {
  MarketCatalogGapVendor,
  MarketListItem,
} from "@/services/marketsService";
import {
  hasMapLayoutGap,
  marketHasNoSearchableCatalog,
  marketHasNoVendors,
} from "@/utils/marketPublicReadinessWorkbench";
import { useI18n } from "@/i18n";
import MarketGapGroups from "./MarketGapGroups.vue";
import { catalogGapGroups, readinessSummary } from "./marketGaps";

export type EditorTab = "profile" | "import" | "attached" | "add" | "report";

const props = defineProps<{
  market: MarketListItem | null;
  isReindexing: boolean;
}>();
const emit = defineEmits<{
  close: [];
  reindex: [];
  edit: [tab: EditorTab];
  manage: [vendor: MarketCatalogGapVendor, target: "products" | "services"];
}>();
const { t } = useI18n();

const groups = computed(() =>
  catalogGapGroups(t, props.market?.catalogCoverage, {
    manage: (vendor, target) => emit("manage", vendor, target),
    edit: () => emit("edit", "attached"),
  }),
);
</script>
