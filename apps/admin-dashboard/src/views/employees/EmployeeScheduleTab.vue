<template>
  <div class="space-y-6">
    <dl class="ui-stat-strip grid-cols-2 sm:grid-cols-4">
      <div class="ui-stat">
        <dt>{{ t("employees.schedule.totalHours") }}</dt>
        <dd class="ui-stat-value">{{ totalHours.toFixed(1) }}h</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("employees.schedule.overtime") }}</dt>
        <dd
          class="ui-stat-value"
          :class="overtimeHours > 0 && 'text-ios-orange'"
        >
          {{ overtimeHours.toFixed(1) }}h
        </dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("employees.schedule.completed") }}</dt>
        <dd class="ui-stat-value">{{ completedCount }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("employees.schedule.upcoming") }}</dt>
        <dd class="ui-stat-value">{{ upcomingCount }}</dd>
      </div>
    </dl>

    <section class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("employees.schedule.shifts") }}
      </h2>

      <div
        v-if="schedulesLoading"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="!schedules"
        :title="t('common.loadFailed')"
        @retry="$emit('retry')"
      />

      <div v-else-if="!sortedSchedules.length" class="ui-empty-state">
        <Calendar aria-hidden="true" />
        <p>{{ t("employees.schedule.noShifts") }}</p>
      </div>

      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="schedule in sortedSchedules"
          :key="schedule.id"
          class="flex items-center justify-between gap-3 px-4 py-3"
        >
          <div class="min-w-0 tabular-nums">
            <p class="text-sm font-semibold">
              {{ formatDate(schedule.workDate) }}
              ({{ getWeekday(schedule.workDate) }})
            </p>
            <p class="text-sm text-ios-secondary">
              {{ schedule.startTime || "?" }} - {{ schedule.endTime || "?" }}
            </p>
            <p v-if="schedule.actualHours" class="text-xs text-ios-secondary">
              {{ t("employees.schedule.worked") }}
              {{ schedule.actualHours.toFixed(1) }}h
              <span v-if="schedule.overtimeHours" class="text-ios-orange">
                · {{ t("employees.schedule.overtime") }}
                {{ schedule.overtimeHours.toFixed(1) }}h
              </span>
            </p>
          </div>
          <span
            :class="scheduleStatusBadge(schedule.status)"
            :data-status="schedule.status"
          >
            {{ scheduleStatusText(schedule.status, t) }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import type { Employee } from "@/types/employee";
import type { EmployeeSchedule } from "@/types/scheduling";
import { Calendar } from "@lucide/vue";
import {
  scheduleStatusBadge,
  scheduleStatusText,
} from "@/components/employees/scheduleStatus";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

const props = defineProps<{
  employee?: Employee | null;
  schedules?: EmployeeSchedule[];
  schedulesLoading?: boolean;
}>();
defineEmits<{ retry: [] }>();

const { t } = useI18n();
const { formatDate, getWeekdayName } = useDateFormatter();

const sortedSchedules = computed(() => {
  if (!props.schedules) return [];
  return [...props.schedules].sort(
    (a, b) => new Date(b.workDate).getTime() - new Date(a.workDate).getTime(),
  );
});

const totalHours = computed(() =>
  (props.schedules || [])
    .filter((s) => s.status !== "cancelled")
    .reduce((sum, s) => sum + (s.actualHours || s.scheduledHours || 0), 0),
);

const overtimeHours = computed(() =>
  (props.schedules || []).reduce((sum, s) => sum + (s.overtimeHours || 0), 0),
);

const completedCount = computed(
  () => (props.schedules || []).filter((s) => s.status === "completed").length,
);

const upcomingCount = computed(() => {
  const now = new Date();
  return (props.schedules || []).filter(
    (s) => new Date(s.workDate) >= now && s.status !== "cancelled",
  ).length;
});

const getWeekday = (date: string) => getWeekdayName(new Date(date), "short");
</script>
