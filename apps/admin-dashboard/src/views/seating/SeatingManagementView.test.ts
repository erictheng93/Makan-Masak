// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { nextTick, reactive, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SeatingManagementView from "./SeatingManagementView.vue";
import { notifySeatingChanged } from "./seatingEvents";
import { ReservationService } from "@/services/reservationService";
import { WaitingListService } from "@/services/waitingListService";

const routeState = reactive({ path: "/dashboard/seating" });

vi.mock("vue-router", () => ({ useRoute: () => routeState }));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    restaurantId: "restaurant-1",
    canAccessAdminFeatures: true,
  }),
}));

vi.mock("@/services/reservationService", () => ({
  ReservationService: { getStats: vi.fn() },
}));

vi.mock("@/services/waitingListService", () => ({
  WaitingListService: { getQueueStatus: vi.fn(), getStats: vi.fn() },
}));

function mountView() {
  return mount(SeatingManagementView, {
    global: { stubs: { RouterLink: true, RouterView: true } },
  });
}

describe("SeatingManagementView stat strip", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    routeState.path = "/dashboard/seating/waiting-list";
    vi.mocked(ReservationService.getStats).mockResolvedValue({
      totalReservations: 4,
      pendingCount: 0,
      confirmedCount: 2,
      completedCount: 0,
      noShowRate: 0,
    } as never);
    vi.mocked(WaitingListService.getQueueStatus).mockResolvedValue({
      totalWaiting: 3,
      averageWaitMinutes: 10,
      availableTables: 1,
    } as never);
    vi.mocked(WaitingListService.getStats).mockResolvedValue({
      seatedCount: 5,
    } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("loads once per entry, then recounts on a timer or a coalesced tab report, not on a tab switch", async () => {
    const wrapper = mountView();
    await flushPromises();
    const loads = () =>
      vi.mocked(ReservationService.getStats).mock.calls.length;
    expect(loads()).toBe(1);
    expect(WaitingListService.getQueueStatus).toHaveBeenCalledTimes(1);

    vi.mocked(WaitingListService.getQueueStatus).mockResolvedValue({
      totalWaiting: 7,
      averageWaitMinutes: 10,
      availableTables: 1,
    } as never);
    // A burst of reports from one reload recounts once.
    notifySeatingChanged();
    notifySeatingChanged();
    await vi.advanceTimersByTimeAsync(500);
    expect(loads()).toBe(2);
    expect(wrapper.text()).toContain("7");

    routeState.path = "/dashboard/seating";
    await nextTick();
    await flushPromises();
    expect(loads()).toBe(2);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(loads()).toBe(3);

    wrapper.unmount();
    notifySeatingChanged();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(loads()).toBe(3);
  });
});

describe("SeatingManagementView bookings badge", () => {
  it("counts pending bookings only, not seated or cancelled ones", async () => {
    routeState.path = "/dashboard/seating";
    vi.mocked(ReservationService.getStats).mockResolvedValue({
      totalReservations: 4,
      pendingCount: 0,
      confirmedCount: 2,
      noShowRate: 0,
    } as never);
    vi.mocked(WaitingListService.getQueueStatus).mockResolvedValue({
      totalWaiting: 0,
    } as never);
    vi.mocked(WaitingListService.getStats).mockResolvedValue({} as never);

    const wrapper = mount(SeatingManagementView, {
      global: {
        stubs: {
          RouterLink: { template: "<a><slot /></a>" },
          RouterView: true,
        },
      },
    });
    await flushPromises();

    expect(wrapper.find("nav .badge").exists()).toBe(false);
    wrapper.unmount();
  });
});

describe("SeatingManagementView on a single table", () => {
  it("leaves the page heading to the table's own page", () => {
    routeState.path = "/dashboard/seating/tables/11";

    const wrapper = mountView();

    expect(wrapper.find("h1").exists()).toBe(false);
    wrapper.unmount();
  });
});
