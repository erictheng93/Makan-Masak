<template>
  <div class="ui-page">
    <section class="ui-panel p-4 sm:p-6">
      <header class="flex items-start justify-between gap-4">
        <div>
          <h2 class="text-base font-semibold">
            {{ t("settings.markets.readinessTitle") }}
          </h2>
          <p class="mt-1 text-sm text-ios-secondary">
            {{ t("settings.markets.readinessSubtitle") }}
          </p>
        </div>
        <div class="shrink-0 text-end">
          <p class="text-2xl font-semibold tabular-nums">
            {{ readiness.score }}%
          </p>
          <span
            class="badge"
            :class="readiness.ready ? 'badge-success' : 'badge-warning'"
          >
            {{
              readiness.ready
                ? t("settings.markets.ready")
                : t("settings.markets.notReady")
            }}
          </span>
        </div>
      </header>

      <ul class="mt-2 divide-y divide-ios-separator">
        <li
          v-for="issue in readinessItems"
          :key="issue.key"
          class="flex items-start justify-between gap-4 py-3"
        >
          <div>
            <p class="text-sm font-medium">
              {{ t(`settings.markets.readiness.${issue.key}.title`) }}
            </p>
            <p class="text-xs leading-5 text-ios-secondary">
              {{ t(`settings.markets.readiness.${issue.key}.description`) }}
            </p>
          </div>
          <span
            class="badge"
            :class="{
              'badge-success': issue.done,
              'badge-warning': !issue.done && issue.severity === 'required',
            }"
          >
            {{
              issue.done
                ? t("settings.markets.completed")
                : issue.severity === "required"
                  ? t("settings.markets.required")
                  : t("settings.markets.recommended")
            }}
          </span>
        </li>
      </ul>
    </section>

    <section class="ui-panel">
      <header class="p-4 sm:px-6 sm:pt-6">
        <h2 class="text-base font-semibold">
          {{ t("settings.markets.title") }}
        </h2>
        <p class="mt-1 text-sm text-ios-secondary">
          {{ t("settings.markets.subtitle") }}
        </p>
        <div class="ui-toolbar mt-3">
          <button
            type="button"
            class="btn-secondary btn-sm"
            :disabled="isLoading"
            @click="load"
          >
            {{ t("settings.markets.refresh") }}
          </button>
          <RouterLink :to="{ name: 'MarketOpenReport' }" class="ui-link">
            {{ t("dashboard.marketOpenToday.report") }}
          </RouterLink>
        </div>
      </header>

      <div
        v-if="isLoading && memberships.length === 0"
        class="space-y-3 px-4 pb-6 sm:px-6"
        aria-busy="true"
      >
        <div v-for="i in 2" :key="i" class="ui-skeleton h-11" />
      </div>
      <div v-else-if="loadFailed" class="ui-empty-state" role="alert">
        <p>{{ t("settings.markets.loadFailed") }}</p>
        <button type="button" class="btn-secondary" @click="load">
          {{ t("settings.retry") }}
        </button>
      </div>
      <p
        v-else-if="memberships.length === 0"
        class="px-4 pb-6 text-sm text-ios-secondary sm:px-6"
      >
        {{ t("settings.markets.empty") }}
      </p>
      <div v-else class="ui-table-scroll pb-2 sm:px-2">
        <table>
          <thead>
            <tr>
              <th>{{ t("settings.markets.market") }}</th>
              <th>{{ t("settings.markets.area") }}</th>
              <th>{{ t("settings.markets.stall") }}</th>
              <th>{{ t("settings.markets.primary") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="membership in memberships" :key="membership.id">
              <td class="font-medium">{{ membership.market.name }}</td>
              <td>
                {{ membership.market.city }} ·
                {{ membership.market.district }}
              </td>
              <td>
                {{
                  formatMarketMembershipLocation(
                    membership,
                    t("settings.markets.notSet"),
                  )
                }}
              </td>
              <td>
                {{
                  membership.isPrimary
                    ? t("settings.markets.yes")
                    : t("settings.markets.no")
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="ui-panel p-4 sm:p-6">
      <h2 class="text-base font-semibold">
        {{ t("settings.markets.requestsTitle") }}
      </h2>
      <p class="mt-1 text-sm text-ios-secondary">
        {{ t("settings.markets.requestsSubtitle") }}
      </p>

      <p
        v-if="joinRequests.length === 0"
        class="mt-3 text-sm text-ios-secondary"
      >
        {{ t("settings.markets.noRequests") }}
      </p>
      <ul v-else class="mt-2 divide-y divide-ios-separator">
        <li
          v-for="request in joinRequests"
          :key="request.id"
          class="flex items-start justify-between gap-4 py-3"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium">{{ request.market.name }}</p>
            <p class="text-xs text-ios-secondary">
              {{ request.market.city }} · {{ request.market.district }}
            </p>
            <p v-if="request.message" class="mt-1 text-sm leading-6">
              {{ request.message }}
            </p>
          </div>
          <span
            class="badge"
            :class="
              request.status === 'approved'
                ? 'badge-success'
                : request.status === 'rejected'
                  ? 'badge-danger'
                  : 'badge-warning'
            "
          >
            {{ t(`settings.markets.requestStatus.${request.status}`) }}
          </span>
        </li>
      </ul>
    </section>

    <form class="ui-panel space-y-4 p-4 sm:p-6" @submit.prevent="submit">
      <header>
        <h2 class="text-base font-semibold">
          {{ t("settings.markets.requestTitle") }}
        </h2>
        <p class="mt-1 text-sm text-ios-secondary">
          {{ t("settings.markets.requestSubtitle") }}
        </p>
      </header>
      <div>
        <label class="label" for="market-join-select">
          {{ t("settings.markets.selectMarket") }}
        </label>
        <input
          v-model="searchQuery"
          type="search"
          data-testid="market-join-search"
          class="mb-2 w-full"
          :aria-label="t('settings.markets.searchPlaceholder')"
          :placeholder="t('settings.markets.searchPlaceholder')"
        />
        <select
          id="market-join-select"
          v-model="form.marketId"
          data-testid="market-join-select"
          class="w-full"
        >
          <option value="">
            {{ t("settings.markets.selectPlaceholder") }}
          </option>
          <option
            v-for="market in joinableOptions"
            :key="market.id"
            :value="market.id"
          >
            {{ market.name }} · {{ market.city }} {{ market.district }}
          </option>
        </select>
        <p
          v-if="joinableOptions.length === 0"
          data-testid="market-join-empty-options"
          class="mt-1 text-xs text-ios-secondary"
        >
          {{ t("settings.markets.noMatchingMarkets") }}
        </p>
        <div v-if="selectedReadiness" class="mt-3 space-y-2">
          <p class="flex items-center justify-between gap-3 text-sm">
            <span class="font-medium">{{ selectedSummary.text }}</span>
            <span
              class="badge"
              :class="
                selectedReadiness.ready ? 'badge-success' : 'badge-warning'
              "
            >
              {{ selectedReadiness.completedCount }}/{{
                selectedReadiness.totalCount
              }}
            </span>
          </p>
          <div
            v-if="selectedReadiness.issues.length > 0"
            class="flex flex-wrap gap-2"
          >
            <span
              v-for="issue in selectedReadiness.issues"
              :key="issue.key"
              class="badge"
            >
              {{ publicReadinessIssueLabel(issue.key) }}
            </span>
          </div>
          <p class="text-xs text-ios-secondary">
            {{
              t("settings.markets.coverage", {
                products:
                  selectedMarket?.catalogCoverage?.searchableProductCount ?? 0,
                services:
                  selectedMarket?.catalogCoverage?.publicServiceCount ?? 0,
              })
            }}
          </p>
        </div>
      </div>
      <div>
        <label class="label" for="market-join-message">
          {{ t("settings.markets.message") }}
        </label>
        <textarea
          id="market-join-message"
          v-model="form.message"
          data-testid="market-join-message"
          rows="3"
          maxlength="500"
          class="w-full"
          :placeholder="t('settings.markets.messagePlaceholder')"
        />
      </div>
      <div class="flex justify-end">
        <button
          type="button"
          data-testid="market-join-submit"
          class="btn-primary"
          :disabled="isSubmitting || !form.marketId"
          @click="submit"
        >
          {{
            isSubmitting
              ? t("settings.markets.submitting")
              : t("settings.markets.submit")
          }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import {
  marketsService,
  type MarketJoinRequest,
  type MarketListItem,
  type RestaurantMarketMembership,
} from "@/services/marketsService";
import {
  evaluateMarketplaceReadiness,
  type MarketplaceReadinessIssueKey,
} from "@/utils/marketplaceReadiness";
import {
  marketPublicReadinessSummary,
  publicReadinessIssueLabel,
} from "@/utils/marketPublicReadiness";
import { filterMarketJoinRequestOptions } from "@/utils/marketJoinRequestOptions";
import { formatMarketMembershipLocation } from "@/utils/marketMembershipDisplay";

const props = defineProps<{
  restaurantId?: string | null;
  /** What the other sections know about this shop. */
  shop: Omit<
    Parameters<typeof evaluateMarketplaceReadiness>[0],
    "marketMembershipCount"
  >;
}>();

const { t } = useI18n();
const toast = useToast();

const isLoading = ref(false);
const isSubmitting = ref(false);
const loadFailed = ref(false);
const availableMarkets = ref<MarketListItem[]>([]);
const memberships = ref<RestaurantMarketMembership[]>([]);
const joinRequests = ref<MarketJoinRequest[]>([]);
const searchQuery = ref("");
const form = reactive({ marketId: "", message: "" });

const readiness = computed(() =>
  evaluateMarketplaceReadiness({
    ...props.shop,
    marketMembershipCount: memberships.value.length,
  }),
);

const readinessItems = computed(() => {
  const issues = new Map(
    readiness.value.issues.map((issue) => [issue.key, issue]),
  );
  const keys: MarketplaceReadinessIssueKey[] = [
    "location",
    "fulfillment",
    "shopMode",
    "contact",
    "faq",
    "market",
  ];

  return keys.map((key) => {
    const issue = issues.get(key);
    return {
      key,
      done: !issue,
      severity: issue?.severity ?? "recommended",
    };
  });
});

const selectedMarket = computed(() =>
  availableMarkets.value.find((market) => market.id === form.marketId),
);
const joinableOptions = computed(() =>
  filterMarketJoinRequestOptions(
    availableMarkets.value,
    memberships.value,
    joinRequests.value,
    searchQuery.value,
  ),
);
watch(joinableOptions, (options) => {
  if (form.marketId && !options.some((market) => market.id === form.marketId)) {
    form.marketId = "";
  }
});
const selectedReadiness = computed(() => selectedMarket.value?.publicReadiness);
const selectedSummary = computed(() =>
  marketPublicReadinessSummary(selectedReadiness.value),
);

async function load() {
  const restaurantId = props.restaurantId;
  if (!restaurantId) return;
  isLoading.value = true;
  loadFailed.value = false;
  try {
    [availableMarkets.value, memberships.value, joinRequests.value] =
      await Promise.all([
        marketsService.listMarkets(),
        marketsService.listRestaurantMemberships(restaurantId),
        marketsService.listJoinRequests(restaurantId),
      ]);
  } catch (error) {
    console.error("Failed to load market settings:", error);
    loadFailed.value = true;
  } finally {
    isLoading.value = false;
  }
}

async function submit() {
  const restaurantId = props.restaurantId;
  if (!restaurantId || !form.marketId || isSubmitting.value) return;
  isSubmitting.value = true;
  try {
    await marketsService.requestJoin(restaurantId, {
      marketId: form.marketId,
      message: form.message.trim() || null,
    });
    toast.success(t("settings.markets.requestSuccess"));
    form.marketId = "";
    form.message = "";
    searchQuery.value = "";
    await load();
  } catch (error) {
    console.error("Failed to submit market join request:", error);
    toast.error(t("settings.markets.requestFailed"));
  } finally {
    isSubmitting.value = false;
  }
}

onMounted(load);
</script>
