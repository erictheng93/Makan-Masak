// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import ServiceBookingsView from "./ServiceBookingsView.vue";
import { serviceBookingsService } from "@/services/serviceBookingsService";
import {
  clearRestaurantCurrency,
  setRestaurantCurrency,
} from "@/composables/useCurrency";

const i18nMock = vi.hoisted(() => {
  const locale = { value: "zh-TW" };
  const messages: Record<string, Record<string, string>> = {
    "zh-TW": {
      "serviceBookings.title": "服務預約管理",
      "serviceBookings.status.pending": "待處理",
    },
    "en-US": {
      "serviceBookings.title": "Service Bookings",
      "serviceBookings.status.pending": "Pending",
    },
  };

  return {
    locale,
    t: vi.fn((key: string) => messages[locale.value]?.[key] ?? key),
  };
});

const confirmModal = vi.hoisted(() => vi.fn());
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: confirmModal }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    restaurantId: "restaurant-1",
  }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    locale: i18nMock.locale,
    t: i18nMock.t,
  }),
}));

vi.mock("@/services/serviceBookingsService", () => ({
  serviceBookingsService: {
    listBookings: vi.fn(),
    confirmCash: vi.fn(),
    complete: vi.fn(),
    markNoShow: vi.fn(),
    cancel: vi.fn(),
  },
}));

const pendingBooking = {
  id: "booking-1",
  restaurantId: "restaurant-1",
  serviceItemId: 10,
  serviceNameSnapshot: "彩繪體驗",
  customerName: "王小明",
  customerPhone: "0911222333",
  customerEmail: "guest@example.test",
  bookingDate: "2026-06-10",
  bookingTime: "10:00",
  partySize: 2,
  status: "pending" as const,
  confirmationCode: "ABC123",
  paymentRequirement: "none" as const,
  depositRequiredCents: 0,
  balanceDueCents: 12000,
  amountDueCents: 12000,
  amountPaidCents: 0,
  paymentStatus: "unpaid" as const,
  paymentMethod: "none" as const,
  reminderOptIn: 0,
  calendarUid: "booking-1@makanmasak.com",
  specialRequests: "靠窗",
};

const confirmedBooking = {
  ...pendingBooking,
  id: "booking-2",
  status: "confirmed" as const,
  confirmationCode: "DEF456",
  balanceDueCents: 0,
  amountPaidCents: 12000,
  paymentStatus: "paid" as const,
  paymentMethod: "credits" as const,
  calendarUid: "booking-2@makanmasak.com",
};

