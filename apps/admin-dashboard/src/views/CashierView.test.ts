// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CashierView from "./CashierView.vue";
import {
  clearRestaurantCurrency,
  setRestaurantCurrency,
} from "@/composables/useCurrency";
import { api } from "@/services/api";
import { useWebSocketService } from "@/services/websocketService";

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
  // A failed assertion must not leave MYR set for the next test.
  clearRestaurantCurrency();
});

// Pinned so the calendar-day test below means the same thing on a UTC CI runner
// as on a machine in Taipei; without it the UTC bug and the fix agree in UTC.
process.env.TZ = "Asia/Taipei";

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
}));
vi.mock("vue-toastification", () => ({ useToast: () => toast }));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params && "amount" in params ? `${key}:${String(params.amount)}` : key,
    locale: ref("zh-TW"),
  }),
}));

vi.mock("@/composables/useCurrency", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/composables/useCurrency")>();
  return {
    ...actual,
    useCurrency: () => ({
      ...actual.useCurrency(),
      currencySymbol: "$",
      formatPrice: String,
    }),
  };
});

vi.mock("@/composables/useDateFormatter", () => ({
  useDateFormatter: () => ({
    formatDateTime: () => "2026-08-18 12:00",
    formatTime: () => "12:00",
  }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    restaurantId: "restaurant-1",
    user: { id: 7, username: "cashier" },
  }),
}));

vi.mock("@/services/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  unwrapApiList: (payload: unknown) => payload,
  unwrapApiPayload: (payload: unknown) => payload,
}));

const confirmDialog = vi.hoisted(() => vi.fn());
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: confirmDialog }),
}));

// Dialogs teleport to <body>; keep them inside the wrapper.
const global = { stubs: { teleport: true } };

