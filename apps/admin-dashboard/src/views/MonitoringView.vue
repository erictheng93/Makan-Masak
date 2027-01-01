<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <div>
        <h1>{{ t("monitoring.title") }}</h1>
        <p>{{ t("monitoring.subtitle") }}</p>
      </div>
      <div class="ui-toolbar">
        <label class="flex min-h-11 items-center gap-3 text-sm font-medium">
          {{ t("monitoring.actions.autoRefresh") }}
          <input
            type="checkbox"
            role="switch"
            class="ui-switch"
            data-testid="auto-refresh"
            :checked="autoRefresh"
            @change="toggleAutoRefresh"
          />
        </label>
        <button
          type="button"
          class="btn-secondary"
          data-testid="manual-refresh"
          :disabled="loading"
          @click="refreshAllData()"
        >
          <ArrowPathIcon
            :class="['h-4 w-4', { 'animate-spin': loading }]"
            aria-hidden="true"
          />
          {{
            loading
              ? t("monitoring.actions.refreshing")
              : t("monitoring.actions.refresh")
          }}
        </button>
      </div>
    </header>

    <div
      v-if="initialLoading"
      class="space-y-6"
      role="status"
      :aria-label="t('monitoring.misc.loadingData')"
    >
      <div class="ui-skeleton h-6 w-72 max-w-full" />
      <div class="ui-skeleton h-24" />
      <div class="ui-skeleton h-64" />
    </div>

    <LoadError
      v-else-if="!overview"
      class="ui-panel"
      :title="t('monitoring.notifications.loadingFailed')"
      :hint="t('monitoring.misc.loadFailedHint')"
      :busy="loading"
      @retry="loadAll"
    />

    <template v-else>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <p class="flex items-center gap-2 font-semibold">
          {{ t("monitoring.health.overall") }}
          <span :class="statusBadge(overview.status)">
            {{ getStatusText(overview.status) }}
          </span>
        </p>
        <p class="text-ios-secondary">
          {{ t("monitoring.misc.lastUpdate") }}
          <time
            data-testid="last-update"
            :datetime="new Date(lastUpdateTime).toISOString()"
          >
            {{ formatTime(new Date(lastUpdateTime)) }}
          </time>
          · {{ t("monitoring.misc.uptime") }}
          {{ formatUptime(overview.uptime) }}
        </p>
        <!-- The score only covers groups the API measures; naming them keeps
             100 from overclaiming. -->
        <p v-if="healthScore !== null" class="text-ios-secondary">
          {{ t("monitoring.health.score") }} {{ healthScore }}/100
          <template v-if="healthScoreBasis.length">
            ({{
              t("monitoring.health.basis", {
                groups: healthScoreBasis.join(", "),
              })
            }})
          </template>
        </p>
      </div>

      <dl class="ui-stat-strip">
        <div class="ui-stat">
          <dt>{{ t("monitoring.keyMetrics.requestsPerMinute") }}</dt>
          <dd class="ui-stat-value">
            {{ overview.keyMetrics.requestsPerMinute }}
          </dd>
        </div>
        <div class="ui-stat">
          <dt>{{ t("monitoring.keyMetrics.averageResponseTime") }}</dt>
          <dd class="ui-stat-value">
            {{ overview.keyMetrics.averageResponseTime }}
          </dd>
        </div>
        <div class="ui-stat">
          <dt>{{ t("monitoring.keyMetrics.cacheHitRate") }}</dt>
          <dd class="ui-stat-value">
            {{ overview.keyMetrics.cacheHitRate }}
          </dd>
        </div>
        <!-- 5xx only: an expired session's 401 is the system working. -->
        <div class="ui-stat">
          <dt>{{ t("monitoring.keyMetrics.serverErrors") }}</dt>
          <dd
            class="ui-stat-value"
            :class="overview.keyMetrics.serverErrors > 0 && 'text-ios-red'"
          >
            {{ overview.keyMetrics.serverErrors }}
          </dd>
          <dd class="text-xs">
            {{
              t("monitoring.keyMetrics.clientErrorsNote", {
                count: overview.keyMetrics.clientErrors,
              })
            }}
          </dd>
        </div>
      </dl>

      <section class="ui-panel">
        <h2 class="p-4 text-base font-semibold">
          {{ t("monitoring.components.title") }}
        </h2>
        <ul class="divide-y divide-ios-separator border-t border-ios-separator">
          <li
            v-for="component in overview.components"
            :key="component.name"
            class="p-4 text-sm"
          >
            <div class="flex flex-wrap items-center gap-x-6 gap-y-1">
              <div class="flex w-full items-center gap-3 sm:w-56">
                <h3 class="min-w-0 flex-1 font-medium">
                  {{ getComponentDisplayName(component.name) }}
                </h3>
                <span :class="statusBadge(component.status)">
                  {{ getStatusText(component.status) }}
                </span>
              </div>
              <p
                class="w-32 tabular-nums text-ios-secondary empty:hidden sm:empty:block"
              >
                <template v-if="component.latency !== undefined">
                  {{ t("monitoring.components.latency") }}
                  {{ Math.round(component.latency) }}ms
                </template>
              </p>
              <p class="text-ios-secondary">
                {{ t("monitoring.components.lastCheck") }}
                {{ formatTime(new Date(component.lastCheck)) }}
              </p>
            </div>
            <ul v-if="component.issues > 0" class="mt-1 text-ios-red">
              <li>
                {{
                  t("monitoring.components.issueCount", {
                    count: component.issues,
                  })
                }}
              </li>
              <li
                v-for="(issue, index) in component.issueDetails"
                :key="index"
                class="[overflow-wrap:anywhere]"
              >
                {{ issue }}
              </li>
            </ul>
          </li>
        </ul>
      </section>

      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4">
          <div class="ui-tabs" role="tablist">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              role="tab"
              :aria-selected="activeTab === tab.id"
              @click="activeTab = tab.id"
            >
              {{ tab.name }}
              <span v-if="tab.badge" class="tabular-nums">{{ tab.badge }}</span>
            </button>
          </div>
          <button
            v-if="activeTab === 'alerts' && alertRules.length"
            type="button"
            class="btn-primary"
            @click="showCreateAlertDialog = true"
          >
            <PlusIcon class="h-4 w-4" aria-hidden="true" />
            {{ t("monitoring.misc.createAlertRule") }}
          </button>
          <select
            v-if="activeTab === 'performance'"
            v-model="reportDays"
            :disabled="reportLoading"
            :aria-label="t('monitoring.performance.selectPeriod')"
            @change="loadPerformanceReport"
          >
            <option :value="1">
              {{ t("monitoring.performance.last1Day") }}
            </option>
            <option :value="7">
              {{ t("monitoring.performance.last7Days") }}
            </option>
            <option :value="30">
              {{ t("monitoring.performance.last30Days") }}
            </option>
          </select>
        </div>

        <template v-if="activeTab === 'alerts'">
          <ul
            v-if="alertRules.length"
            class="divide-y divide-ios-separator border-t border-ios-separator"
          >
            <li
              v-for="rule in alertRules"
              :key="rule.id"
              class="flex flex-wrap items-center gap-x-4 gap-y-2 p-4"
            >
              <div class="min-w-0 flex-1 basis-60 text-sm">
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="font-medium">{{ rule.name }}</h3>
                  <span :class="severityBadge(rule.config.severity)">
                    {{
                      t(`monitoring.alerts.severity.${rule.config.severity}`)
                    }}
                  </span>
                </div>
                <p class="[overflow-wrap:anywhere]">
                  {{ t(`monitoring.createRule.metrics.${rule.metric}`) }}
                  {{ rule.operator }} {{ rule.threshold }}
                </p>
                <p class="text-xs text-ios-secondary">
                  {{ t("monitoring.misc.triggerCount") }}
                  {{ rule.triggerCount }}
                  <template v-if="rule.lastTriggered">
                    · {{ t("monitoring.misc.lastTriggered") }}
                    {{ formatDateTime(new Date(rule.lastTriggered)) }}
                  </template>
                </p>
              </div>
              <label class="flex min-h-11 items-center gap-2 text-sm">
                {{ t("monitoring.misc.enabled") }}
                <input
                  type="checkbox"
                  role="switch"
                  class="ui-switch"
                  :checked="rule.isActive"
                  :disabled="ruleWrites.isPending(rule.id)"
                  :aria-label="`${t('monitoring.misc.enabled')} ${rule.name}`"
                  @change="toggleAlertRule(rule)"
                />
              </label>
              <button
                type="button"
                class="btn-ghost btn-icon text-ios-red"
                :aria-label="`${t('common.delete')} ${rule.name}`"
                :disabled="ruleWrites.isPending(rule.id)"
                @click="deleteAlert(rule.id)"
              >
                <TrashIcon class="h-5 w-5" aria-hidden="true" />
              </button>
            </li>
          </ul>
          <div v-else class="ui-empty-state">
            <BellIcon aria-hidden="true" />
            <h3>{{ t("monitoring.misc.noAlertRules") }}</h3>
            <p>{{ t("monitoring.misc.createAlertRuleHint") }}</p>
            <button
              type="button"
              class="btn-primary mt-2"
              @click="showCreateAlertDialog = true"
            >
              <PlusIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("monitoring.misc.createAlertRule") }}
            </button>
          </div>
        </template>

        <template v-if="activeTab === 'performance'">
          <div
            v-if="performanceReport"
            data-testid="performance-report"
            :aria-busy="reportLoading"
            class="divide-y divide-ios-separator border-t border-ios-separator transition-opacity"
            :class="{ 'opacity-50': reportLoading }"
          >
            <div v-for="group in reportGroups" :key="group.title" class="p-4">
              <h3 class="mb-3 text-sm font-semibold">{{ group.title }}</h3>
              <dl class="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div v-for="[label, value] in group.rows" :key="label">
                  <dt class="text-ios-secondary">{{ label }}</dt>
                  <dd class="font-semibold tabular-nums">{{ value }}</dd>
                </div>
              </dl>
            </div>
            <div v-if="multiMetricChartSeries.length" class="p-4">
              <h3 class="mb-3 text-sm font-semibold">
                {{ t("monitoring.performance.charts.trendComparison") }}
              </h3>
              <div class="h-72">
                <MultiMetricChart
                  :series="multiMetricChartSeries"
                  unit="ms"
                  :y-axis-label="t('monitoring.misc.responseTimeUnit')"
                />
              </div>
            </div>
            <div v-if="cacheHitRateTrendData.length" class="p-4">
              <h3 class="mb-3 text-sm font-semibold">
                {{ t("monitoring.performance.charts.cacheHitRate") }}
              </h3>
              <div class="h-64">
                <MetricTrendChart
                  :label="t('monitoring.performance.cache.hitRate')"
                  :color="CHART_METRIC_COLORS.avg_prep_time"
                  :data="cacheHitRateTrendData"
                  unit="%"
                />
              </div>
            </div>
            <div v-if="performanceReport.recommendations.length" class="p-4">
              <h3 class="mb-2 text-sm font-semibold">
                {{ t("monitoring.performance.recommendations.title") }}
              </h3>
              <ul class="list-inside list-disc space-y-1 text-sm">
                <li v-for="(item, index) in recommendations" :key="index">
                  {{ item }}
                </li>
              </ul>
            </div>
          </div>
          <div v-else class="ui-empty-state">
            <ChartBarIcon aria-hidden="true" />
            <h3>{{ t("monitoring.notifications.performanceReportFailed") }}</h3>
            <button
              type="button"
              class="btn-secondary mt-2"
              @click="loadPerformanceReport"
            >
              {{ t("common.retry") }}
            </button>
          </div>
        </template>

        <template v-if="activeTab === 'errors'">
          <div
            v-if="overview.topErrors?.length"
            class="border-t border-ios-separator"
          >
            <div class="p-4">
              <h3 class="mb-3 text-sm font-semibold">
                {{ t("monitoring.errors.statistics") }}
              </h3>
              <div class="h-72">
                <MetricBarChart
                  :data="errorBarChartData"
                  :title="t('monitoring.errors.errorCount')"
                  :unit="t('monitoring.misc.chartUnit')"
                  :horizontal="true"
                />
              </div>
            </div>
            <ul
              class="divide-y divide-ios-separator border-t border-ios-separator"
            >
              <li
                v-for="error in overview.topErrors"
                :key="error.type"
                class="flex justify-between gap-4 p-4 text-sm"
              >
                <span class="min-w-0 [overflow-wrap:anywhere]">
                  {{ errorTypeName(error.type) }}
                </span>
                <span class="text-ios-secondary">
                  {{ t("monitoring.errors.occurredTimes") }} {{ error.count }}
                </span>
              </li>
            </ul>
          </div>
          <div v-else class="ui-empty-state">
            <CheckCircleIcon aria-hidden="true" />
            <h3>{{ t("monitoring.errors.noErrors") }}</h3>
            <p>{{ t("monitoring.errors.systemRunningNormally") }}</p>
          </div>
        </template>
      </section>

      <!-- Platform admin only — see canManageAlerts -->
      <AlertNotificationPanel
        v-if="canManageAlerts"
        :alerts="wsAlerts"
        :connection-status="wsConnectionStatus"
        @acknowledge="handleAcknowledgeAlert"
        @clear-all="handleClearAllAlerts"
        @reconnect="handleReconnectWebSocket"
      />
    </template>

    <CreateAlertRuleModal
      :show="showCreateAlertDialog"
      @close="showCreateAlertDialog = false"
      @created="handleAlertRuleCreated"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import {
  CheckCircleIcon,
  ArrowPathIcon,
  BellIcon,
  ChartBarIcon,
  PlusIcon,
  TrashIcon,
} from "@heroicons/vue/24/outline";
import { monitoringService } from "@/services/monitoringService";
import type {
  MonitoringOverview,
  SystemMetrics,
  AlertRule,
  PerformanceReport,
  HealthStatusType,
  ComponentStatusType,
  AlertSeverity,
} from "@/types/monitoring";
import MultiMetricChart from "@/components/monitoring/MultiMetricChart.vue";
import MetricBarChart from "@/components/monitoring/MetricBarChart.vue";
import MetricTrendChart from "@/components/monitoring/MetricTrendChart.vue";
import AlertNotificationPanel from "@/components/monitoring/AlertNotificationPanel.vue";
import CreateAlertRuleModal from "@/components/monitoring/CreateAlertRuleModal.vue";
import { monitoringWebSocket } from "@/services/monitoringWebSocket";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useAuthStore } from "@/stores/auth";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useRowWrites } from "@/composables/useRowWrites";
import { markErrorHandled } from "@/utils/errorHandler";
import {
  CHART_METRIC_COLORS,
  chartSeriesColor,
} from "@makanmasak/shared/utils/chart-palette";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { UserRole } from "@/types";

