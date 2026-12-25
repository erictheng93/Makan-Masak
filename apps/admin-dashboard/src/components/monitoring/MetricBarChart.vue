<template>
  <div class="relative h-full w-full">
    <Bar :data="chartData" :options="chartOptions" />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { Bar } from "vue-chartjs";
import type { ChartData, ChartOptions } from "chart.js";
import "@/utils/chartRegistry";
import { withAlpha } from "@makanmasak/shared/utils/chart-palette";

interface DataPoint {
  label: string;
  value: number;
  color: string;
}

interface Props {
  data: DataPoint[];
  title?: string;
  unit?: string;
  horizontal?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  title: "",
  unit: "",
  horizontal: false,
});

const chartData = computed((): ChartData<"bar"> => {
  const labels = props.data.map((point) => point.label);
  const values = props.data.map((point) => point.value);
  const colors = props.data.map((point) => point.color);

  return {
    labels,
    datasets: [
      {
        label: props.title,
        data: values,
        backgroundColor: colors.map((color) => withAlpha(color, 0.8)),
        borderColor: colors,
        borderWidth: 2,
        borderRadius: 6,
        borderSkipped: false,
      },
    ],
  };
});

const chartOptions = computed(
  (): ChartOptions<"bar"> => ({
    indexAxis: props.horizontal ? "y" : "x",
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
            const value = context.parsed[props.horizontal ? "x" : "y"] ?? 0;
            return `${context.label}: ${value.toFixed(0)}${props.unit}`;
          },
        },
      },
    },
    scales: {
      x: {
        display: true,
        grid: { display: !props.horizontal },
      },
      y: {
        display: true,
        beginAtZero: true,
        grid: { display: props.horizontal },
        ticks: {
          callback: (value) => {
            return props.horizontal ? value : `${value}${props.unit}`;
          },
        },
      },
    },
  }),
);
</script>
