import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReservationView from "@/views/ReservationView.vue";
import { menuApi } from "@/services/menuApi";
import { reservationsApi } from "@/services/reservationsApi";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";

// The failure paths below are driven on purpose and the code logs each one.
const silencedConsole: Array<{ mockRestore: () => void }> = [];
beforeEach(() => {
  for (const method of ["error"] as const) {
    silencedConsole.push(
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
  }
});
afterEach(() => {
  silencedConsole.splice(0).forEach((spy) => spy.mockRestore());
});

const routerPush = vi.hoisted(() => vi.fn());

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: routerPush }),
}));

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: Record<string, unknown>) =>
      `${key}:${params.count}`,
  }),
}));

vi.mock("@/services/menuApi", () => ({
  menuApi: { getRestaurant: vi.fn() },
}));

vi.mock("@/services/reservationsApi", () => ({
  reservationsApi: {
    getAvailability: vi.fn(),
    create: vi.fn(),
    verify: vi.fn(),
    cancel: vi.fn(),
  },
}));

const reservation = {
  id: "reservation-1",
  restaurantId: "restaurant-1",
  customerName: "Ada",
  customerPhone: "0912345678",
  partySize: 2,
  reservationDate: "2026-09-23",
  reservationTime: "18:00",
  durationMinutes: 90,
  status: "confirmed",
  confirmationCode: "CONFIRM-1",
  createdAt: 1,
  updatedAt: 1,
};

function mountView(attachTo?: HTMLElement) {
  return mount(ReservationView, {
    attachTo,
    props: { restaurantId: "restaurant-1" },
  });
}

/** Answers the question the page asked, as a tap in the dialog does. */
async function answer(yes: boolean) {
  expect(useConfirmModal().modalState.value).not.toBeNull();
  useConfirmModal().close(yes);
  await flushPromises();
}

