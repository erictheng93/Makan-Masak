<script setup lang="ts">
import { ref, computed } from "vue";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { useAIAnalytics } from "@/composables/useAIAnalytics";
import { useCurrency } from "@/composables/useCurrency";
import ModuleGate from "@makanmasak/shared/components/ModuleGate.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import type { AIAnalyticsReport, AIInsight } from "@makanmasak/ai-analytics";

// Icons
import {
  ArrowPathIcon,
  ArrowTrendingUpIcon,
  ArrowTrendingDownIcon,
  Cog6ToothIcon,
  DocumentChartBarIcon,
} from "@heroicons/vue/24/outline";
import AiHeader from "./AiHeader.vue";

const { t } = useI18n();
const authStore = useAuthStore();
const {
  generateReport,
  error: apiError,
  errorCode: apiErrorCode,
} = useAIAnalytics();
const { formatPrice } = useCurrency();

const report = ref<AIAnalyticsReport | null>(null);
const selectedTimeRange = ref("30d");
const isGenerating = ref(false);
const errorMessage = ref<string | null>(null);

const isProviderNotConfigured = computed(
  () => apiErrorCode.value === "AI_PROVIDER_NOT_CONFIGURED",
);

const restaurantId = computed(() => authStore.restaurantId || "");

const timeRangeOptions = computed(() => [
  { value: "7d", label: t("aiAnalytics.last7Days") },
  { value: "14d", label: t("aiAnalytics.last14Days") },
  { value: "30d", label: t("aiAnalytics.last30Days") },
  { value: "90d", label: t("aiAnalytics.last90Days") },
]);

// Group insights by type
const insightsByType = computed(() => {
  if (!report.value?.insights) return {};

  return report.value.insights.reduce(
    (acc: Record<string, AIInsight[]>, insight) => {
      if (!acc[insight.type]) {
        acc[insight.type] = [];
      }
      acc[insight.type].push(insight);
      return acc;
    },
    {} as Record<string, AIInsight[]>,
  );
});

// Insight type configurations
// Helper to get insight type label (reactive via t())
const getInsightTypeLabel = (type: string) => {
  const labels: Record<string, string> = {
    observation: t("aiAnalytics.insightTypes.observation"),
    recommendation: t("aiAnalytics.insightTypes.recommendation"),
    warning: t("aiAnalytics.insightTypes.warning"),
    opportunity: t("aiAnalytics.insightTypes.opportunity"),
  };
  return labels[type] || type;
};

const IMPACT: Record<string, [string, string]> = {
  high: ["badge badge-danger", "aiAnalytics.impactHigh"],
  medium: ["badge badge-warning", "aiAnalytics.impactMedium"],
  low: ["badge", "aiAnalytics.impactLow"],
};

const metricStats = computed(() => {
  const metrics = report.value?.metrics;
  if (!metrics) return [];
  return [
    {
      label: t("aiAnalytics.totalRevenue"),
      value: formatPrice(metrics.totalRevenue),
      growth: metrics.revenueGrowth,
    },
    {
      label: t("aiAnalytics.totalOrders"),
      value: metrics.totalOrders.toLocaleString(),
      growth: metrics.orderGrowth,
    },
    {
      label: t("aiAnalytics.avgOrderValue"),
      value: formatPrice(metrics.averageOrderValue),
      note: t("aiAnalytics.avgOrderValueDesc"),
    },
    {
      label: t("aiAnalytics.uniqueCustomers"),
      value: metrics.uniqueCustomers.toLocaleString(),
      note: t("aiAnalytics.ordersPerCustomer", {
        count: metrics.averageOrdersPerCustomer.toFixed(1),
      }),
    },
  ];
});

const forecasts = computed(() => {
  const forecast = report.value?.forecast;
  if (!forecast) return [];
  const count = (value: number) => value.toLocaleString();
  return [
    {
      label: t("aiAnalytics.forecastRevenue"),
      range: forecast.nextWeekRevenue,
      format: formatPrice,
    },
    {
      label: t("aiAnalytics.forecastOrders"),
      range: forecast.nextWeekOrders,
      format: count,
    },
  ];
});

