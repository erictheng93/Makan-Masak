// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import ScheduleFormModal from "./ScheduleFormModal.vue";
import type { EmployeeSchedule } from "@/types/scheduling";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    restaurantId: "rest-1",
    user: { restaurantId: null },
  }),
}));

// Someone already on a shift that day is not "available" for another one.
const getAvailableEmployees = vi.fn().mockResolvedValue([]);
vi.mock("@/services/schedulingService", () => ({
  schedulingService: {
    getAvailableEmployees: (...args: unknown[]) =>
      getAvailableEmployees(...args),
  },
}));

const schedule = {
  id: 1,
  employeeId: "user-1",
  employeeName: "Lin",
  workDate: "2026-09-02",
  shiftTemplateId: null,
  startTime: "09:00",
  endTime: "17:00",
  breakDurationMinutes: 0,
  scheduledHours: 8,
} as unknown as EmployeeSchedule;

describe("ScheduleFormModal editing", () => {
  it("keeps the scheduled employee and can be saved", async () => {
    const wrapper = mount(ScheduleFormModal, {
      props: { schedule, shiftTemplates: [] },
      global: { stubs: { teleport: true } },
    });
    await flushPromises();

    expect(getAvailableEmployees).toHaveBeenCalledOnce();
    expect(getAvailableEmployees).toHaveBeenCalledWith(
      "rest-1",
      "2026-09-02",
      undefined,
    );
    expect(wrapper.text()).toContain("Lin");

    await wrapper.get("form").trigger("submit");

    expect(wrapper.emitted("save")?.[0]?.[0]).toEqual(
      expect.objectContaining({ employeeId: "user-1" }),
    );
  });
});