describe("ReservationView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(menuApi.getRestaurant).mockResolvedValue({
      id: "restaurant-1",
      name: "Demo Noodles",
      status: 1,
      planType: 0,
      address: "1 Zhongshan Rd",
      timezone: "Asia/Taipei",
    } as never);
    vi.mocked(reservationsApi.getAvailability).mockResolvedValue({
      date: "2026-09-23",
      partySize: 2,
      slots: [
        {
          time: "18:00",
          available: true,
          remainingCapacity: 8,
          remainingTables: 2,
          occupancyRate: 0.2,
        },
        {
          time: "18:30",
          available: false,
          remainingCapacity: 0,
          remainingTables: 0,
          occupancyRate: 1,
        },
      ],
    });
    vi.mocked(reservationsApi.create).mockResolvedValue(reservation as never);
    vi.mocked(reservationsApi.verify).mockResolvedValue(reservation as never);
    vi.mocked(reservationsApi.cancel).mockResolvedValue({
      ...reservation,
      status: "cancelled",
    } as never);
  });

  it("loads a public restaurant and lets a diner select an available slot", async () => {
    const wrapper = mountView();
    await flushPromises();

    expect(menuApi.getRestaurant).toHaveBeenCalledWith("restaurant-1");
    expect(reservationsApi.getAvailability).toHaveBeenCalledWith({
      restaurantId: "restaurant-1",
      date: expect.any(String),
      partySize: 2,
    });
    expect(wrapper.text()).toContain("Demo Noodles");
    for (const field of wrapper.findAll("input, textarea")) {
      const id = field.attributes("id");
      expect(id).toBeTruthy();
      expect(wrapper.find(`label[for="${id}"]`).exists()).toBe(true);
    }
    expect(
      wrapper
        .get('[data-testid="reservation-slot"]')
        .attributes("aria-pressed"),
    ).toBe("true");
    expect(wrapper.findAll('[data-testid="reservation-slot"]')).toHaveLength(2);
    expect(
      wrapper.get('[data-testid="reservation-slot"]').attributes("disabled"),
    ).toBeUndefined();
  });

  it("creates a reservation with a stable idempotency key and shows its confirmation", async () => {
    const wrapper = mountView();
    await flushPromises();

    await wrapper.get('[data-testid="reservation-name"]').setValue("Ada");
    await wrapper
      .get('[data-testid="reservation-phone"]')
      .setValue("0912345678");
    await wrapper.get('[data-testid="reservation-create"]').trigger("submit");
    await flushPromises();

    expect(reservationsApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurantId: "restaurant-1",
        customerName: "Ada",
        customerPhone: "0912345678",
        reservationTime: "18:00",
      }),
      expect.any(String),
    );
    expect(
      wrapper.get('[data-testid="reservation-confirmation"]').text(),
    ).toContain("CONFIRM-1");
    expect(
      wrapper
        .get('[data-testid="reservation-cancel"]')
        .element.closest("details:not([open])"),
    ).toBeNull();
  });

  it("keeps cancellation feedback at the lookup result after creating a reservation", async () => {
    const wrapper = mountView(document.body);
    try {
      await flushPromises();
      await wrapper.get('[data-testid="reservation-name"]').setValue("Ada");
      await wrapper
        .get('[data-testid="reservation-phone"]')
        .setValue("0912345678");
      await wrapper.get('[data-testid="reservation-create"]').trigger("submit");
      await flushPromises();
      expect(document.activeElement).toBe(
        wrapper.get('[data-testid="reservation-confirmation"]').element,
      );
      const cancel = wrapper.get('[data-testid="reservation-cancel"]');
      (cancel.element as HTMLButtonElement).focus();
      await cancel.trigger("click");
      await answer(true);
      expect(document.activeElement).toBe(
        wrapper.get('[data-testid="reservation-verified"]').element,
      );
      expect(
        wrapper.get('[data-testid="reservation-verified"]').text(),
      ).toContain("serviceBooking.bookingStatus.cancelled");
    } finally {
      wrapper.unmount();
    }
  });

  it("rotates the create idempotency key after a completed reservation", async () => {
    const wrapper = mountView();
    await flushPromises();

    await wrapper.get('[data-testid="reservation-name"]').setValue("Ada");
    await wrapper
      .get('[data-testid="reservation-phone"]')
      .setValue("0912345678");
    await wrapper.get('[data-testid="reservation-create"]').trigger("submit");
    await flushPromises();
    await wrapper.get('[data-testid="reservation-new"]').trigger("click");
    await wrapper.get('[data-testid="reservation-create"]').trigger("submit");
    await flushPromises();

    const [, firstKey] = vi.mocked(reservationsApi.create).mock.calls[0] as [
      unknown,
      string,
    ];
    const [, secondKey] = vi.mocked(reservationsApi.create).mock.calls[1] as [
      unknown,
      string,
    ];
    expect(secondKey).not.toBe(firstKey);
  });

  it("keeps a failed write retry-safe but rotates the key for changed input", async () => {
    vi.mocked(reservationsApi.create)
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockRejectedValueOnce(new Error("Network unavailable"))
      .mockResolvedValueOnce(reservation as never);
    const wrapper = mountView();
    await flushPromises();

    await wrapper.get('[data-testid="reservation-name"]').setValue("Ada");
    await wrapper
      .get('[data-testid="reservation-phone"]')
      .setValue("0912345678");
    await wrapper.get('[data-testid="reservation-create"]').trigger("submit");
    await flushPromises();
    await wrapper.get('[data-testid="reservation-create"]').trigger("submit");
    await flushPromises();
    await wrapper
      .get('[data-testid="reservation-requests"]')
      .setValue("Window seat");
    await wrapper.get('[data-testid="reservation-create"]').trigger("submit");
    await flushPromises();

    const [, firstKey] = vi.mocked(reservationsApi.create).mock.calls[0] as [
      unknown,
      string,
    ];
    const [, retryKey] = vi.mocked(reservationsApi.create).mock.calls[1] as [
      unknown,
      string,
    ];
    const [, changedInputKey] = vi.mocked(reservationsApi.create).mock
      .calls[2] as [unknown, string];
    expect(retryKey).toBe(firstKey);
    expect(changedInputKey).not.toBe(retryKey);
  });

  it("looks up and cancels a reservation using the confirmation code", async () => {
    const wrapper = mountView();
    await flushPromises();

    await wrapper
      .get('[data-testid="reservation-verify-code"]')
      .setValue("CONFIRM-1");
    await wrapper.get('[data-testid="reservation-verify"]').trigger("submit");
    await flushPromises();
    expect(reservationsApi.verify).toHaveBeenCalledWith("CONFIRM-1");

    await wrapper.get('[data-testid="reservation-cancel"]').trigger("click");
    await answer(false);
    expect(reservationsApi.cancel).not.toHaveBeenCalled();

    await wrapper.get('[data-testid="reservation-cancel"]').trigger("click");
    await answer(true);
    expect(reservationsApi.cancel).toHaveBeenCalledWith(
      {
        reservationId: "reservation-1",
        confirmationCode: "CONFIRM-1",
      },
      expect.any(String),
    );
    expect(wrapper.text()).toContain("serviceBooking.cancelSuccess");
  });

  // The customer-real E2E caught this: filling the date and party size each
  // fire @change and "check slots" fires a third load; a slot picked while a
  // later load was in flight was reset to the first slot, and the table was
  // booked for 18:00 instead of the 19:30 the diner chose.
  it("keeps a slot the diner picked while a reload was in flight", async () => {
    const open = (time: string) => ({
      time,
      available: true,
      remainingCapacity: 8,
      remainingTables: 2,
      occupancyRate: 0,
    });
    const twoOpenSlots = {
      date: "2026-09-23",
      partySize: 1,
      slots: [open("18:00"), open("19:30")],
    };
    vi.mocked(reservationsApi.getAvailability).mockResolvedValue(twoOpenSlots);
    const wrapper = mountView();
    await flushPromises();

    let finishReload!: (value: typeof twoOpenSlots) => void;
    vi.mocked(reservationsApi.getAvailability).mockReturnValueOnce(
      new Promise((resolve) => (finishReload = resolve)),
    );
    await wrapper
      .get('[data-testid="reservation-load-slots"]')
      .trigger("click");
    await wrapper
      .findAll('[data-testid="reservation-slot"]')[1]
      .trigger("click");
    finishReload(twoOpenSlots);
    await flushPromises();

    await wrapper.get('[data-testid="reservation-name"]').setValue("Ada");
    await wrapper
      .get('[data-testid="reservation-phone"]')
      .setValue("0912345678");
    await wrapper.get('[data-testid="reservation-create"]').trigger("submit");
    await flushPromises();

    expect(reservationsApi.create).toHaveBeenCalledOnce();
    expect(reservationsApi.create).toHaveBeenCalledWith(
      expect.objectContaining({ reservationTime: "19:30" }),
      expect.any(String),
    );
  });

  it("keeps the chosen time for another party size and asks again once it is taken", async () => {
    const day = (...open: string[]) => ({
      date: "2026-09-23",
      partySize: 2,
      slots: ["18:00", "19:30"].map((time) => ({
        time,
        available: open.includes(time),
        remainingCapacity: 8,
        remainingTables: 2,
        occupancyRate: 0,
      })),
    });
    const load = vi.mocked(reservationsApi.getAvailability);
    load.mockResolvedValue(day("18:00", "19:30"));
    const wrapper = mountView();
    await flushPromises();
    const slot = (index: number) =>
      wrapper.findAll('[data-testid="reservation-slot"]')[index];
    const more = wrapper.get('[aria-label="customizationLimits.increase"]');
    await slot(1).trigger("click");

    await more.trigger("click");
    await flushPromises();
    expect(slot(1).attributes("aria-pressed")).toBe("true");

    // Never a time the diner did not choose.
    load.mockResolvedValue(day("18:00"));
    await more.trigger("click");
    await flushPromises();
    expect(slot(0).attributes("aria-pressed")).toBe("false");
    expect(wrapper.get('[data-testid="booking-summary"]').text()).toBe(
      "serviceBooking.summaryPending",
    );
    expect(
      wrapper.get('[data-testid="reservation-create"]').attributes("disabled"),
    ).toBeDefined();
  });

  it("says exactly what is booked and marks a full time as taken", async () => {
    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.get('[data-testid="booking-summary"]').text()).toContain(
      "serviceBooking.summary",
    );
    expect(
      wrapper.findAll('[data-testid="reservation-slot"]')[1].text(),
    ).toContain("serviceBooking.slotFull");
  });

  it("marks wrong fields, focuses the first and keeps what was typed", async () => {
    const wrapper = mountView(document.body);
    try {
      await flushPromises();
      await wrapper.get('[data-testid="reservation-phone"]').setValue("12");
      await wrapper
        .get('[data-testid="reservation-requests"]')
        .setValue("Window");
      await wrapper.get("form").trigger("submit");
      await flushPromises();

      const name = wrapper.get('[data-testid="reservation-name"]');
      expect(name.attributes("aria-invalid")).toBe("true");
      expect(document.activeElement).toBe(name.element);
      expect(wrapper.text()).toContain("serviceBooking.phoneInvalid");
      expect(reservationsApi.create).not.toHaveBeenCalled();

      await wrapper
        .get('[data-testid="reservation-date"]')
        .setValue("2027-01-05");
      await flushPromises();
      expect(
        (
          wrapper.get('[data-testid="reservation-requests"]')
            .element as HTMLTextAreaElement
        ).value,
      ).toBe("Window");
    } finally {
      wrapper.unmount();
    }
  });

  it("starts on the shop's day, not the phone's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 17:30 UTC on 17 Sep is 18 Sep in Taipei.
    vi.setSystemTime(new Date("2026-09-17T17:30:00.000Z"));
    try {
      mountView();
      await flushPromises();
    } finally {
      vi.useRealTimers();
    }
    expect(reservationsApi.getAvailability).toHaveBeenCalledWith(
      expect.objectContaining({ date: "2026-09-18" }),
    );
  });

  it("shows a calm unavailable state, not an error, when the shop has no reservations", async () => {
    vi.mocked(reservationsApi.getAvailability).mockRejectedValue({
      code: "MODULE_NOT_ENABLED",
      status: 403,
    });
    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.get('[data-testid="module-unavailable"]').text()).toBe(
      "toast.orderSubmitModuleReservation",
    );
    // No form, no alert, nothing inviting another date.
    expect(wrapper.find('[data-testid="reservation-date"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });
});