// Generate report. The range can change while one is still being written.
let latestReport = 0;
const handleGenerateReport = async (refresh = false) => {
  const request = ++latestReport;
  isGenerating.value = true;
  errorMessage.value = null;

  try {
    const result = await generateReport(
      restaurantId.value,
      { range: selectedTimeRange.value as "7d" | "14d" | "30d" | "90d" },
      {
        includeForecasting: true,
        refreshCache: refresh,
      },
    );

    if (request !== latestReport) return;
    if (result) {
      report.value = result;
    } else {
      errorMessage.value = apiError.value || t("aiAnalytics.generateFailed");
    }
  } catch (err) {
    console.error("Failed to generate report:", err);
    if (request !== latestReport) return;
    errorMessage.value =
      err instanceof Error ? err.message : t("aiAnalytics.generateFailed");
  } finally {
    if (request === latestReport) isGenerating.value = false;
  }
};

// Deliberately no auto-generate on mount. Generating a report is a billed call
// to the shop's own AI provider, and firing it from onMounted meant every
// navigation to this page spent money the owner never asked to spend. The empty
// state already says "點擊下方按鈕生成您的第一份 AI 分析報告" and wires up
// 立即生成 / 重新生成報告 — this now matches what the page tells the user.

// Format percentage
const formatPercent = (value: number) => {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
};
</script>