const toast = useToast();
const { t } = useI18n();
const { confirm: confirmModal } = useConfirmModal();
const authStore = useAuthStore();
const { formatTime, formatDateTime } = useDateFormatter();

/**
 * 告警規則存在單一全域 KV key 底下，沒有 restaurant 欄位，/alerts/recent 也會
 * 回傳其他租戶的錯誤路徑與例外訊息，所以 API 端已把整組 /alerts/* 收成 role 0
 * 專用。這裡必須同步：店主留在這頁仍看得到指標、健康度與錯誤統計，但告警分頁
 * 要整個收起來，否則 getAlertRules 會 rethrow，店主一進來就是錯誤狀態。
 */
const canManageAlerts = computed(() => authStore.userRole === UserRole.ADMIN);

/**
 * Matched to METRICS_CACHE_TTL_SECONDS in the API's MonitoringService, which is
 * how often the Analytics Engine aggregate behind these panels is recomputed.
 * Polling faster than that cannot surface newer numbers -- the previous 30s
 * interval meant every other refresh was guaranteed to redisplay identical data
 * while still spending a D1 probe, five KV reads and three Worker requests.
 */
const AUTO_REFRESH_INTERVAL_MS = 60_000;

// ============================================================================
// State
// ============================================================================

const loading = ref(false);
const initialLoading = ref(true);
const autoRefresh = ref(true);
const lastUpdateTime = ref(Date.now());
/** Latches so an outage does not raise the same toast on every interval. */
const refreshFailed = ref(false);
const showCreateAlertDialog = ref(false);

