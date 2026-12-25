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
