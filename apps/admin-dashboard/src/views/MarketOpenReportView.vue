<template>
  <div class="ui-page">
    <div class="ui-page-heading">
      <div>
        <h1>{{ t("marketOpenReport.pageTitle") }}</h1>
        <p v-if="memberships.length === 1">
          {{ t("marketOpenReport.market") }}: {{ memberships[0].market.name }}
        </p>
      </div>
      <label
        v-if="memberships.length > 1"
        class="flex items-center gap-2 text-sm"
      >
        {{ t("marketOpenReport.market") }}
        <select v-model="marketId" data-testid="open-report-market">
          <option
            v-for="m in memberships"
            :key="m.marketId"
            :value="m.marketId"
          >
            {{ m.market.name }}
          </option>
        </select>
      </label>
    </div>
    <MarketOpenReportPanel v-if="scope" :scope="scope" />
    <div v-else-if="loadFailed" class="ui-panel ui-empty-state" role="alert">
      <p>{{ t("common.loadFailed") }}</p>
      <button
        type="button"
        class="btn-secondary"
        data-testid="open-report-retry"
        @click="loadMemberships"
      >
        {{ t("common.retry") }}
      </button>
    </div>
    <div v-else-if="loaded" class="ui-panel ui-empty-state">
      <p>{{ t("marketOpenReport.noMarkets") }}</p>
    </div>
    <div v-else class="ui-panel space-y-3 p-4">
      <div v-for="n in 4" :key="n" class="ui-skeleton h-10" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import MarketOpenReportPanel from "@/components/markets/MarketOpenReportPanel.vue";
import {
  marketsService,
  type RestaurantMarketMembership,
} from "@/services/marketsService";

const { t } = useI18n();
const authStore = useAuthStore();
const memberships = ref<RestaurantMarketMembership[]>([]);
const marketId = ref("");
const loaded = ref(false);
const loadFailed = ref(false);

const scope = computed(() =>
  authStore.restaurantId && marketId.value
    ? {
        kind: "owner" as const,
        restaurantId: authStore.restaurantId,
        marketId: marketId.value,
      }
    : null,
);

async function loadMemberships() {
  loadFailed.value = false;
  loaded.value = false;
  if (authStore.restaurantId) {
    try {
      memberships.value = await marketsService.listRestaurantMemberships(
        authStore.restaurantId,
      );
      marketId.value = memberships.value[0]?.marketId ?? "";
    } catch {
      loadFailed.value = true;
    }
  }
  loaded.value = true;
}

onMounted(loadMemberships);
</script>