describe("CashierView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/orders") {
        return {
          data: {
            success: true,
            data: [
              {
                id: "019fc320-c159-700c-a66c-39c9b98ed964",
                orderNumber: "ORD-206",
                table: { id: 2, number: "A1" },
                customerInfo: { name: "Ada" },
                status: "ready",
                paymentStatus: "pending",
                createdAt: Date.parse("2026-08-18T12:00:00.000Z"),
                subtotal: 100,
                totalAmount: 100,
                items: [],
              },
            ],
          },
        } as never;
      }
      if (url === "/pos/shifts/shift-1/report")
        return {
          data: {
            success: true,
            data: {
              reportData: {
                shift: { id: "shift-1" },
                summary: {
                  // Leaves out a fully refunded order; the dialog must not.
                  totalSales: 332,
                  totalRefunds: 25,
                  expectedCashAmount: 245,
                },
                breakdown: { cashSales: 200, cardSales: 232, digitalSales: 0 },
                orderStats: { totalOrders: 3, avgOrderValue: 144 },
              },
            },
          },
        } as never;
      if (url === "/pos/registers") {
        return {
          data: {
            success: true,
            data: [{ id: "register-1", isActive: true }],
          },
        } as never;
      }
      if (url === "/pos/shifts/current/register-1") {
        return {
          data: {
            success: true,
            data: {
              id: "shift-1",
              startedAt: "2026-08-18T08:00:00.000Z",
            },
          },
        } as never;
      }
      return { data: { success: true, data: [] } } as never;
    });
  });

  it("names the shift by its register, not by the raw shift id", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, ...rest) =>
      url === "/pos/registers"
        ? ({
            data: {
              success: true,
              data: [{ id: "register-1", name: "Front", isActive: true }],
            },
          } as never)
        : get(url, ...rest),
    );
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    expect(wrapper.get('[data-testid="cashier-shift"]').text()).toContain(
      "Front",
    );
    expect(wrapper.text()).not.toContain("shift-1");
    wrapper.unmount();
  });

  it("shows the shift's start as a readable local time, not the raw ISO string", async () => {
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    const times = wrapper.get('[data-testid="cashier-shift-times"]').text();
    expect(times).not.toContain("T08:00:00");
    expect(times).not.toContain("Z");
    expect(times).toMatch(/2026/);
    wrapper.unmount();
  });

  it("opens the register and the shift from the payment panel, keeping the order", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    let registers: unknown[] = [];
    let shiftOpen = false;
    vi.mocked(api.get).mockImplementation(async (url: string, ...rest) => {
      if (url === "/pos/registers")
        return { data: { success: true, data: registers } } as never;
      if (url === "/pos/shifts/current/register-1" && !shiftOpen)
        return { data: { success: true, data: null } } as never;
      return get(url, ...rest);
    });
    vi.mocked(api.post).mockImplementation(async (url: string) => {
      if (url === "/pos/registers") {
        registers = [{ id: "register-1", name: "Front", isActive: true }];
        return { data: { success: true, data: { id: "register-1" } } } as never;
      }
      shiftOpen = true;
      return { data: { success: true, data: { id: "shift-1" } } } as never;
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    await wrapper.find(".cursor-pointer").trigger("click");

    expect(wrapper.get('[data-testid="shift-required"]').text()).toContain(
      "cashier.noShiftOpen",
    );
    expect(
      wrapper.get('[data-testid="pay-btn"]').attributes("disabled"),
    ).toBeDefined();
    await wrapper.get('[data-testid="cashier-open-shift"]').trigger("click");
    await wrapper
      .get('[data-testid="cashier-register-name"]')
      .setValue("Front");
    await wrapper.get('[data-testid="cashier-starting-cash"]').setValue(500);
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(api.post).toHaveBeenNthCalledWith(
      1,
      "/pos/registers",
      expect.objectContaining({
        name: "Front",
        restaurantId: "restaurant-1",
      }),
    );
    expect(api.post).toHaveBeenNthCalledWith(
      2,
      "/pos/shifts/start",
      expect.objectContaining({
        registerId: "register-1",
        startAmount: 500,
        operatorId: 7,
      }),
    );
    expect(wrapper.find('[data-testid="shift-required"]').exists()).toBe(false);
    expect(wrapper.get('[role="button"]').attributes("aria-pressed")).toBe(
      "true",
    );
    wrapper.unmount();
  });

  it("offers the exact amount and two notes, and no change while short", async () => {
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    await wrapper.find(".cursor-pointer").trigger("click");
    const input = () =>
      wrapper.get<HTMLInputElement>('[data-testid="received-amount"]').element
        .value;

    await wrapper.get('[data-testid="received-amount"]').setValue(40);
    expect(wrapper.find('[data-testid="cash-change"]').exists()).toBe(false);

    await wrapper.get('[data-testid="cash-quick-exact"]').trigger("click");
    expect(input()).toBe("100");
    await wrapper.get('[data-testid="cash-quick-500"]').trigger("click");
    expect(input()).toBe("500");
    expect(wrapper.get('[data-testid="cash-change"]').text()).toBe("400");
    expect(wrapper.find('[data-testid="cash-quick-1000"]').exists()).toBe(true);

    // A second tap on the same order must not wipe what was counted.
    await wrapper.find(".cursor-pointer").trigger("click");
    expect(input()).toBe("500");
    wrapper.unmount();
  });

  it("lists the newest order first and says when nothing matches the search", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      const response = await get(...args);
      if (args[0] === "/orders") {
        const rows = response.data.data as Record<string, unknown>[];
        rows.push({
          ...rows[0],
          id: "newer",
          orderNumber: "ORD-300",
          createdAt: Date.parse("2026-08-19T12:00:00.000Z"),
        });
      }
      return response;
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    expect(wrapper.findAll('[role="button"]')[0].text()).toContain("ORD-300");

    await wrapper.get('input[type="search"]').setValue("zzz");
    expect(wrapper.text()).toContain("cashier.noMatches");
    expect(wrapper.text()).not.toContain("cashier.noPendingOrders");
    await wrapper.get('[data-testid="cashier-clear-search"]').trigger("click");
    expect(wrapper.findAll('[role="button"]')).toHaveLength(2);

    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: { transactionId: "txn-9" } },
    } as never);
    await wrapper.get('input[type="search"]').setValue("ORD-206");
    await checkout(wrapper);
    expect(
      wrapper.get<HTMLInputElement>('input[type="search"]').element.value,
    ).toBe("");
    wrapper.unmount();
  });

  it("shows no shift prompt while a shift is open", async () => {
    const wrapper = mount(CashierView, {
      global,
    });
    await flushPromises();
    await wrapper.find('[role="button"]').trigger("click");

    expect(wrapper.find('[data-testid="shift-required"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it("loads pending orders with their API table and customer fields", async () => {
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    expect(api.get).toHaveBeenCalledWith("/orders", {
      status: "ready,delivered",
      paymentStatus: "pending",
      restaurantId: "restaurant-1",
      limit: 50,
    });
    expect(wrapper.text()).toContain("ORD-206");
    expect(wrapper.text()).toContain("cashier.tableNumber A1");

    await wrapper.find(".cursor-pointer").trigger("click");
    expect(wrapper.text()).toContain("Ada");
  });

  it("picks up newly payable orders without a reload, and stops when left", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = mount(CashierView, { global });
      await flushPromises();
      const orderLoads = () =>
        vi.mocked(api.get).mock.calls.filter(([url]) => url === "/orders")
          .length;
      expect(orderLoads()).toBe(1);

      await vi.advanceTimersByTimeAsync(15_000);
      expect(orderLoads()).toBe(2);

      wrapper.unmount();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(orderLoads()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  // A payment taken on another device sends no event.
  it("still refreshes every 15 seconds while the socket is up", async () => {
    const socket = useWebSocketService();
    const status = vi
      .spyOn(socket, "status", "get")
      .mockReturnValue(computed(() => "connected" as const));
    vi.useFakeTimers();
    try {
      const wrapper = mount(CashierView, { global });
      await flushPromises();
      const orderLoads = () =>
        vi.mocked(api.get).mock.calls.filter(([url]) => url === "/orders")
          .length;

      expect(orderLoads()).toBe(1);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(orderLoads()).toBe(2);
      wrapper.unmount();
    } finally {
      vi.useRealTimers();
      status.mockRestore();
    }
  });

  it.each([
    ["BAD_REQUEST", "退款金額超過可退款額度"],
    // Known code: a translated sentence, not the server's Chinese one.
    ["MARKET_CHECKOUT_REFUND_UNASSIGNED", "orders.refundMarketUnassigned"],
    ["ORDER_NOT_FOUND", "cashier.refundErrors.ORDER_NOT_FOUND"],
  ])(
    "submits a string order number for a refund and displays a failure: %s",
    async (code, shown) => {
      // The shape axios rejects with: its own message is the HTTP status line,
      // and the reason the cashier needs is the API error underneath it.
      vi.mocked(api.post).mockRejectedValueOnce(
        Object.assign(new Error("Request failed with status code 400"), {
          response: {
            status: 400,
            data: {
              success: false,
              error: { code, message: "退款金額超過可退款額度" },
            },
          },
        }),
      );
      const wrapper = mount(CashierView, { global });
      await flushPromises();

      await wrapper.get('[data-testid="cashier-open-refund"]').trigger("click");
      await wrapper
        .get('[data-testid="cashier-refund-order-number"]')
        .setValue("019FA136-CFE3-709F-A2AB-F8A3EBCD31A1-MSBYTLO8-DCV5");
      await wrapper.get('[data-testid="cashier-refund-amount"]').setValue("10");
      await wrapper
        .get('[data-testid="cashier-refund-reason"]')
        .setValue("wrong_order");
      await wrapper
        .get('[data-testid="cashier-confirm-refund"]')
        .trigger("submit");
      await flushPromises();

      expect(api.post).toHaveBeenCalledWith(
        "/pos/refunds/create",
        expect.objectContaining({
          originalOrderId: "019FA136-CFE3-709F-A2AB-F8A3EBCD31A1-MSBYTLO8-DCV5",
        }),
        expect.any(Object),
      );
      expect(wrapper.get('[data-testid="refund-error"]').text()).toBe(shown);
    },
  );

  // Checkout used to be `PUT /orders/:id/status {status:"paid"}` plus an
  // optional `POST /pos/quick-payment`. The first writes only `status` and
  // `paid_at`; the second is not a route this API has, and its 404 was
  // swallowed. So every counter sale was counted as revenue with
  // payment_status still "pending", no transaction row, and no
  // paymentTransactionId — leaving it unrefundable and uncancellable (#310).
  async function checkout(wrapper: ReturnType<typeof mount>) {
    await wrapper.find(".cursor-pointer").trigger("click");
    // The default method is cash, and canProcessPayment then requires the
    // tendered amount to cover the total — without it the pay button stays
    // disabled and the click is silently a no-op.
    await wrapper.get('[data-testid="received-amount"]').setValue(100);
    await wrapper.get('[data-testid="pay-btn"]').trigger("click");
    await flushPromises();
  }

  it("shows the electronic coupon already applied to the server-priced order", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      const response = await get(...args);
      if (args[0] === "/orders")
        Object.assign((response.data.data as unknown[])[0] as object, {
          couponCode: "LUNCH10",
          discountAmount: 10,
          totalAmount: 90,
        });
      return response;
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    await wrapper.find(".cursor-pointer").trigger("click");
    expect(wrapper.text()).toContain("LUNCH10");
    expect(wrapper.text()).toContain("-10");
    expect(wrapper.text()).toContain("90");
    wrapper.unmount();
  });

  it("shows each persisted coupon and the final payable without recalculating", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      const response = await get(...args);
      if (args[0] === "/orders")
        Object.assign((response.data.data as unknown[])[0] as object, {
          appliedCoupons: [
            {
              couponId: 1,
              code: "TEN",
              name: "Ten percent",
              discountAmount: 10,
            },
            {
              couponId: 2,
              code: "TWENTY",
              name: "Twenty percent",
              discountAmount: 18,
            },
            { couponId: 3, code: "FIVE", name: "Five off", discountAmount: 5 },
          ],
          discountAmount: 33,
          totalAmount: 67,
        });
      return response;
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    await wrapper.find(".cursor-pointer").trigger("click");
    const rows = wrapper.findAll('[data-testid="applied-coupon"]');
    expect(rows.map((row) => row.text())).toEqual([
      expect.stringContaining("Ten percent (TEN)"),
      expect.stringContaining("Twenty percent (TWENTY)"),
      expect.stringContaining("Five off (FIVE)"),
    ]);
    expect(rows[1].text()).toContain("-18");
    expect(wrapper.text()).toContain("67");
    wrapper.unmount();
  });

  it("still identifies a redeemed coupon when currency rounding makes its discount zero", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      const response = await get(...args);
      if (args[0] === "/orders")
        Object.assign((response.data.data as unknown[])[0] as object, {
          appliedCoupons: [
            {
              couponId: 1,
              code: "TEN",
              name: "Ten percent",
              discountAmount: 0,
            },
          ],
          discountAmount: 0,
          totalAmount: 1,
        });
      return response;
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    await wrapper.find(".cursor-pointer").trigger("click");
    expect(wrapper.get('[data-testid="applied-coupon"]').text()).toContain(
      "Ten percent (TEN)",
    );
    wrapper.unmount();
  });

  describe("cash tendered", () => {
    async function selectOrder() {
      const wrapper = mount(CashierView, { global });
      await flushPromises();
      await wrapper.find(".cursor-pointer").trigger("click");
      return wrapper;
    }

    it("computes change in cents, not floats", async () => {
      setRestaurantCurrency("MYR");
      const wrapper = await selectOrder();
      await wrapper.get('[data-testid="received-amount"]').setValue(100.1);

      // 100.1 - 100 is 0.09999999999999432 in floating point.
      expect(wrapper.get('[data-testid="cash-change"]').text()).toBe("0.1");
      expect(
        wrapper.get('[data-testid="pay-btn"]').attributes("disabled"),
      ).toBeUndefined();
      clearRestaurantCurrency();
    });

    it("says why a short cash payment cannot be confirmed", async () => {
      setRestaurantCurrency("MYR");
      const wrapper = await selectOrder();
      await wrapper.get('[data-testid="received-amount"]').setValue(99.5);

      expect(
        wrapper.get('[data-testid="pay-btn"]').attributes("disabled"),
      ).toBeDefined();
      expect(wrapper.get('[data-testid="cash-insufficient"]').text()).toBe(
        "cashier.cashInsufficient:0.5",
      );
      clearRestaurantCurrency();
    });

    it("asks for the cash before confirming, instead of a silent disabled button", async () => {
      const wrapper = await selectOrder();

      expect(
        wrapper.get('[data-testid="pay-btn"]').attributes("disabled"),
      ).toBeDefined();
      expect(wrapper.get('[data-testid="cash-insufficient"]').text()).toBe(
        "cashier.cashNotEntered",
      );
    });

    it("never shows a negative zero when a TWD shortfall is below one dollar", async () => {
      clearRestaurantCurrency();
      const wrapper = await selectOrder();
      await wrapper.get('[data-testid="received-amount"]').setValue(99.8);

      // Rounded to whole NT$, 99.8 covers a NT$100 bill.
      expect(wrapper.get('[data-testid="cash-change"]').text()).toBe("0");
      expect(wrapper.find('[data-testid="cash-insufficient"]').exists()).toBe(
        false,
      );
    });

    it("steps the cash input by the shop currency's unit", async () => {
      clearRestaurantCurrency();
      const twd = await selectOrder();
      const received = twd.get('[data-testid="received-amount"]');
      expect(received.attributes("step")).toBe("1");
      expect(received.attributes("placeholder")).toBe("0");
      twd.unmount();

      setRestaurantCurrency("MYR");
      const myr = await selectOrder();
      expect(
        myr.get('[data-testid="received-amount"]').attributes("step"),
      ).toBe("0.01");
      myr.unmount();
      clearRestaurantCurrency();
    });
  });

  // Malaysia's 1 and 2 sen coins are out of circulation, so a cash bill is
  // collected to the nearest 5 sen (#405). The till has to show the figure it
  // is asking for, and give change against it.
  describe("MYR cash rounding", () => {
    async function selectOrderTotalling(total: number) {
      vi.mocked(api.get).mockImplementation(async (url: string) => {
        if (url === "/orders") {
          return {
            data: {
              success: true,
              data: [
                {
                  id: "019fc320-c159-700c-a66c-39c9b98ed964",
                  orderNumber: "ORD-405",
                  status: "ready",
                  paymentStatus: "pending",
                  createdAt: Date.parse("2026-08-18T12:00:00.000Z"),
                  subtotal: total,
                  totalAmount: total,
                  items: [],
                },
              ],
            },
          } as never;
        }
        if (url === "/pos/registers") {
          return {
            data: {
              success: true,
              data: [{ id: "register-1", isActive: true }],
            },
          } as never;
        }
        if (url === "/pos/shifts/current/register-1") {
          return {
            data: {
              success: true,
              data: {
                id: "shift-1",
                startedAt: "2026-08-18T08:00:00.000Z",
              },
            },
          } as never;
        }
        return { data: { success: true, data: [] } } as never;
      });
      const wrapper = mount(CashierView, { global });
      await flushPromises();
      await wrapper.find(".cursor-pointer").trigger("click");
      return wrapper;
    }

    it("asks for the rounded figure and shows where the 2 sen came from", async () => {
      setRestaurantCurrency("MYR");
      const wrapper = await selectOrderTotalling(10.33);
      await wrapper.get('[data-testid="received-amount"]').setValue(20);

      expect(
        wrapper.get('[data-testid="cash-rounding-adjustment"]').text(),
      ).toBe("+0.02");
      expect(wrapper.get('[data-testid="cash-amount-due"]').text()).toBe(
        "10.35",
      );
      // Change is against what is collected, not against the order total.
      expect(wrapper.get('[data-testid="cash-change"]').text()).toBe("9.65");
      clearRestaurantCurrency();
    });

    it("rounds down and signs the adjustment when the total ends in 2 sen", async () => {
      setRestaurantCurrency("MYR");
      const wrapper = await selectOrderTotalling(10.32);
      await wrapper.get('[data-testid="received-amount"]').setValue(20);

      expect(
        wrapper.get('[data-testid="cash-rounding-adjustment"]').text(),
      ).toBe("-0.02");
      expect(wrapper.get('[data-testid="cash-amount-due"]').text()).toBe(
        "10.3",
      );
      clearRestaurantCurrency();
    });

    it("blocks a payment short of the rounded figure with the existing message", async () => {
      setRestaurantCurrency("MYR");
      const wrapper = await selectOrderTotalling(10.33);
      await wrapper.get('[data-testid="received-amount"]').setValue(10.34);

      expect(
        wrapper.get('[data-testid="pay-btn"]').attributes("disabled"),
      ).toBeDefined();
      expect(wrapper.get('[data-testid="cash-insufficient"]').text()).toBe(
        "cashier.cashInsufficient:0.01",
      );
      clearRestaurantCurrency();
    });

    it("shows no rounding line for a total already on the 5 sen step", async () => {
      setRestaurantCurrency("MYR");
      const wrapper = await selectOrderTotalling(10.35);
      await wrapper.get('[data-testid="received-amount"]').setValue(20);

      expect(
        wrapper.find('[data-testid="cash-rounding-adjustment"]').exists(),
      ).toBe(false);
      expect(wrapper.get('[data-testid="cash-amount-due"]').text()).toBe(
        "10.35",
      );
      clearRestaurantCurrency();
    });

    it("shows no rounding line once a card is selected", async () => {
      setRestaurantCurrency("MYR");
      const wrapper = await selectOrderTotalling(10.33);
      await wrapper.get('[data-selected="false"]').trigger("click");
      await wrapper.vm.$nextTick();

      expect(
        wrapper.find('[data-testid="cash-rounding-adjustment"]').exists(),
      ).toBe(false);
      clearRestaurantCurrency();
    });

    it("leaves a TWD till untouched", async () => {
      clearRestaurantCurrency();
      const wrapper = await selectOrderTotalling(350);
      await wrapper.get('[data-testid="received-amount"]').setValue(400);

      expect(
        wrapper.find('[data-testid="cash-rounding-adjustment"]').exists(),
      ).toBe(false);
      expect(wrapper.get('[data-testid="cash-amount-due"]').text()).toBe("350");
      expect(wrapper.get('[data-testid="cash-change"]').text()).toBe("50");
    });

    it("sends the collected amount and the unrounded order total", async () => {
      setRestaurantCurrency("MYR");
      vi.mocked(api.post).mockResolvedValue({
        data: { success: true, data: { transactionId: "txn-405" } },
      } as never);
      const wrapper = await selectOrderTotalling(10.33);
      await wrapper.get('[data-testid="received-amount"]').setValue(20);
      await wrapper.get('[data-testid="pay-btn"]').trigger("click");
      await flushPromises();

      expect(api.post).toHaveBeenCalledWith(
        "/payments",
        expect.objectContaining({ amount: 10.35, expectedTotal: 10.33 }),
        expect.objectContaining({
          headers: expect.objectContaining({
            "Idempotency-Key": expect.any(String),
          }),
        }),
      );
      clearRestaurantCurrency();
    });
  });

  it("settles through the real payment endpoint, carrying an idempotency key", async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: { transactionId: "txn-9" } },
    } as never);
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    await checkout(wrapper);

    expect(api.post).toHaveBeenCalledWith(
      "/payments",
      expect.objectContaining({
        orderId: "019fc320-c159-700c-a66c-39c9b98ed964",
        paymentMode: "full",
        amount: 100,
        expectedTotal: 100,
        closeOrder: true,
        registerId: "register-1",
        shiftId: "shift-1",
      }),
      expect.objectContaining({
        headers: expect.objectContaining({
          "Idempotency-Key": expect.any(String),
        }),
      }),
    );

    // The old calls must be gone, not merely joined by a new one: leaving the
    // status write in place would still mark the order paid ahead of the
    // payment, which is the state this bug produced.
    expect(api.put).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalledWith(
      "/pos/quick-payment",
      expect.anything(),
      expect.anything(),
    );
  });

  it("requires a physical count before ending a shift and never defaults it to zero", async () => {
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    await wrapper
      .get('[data-testid="cashier-open-shift-report"]')
      .trigger("click");
    await flushPromises();
    expect(wrapper.get(".shift-print").text()).toContain("432");
    await wrapper
      .get('[data-testid="cashier-open-end-shift"]')
      .trigger("click");
    expect(
      wrapper
        .get('[data-testid="cashier-confirm-end-shift"]')
        .attributes("disabled"),
    ).toBeDefined();

    await wrapper
      .get('[data-testid="cashier-ending-cash-amount"]')
      .setValue(250);
    await wrapper
      .get('[data-testid="cashier-confirm-end-shift"]')
      .trigger("submit");
    await flushPromises();

    expect(api.post).toHaveBeenCalledWith("/pos/shifts/shift-1/end", {
      actualAmount: 250,
    });
  });

  it("locks the submitted order and uses a different key for the next bill", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      const response = await get(...args);
      if (args[0] === "/orders") {
        const orders = response.data.data as Record<string, unknown>[];
        orders.push({ ...orders[0], id: "second", orderNumber: "ORD-207" });
      }
      return response;
    });
    let reject!: (error: Error) => void;
    vi.mocked(api.post)
      .mockImplementationOnce(() => new Promise((_, fail) => (reject = fail)))
      .mockResolvedValueOnce({
        data: { success: true, data: { transactionId: "txn-2" } },
      } as never);

    const wrapper = mount(CashierView, { global });
    await flushPromises();
    await checkout(wrapper);
    const second = wrapper.findAll('[role="button"]')[1];
    await second.trigger("click");
    expect(second.attributes("aria-pressed")).toBe("false");
    expect(
      wrapper.get('[data-testid="pay-btn"]').attributes("disabled"),
    ).toBeDefined();

    reject(new Error("offline"));
    await flushPromises();
    await second.trigger("click");
    await wrapper.get('[data-testid="received-amount"]').setValue(100);
    await wrapper.get('[data-testid="pay-btn"]').trigger("click");
    await flushPromises();

    const calls = vi.mocked(api.post).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toMatchObject({ orderId: "second" });
    expect(calls[1][2]).not.toEqual(calls[0][2]);
    wrapper.unmount();
  });

  it("names a failed payment instead of showing the network error", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error("Network Error"));
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    await checkout(wrapper);

    expect(wrapper.text()).toContain("cashier.paymentFailed");
    expect(wrapper.text()).not.toContain("Network Error");
  });

  it("reuses one idempotency key across an unchanged retry", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error("network"));
    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: { transactionId: "txn-9" } },
    } as never);
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    await checkout(wrapper);
    await wrapper.get('[data-testid="pay-btn"]').trigger("click");
    await flushPromises();

    const keyOf = (call: number) =>
      (
        vi.mocked(api.post).mock.calls[call][2] as {
          headers: Record<string, string>;
        }
      ).headers["Idempotency-Key"];

    // A retry that mints a fresh key is not a retry as far as the server is
    // concerned — it is a second payment.
    expect(keyOf(1)).toBe(keyOf(0));
  });

  // loadTodayRevenue took the date from toISOString(), which is UTC, so from
  // midnight until 08:00 in Taipei the till showed yesterday's takings as
  // today's.
  it("asks for today's report by the shop's calendar day, not UTC's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 00:30 on 13 September in Taipei, still 12 September in UTC.
    vi.setSystemTime(new Date("2026-09-12T16:30:00.000Z"));
    try {
      mount(CashierView, { global });
      await flushPromises();

      expect(api.get).toHaveBeenCalledWith(
        "/pos/reports/daily",
        expect.objectContaining({
          date: "2026-09-13",
          restaurantId: "restaurant-1",
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows unavailable rather than zero when the daily report fails", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/pos/reports/daily") throw new Error("Forbidden");
      if (url === "/orders") {
        return {
          data: {
            success: true,
            data: [
              {
                id: "019fc320-c159-700c-a66c-39c9b98ed964",
                orderNumber: "ORD-206",
                table: { id: 2, number: "A1" },
                customerInfo: { name: "Ada" },
                status: "ready",
                paymentStatus: "pending",
                createdAt: Date.parse("2026-08-18T12:00:00.000Z"),
                subtotal: 100,
                totalAmount: 100,
                items: [],
              },
            ],
          },
        } as never;
      }
      return { data: { success: true, data: [] } } as never;
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    expect(wrapper.get('[data-testid="cashier-today-revenue"]').text()).toBe(
      "—",
    );
    expect(
      wrapper.get('[data-testid="cashier-today-revenue"]').attributes(),
    ).toMatchObject({
      "aria-label": "cashier.revenueUnavailable",
      title: "cashier.revenueUnavailable",
    });

    vi.mocked(api.post).mockResolvedValueOnce({
      data: { success: true, data: { transactionId: "txn-9" } },
    } as never);
    await checkout(wrapper);

    // A payment cannot make an unavailable report look authoritative.
    expect(wrapper.get('[data-testid="cashier-today-revenue"]').text()).toBe(
      "—",
    );
  });

  it("shows today's revenue after refunds", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/pos/reports/daily") {
        return {
          data: {
            success: true,
            data: { summary: { totalSales: 1000, netSales: 800 } },
          },
        } as never;
      }
      return { data: { success: true, data: [] } } as never;
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    expect(
      wrapper.get('[data-testid="cashier-today-revenue"]').text(),
    ).toContain("800");
  });

  it("still shows zero when the daily report confirms no sales", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/pos/reports/daily") {
        return {
          data: { success: true, data: { summary: { totalSales: 0 } } },
        } as never;
      }
      return { data: { success: true, data: [] } } as never;
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    expect(wrapper.get('[data-testid="cashier-today-revenue"]').text()).toBe(
      "0",
    );
    expect(
      wrapper
        .get('[data-testid="cashier-today-revenue"]')
        .attributes("aria-label"),
    ).toBeUndefined();
  });

  it("uses an active register from the API for refunds without altering unavailable revenue", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/pos/registers") {
        return {
          data: { success: true, data: [{ id: "register-1", isActive: true }] },
        } as never;
      }
      if (url === "/pos/shifts/current/register-1") {
        return {
          data: { success: true, data: { id: "shift-1" } },
        } as never;
      }
      if (url === "/pos/reports/daily") throw new Error("Forbidden");
      return { data: { success: true, data: [] } } as never;
    });
    vi.mocked(api.post).mockResolvedValue({ data: { success: true } } as never);
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    await wrapper.get('[data-testid="cashier-open-refund"]').trigger("click");
    await wrapper
      .get('[data-testid="cashier-refund-order-number"]')
      .setValue("order-1");
    await wrapper.get('[data-testid="cashier-refund-amount"]').setValue("10");
    await wrapper
      .get('[data-testid="cashier-refund-reason"]')
      .setValue("wrong_order");
    await wrapper
      .get('[data-testid="cashier-confirm-refund"]')
      .trigger("submit");
    await flushPromises();

    expect(api.post).toHaveBeenCalledWith(
      "/pos/refunds/create",
      expect.any(Object),
      expect.objectContaining({
        headers: {
          "X-Register-Id": "register-1",
          "X-Shift-Id": "shift-1",
          "Idempotency-Key": expect.any(String),
        },
      }),
    );
    expect(wrapper.get('[data-testid="cashier-today-revenue"]').text()).toBe(
      "—",
    );
  });

  it("says a refund awaiting approval is not complete, in the screen's language", async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: { approvalRequired: true } },
    } as never);
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    await wrapper.get('[data-testid="cashier-open-refund"]').trigger("click");
    await wrapper
      .get('[data-testid="cashier-refund-order-number"]')
      .setValue("order-1");
    await wrapper.get('[data-testid="cashier-refund-amount"]').setValue("10");
    await wrapper
      .get('[data-testid="cashier-refund-reason"]')
      .setValue("wrong_order");
    await wrapper
      .get('[data-testid="cashier-confirm-refund"]')
      .trigger("submit");
    await flushPromises();

    expect(api.post).toHaveBeenCalledWith(
      "/pos/refunds/create",
      expect.objectContaining({ originalOrderId: "order-1" }),
      expect.any(Object),
    );
    expect(wrapper.get('[data-testid="refund-pending-notice"]').text()).toBe(
      "cashier.refundPendingApproval",
    );
  });

  it("explains an amount mismatch instead of surfacing the raw HTTP failure", async () => {
    // The server prices the order. A discount applied on this screen changes
    // only what is displayed here, so it arrives as a total the server does
    // not recognise.
    vi.mocked(api.post).mockRejectedValueOnce({
      response: {
        status: 400,
        data: {
          success: false,
          error: { code: "PAYMENT_AMOUNT_MISMATCH", message: "raw" },
        },
      },
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    await checkout(wrapper);

    expect(wrapper.get('[data-testid="payment-error"]').text()).toContain(
      "cashier.amountMismatch",
    );
  });

  it("says the shift has closed when a payment arrives too late for it", async () => {
    vi.mocked(api.post).mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          success: false,
          error: { code: "SHIFT_NOT_ACTIVE", message: "raw" },
        },
      },
    });
    const wrapper = mount(CashierView, { global });
    await flushPromises();

    await checkout(wrapper);

    expect(wrapper.get('[data-testid="payment-error"]').text()).toContain(
      "cashier.shiftClosed",
    );
  });

  it("shows the tax and service charge the server took after a discount", async () => {
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    const view = wrapper.vm as unknown as {
      selectedOrder: Record<string, unknown> | null;
      orders: Array<Record<string, unknown>>;
      discountPercentInput: number;
      confirmApplyDiscount: () => Promise<void>;
    };
    view.selectedOrder = {
      ...view.orders[0]!,
      taxAmount: 5,
      serviceCharge: 10,
    };
    view.discountPercentInput = 20;
    vi.mocked(api.post).mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          discountAmount: 20,
          taxAmount: 4,
          serviceCharge: 8,
          totalAmount: 92,
        },
      },
    } as never);

    await view.confirmApplyDiscount();

    const priced = {
      discountAmount: 20,
      taxAmount: 4,
      serviceCharge: 8,
      totalAmount: 92,
    };
    expect(view.selectedOrder).toMatchObject(priced);
    expect(view.orders[0]).toMatchObject(priced);
  });

  // The receipt route reads the till from X-Register-Id (and the shift from
  // X-Shift-Id), exactly like refunds. Both print buttons put registerId in
  // the body instead, so every receipt came back 400 "需要指定收銀機ID" and
  // the catch only logged it: on production the cashier saw nothing at all.
  describe("receipt printing", () => {
    function withOpenShift() {
      const orders = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (url: string, ...rest) => {
        if (url === "/pos/registers") {
          return {
            data: {
              success: true,
              data: [{ id: "register-1", isActive: true }],
            },
          } as never;
        }
        if (url === "/pos/shifts/current/register-1") {
          return { data: { success: true, data: { id: "shift-1" } } } as never;
        }
        return orders(url, ...rest);
      });
    }

    it("names the till and shift in headers, as the receipt route requires", async () => {
      withOpenShift();
      vi.mocked(api.post).mockResolvedValue({
        data: { success: true, data: { transactionId: "txn-9" } },
      } as never);
      const wrapper = mount(CashierView, { global });
      await flushPromises();
      await checkout(wrapper);

      await wrapper.get('[data-testid="print-final-receipt"]').trigger("click");
      await flushPromises();

      expect(api.post).toHaveBeenCalledWith(
        "/pos/receipts/print",
        expect.objectContaining({
          orderId: "019fc320-c159-700c-a66c-39c9b98ed964",
        }),
        expect.objectContaining({
          headers: { "X-Register-Id": "register-1", "X-Shift-Id": "shift-1" },
        }),
      );
      expect(wrapper.find('[data-testid="payment-success"]').exists()).toBe(
        false,
      );
    });

    it("keeps the success dialog open and says why when the receipt fails", async () => {
      withOpenShift();
      vi.mocked(api.post).mockImplementation(async (url: string) => {
        if (url === "/pos/receipts/print") {
          throw {
            response: {
              status: 400,
              data: {
                success: false,
                error: { code: "BAD_REQUEST", message: "需要指定收銀機ID" },
              },
            },
          };
        }
        return {
          data: { success: true, data: { transactionId: "txn-9" } },
        } as never;
      });
      const wrapper = mount(CashierView, { global });
      await flushPromises();
      await checkout(wrapper);

      await wrapper.get('[data-testid="print-final-receipt"]').trigger("click");
      await flushPromises();

      expect(wrapper.find('[data-testid="payment-success"]').exists()).toBe(
        true,
      );
      expect(wrapper.get('[data-testid="receipt-error"]').text()).toContain(
        "需要指定收銀機ID",
      );
    });
  });

  it("cannot file a second refund once one is waiting for approval", async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: { approvalRequired: true } },
    } as never);
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    await wrapper.get('[data-testid="cashier-open-refund"]').trigger("click");
    await wrapper
      .get('[data-testid="cashier-refund-order-number"]')
      .setValue("order-1");
    await wrapper.get('[data-testid="cashier-refund-amount"]').setValue("10");
    await wrapper
      .get('[data-testid="cashier-refund-reason"]')
      .setValue("wrong_order");

    await wrapper.get("form").trigger("submit");
    await flushPromises();
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(api.post).toHaveBeenCalledOnce();
    expect(
      wrapper
        .get('[data-testid="cashier-confirm-refund"]')
        .attributes("disabled"),
    ).toBeDefined();
    wrapper.unmount();
  });

  it("does not list a paid order again from a poll sent before the payment", async () => {
    vi.useFakeTimers();
    const wrapper = mount(CashierView, { global });
    await flushPromises();
    const get = vi.mocked(api.get).getMockImplementation()!;
    const unpaid = await get("/orders");
    let answer!: () => void;
    let held = false;
    vi.mocked(api.get).mockImplementation((url: string, ...rest) => {
      if (url !== "/orders") return get(url, ...rest);
      if (held)
        return Promise.resolve({ data: { success: true, data: [] } } as never);
      held = true;
      return new Promise((resolve) => (answer = () => resolve(unpaid)));
    });
    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: { transactionId: "txn-1" } },
    } as never);
    await vi.advanceTimersByTimeAsync(15_000);

    await wrapper.find(".cursor-pointer").trigger("click");
    await wrapper.get('[data-testid="cash-quick-exact"]').trigger("click");
    await wrapper.get('[data-testid="pay-btn"]').trigger("click");
    await flushPromises();
    answer();
    await flushPromises();

    expect(
      wrapper.get('[data-testid="cashier-pending-orders"]').text(),
    ).not.toContain("ORD-206");
    wrapper.unmount();
    vi.useRealTimers();
  });

  describe("owner checkout fixes", () => {
    const override = (extra: (url: string) => unknown) => {
      const base = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (url: string, ...rest) => {
        const answer = extra(url);
        return answer === undefined
          ? base(url, ...rest)
          : ({ data: { success: true, data: answer } } as never);
      });
    };
    const twoRegisters = (openIds: string[]) =>
      override((url) => {
        if (url === "/pos/registers")
          return [
            { id: "register-1", name: "One", isActive: true },
            { id: "register-2", name: "Two", isActive: true },
          ];
        const id = url.match(/shifts\/current\/(.+)$/)?.[1];
        if (id) return openIds.includes(id) ? { id: `shift-of-${id}` } : null;
        return undefined;
      });
    const mountView = async () => {
      const wrapper = mount(CashierView, { global });
      await flushPromises();
      return wrapper;
    };
    beforeEach(() => localStorage.clear());

    it("pays into the register whose shift is open, not the first one", async () => {
      twoRegisters(["register-2"]);
      vi.mocked(api.post).mockResolvedValue({
        data: { success: true, data: {} },
      } as never);
      const wrapper = await mountView();
      await checkout(wrapper);

      expect(api.post).toHaveBeenCalledWith(
        "/payments",
        expect.objectContaining({
          registerId: "register-2",
          shiftId: "shift-of-register-2",
        }),
        expect.any(Object),
      );
    });

    it("waits for a choice between two open registers, and remembers it", async () => {
      twoRegisters(["register-1", "register-2"]);
      const wrapper = await mountView();
      await wrapper.find(".cursor-pointer").trigger("click");
      expect(
        wrapper.get('[data-testid="pay-btn"]').attributes("disabled"),
      ).toBeDefined();

      await wrapper
        .get('[data-testid="cashier-register-select"]')
        .setValue("register-2");

      expect(wrapper.get('[data-testid="cashier-shift"]').text()).toContain(
        "Two",
      );
      expect(localStorage.getItem("cashier:register:restaurant-1")).toBe(
        "register-2",
      );
    });

    const pendingRefund = {
      id: "refund-1",
      orderNumber: "ORD-9",
      amount: 40,
      refundMethod: "cash",
      reasonCode: "wrong_order",
      requestedBy: "Cashier A",
      requestedAt: "2026-08-18T10:00:00.000Z",
      shiftClosed: false,
    };

    it("lists a waiting refund and approves it only after asking", async () => {
      let pending = [pendingRefund];
      override((url) => (url === "/pos/refunds/pending" ? pending : undefined));
      vi.mocked(api.post).mockImplementation(async () => {
        pending = [];
        return { data: { success: true } } as never;
      });
      const wrapper = await mountView();
      expect(wrapper.get('[data-testid="pending-refunds"]').text()).toContain(
        "ORD-9",
      );

      confirmDialog.mockResolvedValueOnce(false);
      await wrapper
        .get('[data-testid="approve-refund-refund-1"]')
        .trigger("click");
      await flushPromises();
      expect(api.post).not.toHaveBeenCalled();

      confirmDialog.mockResolvedValueOnce(true);
      await wrapper
        .get('[data-testid="approve-refund-refund-1"]')
        .trigger("click");
      await flushPromises();
      expect(api.post).toHaveBeenCalledWith(
        "/pos/refunds/refund-1/approve",
        {},
      );
      expect(wrapper.find('[data-testid="pending-refunds"]').exists()).toBe(
        false,
      );
    });

    it("names the register that must open before a cash refund is paid", async () => {
      override((url) =>
        url === "/pos/refunds/pending"
          ? [{ ...pendingRefund, shiftClosed: true, registerName: "Bar" }]
          : undefined,
      );
      vi.mocked(api.post).mockRejectedValueOnce({
        response: {
          status: 400,
          data: { success: false, error: { code: "SHIFT_REQUIRED" } },
        },
      });
      confirmDialog.mockResolvedValueOnce(true);
      const wrapper = await mountView();
      await wrapper
        .get('[data-testid="approve-refund-refund-1"]')
        .trigger("click");
      await flushPromises();

      expect(toast.error).toHaveBeenLastCalledWith(
        "cashier.pendingRefunds.needsShift",
      );
      expect(wrapper.find('[data-testid="pending-refunds"]').exists()).toBe(
        true,
      );
    });

    it("removes a discount, and keeps the dialog open when that fails", async () => {
      override((url) =>
        url === "/orders"
          ? [
              {
                id: "o1",
                orderNumber: "ORD-1",
                status: "ready",
                paymentStatus: "pending",
                subtotal: 100,
                totalAmount: 90,
                discountAmount: 10,
                items: [],
              },
            ]
          : undefined,
      );
      vi.mocked(api.post).mockRejectedValueOnce(new Error("offline"));
      const wrapper = await mountView();
      await wrapper.find(".cursor-pointer").trigger("click");
      await wrapper
        .findAll("button")
        .find((b) => b.text() === "cashier.applyDiscount")!
        .trigger("click");

      await wrapper.get('[data-testid="remove-discount"]').trigger("click");
      await flushPromises();

      expect(api.post).toHaveBeenCalledWith(
        "/orders/o1/discount",
        expect.objectContaining({ discountPercent: 0 }),
      );
      expect(wrapper.get('[data-testid="discount-error"]').text()).toBe(
        "cashier.discountFailed",
      );
    });

    it("pays on Enter in the received amount once it covers the bill", async () => {
      vi.mocked(api.post).mockResolvedValue({
        data: { success: true, data: {} },
      } as never);
      const wrapper = await mountView();
      await wrapper.find(".cursor-pointer").trigger("click");
      const input = wrapper.get('[data-testid="received-amount"]');
      await input.trigger("keydown.enter");
      expect(api.post).not.toHaveBeenCalled();

      await input.setValue(100);
      await input.trigger("keydown.enter");
      await flushPromises();
      expect(api.post).toHaveBeenCalledWith(
        "/payments",
        expect.objectContaining({ amount: 100 }),
        expect.any(Object),
      );
    });

    it("carries the counted cash from the report into the close dialog", async () => {
      const wrapper = await mountView();
      await wrapper
        .get('[data-testid="cashier-open-shift-report"]')
        .trigger("click");
      await flushPromises();
      await wrapper.get("#report-actual-cash").setValue(240);
      await wrapper
        .get('[data-testid="cashier-open-end-shift"]')
        .trigger("click");

      expect(
        (
          wrapper.get('[data-testid="cashier-ending-cash-amount"]')
            .element as HTMLInputElement
        ).value,
      ).toBe("240");
    });

    it("finds an order typed in lower case and fills in a full refund", async () => {
      override((url) => {
        if (url !== "/orders") return undefined;
        return [
          { orderNumber: "ORD-55", totalAmount: 999 },
          { orderNumber: "ORD-5", totalAmount: 120, refundAmount: 20 },
        ];
      });
      const wrapper = await mountView();
      await wrapper.get('[data-testid="cashier-open-refund"]').trigger("click");
      await wrapper
        .get('[data-testid="cashier-refund-order-number"]')
        .setValue("ord-5");
      await flushPromises();
      // The server finds an order by id only, or by number through the search.
      expect(api.get).toHaveBeenCalledWith(
        "/orders",
        expect.objectContaining({ search: "ord-5" }),
      );
      await wrapper.get("#refund-type").setValue("full");
      await flushPromises();

      expect(
        (
          wrapper.get('[data-testid="cashier-refund-amount"]')
            .element as HTMLInputElement
        ).value,
      ).toBe("100");
    });
  });
});
