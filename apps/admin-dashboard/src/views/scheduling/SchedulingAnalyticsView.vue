<template>
  <div class="ui-page">
    <div class="ui-toolbar justify-between">
      <div>
        <h2 class="text-base font-semibold">
          {{ t("schedulingAnalytics.title") }}
        </h2>
        <p class="text-sm text-ios-secondary">
          {{ t("schedulingAnalytics.subtitle") }}
        </p>
      </div>
      <div class="ui-toolbar">
        <button type="button" class="btn-secondary" @click="refreshAllData">
          <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("schedulingAnalytics.refreshData") }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          :disabled="!stats"
          @click="exportReport"
        >
          <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("schedulingAnalytics.exportReport") }}
        </button>
      </div>
    </div>

    <div v-if="loadError" role="alert" class="ui-panel ui-toolbar p-4">
      <p class="flex-1 text-sm text-ios-red">
        {{ t("schedulingAnalytics.loadFailed") }}
      </p>
      <button
        type="button"
        class="btn-secondary"
        data-testid="analytics-retry"
        @click="fetchAnalyticsData"
      >
        {{ t("employees.scheduling.retry") }}
      </button>
    </div>

    <dl class="ui-stat-strip">
      <div v-for="key in STATS" :key="key" class="ui-stat">
        <dt>{{ t(`schedulingAnalytics.${key}`) }}</dt>
        <dd class="ui-stat-value">{{ stats?.[key] ?? "—" }}</dd>
      </div>
    </dl>

    <WorkHoursChart ref="workHours" :auto-fetch="true" />
    <div class="grid items-start gap-6 xl:grid-cols-2">
      <ShiftDistributionChart ref="distribution" :auto-fetch="true" />
      <TrendChart ref="trend" :auto-fetch="true" />
    </div>

    <section v-if="stats" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("schedulingAnalytics.dataInsights") }}
      </h2>
      <ul class="divide-y divide-ios-separator border-t border-ios-separator">
        <li
          v-for="insight in insights"
          :key="insight.title"
          class="flex gap-3 p-4"
        >
          <component
            :is="insight.ok ? CheckCircleIcon : ExclamationTriangleIcon"
            class="h-5 w-5 shrink-0"
            :class="insight.ok ? 'text-ios-green' : 'text-ios-orange'"
            aria-hidden="true"
          />
          <div>
            <h3 class="text-sm font-semibold">{{ insight.title }}</h3>
            <p class="text-sm text-ios-secondary">{{ insight.description }}</p>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { ref, onMounted } from "vue";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { schedulingService } from "@/services/schedulingService";
import WorkHoursChart from "@/components/charts/WorkHoursChart.vue";
import ShiftDistributionChart from "@/components/charts/ShiftDistributionChart.vue";
import TrendChart from "@/components/charts/TrendChart.vue";

const { t } = useI18n();
const authStore = useAuthStore();

const STATS = [
  "activeEmployees",
  "totalScheduledHours",
  "weeklySchedules",
  "currentlyOnDuty",
] as const;

interface SchedulingInsight {
  title: string;
  description: string;
  ok?: boolean;
}

const stats = ref<Record<(typeof STATS)[number], string> | null>(null);
const insights = ref<SchedulingInsight[]>([]);
const loadError = ref(false);
const workHours = ref<InstanceType<typeof WorkHoursChart>>();
const distribution = ref<InstanceType<typeof ShiftDistributionChart>>();
const trend = ref<InstanceType<typeof TrendChart>>();

const fetchAnalyticsData = async () => {
  // Platform administrators can choose a restaurant without being assigned
  // to one themselves. Analytics must use that selected tenant, like the
  // charts below, rather than the logged-in account's nullable restaurant.
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;
  loadError.value = false;

  try {
    const now = new Date();
    const monday = new Date(now);
    monday.setDate(monday.getDate() - ((now.getDay() + 6) % 7));
    const [dailyStats, weeklyStats] = await Promise.all([
      schedulingService.getDailyStats(restaurantId, toLocalDateStr(now)),
      schedulingService.getWeeklySummary(restaurantId, toLocalDateStr(monday)),
    ]);

    stats.value = {
      activeEmployees: String(dailyStats.totalEmployees || 0),
      totalScheduledHours: `${Math.round(dailyStats.totalHours || 0)}h`,
      weeklySchedules: String(weeklyStats.totalSchedules || 0),
      currentlyOnDuty: String(dailyStats.currentlyWorking || 0),
    };

    const found: SchedulingInsight[] = [];
    const add = (key: string, params: Record<string, number>) =>
      found.push({
        title: t(`schedulingAnalytics.insight${key}Title`),
        description: t(`schedulingAnalytics.insight${key}Desc`, params),
      });
    const noShow = dailyStats.statusBreakdown?.noShow || 0;
    if (noShow > 0) add("Absence", { count: noShow });
    const overtime = dailyStats.totalOvertimeHours || 0;
    if (overtime > 0) {
      add("Overtime", { hours: Math.round(overtime * 10) / 10 });
    }
    const cancelled = dailyStats.statusBreakdown?.cancelled || 0;
    if (cancelled > 0) add("Cancelled", { count: cancelled });
    if (!found.length) {
      found.push({
        title: t("schedulingAnalytics.insightAllGoodTitle"),
        description: t("schedulingAnalytics.insightAllGoodDesc"),
        ok: true,
      });
    }
    insights.value = found;
  } catch (error) {
    console.error("Failed to fetch analytics data:", error);
    loadError.value = true;
  }
};

const refreshAllData = () => {
  fetchAnalyticsData();
  for (const chart of [workHours, distribution, trend]) {
    chart.value?.refresh?.();
  }
};

const exportReport = () => {
  const reportData = {
    generated: new Date().toISOString(),
    stats: STATS.map((key) => ({
      label: t(`schedulingAnalytics.${key}`),
      value: stats.value?.[key],
    })),
    insights: insights.value.map(({ title, description }) => ({
      title,
      description,
    })),
  };

  const blob = new Blob([JSON.stringify(reportData, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `scheduling-analytics-${toLocalDateStr(new Date())}.json`;
  link.click();
  URL.revokeObjectURL(url);
};

onMounted(fetchAnalyticsData);
</script>