const overview = ref<MonitoringOverview | null>(null);
const metrics = ref<SystemMetrics | null>(null);
const alertRules = ref<AlertRule[]>([]);
const ruleWrites = useRowWrites<string>();
const performanceReport = ref<PerformanceReport | null>(null);

// 店主看不到告警分頁，預設分頁要跟著落到他實際看得到的第一個分頁。
const activeTab = ref<"alerts" | "performance" | "errors">(
  canManageAlerts.value ? "alerts" : "performance",
);
const reportDays = ref(7);

// WebSocket state
const wsConnected = ref(false);
const wsAlerts = monitoringWebSocket.alerts;
const wsConnectionStatus = monitoringWebSocket.connectionStatus;

/**
 * Skips its tick while the tab is in the background and catches up on the way
 * back, but only when a whole interval actually elapsed -- flicking between
 * tabs should not cost a refresh.
 */
const refreshPoller = createVisibilityAwarePoller({
  intervalMs: AUTO_REFRESH_INTERVAL_MS,
  onTick: () => refreshAllData({ silent: true }),
  shouldCatchUp: () =>
    Date.now() - lastUpdateTime.value >= AUTO_REFRESH_INTERVAL_MS,
});

// ============================================================================
// Computed
// ============================================================================

// null means "not enough measured data to score", which is different from 0.
// Returning 0 for absent data reported a healthy system as totally broken.
const healthScore = computed<number | null>(() => {
  if (!metrics.value) return null;
  return monitoringService.calculateHealthScore(metrics.value);
});

