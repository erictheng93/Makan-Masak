// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ServiceBookingView from "./ServiceBookingView.vue";
import { serviceBookingsApi } from "@/services/serviceBookingsApi";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string) => key,
    hasTranslation: () => true,
  }),
}));
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: String }),
}));
vi.mock("@/composables/useFeatureAvailability", () => ({
  useFeatureAvailability: () => ({ isDisabled: () => false }),
}));
vi.mock("@/stores/app", () => ({
  useAppStore: () => ({ currentRestaurant: null }),
}));
vi.mock("@/services/menuApi", () => ({
  menuApi: { getRestaurant: vi.fn().mockResolvedValue({}) },
}));
vi.mock("@/services/restaurantContactApi", () => ({
  restaurantContactApi: {
    listServiceItems: vi
      .fn()
      .mockResolvedValue([{ id: 10, name: "Massage", requiresBooking: true }]),
  },
}));
vi.mock("@/services/serviceBookingsApi", () => ({
  serviceBookingsApi: {
    getAvailability: vi.fn().mockResolvedValue({ slots: [] }),
    verify: vi.fn(),
    cancelByCode: vi.fn(),
  },
}));

const paidBooking = {
  id: "booking-1",
  confirmationCode: "ABC123",
  serviceNameSnapshot: "Massage",
  bookingDate: "2037-06-05",
  bookingTime: "14:00",
  status: "confirmed",
  paymentStatus: "paid",
  paymentMethod: "credits",
  paymentRequirement: "prepay",
};

async function lookUp(booking: Record<string, unknown>) {
  vi.mocked(serviceBookingsApi.verify).mockResolvedValue(booking as never);
  const wrapper = mount(ServiceBookingView, {
    props: { restaurantId: "restaurant-1", serviceItemId: 10 },
  });
  await flushPromises();
  await wrapper
    .get('[data-testid="service-booking-verify-code"]')
    .setValue("ABC123");
  await wrapper.get('[data-testid="service-booking-verify"]').trigger("submit");
  await flushPromises();
  return wrapper;
}

const cancelButton = '[data-testid="service-booking-cancel"]';

describe("ServiceBookingView cancellation", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it.each([
    [
      409,
      "BOOKING_PAID_CANCEL_REQUIRES_STAFF",
      "serviceBooking.errors.BOOKING_PAID_CANCEL_REQUIRES_STAFF",
    ],
    [
      502,
      "BOOKING_REFUND_FAILED",
      "serviceBooking.errors.BOOKING_REFUND_FAILED",
    ],
  ])("explains a %s %s refusal", async (status, code, message) => {
    vi.mocked(serviceBookingsApi.cancelByCode).mockRejectedValueOnce(
      Object.assign(new Error("server prose"), { status, code }),
    );
    const wrapper = await lookUp(paidBooking);

    await wrapper.get(cancelButton).trigger("click");
    useConfirmModal().close(true);
    await flushPromises();

    expect(wrapper.text()).toContain(message);
    expect(wrapper.find(cancelButton).exists()).toBe(true);
  });

  it.each([
    ["paid", true],
    ["refunded", false],
  ])(
    "on a cancelled booking whose credits are %s, offers a retry: %s",
    async (paymentStatus, offered) => {
      const wrapper = await lookUp({
        ...paidBooking,
        status: "cancelled",
        paymentStatus,
      });
      expect(wrapper.find(cancelButton).exists()).toBe(offered);
    },
  );
});
