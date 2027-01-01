// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import WorkHoursChart from "./WorkHoursChart.vue";
import { schedulingService } from "@/services/schedulingService";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "rest-1" }),
}));
vi.mock("@/services/schedulingService", () => ({
  schedulingService: { getAttendanceReport: vi.fn() },
}));

it("shows dashes, not zero hours, when the report did not load", async () => {
  vi.spyOn(console, "error").mockImplementationOnce(() => {});
  vi.mocked(schedulingService.getAttendanceReport).mockRejectedValueOnce(
    new Error("offline"),
  );
  const wrapper = mount(WorkHoursChart, { props: { autoFetch: true } });
  await flushPromises();

  expect(wrapper.get('[role="alert"]').text()).toBe(
    "charts.workHours.loadFailed",
  );
  expect(wrapper.findAll("dd").map((dd) => dd.text())).toEqual(["—", "—", "—"]);
});

it("shows a real zero when nobody worked", async () => {
  vi.mocked(schedulingService.getAttendanceReport).mockResolvedValueOnce({
    data: [],
  } as never);
  const wrapper = mount(WorkHoursChart, { props: { autoFetch: true } });
  await flushPromises();
  expect(wrapper.findAll("dd")[2].text()).toBe("0");
});

it("adds up the report records per employee, cancelled ones left out", async () => {
  vi.mocked(schedulingService.getAttendanceReport).mockResolvedValueOnce({
    data: {
      records: [
        { employeeId: "a", employeeName: "Amy", scheduledHours: 8 },
        { employeeId: "a", employeeName: "Amy", scheduledHours: 4 },
        { employeeId: "b", scheduledHours: 8, status: "cancelled" },
      ],
    },
  } as never);
  const wrapper = mount(WorkHoursChart, { props: { autoFetch: true } });
  await flushPromises();

  const figures = wrapper.findAll("dd").map((dd) => dd.text());
  expect(figures[0]).toContain("12");
  expect(figures[2]).toBe("1");
});