// Which metric groups the score actually covers. 100 across one group is a
// weaker claim than 100 across four, and the UI should not hide that.
const healthScoreBasis = computed(() =>
  metrics.value ? monitoringService.healthScoreBasis(metrics.value) : [],
);

type Tab = "alerts" | "performance" | "errors";

const tabs = computed(() => {
  const list: { id: Tab; name: string; badge: number }[] = [
    {
      id: "performance",
      name: t("monitoring.tabs.performance"),
      badge: 0,
    },
    {
      id: "errors",
      name: t("monitoring.tabs.errors"),
      badge: overview.value?.topErrors?.length ?? 0,
    },
  ];
  if (canManageAlerts.value) {
    list.unshift({
      id: "alerts",
      name: t("monitoring.tabs.alerts"),
      badge: alertRules.value.length,
    });
  }
  return list;
});

const reportGroups = computed(() => {
  const report = performanceReport.value;
  if (!report) return [];
  const { apiPerformance: api, databasePerformance: db } = report;
  const cache = report.cachePerformance;
  const p = "monitoring.performance";
  return [
    {
      title: t(`${p}.api.title`),
      rows: [
        [t(`${p}.api.totalRequests`), api.totalRequests.toLocaleString()],
        [
          t(`${p}.api.averageResponseTime`),
          `${api.averageResponseTime.toFixed(0)}ms`,
        ],
        [t(`${p}.api.p95ResponseTime`), `${api.p95ResponseTime.toFixed(0)}ms`],
        [t(`${p}.api.errorRate`), api.errorRate],
      ],
    },
    {
      title: t(`${p}.database.title`),
      rows: [
        [t(`${p}.database.totalQueries`), db.totalQueries.toLocaleString()],
        [
          t(`${p}.database.averageQueryTime`),
          `${db.averageQueryTime.toFixed(0)}ms`,
        ],
        [t(`${p}.database.slowQueries`), db.slowQueries],
        [t(`${p}.database.queryErrorRate`), db.queryErrorRate],
      ],
    },
    {
      title: t(`${p}.cache.title`),
      rows: [
        [t(`${p}.cache.hitRate`), cache.hitRate],
        [t(`${p}.cache.totalKeys`), cache.totalKeys],
        [t(`${p}.cache.totalSize`), cache.totalSize],
        [t(`${p}.cache.expiringKeys`), cache.expiringKeys],
      ],
    },
  ];
});

