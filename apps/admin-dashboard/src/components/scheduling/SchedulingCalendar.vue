<template>
  <section class="ui-panel">
    <div class="ui-toolbar p-4">
      <button
        type="button"
        :aria-label="t('a11y.previousMonth')"
        class="btn-ghost btn-icon"
        @click="move(-1)"
      >
        <ChevronLeftIcon class="h-5 w-5" aria-hidden="true" />
      </button>
      <h2
        class="min-w-28 text-center text-base font-semibold"
        aria-live="polite"
      >
        {{ currentMonthYear }}
      </h2>
      <button
        type="button"
        :aria-label="t('a11y.nextMonth')"
        class="btn-ghost btn-icon"
        @click="move(1)"
      >
        <ChevronRightIcon class="h-5 w-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="btn-secondary btn-sm"
        :disabled="isCurrentMonth"
        @click="goToToday"
      >
        {{ t("scheduling.calendarView.today") }}
      </button>
    </div>

    <div
      v-if="loading"
      class="ui-skeleton mx-4 mb-4 h-80"
      role="status"
      :aria-label="t('scheduling.calendarView.loading')"
    />
    <div v-else class="grid grid-cols-7 border-t border-ios-separator">
      <div
        v-for="day in weekdays"
        :key="day"
        class="py-2 text-center text-xs text-ios-secondary"
      >
        {{ day }}
      </div>
      <div
        v-for="day in calendarDays"
        :key="day.date"
        class="min-h-20 border-t border-ios-separator p-1 text-center sm:p-2"
        :aria-current="day.isToday ? 'date' : undefined"
      >
        <span
          class="mx-auto flex h-7 w-7 items-center justify-center rounded-full text-sm tabular-nums"
          :class="[
            day.isOtherMonth && 'text-ios-tertiary',
            day.isToday && 'bg-primary-700 font-semibold text-white',
          ]"
        >
          {{ day.dayNumber }}
        </span>
        <span v-if="day.scheduleCount > 0" class="badge mt-1">
          <span class="sm:hidden">{{ day.scheduleCount }}</span>
          <span class="max-sm:sr-only">
            {{
              t("scheduling.calendarView.scheduleCount", {
                count: day.scheduleCount,
              })
            }}
          </span>
        </span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useI18n } from "@/i18n";
import type { EmployeeSchedule } from "@/types/scheduling";

const { t } = useI18n();
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/vue/24/outline";

interface Props {
  schedules: EmployeeSchedule[];
  loading?: boolean;
}

interface CalendarDay {
  dayNumber: number;
  date: string;
  isOtherMonth: boolean;
  isToday: boolean;
  scheduleCount: number;
}

const props = withDefaults(defineProps<Props>(), {
  loading: false,
});

// State
const currentDate = ref(new Date());

// Computed
const currentMonthYear = computed(() => {
  const year = currentDate.value.getFullYear();
  const month = currentDate.value.getMonth() + 1;
  return t("employees.scheduling.monthLabel", { year, month });
});

const isCurrentMonth = computed(() => {
  const today = new Date();
  return (
    currentDate.value.getFullYear() === today.getFullYear() &&
    currentDate.value.getMonth() === today.getMonth()
  );
});

const weekdays = computed(() =>
  [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ].map((day) => t(`weekdays.mini.${day}`)),
);

const calendarDays = computed(() => {
  const year = currentDate.value.getFullYear();
  const month = currentDate.value.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const daysInMonth = lastDay.getDate();
  const startDayOfWeek = firstDay.getDay();

  const days: CalendarDay[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Previous month days
  const prevMonthLastDay = new Date(year, month, 0).getDate();
  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const dayNumber = prevMonthLastDay - i;
    const date = new Date(year, month - 1, dayNumber);
    const formattedDate = formatDate(date);
    days.push({
      dayNumber,
      date: formattedDate,
      isOtherMonth: true,
      isToday: false,
      scheduleCount: getScheduleCount(formattedDate),
    });
  }

  // Current month days
  for (let i = 1; i <= daysInMonth; i++) {
    const date = new Date(year, month, i);
    const formattedDate = formatDate(date);
    days.push({
      dayNumber: i,
      date: formattedDate,
      isOtherMonth: false,
      isToday: isSameDay(date, today),
      scheduleCount: getScheduleCount(formattedDate),
    });
  }

  // Next month days
  const remainingDays = 42 - days.length; // 6 weeks * 7 days
  for (let i = 1; i <= remainingDays; i++) {
    const date = new Date(year, month + 1, i);
    const formattedDate = formatDate(date);
    days.push({
      dayNumber: i,
      date: formattedDate,
      isOtherMonth: true,
      isToday: false,
      scheduleCount: getScheduleCount(formattedDate),
    });
  }

  return days;
});

// Methods
const formatDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const isSameDay = (date1: Date, date2: Date): boolean => {
  return (
    date1.getFullYear() === date2.getFullYear() &&
    date1.getMonth() === date2.getMonth() &&
    date1.getDate() === date2.getDate()
  );
};

const getScheduleCount = (date: string): number => {
  return props.schedules.filter((s) => s.workDate === date).length;
};

const move = (months: number) => {
  currentDate.value = new Date(
    currentDate.value.getFullYear(),
    currentDate.value.getMonth() + months,
    1,
  );
};

const goToToday = () => {
  currentDate.value = new Date();
};
</script>
