// @vitest-environment jsdom

import { flushPromises, mount, config } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import POSManagementView from "./POSManagementView.vue";
import CouponFormModal from "@/components/coupons/CouponFormModal.vue";
import { api } from "@/services/api";
import { posService } from "@/services/posService";

// locale is not decoration here: the view formats timestamps through
// useDateFormatter, which reads locale.value to pick a date format. A mock
// returning only `t` makes that read throw as soon as a date is rendered.
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: ref("zh-TW"),
  }),
}));

import {
  clearRestaurantCurrency,
  setRestaurantCurrency,
} from "@/composables/useCurrency";

vi.mock("@/composables/useCurrency", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/composables/useCurrency")>();
  return {
    ...actual,
    useCurrency: () => ({
      ...actual.useCurrency(),
      currencySymbol: "$",
      formatPrice: (value: number) => `$${value.toFixed(2)}`,
    }),
  };
});

const access = vi.hoisted(() => ({ role: 1, coupons: true }));
vi.mock("@makanmasak/shared/stores/moduleAccess", () => ({
  useModuleAccessStore: () => ({
    isLoaded: true,
    effectiveModules: { coupons: access.coupons },
  }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    restaurantId: "restaurant-1",
    user: { id: 7, role: access.role },
  }),
}));

vi.mock("@/services/api", () => ({
  apiClient: {
    get: (...args: unknown[]) => api.get(...(args as [string])),
    post: (...args: unknown[]) => api.post(...(args as [string, unknown])),
    put: (...args: unknown[]) => api.put(...(args as [string, unknown])),
    delete: (...args: unknown[]) => api.delete(...(args as [string])),
  },
  unwrapApiData: (response: { data: { data: unknown } }) => response.data.data,
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
  unwrapApiList: (payload: unknown) => payload,
  unwrapApiPayload: (payload: unknown) => payload,
}));

// The instance is callable (toast(content, options)) as well as having helpers.
const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
);
vi.mock("vue-toastification", () => ({ useToast: () => toast }));

vi.mock("@/services/posService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/posService")>();
  return {
    ...actual,
    posService: { ...actual.posService, payMarketCheckout: vi.fn() },
  };
});

// Dialogs teleport to <body>; keep them inside the wrapper.
config.global.stubs = { teleport: true };

