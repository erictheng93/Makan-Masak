<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { useAIAnalytics } from "@/composables/useAIAnalytics";
import { useCurrency } from "@/composables/useCurrency";
import type { ProductAnalysis } from "@makanmasak/ai-analytics";

// Icons
import {
  ChartBarIcon,
  ArrowPathIcon,
  ArrowTrendingUpIcon,
  ArrowTrendingDownIcon,
  ExclamationTriangleIcon,
} from "@heroicons/vue/24/outline";
import AiHeader from "./AiHeader.vue";

const { t } = useI18n();
const authStore = useAuthStore();
const { getTrafficDrivers, getBestsellers, getProfitLeaders } =
  useAIAnalytics();
const { formatPrice } = useCurrency();

type ProductAnalyticsTabId = "traffic" | "bestsellers" | "profit";

const activeTab = ref<ProductAnalyticsTabId>("traffic");
const selectedTimeRange = ref("30d");
const isRefreshing = ref(false);
const errorMessage = ref<string | null>(null);

const restaurantId = computed(() => authStore.restaurantId || "");

// Product data
const trafficDrivers = ref<ProductAnalysis[]>([]);
const bestsellers = ref<ProductAnalysis[]>([]);
const profitLeaders = ref<ProductAnalysis[]>([]);

const timeRangeOptions = computed(() => [
  { value: "7d", label: t("aiAnalytics.last7Days") },
  { value: "14d", label: t("aiAnalytics.last14Days") },
  { value: "30d", label: t("aiAnalytics.last30Days") },
  { value: "90d", label: t("aiAnalytics.last90Days") },
]);

// [label, description, the three lines of advice] per view
const tabs: { id: ProductAnalyticsTabId; key: string; advice: string }[] = [
  { id: "traffic", key: "trafficDrivers", advice: "Traffic" },
  { id: "bestsellers", key: "bestsellers", advice: "Bestsellers" },
  { id: "profit", key: "profitLeaders", advice: "Profit" },
];
const currentTab = computed(
  () => tabs.find((tab) => tab.id === activeTab.value)!,
);

const BADGES: Record<string, string> = {
  "traffic-driver": "productAnalytics.categoryTraffic",
  bestseller: "productAnalytics.categoryBestseller",
  "profit-leader": "productAnalytics.categoryProfit",
  underperformer: "productAnalytics.categoryUnderperformer",
};

// Current tab data
const currentProducts = computed(() => {
  switch (activeTab.value) {
    case "traffic":
      return trafficDrivers.value;
    case "bestsellers":
      return bestsellers.value;
    case "profit":
      return profitLeaders.value;
    default:
      return [];
  }
});

// Load data
const loadData = async () => {
  isRefreshing.value = true;
  errorMessage.value = null;

  try {
    const [traffic, best, profit] = await Promise.all([
      getTrafficDrivers(restaurantId.value, selectedTimeRange.value, 10),
      getBestsellers(restaurantId.value, selectedTimeRange.value, 10),
      getProfitLeaders(restaurantId.value, selectedTimeRange.value, 10),
    ]);

    trafficDrivers.value = traffic;
    bestsellers.value = best;
    profitLeaders.value = profit;
  } catch (err) {
    console.error("Failed to load product analytics:", err);
    errorMessage.value =
      err instanceof Error ? err.message : t("productAnalytics.loadFailed");
  } finally {
    isRefreshing.value = false;
  }
};

// Watch time range changes
watch(selectedTimeRange, () => {
  loadData();
});

// Load on mount
onMounted(() => {
  loadData();
});

// Format currency using the active restaurant's currency
const formatCurrency = (value?: number) => {
  if (value === undefined) return "N/A";
  return formatPrice(value);
};

// Format percent
const formatPercent = (value: number) => {
  return `${(value * 100).toFixed(1)}%`;
};

// Get trend color
const getTrendColor = (trend: number) => {
  if (trend > 0.2) return "text-ios-green";
  if (trend < -0.2) return "text-ios-red";
  return "";
};

/** The figures that matter for the view being read. */
function figures(product: ProductAnalysis): [string, string | number][] {
  const p = "productAnalytics";
  if (activeTab.value === "traffic") {
    return [
      [t(`${p}.firstPickCount`), product.firstItemInOrderCount],
      [t(`${p}.conversionRate`), formatPercent(product.conversionRate)],
      [t(`${p}.cartAdditionRate`), formatPercent(product.cartAdditionRate)],
    ];
  }
  if (activeTab.value === "bestsellers") {
    return [
      [t("aiAnalytics.totalOrders"), product.totalOrders],
      [t("aiAnalytics.totalRevenue"), formatCurrency(product.totalRevenue)],
      [
        t("aiAnalytics.avgOrderValue"),
        formatCurrency(product.averageOrderValue),
      ],
    ];
  }
  return [
    [t(`${p}.totalProfit`), formatCurrency(product.totalProfit)],
    [
      t(`${p}.profitMargin`),
      product.profitMargin ? formatPercent(product.profitMargin) : "N/A",
    ],
    [t(`${p}.unitPrice`), formatCurrency(product.unitPrice)],
  ];
}
</script>

