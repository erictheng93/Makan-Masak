// @vitest-environment jsdom

import { flushPromises, mount, shallowMount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import SchedulingTab from "./SchedulingTab.vue";

import { schedulingService } from "@/services/schedulingService";

vi.mock("@/i18n", () => ({
  t: (key: string) => key,
  useI18n: () => ({ t: (key: string) => key }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));

vi.mock("@/composables/useEmployeeList", () => ({
  useEmployeeList: () => ({ users: ref([]), fetchUsers: vi.fn() }),
}));

vi.mock("@/services/schedulingService", () => ({
  schedulingService: {
    getShiftTemplates: vi.fn().mockResolvedValue([]),
    getSchedules: vi.fn().mockResolvedValue({ data: [] }),
    deleteSchedule: vi.fn(),
  },
}));

vi.mock("@/services/leavesService", () => ({
  leavesService: { getRequests: vi.fn().mockResolvedValue([]) },
}));

vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: vi.fn().mockResolvedValue(true) }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

describe("SchedulingTab", () => {
  it("offers a visible keyboard-accessible link to advanced scheduling", async () => {
    // The week toolbar appears once there is a template to schedule against.
    vi.mocked(schedulingService.getShiftTemplates).mockResolvedValueOnce([
      { id: 1, name: "Morning", startTime: "09:00", endTime: "17:00" },
    ] as never);
    const wrapper = shallowMount(SchedulingTab, {
      global: {
        stubs: {
          RouterLink: {
            props: ["to"],
            template:
              '<a v-bind="$attrs" :data-route-name="to.name"><slot /></a>',
          },
        },
      },
    });
    await flushPromises();

    expect(
      wrapper.get('[data-testid="nav-prev"]').attributes("aria-label"),
    ).toBe("common.previousPage");
    expect(
      wrapper.get('[data-testid="nav-next"]').attributes("aria-label"),
    ).toBe("common.nextPage");
    const link = wrapper.get('[data-testid="advanced-scheduling-link"]');
    expect(link.text()).toBe("employees.scheduling.advancedScheduling");
    expect(link.attributes("data-route-name")).toBe("AdvancedScheduling");

    const analytics = wrapper.get('[data-testid="scheduling-analytics-link"]');
    expect(analytics.text()).toBe("pages.schedulingAnalytics");
    expect(analytics.attributes("data-route-name")).toBe("SchedulingAnalytics");
  });
});

describe("SchedulingTab roster paging", () => {
  it("follows every page of shifts", async () => {
    vi.mocked(schedulingService.getSchedules)
      .mockClear()
      .mockResolvedValueOnce({
        data: Array.from({ length: 100 }, (_, id) => ({
          id,
          employeeId: "user-a",
          workDate: "2026-01-01",
        })),
      } as never);
    shallowMount(SchedulingTab);
    await flushPromises();

    expect(schedulingService.getSchedules).toHaveBeenCalledTimes(2);
    expect(schedulingService.getSchedules).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, limit: 100 }),
    );
  });
});

describe("SchedulingTab without shift templates", () => {
  it("shows one empty state that leads to creating the first template", async () => {
    const wrapper = mount(SchedulingTab, {
      global: { stubs: { teleport: true, RouterLink: true } },
    });
    await flushPromises();

    expect(wrapper.find("table").exists()).toBe(false);
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);

    await wrapper.get('[data-testid="create-first-template"]').trigger("click");

    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
  });
});

describe("SchedulingTab remove shift", () => {
  it("drops the shift before the server answers, and restores it", async () => {
    vi.mocked(schedulingService.getShiftTemplates).mockResolvedValueOnce([
      { id: 1, name: "Morning", startTime: "09:00", endTime: "17:00" },
    ] as never);
    vi.mocked(schedulingService.getSchedules).mockResolvedValueOnce({
      data: [{ id: 5, employeeId: "u1", workDate: "2026-01-01" }],
    } as never);
    let fail!: (e: Error) => void;
    vi.mocked(schedulingService.deleteSchedule).mockReturnValue(
      new Promise((_, reject) => (fail = reject)),
    );
    const wrapper = shallowMount(SchedulingTab);
    await flushPromises();
    const grid = () =>
      wrapper.findComponent({ name: "SchedulingCalendarGrid" });

    grid().vm.$emit("remove", 5);
    await flushPromises();
    expect(grid().props("schedules")).toHaveLength(0);

    fail(new Error("offline"));
    await flushPromises();
    expect(grid().props("schedules")).toHaveLength(1);
  });
});

const morning = {
  id: 1,
  name: "Morning",
  startTime: "09:00",
  endTime: "17:00",
};
const gridOf = (wrapper: ReturnType<typeof shallowMount>) =>
  wrapper.findComponent({ name: "SchedulingCalendarGrid" });

describe("SchedulingTab calendar rows", () => {
  it("hides cancelled shifts and keeps a row for a deleted template", async () => {
    vi.mocked(schedulingService.getShiftTemplates).mockResolvedValueOnce([
      morning,
    ] as never);
    vi.mocked(schedulingService.getSchedules).mockResolvedValueOnce({
      data: [
        {
          id: 1,
          employeeId: "u1",
          workDate: "2026-01-01",
          status: "cancelled",
        },
        {
          id: 2,
          employeeId: "u1",
          workDate: "2026-01-01",
          shiftTemplateId: 9,
          shiftTemplate: { ...morning, id: 9, name: "Gone" },
        },
      ],
    } as never);
    const wrapper = shallowMount(SchedulingTab);
    await flushPromises();

    expect(gridOf(wrapper).props("schedules")).toEqual([
      expect.objectContaining({ id: 2 }),
    ]);
    expect(gridOf(wrapper).props("shiftTemplates")).toEqual([
      expect.objectContaining({ id: 1 }),
      expect.objectContaining({ id: 9, isActive: false }),
    ]);
  });

  it("ignores a slow answer for a week that is no longer shown", async () => {
    vi.mocked(schedulingService.getShiftTemplates).mockResolvedValue([
      morning,
    ] as never);
    const week = (id: number) => ({
      data: [{ id, employeeId: "u1", workDate: "2026-01-01" }],
    });
    let answer!: (value: never) => void;
    vi.mocked(schedulingService.getSchedules)
      .mockReset()
      .mockResolvedValueOnce(week(1) as never);
    const wrapper = shallowMount(SchedulingTab);
    await flushPromises();

    vi.mocked(schedulingService.getSchedules)
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValueOnce(week(3) as never);
    await wrapper.get('[data-testid="nav-next"]').trigger("click");
    await flushPromises();
    await wrapper.get('[data-testid="nav-prev"]').trigger("click");
    await flushPromises();
    answer(week(2) as never);
    await flushPromises();

    expect(gridOf(wrapper).props("schedules")).toEqual([
      expect.objectContaining({ id: 3 }),
    ]);
  });
});
