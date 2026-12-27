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
      <p>{{ t("charts.ordersChart.noData") }}</p>
    </div>
    <canvas v-else ref="chartCanvas" class="h-full w-full" />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from "vue";
import { Chart as ChartJS } from "chart.js";
import "@/utils/chartRegistry";
import { chartSeriesColor } from "@makanmasak/shared/utils/chart-palette";
import { BarChart3 } from "lucide-vue-next";
import { useI18n } from "@/i18n";

const { t } = useI18n();

interface OrderDataPoint {
  label: string;
  total: number;
  date: string;
}

interface OrdersChartProps {
  data: OrderDataPoint[];
  loading?: boolean;
  period: "daily" | "weekly" | "monthly";
}

const props = withDefaults(defineProps<OrdersChartProps>(), {
  loading: false,
});

const chartCanvas = ref<HTMLCanvasElement>();
let chartInstance: ChartJS | null = null;

const createChart = async () => {
  if (!chartCanvas.value || !props.data || props.data.length === 0) return;

  const ctx = chartCanvas.value.getContext("2d");
  if (!ctx) return;

  const labels = props.data.map((item) => item.label);
  const totalData = props.data.map((item) => item.total);

  const maxValue = Math.max(...props.data.map((item) => item.total));
  const suggestedMax = Math.ceil(maxValue * 1.1);

  if (chartInstance?.canvas === chartCanvas.value) {
    chartInstance.data.labels = labels;
    chartInstance.data.datasets[0].data = totalData;
    const y = chartInstance.options.scales?.y;
    if (y) y.suggestedMax = suggestedMax;
    chartInstance.update("none");
    return;
  }
  chartInstance?.destroy();
  chartInstance = new ChartJS(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: t("charts.ordersChart.orderCount"),
          data: totalData,
          backgroundColor: chartSeriesColor(0),
          borderRadius: 4,
          maxBarThickness: 40,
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
          ticks: { precision: 0, maxTicksLimit: 4 },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (context) =>
              `${context[0].label} - ${props.data[context[0].dataIndex].date}`,
            afterBody: (context) =>
              t("charts.ordersChart.totalOrders", {
                count: props.data[context[0].dataIndex].total,
              }),
          },
        },
      },
      animation: { duration: 300 },
    },
  });
};

watch(
  () => [props.loading, props.data, props.data?.length, props.period],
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
