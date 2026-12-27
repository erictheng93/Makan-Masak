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

interface DataPoint {
  timestamp: number;
  value: number;
  label?: string;
}

interface Props {
  data: DataPoint[];
  label: string;
  color: string;
  unit?: string;
}

const props = withDefaults(defineProps<Props>(), {
  unit: "",
});

const { formatTime } = useDateFormatter();

const chartData = computed((): ChartData<"line"> => {
  const labels = props.data.map((point) =>
    formatTime(new Date(point.timestamp)),
  );

  const values = props.data.map((point) => point.value);

  return {
    labels,
    datasets: [
      {
        label: props.label,
        data: values,
        borderColor: props.color,
        backgroundColor: withAlpha(props.color, 0.12),
        borderWidth: 2,
        fill: true,
        tension: 0.4,
        pointRadius: 3,
        pointHoverRadius: 5,
        pointBackgroundColor: props.color,
        pointBorderWidth: 0,
      },
    ],
  };
});

const chartOptions = computed(
  (): ChartOptions<"line"> => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        mode: "index",
        intersect: false,
        displayColors: false,
        callbacks: {
          label: (context) => {
            const value = context.parsed.y ?? 0;
            return `${props.label}: ${value.toFixed(2)}${props.unit}`;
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
