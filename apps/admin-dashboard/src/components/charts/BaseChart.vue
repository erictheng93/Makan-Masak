<template>
  <p v-if="error" role="alert" class="py-8 text-center text-sm text-ios-red">
    {{ error }}
  </p>
  <div
    v-else-if="isLoading && !hasData"
    class="ui-skeleton"
    role="status"
    :aria-label="t('common.loading')"
    :style="{ height: `${height}px` }"
  />
  <p v-else-if="!hasData" class="py-8 text-center text-sm text-ios-secondary">
    {{ t("common.noData") }}
  </p>
  <div v-else class="relative" :style="{ height: `${height}px` }">
    <canvas
      ref="canvas"
      role="img"
      :aria-label="data.datasets.map((set) => set.label).join(', ')"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { Chart, type ChartData, type ChartOptions } from "chart.js";
import "@/utils/chartRegistry";
import { useI18n } from "@/i18n";

const props = withDefaults(
  defineProps<{
    type: "bar" | "line" | "doughnut";
    data: ChartData;
    options?: ChartOptions;
    height?: number;
    isLoading?: boolean;
    error?: string;
  }>(),
  { options: undefined, height: 300, error: "" },
);

const { t } = useI18n();
const canvas = ref<HTMLCanvasElement>();
let chart: Chart | undefined;

const hasData = computed(() =>
  props.data.datasets.some((set) => set.data.some((value) => Number(value))),
);

function destroy() {
  chart?.destroy();
  chart = undefined;
}

watch(
  () => [canvas.value, props.type, props.data] as const,
  () => {
    destroy();
    if (!canvas.value) return;
    chart = new Chart(canvas.value, {
      type: props.type,
      // Chart.js writes into what it is given; hand it a copy.
      data: {
        labels: [...(props.data.labels ?? [])],
        datasets: props.data.datasets.map((set) => ({ ...set })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: props.data.datasets.length > 1 } },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true },
        },
        ...props.options,
      },
    });
  },
  { flush: "post", immediate: true },
);

onBeforeUnmount(destroy);
</script>
