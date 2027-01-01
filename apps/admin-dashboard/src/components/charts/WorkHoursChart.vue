<template>
  <section class="ui-panel">
    <div class="ui-toolbar justify-between p-4">
      <h2 class="text-base font-semibold">
        {{ t("charts.workHours.title") }}
      </h2>
      <div class="ui-toolbar">
        <select
          v-model="selectedPeriod"
          :aria-label="t('scheduling.filters.dateRange')"
          @change="fetchData"
        >
          <option value="week">{{ t("scheduling.stats.thisWeek") }}</option>
          <option value="month">{{ t("scheduling.stats.thisMonth") }}</option>
        </select>
        <div class="ui-tabs">
          <button
            v-for="type in ['bar', 'line'] as const"
            :key="type"
            type="button"
            :aria-pressed="chartType === type"
            @click="chartType = type"
          >
            {{ t(`charts.workHours.${type}Chart`) }}
          </button>
        </div>
      </div>
    </div>

    <dl class="flex flex-wrap gap-x-10 gap-y-3 px-4 pb-4">
      <div>
        <dt class="text-xs text-ios-secondary">
          {{ t("charts.workHours.totalHours") }}
        </dt>
        <dd class="text-2xl font-semibold tabular-nums">
          {{ figure(totalHours.toFixed(1) + t("charts.workHours.hoursUnit")) }}
        </dd>
      </div>
      <div>
        <dt class="text-xs text-ios-secondary">
          {{ t("charts.workHours.averageHours") }}
        </dt>
        <dd class="text-2xl font-semibold tabular-nums">
          {{
            figure(averageHours.toFixed(1) + t("charts.workHours.hoursUnit"))
          }}
        </dd>
      </div>
      <div>
        <dt class="text-xs text-ios-secondary">
          {{ t("charts.workHours.employeeCount") }}
        </dt>
        <dd class="text-2xl font-semibold tabular-nums">
          {{ figure(String(employeeCount)) }}
        </dd>
      </div>
    </dl>

    <div class="px-4 pb-4">
      <BaseChart
        :type="chartType"
        :data="chartData"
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
import BaseChart from "./BaseChart.vue";
import { chartSeriesColor } from "@makanmasak/shared/utils/chart-palette";

interface EmployeeHours {
  employeeId: string;
  employeeName: string;
  hours: number;
}

interface AttendanceReportItem {
  employeeId?: string | number;
  employeeName?: string;
  scheduledHours?: number;
  status?: string;
}

interface Props {
  data?: EmployeeHours[];
  autoFetch?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  data: () => [],
  autoFetch: false,
});

const { t } = useI18n();
const authStore = useAuthStore();

const selectedPeriod = ref<"week" | "month">("week");
const chartType = ref<"bar" | "line">("bar");
const isLoading = ref(false);
const error = ref("");
const workHoursData = ref<EmployeeHours[]>(props.data);

/** A dash until the report has loaded: zero hours would be a claim. */
const figure = (value: string) =>
  error.value || (isLoading.value && !workHoursData.value.length) ? "—" : value;

// 統計數據
const totalHours = computed(() => {
  return workHoursData.value.reduce((sum, item) => sum + item.hours, 0);
});

const averageHours = computed(() => {
  if (workHoursData.value.length === 0) return 0;
  return totalHours.value / workHoursData.value.length;
});

const employeeCount = computed(() => {
  return workHoursData.value.length;
});

const isAttendanceReportItem = (
  value: unknown,
): value is AttendanceReportItem => typeof value === "object" && value !== null;

// 圖表數據
const chartData = computed(() => {
  // 按工時排序
  const sortedData = [...workHoursData.value].sort((a, b) => b.hours - a.hours);

  // 只顯示前 10 名
  const top10 = sortedData.slice(0, 10);

  return {
    labels: top10.map((item) => item.employeeName),
    datasets: [
      {
        label: t("scheduling.columns.hours"),
        data: top10.map((item) => item.hours),
        backgroundColor: chartSeriesColor(0),
        borderColor: chartSeriesColor(0),
      },
    ],
  };
});

// 獲取數據
const fetchData = async () => {
  if (!props.autoFetch) return;

  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;

  isLoading.value = true;
  error.value = "";

  try {
    const now = new Date();
    const endDate = toLocalDateStr(now);
    const startDate = toLocalDateStr(
      new Date(
        now.getTime() -
          (selectedPeriod.value === "month" ? 30 : 7) * 24 * 60 * 60 * 1000,
      ),
    );

    const report = await schedulingService.getAttendanceReport(
      restaurantId,
      startDate,
      endDate,
    );

    const records = (report.data as { records?: unknown } | undefined)?.records;
    const byEmployee = new Map<string, EmployeeHours>();
    for (const item of Array.isArray(records) ? records : []) {
      if (!isAttendanceReportItem(item) || item.status === "cancelled") {
        continue;
      }
      const employeeId = String(item.employeeId ?? "");
      const row = byEmployee.get(employeeId) ?? {
        employeeId,
        employeeName: item.employeeName || `#${employeeId}`,
        hours: 0,
      };
      row.hours += item.scheduledHours || 0;
      byEmployee.set(employeeId, row);
    }
    workHoursData.value = [...byEmployee.values()];
  } catch (err) {
    error.value = t("charts.workHours.loadFailed");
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
    workHoursData.value = props.data;
  }
});
</script>
