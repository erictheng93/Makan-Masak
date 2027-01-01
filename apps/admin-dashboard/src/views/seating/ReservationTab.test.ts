// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReservationTab from "./ReservationTab.vue";
import { ReservationService } from "@/services/reservationService";

const toast = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}));

vi.mock("vue-toastification", () => ({ useToast: () => toast }));

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
}));

vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: vi.fn().mockResolvedValue(true) }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));

vi.mock("@/services/reservationService", () => ({
  ReservationService: {
    listReservations: vi.fn(),
    markArrived: vi.fn(),
    createReservation: vi.fn(),
  },
}));

function buildReservation(overrides = {}) {
  return {
    id: "reservation-1",
    restaurantId: "restaurant-1",
    customerName: "林小姐",
    customerPhone: "0911000111",
    partySize: 2,
    reservationDate: "2026-09-25",
    reservationTime: "18:00",
    status: "pending",
    ...overrides,
  };
}

describe("ReservationTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.mocked(ReservationService.listReservations).mockResolvedValue({
      success: true,
      data: [buildReservation()],
      meta: { total: 1 },
    } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("picks up new bookings in the background, quietly, until it is left", async () => {
    const onSeatingChanged = vi.fn();
    window.addEventListener("seating:changed", onSeatingChanged);
    const wrapper = mount(ReservationTab);
    await flushPromises();
    expect(ReservationService.listReservations).toHaveBeenCalledOnce();
    // The first load is covered by the page entry, so it does not notify...
    expect(onSeatingChanged).not.toHaveBeenCalled();

    vi.mocked(ReservationService.listReservations).mockResolvedValueOnce({
      success: true,
      data: [
        buildReservation(),
        buildReservation({ id: "reservation-2", customerName: "陳先生" }),
      ],
      meta: { total: 2 },
    } as never);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(ReservationService.listReservations).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain("陳先生");
    // ...a background tick does not; the cards have their own poll.
    expect(onSeatingChanged).not.toHaveBeenCalled();
    window.removeEventListener("seating:changed", onSeatingChanged);

    // A failed background tick must not toast every 30 seconds.
    vi.mocked(ReservationService.listReservations).mockRejectedValueOnce(
      new Error("network"),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    await vi.advanceTimersByTimeAsync(30_000);
    consoleError.mockRestore();
    expect(toast.error).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("陳先生");

    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(ReservationService.listReservations).toHaveBeenCalledTimes(3);
  });

  it("pages with the total the API reports in `pagination`", async () => {
    vi.mocked(ReservationService.listReservations).mockResolvedValue({
      success: true,
      data: [buildReservation()],
      pagination: { page: 1, limit: 20, total: 45, totalPages: 3 },
    } as never);
    const wrapper = mount(ReservationTab, {
      global: { stubs: { teleport: true } },
    });
    await flushPromises();

    await wrapper
      .get('[data-testid="reservations-next-page"]')
      .trigger("click");
    await flushPromises();

    expect(ReservationService.listReservations).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2 }),
    );
    wrapper.unmount();
  });

  it("marks arrival at once, and puts it back when the server refuses", async () => {
    vi.mocked(ReservationService.listReservations).mockResolvedValue({
      success: true,
      data: [buildReservation({ status: "confirmed" })],
    } as never);
    let reject!: (error: Error) => void;
    vi.mocked(ReservationService.markArrived).mockReturnValue(
      new Promise((_resolve, fail) => (reject = fail)),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const wrapper = mount(ReservationTab);
    await flushPromises();
    const button = () =>
      wrapper
        .findAll("button")
        .find((b) => b.text() === "reservation.markArrived");

    const first = button()!;
    await first.trigger("click");
    await first.trigger("click");
    expect(wrapper.get("tbody").text()).toContain("arrived");
    expect(ReservationService.markArrived).toHaveBeenCalledOnce();

    reject(new Error("refused"));
    await flushPromises();
    expect(button()).toBeDefined();
    expect(toast.error).toHaveBeenCalledOnce();
    consoleError.mockRestore();
    wrapper.unmount();
  });

  it("pulls the next page's rows up when one leaves the status filter", async () => {
    const confirmed = buildReservation({ status: "confirmed" });
    vi.mocked(ReservationService.listReservations).mockImplementation(
      async () =>
        ({
          success: true,
          data: [{ ...confirmed }],
          pagination: { page: 1, limit: 20, total: 21, totalPages: 2 },
        }) as never,
    );
    vi.mocked(ReservationService.markArrived).mockResolvedValue({
      data: { ...confirmed, status: "arrived" },
    } as never);
    const wrapper = mount(ReservationTab);
    await flushPromises();
    await wrapper.get("select").setValue("confirmed");
    await flushPromises();
    vi.mocked(ReservationService.listReservations).mockClear();

    await wrapper
      .findAll("button")
      .find((b) => b.text() === "reservation.markArrived")!
      .trigger("click");
    await flushPromises();
    expect(ReservationService.listReservations).toHaveBeenCalledOnce();
    wrapper.unmount();
  });

  it.each([
    ["confirmed", "reservation.noShow"],
    ["seated", "reservation.complete"],
  ])("offers %s bookings %s, and shows their table", async (status, label) => {
    vi.mocked(ReservationService.listReservations).mockResolvedValue({
      success: true,
      data: [buildReservation({ status, table: { number: "E2E-1" } })],
    } as never);
    const wrapper = mount(ReservationTab);
    await flushPromises();

    expect(wrapper.findAll("button").map((b) => b.text())).toContain(label);
    expect(wrapper.get("tbody").text()).toContain("E2E-1");
    wrapper.unmount();
  });

  it("omits empty customerEmail when creating a reservation", async () => {
    vi.mocked(ReservationService.createReservation).mockResolvedValue({
      success: true,
      data: buildReservation(),
    } as never);
    const wrapper = mount(ReservationTab);
    await flushPromises();

    const vm = wrapper.vm as unknown as {
      form: {
        customerName: string;
        customerPhone: string;
        customerEmail: string;
        partySize: number;
      };
      formDate: string;
      formTime: string;
      createReservation: () => Promise<void>;
    };
    vm.form.customerName = "王小明";
    vm.form.customerPhone = "0912345678";
    vm.form.customerEmail = "   ";
    vm.form.partySize = 4;
    vm.formDate = "2026-10-01";
    vm.formTime = "18:00";

    await vm.createReservation();
    await flushPromises();

    expect(ReservationService.createReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        customerName: "王小明",
        customerPhone: "0912345678",
        customerEmail: undefined,
      }),
    );
    wrapper.unmount();
  });

  it("displays the assigned table in the list and detail rows", async () => {
    vi.mocked(ReservationService.listReservations).mockResolvedValue({
      success: true,
      data: [
        buildReservation({
          status: "seated",
          tableId: 7,
          table: { id: 7, number: "A7", capacity: 4 },
        }),
      ],
    } as never);
    const wrapper = mount(ReservationTab);
    await flushPromises();

    expect(wrapper.text()).toContain("A7");

    const vm = wrapper.vm as unknown as {
      reservations: Array<Record<string, unknown>>;
      viewDetail: (r: Record<string, unknown>) => void;
      detailRows: Array<[string, string]>;
    };
    vm.viewDetail(vm.reservations[0]);
    expect(vm.detailRows).toContainEqual(["reservation.table", "A7"]);
    wrapper.unmount();
  });
});
