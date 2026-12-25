<template>
  <div class="space-y-2">
    <ul class="flex gap-1">
      <li
        v-for="day in days"
        :key="day.dateStr"
        class="flex flex-1 flex-col items-center gap-1 rounded-lg py-2 text-xs"
        :class="day.isInRange && 'bg-ios-orange-soft font-semibold'"
      >
        <span class="text-ios-secondary">{{ day.dayAbbr }}</span>
        <span class="tabular-nums">{{ day.dateNum }}</span>
        <span
          class="h-1.5 w-1.5 rounded-full"
          :class="day.hasColleagueLeave && 'bg-ios-red'"
          :title="day.hasColleagueLeave ? t('leaves.card.sameDay') : undefined"
        />
        <span
          v-if="scheduleCount && scheduleCount[day.dateStr] !== undefined"
          :class="
            staffingThreshold && scheduleCount[day.dateStr] < staffingThreshold
              ? 'text-ios-red'
              : 'text-ios-secondary'
          "
        >
          {{
            t("leaves.card.headcount", { count: scheduleCount[day.dateStr] })
          }}
        </span>
      </li>
    </ul>

    <p
      v-if="staffingWarning"
      class="flex items-start gap-1 text-xs text-ios-red"
    >
      <AlertTriangle class="h-4 w-4 shrink-0" aria-hidden="true" />
      {{ staffingWarning }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { computed } from "vue";
import { AlertTriangle } from "lucide-vue-next";
import { useI18n } from "@/i18n";
import type { LeaveRequest } from "@/services/leavesService";

const DAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

interface Props {
  centerDate: string; // YYYY-MM-DD
  leaveRequests: LeaveRequest[]; // team leaves (approved)
  currentRequestId: number;
  scheduleCount?: Record<string, number>;
  staffingThreshold?: number;
}

const props = defineProps<Props>();
const { t } = useI18n();

// Build the 7-day window centered on centerDate (3 before, today, 3 after)
const days = computed(() => {
  const center = new Date(props.centerDate + "T00:00:00");
  // Find the start date of current request to highlight the range
  const currentReq = props.leaveRequests.find(
    (r) => r.id === props.currentRequestId,
  );
  const rangeStart = currentReq
    ? new Date(currentReq.startDate + "T00:00:00")
    : null;
  const rangeEnd = currentReq
    ? new Date(currentReq.endDate + "T00:00:00")
    : null;

  // Approved colleague leaves (not the current request)
  const colleagueLeaves = props.leaveRequests.filter(
    (r) => r.id !== props.currentRequestId && r.status === "approved",
  );

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(center);
    d.setDate(center.getDate() - 3 + i);
    const dateStr = toLocalDateStr(d);

    const hasColleagueLeave = colleagueLeaves.some((r) => {
      const start = new Date(r.startDate + "T00:00:00");
      const end = new Date(r.endDate + "T00:00:00");
      return d >= start && d <= end;
    });

    const isInRange =
      rangeStart !== null &&
      rangeEnd !== null &&
      d >= rangeStart &&
      d <= rangeEnd;

    return {
      dateStr,
      dayAbbr: t(`weekdays.mini.${DAY_KEYS[d.getDay()]}`),
      dateNum: d.getDate(),
      hasColleagueLeave,
      isInRange,
    };
  });
});

const staffingWarning = computed(() => {
  if (!props.scheduleCount || !props.staffingThreshold) return null;
  const currentReq = props.leaveRequests.find(
    (r) => r.id === props.currentRequestId,
  );
  if (!currentReq) return null;

  const start = new Date(currentReq.startDate + "T00:00:00");
  const end = new Date(currentReq.endDate + "T00:00:00");

  for (const day of days.value) {
    const d = new Date(day.dateStr + "T00:00:00");
    if (d >= start && d <= end) {
      const count = props.scheduleCount[day.dateStr];
      if (count !== undefined && count < props.staffingThreshold) {
        return t("leaves.card.lowStaff", {
          date: day.dateStr.slice(5),
          count,
          threshold: props.staffingThreshold,
        });
      }
    }
  }
  return null;
});
</script>
