import { toLocalDateStr } from "@/utils/dateUtils";
import { computed, type Ref } from "vue";
import type { LeaveRequest } from "@/services/leavesService";

export function useLeaveConflict(
  request: Ref<LeaveRequest>,
  teamLeaves: Ref<LeaveRequest[]>,
  scheduleCount: Ref<Record<string, number> | undefined>,
  staffingThreshold: Ref<number | undefined>,
) {
  const hasUnderstaffedDay = computed(() => {
    if (!scheduleCount.value || !staffingThreshold.value) return false;
    const start = new Date(request.value.startDate + "T00:00:00");
    const end = new Date(request.value.endDate + "T00:00:00");
    const cur = new Date(start);
    while (cur <= end) {
      const dateStr = toLocalDateStr(cur);
      // No entry means no roster for that day yet, not a day with nobody.
      const count = scheduleCount.value[dateStr];
      if (count !== undefined && count < staffingThreshold.value) return true;
      cur.setDate(cur.getDate() + 1);
    }
    return false;
  });

  /** Some requested day has no roster yet, so staffing cannot be judged. */
  const hasUnrosteredDay = computed(() => {
    const counts = scheduleCount.value;
    if (!counts) return false;
    const end = new Date(request.value.endDate + "T00:00:00");
    const cur = new Date(request.value.startDate + "T00:00:00");
    for (; cur <= end; cur.setDate(cur.getDate() + 1)) {
      if (counts[toLocalDateStr(cur)] === undefined) return true;
    }
    return false;
  });

  const sameDayColleagues = computed(() => {
    const start = new Date(request.value.startDate + "T00:00:00");
    const end = new Date(request.value.endDate + "T00:00:00");
    return teamLeaves.value.filter((r) => {
      if (r.id === request.value.id) return false;
      if (r.status !== "approved") return false;
      const rStart = new Date(r.startDate + "T00:00:00");
      const rEnd = new Date(r.endDate + "T00:00:00");
      return rStart <= end && rEnd >= start;
    });
  });

  const urgencyLevel = computed<"understaffed" | "has_colleagues" | "clear">(
    () => {
      if (hasUnderstaffedDay.value) return "understaffed";
      if (sameDayColleagues.value.length > 0) return "has_colleagues";
      return "clear";
    },
  );

  const urgencyScore = computed(() => {
    if (hasUnderstaffedDay.value) return 0;
    if (sameDayColleagues.value.length > 0) return 1;
    return 2;
  });

  return {
    hasUnderstaffedDay,
    hasUnrosteredDay,
    sameDayColleagues,
    urgencyLevel,
    urgencyScore,
  };
}