<template>
  <ModuleGate module="ai_analytics">
    <div class="ui-page">
      <AiHeader :subtitle="t('aiAnalytics.subtitle')">
        <div class="ui-toolbar">
          <select
            id="time-range-select"
            v-model="selectedTimeRange"
            :aria-label="t('aiAnalytics.selectTimeRange')"
            @change="handleGenerateReport()"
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
            v-if="report && !isProviderNotConfigured"
            type="button"
            class="btn-secondary"
            :disabled="isGenerating"
            @click="handleGenerateReport(true)"
          >
            <ArrowPathIcon
              class="h-4 w-4"
              :class="{ 'animate-spin': isGenerating }"
              aria-hidden="true"
            />
            {{
              isGenerating
                ? t("aiAnalytics.regeneratingReport")
                : t("aiAnalytics.regenerateReport")
            }}
          </button>
        </div>
      </AiHeader>

      <section
        v-if="errorMessage && !isGenerating && isProviderNotConfigured"
        class="ui-panel ui-empty-state"
      >
        <Cog6ToothIcon aria-hidden="true" />
        <h2>{{ t("aiAnalytics.providerNotConfiguredTitle") }}</h2>
        <p>{{ t("aiAnalytics.providerNotConfiguredHint") }}</p>
        <router-link
          to="/dashboard/ai-analytics/config"
          class="btn-primary mt-2"
        >
          {{ t("aiAnalytics.configureProvider") }}
        </router-link>
      </section>

      <LoadError
        v-else-if="errorMessage && !isGenerating"
        class="ui-panel"
        :title="t('aiAnalytics.reportError')"
        :hint="errorMessage"
        @retry="handleGenerateReport(true)"
      />

      <div
        v-if="isGenerating && !report"
        class="space-y-4"
        role="status"
        :aria-label="t('aiAnalytics.analyzing')"
      >
        <p class="text-sm text-ios-secondary">
          {{ t("aiAnalytics.analyzing") }}
          {{ t("aiAnalytics.mayTakeFewSeconds") }}
        </p>
        <div class="ui-skeleton h-24" />
        <div class="ui-skeleton h-64" />
      </div>

      <template v-else-if="report">
        <dl class="ui-stat-strip">
          <div v-for="stat in metricStats" :key="stat.label" class="ui-stat">
            <dt>{{ stat.label }}</dt>
            <dd class="ui-stat-value">{{ stat.value }}</dd>
            <dd v-if="stat.note" class="text-xs">{{ stat.note }}</dd>
            <dd v-else class="flex items-center gap-1 text-xs">
              <component
                :is="
                  (stat.growth ?? 0) >= 0
                    ? ArrowTrendingUpIcon
                    : ArrowTrendingDownIcon
                "
                class="h-4 w-4"
                aria-hidden="true"
              />
              <span
                :class="
                  (stat.growth ?? 0) >= 0 ? 'text-ios-green' : 'text-ios-red'
                "
              >
                {{ formatPercent(stat.growth ?? 0) }}
              </span>
              {{ t("aiAnalytics.vsPrevPeriod") }}
            </dd>
          </div>
        </dl>

        <section class="ui-panel p-4">
          <h2 class="mb-2 text-base font-semibold">
            {{ t("aiAnalytics.executiveSummary") }}
          </h2>
          <p class="text-sm leading-relaxed">{{ report.executiveSummary }}</p>
        </section>

        <section
          v-if="report.insights.length"
          class="ui-panel divide-y divide-ios-separator"
        >
          <template v-for="(insights, type) in insightsByType" :key="type">
            <article
              v-for="insight in insights"
              :key="insight.id"
              class="p-4 text-sm"
            >
              <p class="text-xs text-ios-secondary">
                {{ getInsightTypeLabel(String(type)) }} · {{ insight.category }}
              </p>
              <div class="flex items-start justify-between gap-3">
                <h2 class="text-base font-semibold">{{ insight.title }}</h2>
                <span :class="IMPACT[insight.impact]?.[0]">
                  {{ t(IMPACT[insight.impact]?.[1] ?? insight.impact) }}
                </span>
              </div>
              <p class="mt-1 leading-relaxed">{{ insight.description }}</p>
              <template
                v-if="insight.actionable && insight.suggestedActions?.length"
              >
                <h3 class="mt-3 font-semibold">
                  {{ t("aiAnalytics.suggestedActions") }}
                </h3>
                <ul class="list-inside list-disc">
                  <li
                    v-for="(action, index) in insight.suggestedActions"
                    :key="index"
                  >
                    {{ action }}
                  </li>
                </ul>
              </template>
              <p class="mt-2 text-xs text-ios-secondary">
                {{ t("aiAnalytics.confidenceScore") }}
                {{ Math.round(insight.confidence * 100) }}%
              </p>
            </article>
          </template>
        </section>

        <section v-if="forecasts.length" class="ui-panel p-4">
          <h2 class="mb-3 text-base font-semibold">
            {{ t("aiAnalytics.next7DaysForecast") }}
          </h2>
          <dl class="grid gap-4 text-sm sm:grid-cols-2">
            <div v-for="item in forecasts" :key="item.label">
              <dt class="text-ios-secondary">{{ item.label }}</dt>
              <dd class="ui-stat-value">
                {{ item.format(item.range.predicted) }}
              </dd>
              <dd class="text-xs text-ios-secondary">
                {{ t("aiAnalytics.forecastMin") }}
                {{ item.format(item.range.confidenceLower) }} ·
                {{ t("aiAnalytics.forecastMax") }}
                {{ item.format(item.range.confidenceUpper) }}
              </dd>
            </div>
          </dl>
        </section>
      </template>

      <section v-else-if="!errorMessage" class="ui-panel ui-empty-state">
        <DocumentChartBarIcon aria-hidden="true" />
        <h2>{{ t("aiAnalytics.noReport") }}</h2>
        <p>{{ t("aiAnalytics.noReportHint") }}</p>
        <button
          type="button"
          class="btn-primary mt-2"
          @click="handleGenerateReport()"
        >
          {{ t("aiAnalytics.generateNow") }}
        </button>
      </section>
    </div>
    <template #fallback>
      <div class="ui-page">
        <p class="ui-panel p-4 text-sm text-ios-secondary">
          {{ t("aiAnalytics.notInPlan") }}
        </p>
      </div>
    </template>
    <template #loading>
      <div class="ui-page">
        <div class="ui-skeleton h-32" />
      </div>
    </template>
  </ModuleGate>
</template>
