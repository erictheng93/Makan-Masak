// @vitest-environment jsdom

import { flushPromises, shallowMount } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import SchedulingTab from "./SchedulingTab.vue";

import { schedulingService } from "@/services/schedulingService";

vi.mock("@/i18n", () => ({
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
  },
}));

vi.mock("@/services/leavesService", () => ({
  leavesService: { getRequests: vi.fn().mockResolvedValue([]) },
}));

vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: vi.fn() }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

describe("SchedulingTab", () => {
  it("offers a visible keyboard-accessible link to advanced scheduling", async () => {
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