describe("ServiceBookingsView", () => {
  function configureServiceMocks() {
    vi.clearAllMocks();
    i18nMock.locale.value = "zh-TW";
    // Fresh rows each time, as from the server: the view patches them.
    vi.mocked(serviceBookingsService.listBookings).mockImplementation(
      async () => [{ ...pendingBooking }, { ...confirmedBooking }],
    );
    vi.mocked(serviceBookingsService.confirmCash).mockResolvedValue({
      ...pendingBooking,
      status: "confirmed",
    });
    vi.mocked(serviceBookingsService.complete).mockResolvedValue({
      ...confirmedBooking,
      status: "completed",
    });
    vi.mocked(serviceBookingsService.markNoShow).mockResolvedValue({
      ...confirmedBooking,
      status: "no_show",
    });
    vi.mocked(serviceBookingsService.cancel).mockResolvedValue({
      ...pendingBooking,
      status: "cancelled",
    });
  }

  beforeEach(configureServiceMocks);

  // The first mount of this view in a worker is a one-off that used to land in
  // whichever timed body reached it first -- here the very first `it`, which is
  // why that one body was the file's slowest under `turbo run test` (#360,
  // continuing #351). Instrumented alone on a loaded 4-core box, "lists
  // bookings scoped to the current restaurant" spent mount 99ms, flush 131ms,
  // assertions 55ms of its 294ms, against a later body that mounts and flushes
  // the same way for 150ms.
  //
  // Vue render warm-up plus jsdom's first DOM build for this tree is re-usable
  // state, not per-test work, so pay it once here under the hook's own budget.
  // The mock setup is factored out of `beforeEach` so the warm-up can reuse it
  // rather than re-deriving the resolved values.
  beforeAll(async () => {
    configureServiceMocks();
    const warmup = mount(ServiceBookingsView);
    await flushPromises();
    warmup.unmount();
  }, 30_000);

  it("refreshes bookings in the background without clearing a notice", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = mount(ServiceBookingsView);
      await flushPromises();
      expect(serviceBookingsService.listBookings).toHaveBeenCalledOnce();

      vi.mocked(serviceBookingsService.listBookings).mockRejectedValueOnce(
        new Error("network"),
      );
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      await vi.advanceTimersByTimeAsync(30_000);
      consoleError.mockRestore();
      expect(serviceBookingsService.listBookings).toHaveBeenCalledTimes(2);
      expect(wrapper.text()).toContain("王小明");
      expect(wrapper.text()).not.toContain(
        "serviceBookings.messages.loadFailed",
      );

      wrapper.unmount();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(serviceBookingsService.listBookings).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists bookings scoped to the current restaurant", async () => {
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();

    expect(serviceBookingsService.listBookings).toHaveBeenCalledWith({
      restaurantId: "restaurant-1",
      date: expect.any(String),
      status: undefined,
    });
    expect(wrapper.text()).toContain("彩繪體驗");
    expect(wrapper.text()).toContain("王小明");
    expect(wrapper.text()).toContain("ABC123");
    expect(wrapper.findAll('[data-testid="service-booking-row"]')).toHaveLength(
      2,
    );
  });

  it("shows the amount due in the restaurant's currency", async () => {
    clearRestaurantCurrency();
    const twd = mount(ServiceBookingsView);
    await flushPromises();
    expect(twd.text()).toContain("NT$120");
    twd.unmount();

    setRestaurantCurrency("MYR");
    const myr = mount(ServiceBookingsView);
    await flushPromises();
    expect(myr.text()).toContain("RM 120.00");
    expect(myr.text()).not.toContain("NT$");
    myr.unmount();
    clearRestaurantCurrency();
  });

  it("renders labels through i18n when locale changes", async () => {
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();

    expect(wrapper.text()).toContain("服務預約管理");
    expect(wrapper.text()).toContain("待處理");

    i18nMock.locale.value = "en-US";
    await wrapper.vm.$forceUpdate();

    expect(wrapper.text()).toContain("Service Bookings");
    expect(wrapper.text()).toContain("Pending");
  });

  it("filters bookings by status and date", async () => {
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();

    await wrapper
      .get('[data-testid="service-bookings-date"]')
      .setValue("2026-06-10");
    await wrapper
      .get('[data-testid="service-bookings-status"]')
      .setValue("confirmed");
    await flushPromises();

    expect(serviceBookingsService.listBookings).toHaveBeenLastCalledWith({
      restaurantId: "restaurant-1",
      date: "2026-06-10",
      status: "confirmed",
    });
  });

  it("offers every date and status when the filters leave nothing", async () => {
    vi.mocked(serviceBookingsService.listBookings).mockResolvedValue([]);
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();

    await wrapper
      .get('[data-testid="service-bookings-show-all"]')
      .trigger("click");
    await flushPromises();

    expect(serviceBookingsService.listBookings).toHaveBeenLastCalledWith({
      restaurantId: "restaurant-1",
      date: undefined,
      status: undefined,
    });
  });

  it("runs booking lifecycle actions", async () => {
    // Each booking leaves "confirmed" once acted on, so no-show needs its own.
    vi.mocked(serviceBookingsService.listBookings).mockResolvedValue([
      { ...pendingBooking },
      { ...confirmedBooking },
      { ...confirmedBooking, id: "booking-3" },
    ]);
    confirmModal.mockResolvedValue(true);
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();

    await wrapper
      .get('[data-testid="booking-confirm-cash-booking-1"]')
      .trigger("click");
    await flushPromises();
    expect(serviceBookingsService.confirmCash).toHaveBeenCalledWith(
      "booking-1",
    );

    await wrapper
      .get('[data-testid="booking-complete-booking-2"]')
      .trigger("click");
    await flushPromises();
    expect(serviceBookingsService.complete).toHaveBeenCalledWith("booking-2");

    await wrapper
      .get('[data-testid="booking-no-show-booking-3"]')
      .trigger("click");
    await flushPromises();
    expect(serviceBookingsService.markNoShow).toHaveBeenCalledWith("booking-3");

    await wrapper
      .get('[data-testid="booking-cancel-booking-1"]')
      .trigger("click");
    await flushPromises();
    expect(serviceBookingsService.cancel).toHaveBeenCalledWith("booking-1");
  });

  const paidBooking = {
    ...pendingBooking,
    id: "booking-paid",
    status: "confirmed" as const,
    paymentStatus: "paid" as const,
    paymentMethod: "credits" as const,
    amountPaidCents: 12000,
  };
  const cancelButton = '[data-testid="booking-cancel-booking-paid"]';

  it("asks before cancelling a paid booking, and keeps it when declined", async () => {
    vi.mocked(serviceBookingsService.listBookings).mockResolvedValue([
      paidBooking,
    ] as never);
    confirmModal.mockResolvedValueOnce(false);
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();

    await wrapper.get(cancelButton).trigger("click");
    await flushPromises();

    expect(confirmModal).toHaveBeenCalledOnce();
    expect(i18nMock.t).toHaveBeenCalledWith(
      "serviceBookings.messages.cancelRefundConfirm",
      { amount: expect.stringContaining("120") },
    );
    expect(serviceBookingsService.cancel).not.toHaveBeenCalled();
  });

  it("offers to retry a refund that failed after the cancellation", async () => {
    vi.mocked(serviceBookingsService.listBookings)
      .mockResolvedValueOnce([paidBooking] as never)
      .mockResolvedValue([{ ...paidBooking, status: "cancelled" }] as never);
    confirmModal.mockResolvedValue(true);
    vi.mocked(serviceBookingsService.cancel).mockRejectedValueOnce({
      response: {
        status: 502,
        data: { error: { code: "BOOKING_REFUND_FAILED" } },
      },
    });
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();

    await wrapper.get(cancelButton).trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain(
      "serviceBookings.messages.cancelRefundFailed",
    );
    expect(wrapper.get(cancelButton).text()).toBe(
      "serviceBookings.actions.retryRefund",
    );

    await wrapper.get(cancelButton).trigger("click");
    await flushPromises();
    expect(serviceBookingsService.cancel).toHaveBeenCalledTimes(2);
    expect(confirmModal).toHaveBeenCalledOnce();
  });

  it.each(["cancel", "no-show"])(
    "asks before %s on an unpaid booking, and keeps it when declined",
    async (action) => {
      vi.mocked(serviceBookingsService.listBookings).mockResolvedValue([
        { ...confirmedBooking, paymentStatus: "unpaid", amountPaidCents: 0 },
      ]);
      confirmModal.mockResolvedValueOnce(false);
      const wrapper = mount(ServiceBookingsView);
      await flushPromises();

      await wrapper
        .get(`[data-testid="booking-${action}-booking-2"]`)
        .trigger("click");
      await flushPromises();

      expect(confirmModal).toHaveBeenCalledOnce();
      expect(serviceBookingsService.cancel).not.toHaveBeenCalled();
      expect(serviceBookingsService.markNoShow).not.toHaveBeenCalled();
    },
  );

  it("drops the old rows when another date fails to load", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();
    vi.mocked(serviceBookingsService.listBookings).mockRejectedValueOnce(
      new Error("boom"),
    );

    await wrapper
      .get('[data-testid="service-bookings-date"]')
      .setValue("2027-01-05");
    await flushPromises();

    expect(wrapper.findAll('[data-testid="service-booking-row"]')).toHaveLength(
      0,
    );
    expect(wrapper.text()).toContain("serviceBookings.messages.loadFailed");
    consoleError.mockRestore();
  });

  it("completes at once, and puts the booking back when the server refuses", async () => {
    let reject!: (error: Error) => void;
    vi.mocked(serviceBookingsService.complete).mockReturnValue(
      new Promise((_resolve, fail) => (reject = fail)),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const wrapper = mount(ServiceBookingsView);
    await flushPromises();
    const complete = '[data-testid="booking-complete-booking-2"]';

    await wrapper.get(complete).trigger("click");
    expect(wrapper.find(complete).exists()).toBe(false);

    reject(new Error("refused"));
    await flushPromises();
    expect(wrapper.find(complete).exists()).toBe(true);
    expect(wrapper.text()).toContain("serviceBookings.messages.updateFailed");
    consoleError.mockRestore();
  });
});