const performanceChartData = computed(() => {
  if (!metrics.value) return [];

  return [
    {
      timestamp: Date.now(),
      apiResponseTime: metrics.value.apiMetrics.averageResponseTime,
      dbQueryTime: metrics.value.databaseMetrics.averageQueryTime,
      cacheHitRate: metrics.value.cacheMetrics.hitRate,
    },
  ];
});

// Only plot a series the API actually measures. Database and cache metrics
// have no data source at all — recordDatabaseQuery is never called and
// cacheMonitoringMiddleware is never registered — so they arrive as zeroes.
// Charting those next to real API latency presented "0ms queries, 0% hit rate"
// as observed values.
const multiMetricChartSeries = computed(() => {
  const series = [];

  if (metrics.value?.measured?.api) {
    series.push({
      label: t("monitoring.performance.charts.apiResponseTime"),
      data: performanceChartData.value.map((d) => ({
        timestamp: d.timestamp,
        value: d.apiResponseTime,
      })),
      color: chartSeriesColor(0),
    });
  }

  if (metrics.value?.measured?.database) {
    series.push({
      label: t("monitoring.performance.charts.dbQueryTime"),
      data: performanceChartData.value.map((d) => ({
        timestamp: d.timestamp,
        value: d.dbQueryTime,
      })),
      color: chartSeriesColor(1),
    });
  }

  return series;
});

