<template>
  <section class="ui-panel">
    <h2 class="p-4 text-base font-semibold">
      {{ t("charts.shiftDistribution.title") }}
    </h2>

    <p v-if="error" role="alert" class="px-4 pb-4 text-sm text-ios-red">
      {{ error }}
    </p>
    <div
      v-else-if="isLoading && !shifts.length"
      class="ui-skeleton mx-4 mb-4 h-32"
      role="status"
      :aria-label="t('common.loading')"
    />
    <p
      v-else-if="!totalCount"
      class="px-4 pb-8 pt-4 text-center text-sm text-ios-secondary"
    >
      {{ t("common.noData") }}
    </p>
    <!-- Plain bars: they stay sharp, follow the theme and can be read aloud. -->
    <ul v-else class="space-y-4 px-4 pb-4">
      <li v-for="shift in sortedShifts" :key="shift.id" class="text-sm">
        <div class="flex justify-between gap-3">
          <span class="min-w-0 truncate">{{ shift.name }}</span>
          <span class="shrink-0 tabular-nums text-ios-secondary">
            {{ shift.count }} {{ t("charts.shiftDistribution.people") }} ({{
              getPercentage(shift.count)
            }}%)
          </span>
        </div>
        <div class="mt-1.5 h-2 rounded-full bg-ios-bg" aria-hidden="true">
          <div
            class="h-full rounded-full"
            :style="{
              width: `${getPercentage(shift.count)}%`,
              backgroundColor: barColor,
            }"
          />
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { schedulingService } from "@/services/schedulingService";
import { chartSeriesColor } from "@makanmasak/shared/utils/chart-palette";

interface ShiftData {
  id: string;
  name: string;
  count: number;
  color?: string;
}

interface Props {
  data?: ShiftData[];
  autoFetch?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  data: () => [],
  autoFetch: false,
});

const { t } = useI18n();
const authStore = useAuthStore();

const isLoading = ref(false);
const error = ref("");
const shifts = ref<ShiftData[]>(props.data);

const barColor = chartSeriesColor(0);
const sortedShifts = computed(() =>
  [...shifts.value].sort((a, b) => b.count - a.count),
);

const totalCount = computed(() => {
  return shifts.value.reduce((sum, shift) => sum + shift.count, 0);
});

const getPercentage = (count: number) => {
  if (totalCount.value === 0) return 0;
  return ((count / totalCount.value) * 100).toFixed(1);
};

const fetchData = async () => {
  if (!props.autoFetch) return;

  const restaurantId = authStore.restaurantId;
  if (!restaurantId) return;

  isLoading.value = true;
  error.value = "";

  try {
    const templates = await schedulingService.getShiftTemplates(restaurantId);

    if (Array.isArray(templates) && templates.length > 0) {
      shifts.value = templates.map((tpl) => ({
        id: String(tpl.id),
        name: tpl.name || `${tpl.startTime || ""}-${tpl.endTime || ""}`,
        count: tpl.assignedCount ?? 0,
      }));
    } else {
      shifts.value = [];
    }
  } catch (err) {
    error.value = t("charts.shiftDistribution.loadFailed");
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
    shifts.value = props.data;
  }
});
</script>
