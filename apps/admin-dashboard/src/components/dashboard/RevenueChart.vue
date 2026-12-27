<template>
  <div class="h-56">
    <div
      v-if="loading"
      class="ui-skeleton h-full"
      role="status"
      :aria-label="t('common.loading')"
    />
    <div
      v-else-if="!data || data.length === 0"
      class="ui-empty-state h-full justify-center"
    >
      <BarChart3 aria-hidden="true" />
      <p>{{ t("charts.revenueChart.noData") }}</p>
    </div>
    <canvas v-else ref="chartCanvas" class="h-full w-full" />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from "vue";
import { Chart as ChartJS } from "chart.js";
import "@/utils/chartRegistry";
import {
  chartSeriesColor,
  chartSeriesColorAlpha,
} from "@makanmasak/shared/utils/chart-palette";
import { BarChart3 } from "lucide-vue-next";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";

const { t } = useI18n();
const { formatPrice, currencyCode } = useCurrency();

interface RevenueDataPoint {
  label: string;
  value: number;
  date: string;
}

interface RevenueChartProps {
  data: RevenueDataPoint[];
  loading?: boolean;
  period: "daily" | "weekly" | "monthly";
}

const props = withDefaults(defineProps<RevenueChartProps>(), {
  loading: false,
});

const chartCanvas = ref<HTMLCanvasElement>();
let chartInstance: ChartJS | null = null;

const createChart = async () => {
  if (!chartCanvas.value || !props.data || props.data.length === 0) return;

  const ctx = chartCanvas.value.getContext("2d");
  if (!ctx) return;

  const labels = props.data.map((item) => item.label);
  const values = props.data.map((item) => item.value);

  const maxValue = Math.max(...values);
  const suggestedMax = maxValue * 1.1;

  if (chartInstance?.canvas === chartCanvas.value) {
    chartInstance.data.labels = labels;
    chartInstance.data.datasets[0].data = values;
    const y = chartInstance.options.scales?.y;
    if (y) y.suggestedMax = suggestedMax;
    chartInstance.update("none");
    return;
  }
  chartInstance?.destroy();
  chartInstance = new ChartJS(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: t("charts.revenueChart.revenue"),
          data: values,
          borderColor: chartSeriesColor(0),
          backgroundColor: chartSeriesColorAlpha(0, 0.1),
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointBackgroundColor: chartSeriesColor(0),
          // A single point has no line to show it.
          pointRadius: values.length > 1 ? 0 : 3,
          pointHoverRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: "index" },
      scales: {
        x: { grid: { display: false } },
        y: {
          beginAtZero: true,
          suggestedMax,
          border: { display: false },
          ticks: {
            maxTicksLimit: 4,
            callback: (value) => formatPrice(Number(value)),
          },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) => [
              t("charts.revenueChart.revenueValue", {
                value: formatPrice(context.parsed.y ?? 0),
              }),
              t("charts.revenueChart.dateLabel", {
                date: props.data[context.dataIndex].date,
              }),
            ],
          },
        },
      },
      animation: { duration: 300 },
    },
  });
};

watch(
  () => [
    props.loading,
    props.data,
    props.data?.length,
    props.period,
    currencyCode.value,
  ],
  () => {
    if (props.loading || !props.data?.length) {
      chartInstance?.destroy();
      chartInstance = null;
    } else createChart();
  },
  { flush: "post" },
);

onMounted(() => {
  if (!props.loading && props.data) {
    createChart();
  }
});

onUnmounted(() => {
  if (chartInstance) {
    chartInstance.destroy();
  }
});
</script>
