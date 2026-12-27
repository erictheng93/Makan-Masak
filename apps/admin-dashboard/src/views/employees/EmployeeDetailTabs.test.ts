// @vitest-environment jsdom

import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import EmployeeLeaveTab from "./EmployeeLeaveTab.vue";
import EmployeeProfileTab from "./EmployeeProfileTab.vue";
import EmployeeScheduleTab from "./EmployeeScheduleTab.vue";

vi.mock("@/i18n", async () => {
  const { ref } = await import("vue");
  return {
    t: (key: string) => key,
    useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
  };
});

describe("One employee's pages when their data did not load", () => {
  it.each([
    [
      "shifts",
      EmployeeScheduleTab,
      { schedules: [] },
      "employees.schedule.noShifts",
    ],
    [
      "leave",
      EmployeeLeaveTab,
      { leaveBalances: [], leaveRequests: [] },
      "employees.leave.noBalances",
    ],
    [
      "activity",
      EmployeeProfileTab,
      { schedules: [], leaveRequests: [] },
      "employees.profile.noActivity",
    ],
  ])("offers the %s again instead of saying there is none", async (...row) => {
    const [, tab, nothing, emptyText] = row;
    expect(mount(tab, { props: nothing as object }).text()).toContain(
      emptyText,
    );

    const failed = mount(tab);
    expect(failed.text()).not.toContain(emptyText);
    await failed.get('[data-testid="load-error-retry"]').trigger("click");
    expect(failed.emitted("retry")).toHaveLength(1);
  });
});