const cacheHitRateTrendData = computed(() => {
  if (!metrics.value?.measured?.cache) return [];

  return performanceChartData.value.map((d) => ({
    timestamp: d.timestamp,
    value: d.cacheHitRate * 100,
  }));
});

const errorBarChartData = computed(() => {
  if (!overview.value?.topErrors) return [];

  return overview.value.topErrors.map((error) => ({
    label: errorTypeName(error.type),
    value: error.count,
    color: CHART_METRIC_COLORS.cancellations,
  }));
});

/** Types the API does not know about are shown as it sent them. */
function errorTypeName(type: string) {
  const key = `monitoring.errors.types.${type}`;
  const name = t(key);
  return name === key ? type : name;
}

/** An API from before `recommendationCodes` only sends the English text. */
const recommendations = computed(() => {
  const report = performanceReport.value;
  if (!report) return [];
  return (
    report.recommendationCodes?.map((code) =>
      t(`monitoring.performance.recommendations.${code}`),
    ) ?? report.recommendations
  );
});

// ============================================================================
// Methods
// ============================================================================

/**
 * @param options.silent Set by the auto-refresh loop. A background refresh that
 *   worked is not news, and at one toast a minute it was pure interruption; the
 *   "last update" timestamp and the button spinner already report success.
 *   Failures are still reported either way.
 */
async function refreshAllData(options: { silent?: boolean } = {}) {
  if (initialLoading.value || loading.value) return;
  loading.value = true;
  try {
    // Alert rules are deliberately not reloaded here. They are configuration,
    // not telemetry -- they change only when an operator edits them, and every
    // path that edits them reloads them itself. Polling them alongside the
    // metrics spent a request and a KV read a minute re-fetching a list that is
    // identical for days at a time.
    await loadOverviewWithMetrics();
    lastUpdateTime.value = Date.now();
    refreshFailed.value = false;
    if (!options.silent) {
      toast.success(t("monitoring.notifications.dataUpdated"));
    }
  } catch (error) {
    console.error("Failed to refresh data:", error);
    // A manual refresh always answers the click. A background one reports only
    // the transition into failure: during an outage the loop would otherwise
    // raise the same toast every minute, and "last update" ageing on screen is
    // already the persistent signal.
    const shouldReport = !options.silent || !refreshFailed.value;
    refreshFailed.value = true;
    if (shouldReport) {
      toast.error(t("monitoring.notifications.updateFailed"));
    }
  } finally {
    loading.value = false;
  }
}