describe("POSManagementView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    access.role = 1;
    access.coupons = true;
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/pos/registers") {
        return {
          data: {
            success: true,
            data: [
              {
                id: "register-1",
                name: "Main Register",
                // This is the actual API contract: a configured register
                // has no fabricated currentBalance field.
                isActive: true,
                currentShiftId: "shift-1",
                updatedAt: "2026-06-01T10:00:00.000Z",
                location: "Front",
              },
            ],
          },
        } as never;
      }
      if (url === "/pos/shifts/current/register-1") {
        return {
          data: {
            success: true,
            data: {
              id: "shift-1",
              name: "Morning",
              startedAt: "2026-06-01T08:00:00.000Z",
              registerId: "register-1",
              operatorId: 7,
              startAmount: 500,
              expectedAmount: 550,
              totalSales: 120,
              totalTransactions: 4,
              status: "active",
            },
          },
        } as never;
      }
      if (url === "/pos/promotions")
        return {
          data: {
            success: true,
            data: {
              promotions: [
                {
                  id: 1,
                  code: "LUNCH10",
                  name: "Lunch discount",
                  description: "Electronic coupon",
                  discountType: "percentage",
                  discountValue: 10,
                  minOrderAmount: 0,
                  usedCount: 0,
                  validFrom: "2020-01-01T00:00:00Z",
                  validTo: "2099-01-01T00:00:00Z",
                  isActive: true,
                  isVisible: true,
                },
              ],
              pagination: { page: 1, pages: 1 },
            },
          },
        } as never;
      if (url === "/pos/reports/daily") {
        return {
          data: {
            success: true,
            data: {
              summary: {
                totalSales: 120,
                totalOrders: 4,
                totalRefundAmount: 0,
                avgOrderValue: 30,
              },
              shifts: [
                {
                  id: "shift-1",
                  registerId: "register-1",
                  totalSalesCents: 12000,
                  totalTransactions: 4,
                },
                {
                  id: "other",
                  registerId: "register-2",
                  totalSalesCents: 987900,
                  totalTransactions: 95,
                },
              ],
            },
          },
        } as never;
      }
      if (url === "/pos/shifts/shift-1/cash-movements") {
        return {
          data: {
            success: true,
            data: {
              movements: [
                {
                  id: "movement-1",
                  registerId: "register-1",
                  type: "cash_out",
                  amountCents: 1250,
                  description: "Drawer withdrawal",
                  recordedBy: "7",
                  createdAt: "2026-06-01T09:00:00Z",
                },
              ],
              pagination: { page: 1, limit: 20, hasMore: false },
            },
          },
        } as never;
      }
      return { data: { success: true, data: null } } as never;
    });
    vi.mocked(posService.payMarketCheckout).mockResolvedValue({
      checkout: { id: "checkout-1", paymentStatus: "paid" },
      payment: {
        status: "paid",
        method: "pos_card",
        totalAmountCents: 20000,
        paidAmountCents: 20000,
      },
    });
  });

  it("starts the promotions request together with the register list", async () => {
    const base = vi.mocked(api.get).getMockImplementation()!;
    let releaseRegisters!: () => void;
    const gate = new Promise<void>((resolve) => (releaseRegisters = resolve));
    vi.mocked(api.get).mockImplementation(async (url: string, ...a) => {
      if (url === "/pos/registers") await gate;
      return base(url, ...a);
    });
    const wrapper = mount(POSManagementView);
    await Promise.resolve();
    await Promise.resolve();
    const issued = vi.mocked(api.get).mock.calls.map(([url]) => url);
    expect(issued).toContain("/pos/registers");
    expect(issued).toContain("/pos/promotions");
    releaseRegisters();
    await flushPromises();
    wrapper.unmount();
  });

  it("starts the shift and the daily report together when a register is picked", async () => {
    const base = vi.mocked(api.get).getMockImplementation()!;
    const wrapper = mount(POSManagementView);
    await flushPromises();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.mocked(api.get).mockImplementation(async (url: string, ...a) => {
      if (url === "/pos/shifts/current/register-1") await gate;
      return base(url, ...a);
    });
    vi.mocked(api.get).mockClear();
    const vm = wrapper.vm as unknown as {
      selectRegister: (r: unknown) => Promise<void>;
      registers: unknown[];
    };
    const pick = vm.selectRegister(vm.registers[0]);
    await Promise.resolve();
    await Promise.resolve();
    const issued = vi.mocked(api.get).mock.calls.map(([url]) => url);
    expect(issued).toContain("/pos/shifts/current/register-1");
    expect(issued).toContain("/pos/reports/daily");
    await flushPromises();
    expect(wrapper.find('[data-testid="pos-register-loading"]').exists()).toBe(
      true,
    );
    release();
    await pick;
    await flushPromises();
    expect(wrapper.find('[data-testid="pos-register-loading"]').exists()).toBe(
      false,
    );
    wrapper.unmount();
  });

  it("loads the selected register totals, drawer balance and real cash movement envelope without unsupported requests", async () => {
    const wrapper = mount(POSManagementView);
    await flushPromises();
    const paths = vi.mocked(api.get).mock.calls.map(([url]) => url);
    expect(paths).not.toContain("/pos/registers/register-1/stats/daily");
    expect(paths).toContain("/pos/reports/daily");
    expect(paths).toContain("/pos/shifts/shift-1/cash-movements");
    expect(wrapper.text()).toContain("$120.00");
    expect(wrapper.text()).toContain("$550.00");
    expect(wrapper.text()).toContain("Drawer withdrawal");
    expect(wrapper.text()).toContain("-$12.50");
    expect(wrapper.text()).not.toContain("$9999.00");

    wrapper.unmount();
  });

  it("calls a running shift in progress even when it has no name, and only an absent one not started", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      const response = (await get(...args)) as {
        data: { data: Record<string, unknown> | null };
      };
      if (args[0] === "/pos/shifts/current/register-1" && response.data.data) {
        return {
          data: { success: true, data: { ...response.data.data, name: "" } },
        } as never;
      }
      return response as never;
    });
    const wrapper = mount(POSManagementView);
    await flushPromises();

    expect(wrapper.text()).toContain("pos.shiftActive");
    expect(wrapper.text()).not.toContain("pos.notStarted");

    wrapper.unmount();
  });

  it("clears the previous register's shift, transactions and totals when selecting an idle register", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      const response = await get(...args);
      if (args[0] === "/pos/registers") {
        (response.data.data as unknown[]).push({
          id: "register-2",
          name: "Idle Register",
          isActive: true,
        });
      }
      if (args[0] === "/pos/reports/daily") {
        if (
          (args[1] as { params?: { registerId?: string } })?.params
            ?.registerId === "register-2"
        )
          Object.assign(response.data.data as object, {
            summary: { totalSales: 0, totalOrders: 0, avgOrderValue: 0 },
            shifts: [],
          });
        else
          (response.data.data as { shifts: unknown[] }).shifts = [
            {
              id: "shift-1",
              registerId: "register-1",
              totalSalesCents: 12000,
              totalTransactions: 4,
            },
          ];
      }
      return response;
    });
    const wrapper = mount(POSManagementView);
    await flushPromises();
    await wrapper
      .findAll("h3")
      .find((h) => h.text() === "Idle Register")!
      .trigger("click");
    await flushPromises();
    expect(wrapper.text()).not.toContain("Drawer withdrawal");
    expect(wrapper.text()).not.toContain("$120.00");
    expect(wrapper.find('[data-testid="pos-open-end-shift"]').exists()).toBe(
      false,
    );
    expect(api.get).toHaveBeenCalledWith("/pos/shifts/current/register-2");
    wrapper.unmount();
  });

  // POST /pos/registers is owner/admin only; a cashier clicking Add Register
  // got "Insufficient permissions" and no way forward.
  it("tells a cashier with no register to ask the owner instead of offering Add Register", async () => {
    access.role = 4;
    const defaultGet = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, ...rest) =>
      url === "/pos/registers"
        ? ({ data: { success: true, data: [] } } as never)
        : defaultGet(url, ...rest),
    );
    const wrapper = mount(POSManagementView);
    await flushPromises();

    expect(wrapper.find('[data-testid="pos-add-register"]').exists()).toBe(
      false,
    );
    expect(wrapper.get('[data-testid="pos-no-register"]').text()).toBe(
      "pos.noRegisterAskOwner",
    );
    wrapper.unmount();
  });

  it("downloads the export as the CSV text itself, with a BOM", async () => {
    const defaultGet = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, ...rest) =>
      url === "/pos/reports/export"
        ? ({ data: "日期,總訂單\n2026-06-01,3" } as never)
        : defaultGet(url, ...rest),
    );
    const createObjectURL = vi.fn((_blob: Blob) => "blob:x");
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const wrapper = mount(POSManagementView);
    await flushPromises();

    await wrapper
      .get('[data-testid="pos-export-transactions"]')
      .trigger("click");
    await flushPromises();

    expect(createObjectURL).toHaveBeenCalledOnce();
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(createObjectURL.mock.calls[0][0]);
    });
    expect([...new Uint8Array(bytes).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe("日期,總訂單\n2026-06-01,3");
    wrapper.unmount();
  });

  it("tells the user when the export fails", async () => {
    const defaultGet = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string, ...rest) => {
      if (url === "/pos/reports/export") throw new Error("boom");
      return defaultGet(url, ...rest);
    });
    const wrapper = mount(POSManagementView);
    await flushPromises();

    await wrapper
      .get('[data-testid="pos-export-transactions"]')
      .trigger("click");
    await flushPromises();

    expect(toast.error).toHaveBeenCalledOnce();
    wrapper.unmount();
  });

  it("hides the export from a cashier, whom the API refuses", async () => {
    access.role = 4;
    const wrapper = mount(POSManagementView);
    await flushPromises();

    expect(
      wrapper.find('[data-testid="pos-export-transactions"]').exists(),
    ).toBe(false);
    wrapper.unmount();
  });

  it("offers Add Register to the owner", async () => {
    const wrapper = mount(POSManagementView);
    await flushPromises();

    expect(wrapper.find('[data-testid="pos-add-register"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="pos-no-register"]').exists()).toBe(
      false,
    );
    wrapper.unmount();
  });

  it("shows usable electronic coupon codes to cashiers without management controls", async () => {
    access.role = 4;
    const wrapper = mount(POSManagementView);
    await flushPromises();
    expect(wrapper.text()).toContain("LUNCH10");
    expect(wrapper.text()).not.toContain("pos.promotionManagement");
    wrapper.unmount();
  });

  it("does not request promotions when the coupon module is unavailable", async () => {
    access.coupons = false;
    const wrapper = mount(POSManagementView);
    await flushPromises();
    expect(vi.mocked(api.get).mock.calls.map(([url]) => url)).not.toContain(
      "/pos/promotions",
    );
    wrapper.unmount();
  });

  it("edits, creates and deletes electronic promotions with the shared coupon form", async () => {
    vi.mocked(api.put).mockResolvedValue({
      data: { success: true, data: {} },
    } as never);
    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: {} },
    } as never);
    vi.mocked(api.delete).mockResolvedValue({
      data: { success: true },
    } as never);
    const wrapper = mount(POSManagementView);
    await flushPromises();
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "pos.promotionManagement")!
      .trigger("click");
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "pos.edit")!
      .trigger("click");
    const form = wrapper.getComponent(CouponFormModal);
    expect(form.props("coupon")?.code).toBe("LUNCH10");
    const input = {
      code: "LUNCH20",
      name: "Updated lunch",
      description: "Electronic",
      discountType: "fixed" as const,
      discountValue: 20,
      minOrderAmount: 100,
      validFrom: "2026-09-01T00:00:00Z",
      validTo: "2026-10-31T00:00:00Z",
      isActive: true,
      isVisible: true,
    };
    form.vm.$emit("save", input);
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith("/pos/promotions/1", input);
    expect(wrapper.findComponent(CouponFormModal).exists()).toBe(false);
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "pos.addPromotion")!
      .trigger("click");
    // A platform admin has no shop of their own, only the one they manage; its
    // coupons are the only ones the new coupon may exclude.
    expect(wrapper.getComponent(CouponFormModal).props("restaurantId")).toBe(
      "restaurant-1",
    );
    wrapper.getComponent(CouponFormModal).vm.$emit("save", input);
    await flushPromises();
    expect(api.post).toHaveBeenCalledWith("/pos/promotions", {
      ...input,
      restaurantId: "restaurant-1",
    });
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "common.delete")!
      .trigger("click");
    useConfirmModal().close(true);
    await flushPromises();
    expect(api.delete).toHaveBeenCalledWith("/pos/promotions/1");
    wrapper.unmount();
  });

  it("returns to the valid promotion page after deleting the last item", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    let deleted = false;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      const response = await get(...args);
      if (args[0] === "/pos/promotions") {
        const page = (args[1] as { params: { page: number } }).params.page;
        const data = response.data.data as {
          promotions: unknown[];
          pagination: { page: number; pages: number };
        };
        data.pagination = { page, pages: deleted ? 1 : 2 };
        if (page === 2 && deleted) data.promotions = [];
      }
      return response;
    });
    vi.mocked(api.delete).mockImplementation(async () => {
      deleted = true;
      return { data: { success: true } } as never;
    });
    const wrapper = mount(POSManagementView);
    await flushPromises();
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "pos.promotionManagement")!
      .trigger("click");
    await wrapper.get('[data-testid="pos-promotions-next"]').trigger("click");
    await flushPromises();
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "common.delete")!
      .trigger("click");
    useConfirmModal().close(true);
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/pos/promotions", {
      params: { page: 1, restaurantId: "restaurant-1" },
    });
    expect(wrapper.text()).toContain("LUNCH10");
    wrapper.unmount();
  });

  it("pays a market checkout through the selected register and active shift", async () => {
    const wrapper = mount(POSManagementView);
    await flushPromises();

    await wrapper
      .get('[data-testid="pos-market-checkout-id"]')
      .setValue("checkout-1");
    await wrapper
      .get('[data-testid="pos-market-checkout-payment-method"]')
      .setValue("card");
    await wrapper
      .get('[data-testid="pos-market-checkout-pay"]')
      .trigger("click");
    await flushPromises();

    expect(posService.payMarketCheckout).toHaveBeenCalledWith({
      checkoutId: "checkout-1",
      registerId: "register-1",
      shiftId: "shift-1",
      paymentMethod: "card",
    });
    expect(wrapper.text()).not.toContain("NaN");
  });

  it.each([
    ["TWD", "1", "0"],
    ["MYR", "0.01", "0.00"],
  ] as const)(
    "steps the quick-payment amount by the %s unit",
    async (code, step, placeholder) => {
      setRestaurantCurrency(code);
      const wrapper = mount(POSManagementView);
      await flushPromises();

      const amount = wrapper.get('[data-testid="pos-quick-payment-amount"]');
      expect(amount.attributes("step")).toBe(step);
      expect(amount.attributes("placeholder")).toBe(placeholder);
      wrapper.unmount();
      clearRestaurantCurrency();
    },
  );

  it("says the registers could not be loaded and offers a retry", async () => {
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      if (args[0] === "/pos/registers") throw new Error("offline");
      return get(...args);
    });
    const wrapper = mount(POSManagementView);
    await flushPromises();
    expect(wrapper.text()).toContain("pos.registersLoadFailed");
    expect(wrapper.findAll(".ui-stat-value").map((v) => v.text())).toEqual([
      "–",
      "–",
      "–",
      "–",
    ]);
    expect(wrapper.text()).not.toContain("pos.noTransactions");
    expect(wrapper.text()).not.toContain("pos.notStarted");

    vi.mocked(api.get).mockImplementation(get);
    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();
    expect(wrapper.text()).not.toContain("pos.registersLoadFailed");
    // As on a first load that works: the active register is picked.
    expect(wrapper.text()).toContain("$120.00");
    wrapper.unmount();
  });

  it("does not offer a new shift, zero sales or 'no transactions' while those did not load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (...args) => {
      if (/shifts|reports|promotions/.test(args[0])) throw new Error("offline");
      return get(...args);
    });
    const wrapper = mount(POSManagementView);
    await flushPromises();
    expect(wrapper.text()).toContain("cashier.shiftLoadFailed");
    expect(wrapper.find('[data-testid="pos-start-shift"]').exists()).toBe(
      false,
    );
    expect(wrapper.text()).not.toContain("pos.noShift");
    expect(wrapper.text()).not.toContain("$0.00");
    expect(wrapper.text()).not.toContain("pos.noTransactions");
    expect(wrapper.text()).not.toContain("pos.noPromotions");

    // The page's refresh reads the register again, not only the list of them.
    vi.mocked(api.get).mockImplementation(get);
    await wrapper.get('[data-testid="pos-reload"]').trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("$120.00");
    expect(wrapper.text()).toContain("Drawer withdrawal");
    expect(wrapper.text()).toContain("LUNCH10");
    expect(wrapper.find('[data-testid="pos-open-end-shift"]').exists()).toBe(
      true,
    );
    wrapper.unmount();
  });

  it("requires an entered drawer count before ending the active shift", async () => {
    const wrapper = mount(POSManagementView);
    await flushPromises();

    await wrapper.get('[data-testid="pos-open-end-shift"]').trigger("click");
    expect(
      wrapper
        .get('[data-testid="pos-confirm-end-shift"]')
        .attributes("disabled"),
    ).toBeDefined();

    await wrapper.get('[data-testid="pos-ending-cash-amount"]').setValue(1130);
    expect(wrapper.get('[data-testid="pos-counted-cash"]').text()).toContain(
      "1130",
    );
    await wrapper
      .get('[data-testid="pos-confirm-end-shift"]')
      .trigger("submit");
    await flushPromises();

    expect(api.post).toHaveBeenCalledWith("/pos/shifts/shift-1/end", {
      actualAmount: 1130,
    });
  });

  describe("register actions", () => {
    const reg = (id: string, name: string) => ({
      id,
      name,
      isActive: true,
      location: "Front",
      updatedAt: "2026-06-01T10:00:00.000Z",
    });
    const mockRegisters = (list: ReturnType<typeof reg>[]) => {
      const base = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (url: string, ...a) => {
        if (url === "/pos/registers")
          return { data: { success: true, data: list } } as never;
        if (url.startsWith("/pos/shifts/current/"))
          return { data: { success: true, data: null } } as never;
        return base(url, ...a);
      });
    };

    it("tells the owner to pick a register when several exist and none is selected", async () => {
      mockRegisters([reg("r1", "One"), reg("r2", "Two")]);
      const wrapper = mount(POSManagementView);
      await flushPromises();
      (wrapper.vm as unknown as { currentRegister: unknown }).currentRegister =
        null;
      await wrapper.get('[data-testid="pos-start-shift"]').trigger("click");
      await flushPromises();
      expect(toast.warning).toHaveBeenCalledWith("pos.selectRegisterFirst");
      expect(
        wrapper.find('[data-testid="pos-confirm-start-shift"]').exists(),
      ).toBe(false);
      wrapper.unmount();
    });

    // Seen on production: the page defaulted to a deactivated register and then
    // offered to open a shift on it.
    it("never defaults to a deactivated register or opens a shift on one", async () => {
      mockRegisters([{ ...reg("r-off", "Off"), isActive: false }]);
      const wrapper = mount(POSManagementView);
      await flushPromises();

      expect(
        (wrapper.vm as unknown as { currentRegister: unknown }).currentRegister,
      ).toBeNull();
      await wrapper.get('[data-testid="pos-start-shift"]').trigger("click");
      await flushPromises();
      expect(toast.warning).toHaveBeenCalledWith("pos.selectRegisterFirst");
      expect(
        wrapper.find('[data-testid="pos-confirm-start-shift"]').exists(),
      ).toBe(false);
      wrapper.unmount();
    });

    it("auto-selects the only active register and opens the shift dialog", async () => {
      mockRegisters([reg("r1", "One")]);
      const wrapper = mount(POSManagementView);
      await flushPromises();
      (wrapper.vm as unknown as { currentRegister: unknown }).currentRegister =
        null;
      await wrapper.get('[data-testid="pos-start-shift"]').trigger("click");
      await flushPromises();
      expect(toast.warning).not.toHaveBeenCalled();
      expect(
        wrapper.find('[data-testid="pos-confirm-start-shift"]').exists(),
      ).toBe(true);
      wrapper.unmount();
    });

    it("selects a newly created register and ignores a second confirm while in flight", async () => {
      mockRegisters([reg("r1", "One")]);
      const wrapper = mount(POSManagementView);
      await flushPromises();
      let created = false;
      const base = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (url: string, ...a) =>
        url === "/pos/registers" && created
          ? ({
              data: {
                success: true,
                data: [reg("r1", "One"), reg("r2", "Two")],
              },
            } as never)
          : base(url, ...a),
      );
      vi.mocked(api.post).mockImplementation(async () => {
        created = true;
        return { data: { success: true, data: { id: "r2" } } } as never;
      });
      await wrapper.get('[data-testid="pos-add-register"]').trigger("click");
      await wrapper.get('[data-testid="pos-register-name"]').setValue("Two");
      const confirm = wrapper.get(
        '[data-testid="pos-confirm-create-register"]',
      );
      await confirm.trigger("submit");
      await confirm.trigger("submit");
      await flushPromises();
      const posts = vi
        .mocked(api.post)
        .mock.calls.filter(([url]) => url === "/pos/registers");
      expect(posts).toHaveLength(1);
      expect(
        (wrapper.vm as unknown as { currentRegister: { id: string } })
          .currentRegister.id,
      ).toBe("r2");
      wrapper.unmount();
    });

    it("says a shift failure in our own words, never the server's", async () => {
      mockRegisters([reg("r1", "One")]);
      vi.mocked(api.post).mockRejectedValue(
        Object.assign(new Error("Request failed"), {
          response: {
            status: 409,
            data: {
              success: false,
              error: { code: "SHIFT_OPEN", message: "Shift already open" },
            },
          },
        }),
      );
      const wrapper = mount(POSManagementView);
      await flushPromises();
      await wrapper.get('[data-testid="pos-start-shift"]').trigger("click");
      await wrapper
        .get('[data-testid="pos-confirm-start-shift"]')
        .trigger("submit");
      await flushPromises();
      expect(toast.error).toHaveBeenCalledWith("pos.alerts.operationFailed");
      wrapper.unmount();
    });

    it("opens the shift from the start response in one round, without re-reading it", async () => {
      mockRegisters([reg("r1", "One")]);
      const wrapper = mount(POSManagementView);
      await flushPromises();
      vi.mocked(api.post).mockResolvedValue({
        data: {
          success: true,
          data: {
            id: "shift-new",
            startedAt: "2026-06-02T08:00:00.000Z",
            registerId: "r1",
            startAmount: 300,
            status: "active",
          },
        },
      } as never);
      vi.mocked(api.get).mockClear();

      await wrapper.get('[data-testid="pos-start-shift"]').trigger("click");
      await flushPromises();
      await wrapper
        .get('[data-testid="pos-confirm-start-shift"]')
        .trigger("submit");
      await flushPromises();

      const vm = wrapper.vm as unknown as {
        currentShift: { id: string } | null;
      };
      expect(vm.currentShift?.id).toBe("shift-new");
      const reads = vi.mocked(api.get).mock.calls.map(([url]) => url);
      expect(reads).not.toContain("/pos/shifts/current/r1");
      expect(reads).not.toContain("/pos/shifts/shift-new/cash-movements");
      expect(
        wrapper.find('[data-testid="pos-confirm-start-shift"]').exists(),
      ).toBe(false);
      wrapper.unmount();
    });

    it("sends one start-shift request for a double tap", async () => {
      mockRegisters([reg("r1", "One")]);
      const wrapper = mount(POSManagementView);
      await flushPromises();
      let finish!: (value: unknown) => void;
      vi.mocked(api.post).mockImplementation(
        () => new Promise((resolve) => (finish = resolve)) as never,
      );
      await wrapper.get('[data-testid="pos-start-shift"]').trigger("click");
      await flushPromises();
      const confirm = wrapper.get('[data-testid="pos-confirm-start-shift"]');
      await confirm.trigger("submit");
      await confirm.trigger("submit");
      expect(
        vi
          .mocked(api.post)
          .mock.calls.filter(([u]) => u === "/pos/shifts/start"),
      ).toHaveLength(1);
      expect(confirm.attributes("disabled")).toBeDefined();
      finish({ data: { success: true, data: null } });
      await flushPromises();
      wrapper.unmount();
    });

    it("deactivates at once with an Undo that re-activates", async () => {
      mockRegisters([reg("r1", "One")]);
      const wrapper = mount(POSManagementView);
      await flushPromises();
      vi.mocked(api.post).mockResolvedValue({
        data: { success: true, data: null },
      } as never);

      await wrapper.get('[data-testid="pos-deactivate-r1"]').trigger("click");
      await flushPromises();

      const vm = wrapper.vm as unknown as {
        registers: Array<{ id: string; status: string }>;
      };
      expect(vm.registers[0].status).toBe("inactive");
      expect(api.post).toHaveBeenCalledWith("/pos/registers/r1/deactivate");
      const content = toast.mock.calls[0][0] as {
        listeners: { undo: () => void };
      };
      content.listeners.undo();
      await flushPromises();
      expect(api.post).toHaveBeenCalledWith("/pos/registers/r1/activate");
      expect(vm.registers[0].status).toBe("active");
      wrapper.unmount();
    });
  });

  it("keeps the register panel while it re-reads after a payment", async () => {
    const wrapper = mount(POSManagementView);
    await flushPromises();
    vi.mocked(api.get).mockImplementation(() => new Promise(() => {}) as never);

    await wrapper
      .get('[data-testid="pos-market-checkout-id"]')
      .setValue("checkout-1");
    await wrapper
      .get('[data-testid="pos-market-checkout-pay"]')
      .trigger("click");
    await flushPromises();

    expect(toast.success).toHaveBeenCalledWith("cashier.alerts.paymentSuccess");
    expect(wrapper.text()).toContain("Morning");
    expect(wrapper.text()).toContain("Drawer withdrawal");
    expect(wrapper.text()).toContain("$120.00");
    wrapper.unmount();
  });

  it("pauses a promotion at once, and restores it if the server refuses", async () => {
    let refuse!: (reason: Error) => void;
    vi.mocked(api.put).mockReturnValue(
      new Promise((_resolve, reject) => (refuse = reject)) as never,
    );
    const wrapper = mount(POSManagementView);
    await flushPromises();
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "pos.promotionManagement")!
      .trigger("click");
    const row = () => wrapper.get('[data-testid="pos-promotion"]');

    await row()
      .findAll("button")
      .find((b) => b.text() === "pos.pause")!
      .trigger("click");
    expect(row().text()).toContain("pos.paused");

    refuse(new Error("offline"));
    await flushPromises();
    expect(row().text()).toContain("pos.enabled");
    expect(toast.error).toHaveBeenCalled();
    wrapper.unmount();
  });

  describe("owner fixes", () => {
    const deactivate = async (code: string) => {
      vi.mocked(api.post).mockRejectedValue(
        Object.assign(new Error("Request failed"), {
          response: { status: 409, data: { success: false, error: { code } } },
        }),
      );
      const wrapper = mount(POSManagementView);
      await flushPromises();
      await wrapper
        .get('[data-testid="pos-deactivate-register-1"]')
        .trigger("click");
      await flushPromises();
      return wrapper;
    };

    it("explains why a register with an open shift stays on", async () => {
      const wrapper = await deactivate("REGISTER_HAS_OPEN_SHIFT");

      expect(toast.error).toHaveBeenCalledWith("pos.registerHasOpenShift");
      wrapper.unmount();
    });

    it("asks before paying out more than the drawer should hold", async () => {
      const base = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (url: string, ...rest) =>
        url === "/pos/shifts/shift-1/report"
          ? ({
              data: {
                success: true,
                data: {
                  reportData: {
                    shift: { id: "shift-1" },
                    summary: { expectedCashAmount: 550 },
                    breakdown: {},
                    orderStats: {},
                  },
                },
              },
            } as never)
          : base(url, ...rest),
      );
      const wrapper = mount(POSManagementView);
      await flushPromises();
      await wrapper
        .findAll("button")
        .find((b) => b.text() === "pos.cashManagement")!
        .trigger("click");
      await flushPromises();
      await wrapper.get("#cash-movement-type").setValue("cash_out");
      await wrapper.get("#cash-movement-amount").setValue(9000);
      await wrapper.get("#cash-movement-description").setValue("supplies");
      await wrapper.get("#cash-movement-type").trigger("submit");
      await flushPromises();

      expect(useConfirmModal().modalState.value?.message).toBe(
        "pos.cashOutOverMessage",
      );
      useConfirmModal().close(false);
      await flushPromises();
      expect(api.post).not.toHaveBeenCalled();
      wrapper.unmount();
    });

    it("dashes the counts it has not read and names a closing count", async () => {
      const base = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (url: string, ...rest) => {
        if (url === "/pos/registers")
          return {
            data: {
              success: true,
              data: [
                { id: "register-1", name: "One", isActive: true },
                { id: "register-2", name: "Two", isActive: true },
              ],
            },
          } as never;
        if (url === "/pos/shifts/shift-1/cash-movements")
          return {
            data: {
              success: true,
              data: {
                movements: [
                  {
                    id: "m1",
                    type: "closing",
                    amountCents: 100,
                    description: "",
                    createdAt: "2026-06-01T09:00:00.000Z",
                  },
                ],
              },
            },
          } as never;
        return base(url, ...rest);
      });
      const wrapper = mount(POSManagementView);
      await flushPromises();

      expect(wrapper.text()).toContain("pos.todayTransactions —");
      expect(wrapper.text()).toContain("pos.transactionType.closing");
      wrapper.unmount();
    });

    it("says what a drawer count does", async () => {
      const wrapper = mount(POSManagementView);
      await flushPromises();
      await wrapper
        .findAll("button")
        .find((b) => b.text() === "pos.cashManagement")!
        .trigger("click");
      await flushPromises();
      await wrapper.get("#cash-movement-type").setValue("count");

      expect(wrapper.find('[data-testid="pos-count-hint"]').exists()).toBe(
        true,
      );
      wrapper.unmount();
    });

    it("holds the report button while the report is being made", async () => {
      const base = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (url: string, ...rest) =>
        url === "/pos/shifts/shift-1/report"
          ? (new Promise(() => {}) as never)
          : base(url, ...rest),
      );
      const wrapper = mount(POSManagementView);
      await flushPromises();
      const button = wrapper.get('[data-testid="pos-generate-report"]');
      await button.trigger("click");

      expect(button.attributes("disabled")).toBeDefined();
      wrapper.unmount();
    });
  });
});
