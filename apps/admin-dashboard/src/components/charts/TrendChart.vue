<template>
  <section class="ui-panel">
    <div class="ui-toolbar justify-between p-4">
      <h2 class="text-base font-semibold">{{ t("charts.trend.title") }}</h2>
      <div class="ui-toolbar">
        <select
          v-model="selectedMetric"
          :aria-label="t('charts.trend.title')"
          @change="fetchData"
        >
          <option value="total">{{ t("charts.trend.totalHours") }}</option>
          <option value="average">{{ t("charts.trend.averageHours") }}</option>
          <option value="schedules">
            {{ t("charts.trend.scheduleCount") }}
          </option>
        </select>
        <select
          v-model="selectedPeriod"
          :aria-label="t('scheduling.filters.dateRange')"
          @change="fetchData"
        >
          <option value="7days">{{ t("charts.trend.last7Days") }}</option>
          <option value="30days">{{ t("charts.trend.last30Days") }}</option>
          <option value="90days">{{ t("charts.trend.last90Days") }}</option>
        </select>
      </div>
    </div>

    <dl class="flex flex-wrap gap-x-10 gap-y-3 px-4 pb-4">
      <div>
        <dt class="text-xs text-ios-secondary">
          {{ t("charts.trend.currentValue") }}
        </dt>
        <dd class="text-2xl font-semibold tabular-nums">{{ currentValue }}</dd>
      </div>
      <div>
        <dt class="text-xs text-ios-secondary">
          {{ t("charts.trend.trend") }}
        </dt>
        <dd class="text-2xl font-semibold">{{ trendText }}</dd>
      </div>
      <div>
        <dt class="text-xs text-ios-secondary">
          {{ t("charts.trend.changeRate") }}
        </dt>
        <dd class="text-2xl font-semibold tabular-nums">{{ changeRate }}</dd>
      </div>
    </dl>

    <div class="px-4 pb-4">
      <BaseChart
        type="line"
        :data="chartData"
        :height="300"
        :is-loading="isLoading"
        :error="error"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { ref, computed, onMounted } from "vue";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { schedulingService } from "@/services/schedulingService";
import { useDateFormatter } from "@/composables/useDateFormatter";
import BaseChart from "./BaseChart.vue";
import {
  chartSeriesColor,
  chartSeriesColorAlpha,
} from "@makanmasak/shared/utils/chart-palette";

interface TrendData {
  date: string;
  value: number;
}

interface Props {
  data?: TrendData[];
  autoFetch?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  data: () => [],
  autoFetch: false,
});

const { t } = useI18n();
const authStore = useAuthStore();
const { formatShortDate } = useDateFormatter();

const selectedMetric = ref("total");
const selectedPeriod = ref("7days");
const isLoading = ref(false);
const error = ref("");
const trendData = ref<TrendData[]>(props.data);

// 當前值
const currentValue = computed(() => {
  if (trendData.value.length === 0) return "—";
  const latest = trendData.value[trendData.value.length - 1];

  if (selectedMetric.value === "schedules") {
    return `${latest.value} ${t("charts.trend.items")}`;
  }
  return `${latest.value.toFixed(1)}${t("charts.workHours.hoursUnit")}`;
});

// 趨勢計算
const trendCalculation = computed(() => {
  if (trendData.value.length < 2) {
    return { trend: "stable", change: null };
  }

  const latest = trendData.value[trendData.value.length - 1].value;
  const previous = trendData.value[trendData.value.length - 2].value;

  // Nothing to compare with after a day at zero.
  const change = previous ? ((latest - previous) / previous) * 100 : null;
  if (change === null) return { trend: latest ? "up" : "stable", change };

  let trend = "stable";
  if (change > 5) trend = "up";
  else if (change < -5) trend = "down";

  return { trend, change };
});

const trendText = computed(() => {
  if (trendData.value.length < 2) return "—";
  const { trend } = trendCalculation.value;
  if (trend === "up") return t("charts.trend.upTrend");
  if (trend === "down") return t("charts.trend.downTrend");
  return t("charts.trend.stable");
});

const changeRate = computed(() => {
  const { change } = trendCalculation.value;
  if (change === null) return "—";
  return `${change >= 0 ? "+" : ""}${change.toFixed(1)}%`;
});

// 圖表數據
const chartData = computed(() => {
  return {
    labels: trendData.value.map((item) => {
      const date = new Date(item.date);
      return formatShortDate(date);
    }),
    datasets: [
      {
        label: getMetricLabel(),
        data: trendData.value.map((item) => item.value),
        backgroundColor: chartSeriesColorAlpha(0, 0.12),
        borderColor: chartSeriesColor(0),
        borderWidth: 2,
        fill: true,
        tension: 0.4,
      },
    ],
  };
});

const getMetricLabel = () => {
  switch (selectedMetric.value) {
    case "total":
      return t("charts.trend.totalHours");
    case "average":
      return t("charts.trend.averageHours");
    case "schedules":
      return t("charts.trend.scheduleCount");
    default:
      return t("charts.trend.currentValue");
  }
};

const fetchData = async () => {
  if (!props.autoFetch) return;

  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;

  isLoading.value = true;
  error.value = "";

  try {
    const days =
      selectedPeriod.value === "7days"
        ? 7
        : selectedPeriod.value === "30days"
          ? 30
          : 90;

    const today = new Date();

    // Fetch daily stats for each day in the period
    const fetchPromises = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(today);
      date.setDate(date.getDate() - i);
      const dateStr = toLocalDateStr(date);
      fetchPromises.push(
        schedulingService
          .getDailyStats(restaurantId, dateStr)
          .then((stats) => ({
            date: dateStr,
            // "average" = hours per employee that day (issue #209); the API
            // has no averageHours field, so it is derived client-side.
            value:
              selectedMetric.value === "schedules"
                ? (stats.totalSchedules ?? 0)
                : selectedMetric.value === "average"
                  ? stats.totalEmployees > 0
                    ? (stats.totalHours ?? 0) / stats.totalEmployees
                    : 0
                  : (stats.totalHours ?? 0),
          }))
          .catch(() => null),
      );
    }

    // A day that did not load is left out: zero hours would be a claim.
    const results = (await Promise.all(fetchPromises)).filter(
      (day) => day !== null,
    );
    if (!results.length) throw new Error("No day of the trend could be loaded");
    trendData.value = results.sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
  } catch (err) {
    trendData.value = [];
    error.value = t("charts.trend.loadFailed");
    console.error(err);
  } finally {
    isLoading.value = false;
  }
};

defineExpose({ refresh: fetchData });

onMounted(() => {
  if (props.autoFetch) {
    fetchData();
  } else if (props.data.length > 0) {
    trendData.value = props.data;
  }
});
</script>