<template>
  <div class="ui-page">
    <AiHeader :subtitle="t('productAnalytics.subtitle')">
      <div class="ui-toolbar">
        <select
          id="productanalyticsview-selectedTimeRange"
          v-model="selectedTimeRange"
          :aria-label="t('ui.analysisPeriod')"
        >
          <option
            v-for="option in timeRangeOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>
        <button
          type="button"
          class="btn-secondary"
          :disabled="isRefreshing"
          @click="loadData()"
        >
          <ArrowPathIcon
            class="h-4 w-4"
            :class="{ 'animate-spin': isRefreshing }"
            aria-hidden="true"
          />
          {{ t("common.refresh") }}
        </button>
      </div>
    </AiHeader>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="ui-tabs" role="tablist">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab.id"
            @click="activeTab = tab.id"
          >
            {{ t(`productAnalytics.${tab.key}`) }}
          </button>
        </div>
        <p class="text-sm text-ios-secondary">
          {{ t(`productAnalytics.${currentTab.key}Desc`) }}
        </p>
      </div>

      <div
        v-if="errorMessage && !isRefreshing"
        role="alert"
        class="ui-empty-state"
      >
        <ExclamationTriangleIcon aria-hidden="true" />
        <h2>{{ t("productAnalytics.loadError") }}</h2>
        <p>{{ errorMessage }}</p>
        <button type="button" class="btn-secondary mt-2" @click="loadData()">
          {{ t("aiAnalytics.retry") }}
        </button>
      </div>

      <div
        v-else-if="isRefreshing && !currentProducts.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('productAnalytics.loading')"
      >
        <div v-for="n in 5" :key="n" class="ui-skeleton h-16" />
      </div>

      <ol
        v-else-if="currentProducts.length"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="(product, index) in currentProducts"
          :key="product.menuItemId"
          class="flex gap-3 p-4 text-sm lg:items-center"
        >
          <span class="w-6 shrink-0 tabular-nums text-ios-secondary">
            {{ index + 1 }}
          </span>
          <div class="min-w-0 flex-1 gap-4 lg:flex lg:items-center">
            <div class="min-w-0 lg:flex-1">
              <h3 class="font-medium">{{ product.menuItemName }}</h3>
              <p class="flex flex-wrap items-center gap-2 text-ios-secondary">
                {{ product.category }}
                <span
                  v-for="category in product.categories"
                  :key="category"
                  class="badge"
                  :class="category === 'underperformer' && 'badge-warning'"
                >
                  {{ t(BADGES[category] ?? BADGES.underperformer) }}
                </span>
              </p>
            </div>
            <dl
              class="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 lg:mt-0 lg:w-[34rem] lg:shrink-0 lg:text-end"
            >
              <div v-for="[label, value] in figures(product)" :key="label">
                <dt class="text-xs text-ios-secondary">{{ label }}</dt>
                <dd class="font-medium tabular-nums">{{ value }}</dd>
              </div>
              <div>
                <dt class="text-xs text-ios-secondary">
                  {{ t("productAnalytics.trend") }}
                </dt>
                <dd
                  class="flex items-center gap-1 font-medium tabular-nums lg:justify-end"
                  :class="getTrendColor(product.trendScore)"
                >
                  <ArrowTrendingUpIcon
                    v-if="product.trendScore > 0"
                    class="h-4 w-4"
                    aria-hidden="true"
                  />
                  <ArrowTrendingDownIcon
                    v-else-if="product.trendScore < 0"
                    class="h-4 w-4"
                    aria-hidden="true"
                  />
                  {{ product.trendScore > 0 ? "+" : ""
                  }}{{ (product.trendScore * 100).toFixed(0) }}%
                </dd>
              </div>
            </dl>
          </div>
        </li>
      </ol>

      <div v-else class="ui-empty-state">
        <ChartBarIcon aria-hidden="true" />
        <h2>{{ t("productAnalytics.noData") }}</h2>
        <p>{{ t("productAnalytics.noDataHint") }}</p>
      </div>
    </section>

    <section
      v-if="currentProducts.length"
      class="ui-panel divide-y divide-ios-separator"
    >
      <div
        v-for="[title, prefix] in [
          ['analysisInsight', 'insight'],
          ['optimizationTips', 'tip'],
          ['actionPlan', 'action'],
        ]"
        :key="title"
        class="p-4 text-sm"
      >
        <h2 class="text-base font-semibold">
          {{ t(`productAnalytics.${title}`) }}
        </h2>
        <p>{{ t(`productAnalytics.${prefix}${currentTab.advice}`) }}</p>
      </div>
    </section>
  </div>
</template>
