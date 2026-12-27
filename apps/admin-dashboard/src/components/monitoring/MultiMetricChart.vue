<template>
  <div class="relative h-full w-full">
    <Line :data="chartData" :options="chartOptions" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { Line } from "vue-chartjs";
import type { ChartData, ChartOptions } from "chart.js";
import "@/utils/chartRegistry";
import { withAlpha } from "@makanmasak/shared/utils/chart-palette";
import { useDateFormatter } from "@/composables/useDateFormatter";

interface MetricDataPoint {
  timestamp: number;
  value: number;
}

interface MetricSeries {
  label: string;
  data: MetricDataPoint[];
  color: string;
}

interface Props {
  series: MetricSeries[];
  unit?: string;
  yAxisLabel?: string;
}

const props = withDefaults(defineProps<Props>(), {
  unit: "",
  yAxisLabel: "",
});

const { formatTime } = useDateFormatter();

const chartData = computed((): ChartData<"line"> => {
  // Use timestamps from the first series as labels
  const labels =
    props.series[0]?.data.map((point) =>
      formatTime(new Date(point.timestamp)),
    ) || [];

  const datasets = props.series.map((metric) => ({
    label: metric.label,
    data: metric.data.map((point) => point.value),
    borderColor: metric.color,
    backgroundColor: withAlpha(metric.color, 0.12),
    borderWidth: 2,
    fill: false,
    tension: 0.4,
    pointRadius: 3,
    pointHoverRadius: 5,
    pointBackgroundColor: metric.color,
    pointBorderWidth: 0,
  }));

  return {
    labels,
    datasets,
  };
});

const chartOptions = computed(
  (): ChartOptions<"line"> => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: true,
        position: "top",
        labels: {
          padding: 15,
          usePointStyle: true,
          pointStyle: "circle",
        },
      },
      tooltip: {
        mode: "index",
        intersect: false,
        displayColors: true,
        callbacks: {
          label: (context) => {
            const value = context.parsed.y ?? 0;
            return `${context.dataset.label}: ${value.toFixed(2)}${props.unit}`;
          },
        },
      },
    },
    scales: {
      x: {
        display: true,
      },
      y: {
        display: true,
        beginAtZero: true,
        ticks: {
          callback: (value) => {
            return `${value}${props.unit}`;
          },
        },
        title: {
          display: !!props.yAxisLabel,
          text: props.yAxisLabel,
        },
      },
    },
    interaction: {
      mode: "nearest",
      axis: "x",
      intersect: false,
    },
  }),
);
</script>
