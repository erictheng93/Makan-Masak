// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { reactive, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EmployeeManagementView from "./EmployeeManagementView.vue";
import {
  leavesService,
  notifyLeaveRequestsChanged,
} from "@/services/leavesService";

const routeState = reactive({ path: "/dashboard/employees" });

vi.mock("vue-router", () => ({ useRoute: () => routeState }));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));

vi.mock("@/composables/useEmployeeList", () => ({
  useEmployeeList: () => ({
    fetchAll: vi.fn(),
    fetchArchivedUsers: vi.fn(),
    usersWithStatus: ref([]),
    archivedUsers: ref([]),
    isLoading: ref(false),
    archivedLoading: ref(false),
    error: ref(null),
    archivedError: ref(null),
    stats: ref({
      owner: 0,
      chef: 0,
      service: 0,
      cashier: 0,
      total: 0,
      currentlyWorking: 0,
      onLeaveToday: 0,
    }),
  }),
}));

vi.mock("@/services/leavesService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/leavesService")>();
  return { ...actual, leavesService: { getRequestCount: vi.fn() } };
});

describe("EmployeeManagementView pending-leave badge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("recounts after an approval and on its poll, until the page is left", async () => {
    vi.mocked(leavesService.getRequestCount).mockResolvedValue(42);
    const wrapper = mount(EmployeeManagementView, {
      global: {
        stubs: {
          RouterLink: { template: "<a><slot /></a>" },
          RouterView: true,
          EmployeeFormModal: true,
        },
      },
    });
    await flushPromises();
    const badge = () => wrapper.find('[data-testid="tab-badge-leaves"]');
    expect(badge().text()).toBe("42");

    vi.mocked(leavesService.getRequestCount).mockResolvedValue(1);
    notifyLeaveRequestsChanged();
    await flushPromises();
    expect(leavesService.getRequestCount).toHaveBeenCalledTimes(2);
    expect(leavesService.getRequestCount).toHaveBeenLastCalledWith(
      "restaurant-1",
      "pending",
    );
    expect(badge().text()).toBe("1");

    await vi.advanceTimersByTimeAsync(60_000);
    expect(leavesService.getRequestCount).toHaveBeenCalledTimes(3);

    wrapper.unmount();
    notifyLeaveRequestsChanged();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(leavesService.getRequestCount).toHaveBeenCalledTimes(3);
  });
});

describe("EmployeeManagementView on one person's pages", () => {
  it("leaves the heading and section tabs to the person's own page", async () => {
    vi.mocked(leavesService.getRequestCount).mockResolvedValue(0);
    Object.assign(routeState, {
      path: "/dashboard/employees/u1",
      params: { id: "u1" },
    });
    const wrapper = mount(EmployeeManagementView, {
      global: {
        stubs: {
          RouterLink: { template: "<a><slot /></a>" },
          RouterView: true,
          EmployeeFormModal: true,
        },
      },
    });
    await flushPromises();

    expect(wrapper.find("h1").exists()).toBe(false);
    expect(wrapper.find('[data-testid="employee-tabs"]').exists()).toBe(false);
    wrapper.unmount();
  });
});
