import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { useLeaveConflict } from "./useLeaveConflict";
import type { LeaveRequest } from "@/services/leavesService";

// The defect only shows east of UTC, where local midnight is the day before.
process.env.TZ = "Asia/Taipei";

const understaffed = (counts: Record<string, number>) =>
  useLeaveConflict(
    ref({
      id: 1,
      startDate: "2026-10-01",
      endDate: "2026-10-01",
    } as LeaveRequest),
    ref([]),
    ref(counts),
    ref(3),
  ).hasUnderstaffedDay.value;

describe("useLeaveConflict", () => {
  it("reads the roster of the leave day itself, not the day before", () => {
    expect(understaffed({ "2026-10-01": 1 })).toBe(true);
    expect(understaffed({ "2026-09-30": 1, "2026-10-01": 3 })).toBe(false);
  });

  it("does not call a day without a roster understaffed", () => {
    expect(understaffed({})).toBe(false);
  });
});