/**
 * One request for both panels. /overview already loads the metrics to derive
 * its keyMetrics and trends, so asking it to return them costs the API nothing
 * and drops a whole round trip -- with it a Worker request and a KV read --
 * from every refresh. It also removes a skew the two-request version had, where
 * the summary and the raw numbers could come from different aggregate windows.
 */
async function loadOverviewWithMetrics() {
  // Deliberately not caught here. Swallowing the failure made Promise.all
  // resolve regardless, so refreshAllData reported "updated" and advanced the
  // "last update" clock while every request had failed -- a monitoring page
  // claiming the system is fine is the one failure it must never have.
  const result = await monitoringService.getOverview({
    includeMetrics: true,
  });
  overview.value = result;
  if (result.metrics) {
    metrics.value = result.metrics;
  }
}

// Also uncaught: now that the rules load once rather than on every refresh, a
// silently swallowed failure would leave an empty rule list on screen for the
// life of the session with nothing to indicate it was not simply empty.
async function loadAlertRules() {
  const response = await ruleWrites.read(() =>
    monitoringService.getAlertRules(),
  );
  alertRules.value = response.rules;
}

const reportLoading = ref(false);
/** The period of the report on screen. */
let shownDays = reportDays.value;
let latestReport = 0;

async function loadPerformanceReport() {
  const request = ++latestReport;
  const days = reportDays.value;
  reportLoading.value = true;
  try {
    const report = await monitoringService.getPerformanceReport({ days });
    if (request !== latestReport) return;
    performanceReport.value = report;
    shownDays = days;
  } catch (error) {
    if (request !== latestReport) return;
    // The figures still belong to the old period, so must the select.
    reportDays.value = shownDays;
    markErrorHandled(error);
    console.error("Failed to load performance report:", error);
    toast.error(t("monitoring.notifications.performanceReportFailed"));
  } finally {
    if (request === latestReport) reportLoading.value = false;
  }
}

async function toggleAlertRule(rule: AlertRule) {
  const { id } = rule;
  await ruleWrites.run(id, async () => {
    const isActive = !rule.isActive;
    rule.isActive = isActive;
    try {
      await ruleWrites.track(() =>
        monitoringService.updateAlertRule(id, { isActive }),
      );
      toast.success(
        isActive
          ? t("monitoring.alerts.messages.enabled")
          : t("monitoring.alerts.messages.disabled"),
      );
    } catch (error) {
      const current = alertRules.value.find((r) => r.id === id);
      if (current?.isActive === isActive) current.isActive = !isActive;
      markErrorHandled(error);
      console.error("Failed to toggle alert rule:", error);
      toast.error(t("monitoring.notifications.updateFailed"));
    }
  });
}

async function deleteAlert(id: string) {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("monitoring.alerts.messages.deleteConfirm"),
    message: t("monitoring.alerts.messages.deleteConfirm"),
    confirmLabel: t("common.delete"),
  });
  if (!confirmed) return;

  await ruleWrites.run(id, async () => {
    const index = alertRules.value.findIndex((r) => r.id === id);
    if (index === -1) return;
    const [removed] = alertRules.value.splice(index, 1);
    try {
      await ruleWrites.track(() => monitoringService.deleteAlertRule(id));
      toast.success(t("monitoring.alerts.messages.deleted"));
    } catch (error) {
      if (!alertRules.value.some((r) => r.id === id)) {
        alertRules.value.splice(index, 0, removed);
      }
      markErrorHandled(error);
      console.error("Failed to delete alert rule:", error);
      toast.error(t("monitoring.notifications.updateFailed"));
    }
  });
}

async function handleAlertRuleCreated() {
  try {
    await loadAlertRules();
  } catch (error) {
    console.error("Failed to reload alert rules:", error);
    toast.error(t("monitoring.notifications.updateFailed"));
  }
}

function toggleAutoRefresh() {
  autoRefresh.value = !autoRefresh.value;
  if (autoRefresh.value) {
    startAutoRefresh();
    toast.info(t("monitoring.notifications.autoRefreshEnabled"));
  } else {
    stopAutoRefresh();
    toast.info(t("monitoring.notifications.autoRefreshDisabled"));
  }
}

function startAutoRefresh() {
  refreshPoller.start();
}

function stopAutoRefresh() {
  refreshPoller.stop();
}

// ============================================================================
// Utility Functions
// ============================================================================

function statusBadge(status: ComponentStatusType) {
  // "unknown" stays neutral: nothing checks it, which is not a fault.
  const tone: Record<ComponentStatusType, string> = {
    healthy: "badge badge-success",
    warning: "badge badge-warning",
    critical: "badge badge-danger",
    down: "badge badge-danger",
    unknown: "badge",
  };
  return tone[status] ?? "badge";
}

function getStatusText(status: HealthStatusType | ComponentStatusType) {
  return t(`monitoring.statusText.${status}`);
}

function severityBadge(severity: AlertSeverity) {
  if (severity === "info") return "badge badge-info";
  if (severity === "warning") return "badge badge-warning";
  return "badge badge-danger";
}

function getComponentDisplayName(name: string) {
  const keyMap: Record<string, string> = {
    api: "monitoring.components.api",
    database: "monitoring.components.database",
    cache: "monitoring.components.cache",
    config: "monitoring.components.config",
    external: "monitoring.components.external",
  };
  return keyMap[name] ? t(keyMap[name]) : name;
}

function formatUptime(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return t("monitoring.duration.daysHours", { days, hours });
  if (hours) {
    return t("monitoring.duration.hoursMinutes", {
      hours,
      minutes: minutes % 60,
    });
  }
  return t("monitoring.duration.minutes", { minutes });
}

// ============================================================================
// WebSocket Methods
// ============================================================================

function connectWebSocket() {
  // 這條輪詢打的是 /alerts/recent，同樣已收成 role 0 專用。店主連上去只會每 30
  // 秒吃一次 403，所以直接不啟動。
  if (!canManageAlerts.value) return;
  try {
    // Polling service handles auth via api service — no token needed
    monitoringWebSocket.connect();
    wsConnected.value = true;
    console.log("[MonitoringView] Alert polling initiated");
  } catch (error) {
    console.error("[MonitoringView] Failed to start alert polling:", error);
    toast.error(t("monitoring.notifications.connectionFailed"));
  }
}

function disconnectWebSocket() {
  monitoringWebSocket.disconnect();
  wsConnected.value = false;
}

function handleAcknowledgeAlert(alertId: string) {
  monitoringWebSocket.acknowledgeAlert(alertId);
  toast.success(t("monitoring.notifications.alertAcknowledged"));
}

function handleClearAllAlerts() {
  monitoringWebSocket.clearAllAlerts();
  toast.info(t("monitoring.notifications.alertsCleared"));
}

function handleReconnectWebSocket() {
  toast.info(t("monitoring.notifications.reconnecting"));
  connectWebSocket();
}

// ============================================================================
// Lifecycle
// ============================================================================

async function loadAll() {
  initialLoading.value = true;
  try {
    await Promise.all([
      loadOverviewWithMetrics(),
      ...(canManageAlerts.value ? [loadAlertRules()] : []),
      loadPerformanceReport(),
    ]);
  } catch (error) {
    console.error("Failed to initialize monitoring view:", error);
    toast.error(t("monitoring.notifications.loadingFailed"));
  } finally {
    initialLoading.value = false;
  }
}

onMounted(() => {
  if (autoRefresh.value) startAutoRefresh();
  connectWebSocket();
  void loadAll();
});

onUnmounted(() => {
  // Also detaches the visibilitychange listener the poller owns.
  stopAutoRefresh();
  disconnectWebSocket();
});
</script>
