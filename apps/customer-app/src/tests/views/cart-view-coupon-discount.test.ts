import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { reactive, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import CartView from "@/views/CartView.vue";

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const sendOrder = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const cartState = vi.hoisted(() => ({ subtotal: 100, quantity: 1 }));

vi.mock("vue-router", () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: toastError, warning: vi.fn() }),
}));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string) => key,
    currentLanguage: ref("zh-TW"),
  }),
}));
// A formatter that owns its symbol, like the real one does.
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({
    formatPrice: (value: number) => `NT$${value}`,
    currencyCode: ref("TWD"),
  }),
}));
vi.mock("@/stores/cart", () => ({
  useCartStore: () => ({
    isEmpty: false,
    get items() {
      return [
        {
          id: "item",
          menuItem: { id: 42 },
          quantity: reactive(cartState).quantity,
        },
      ];
    },
    get subtotal() {
      return reactive(cartState).subtotal;
    },
    initializeCart: vi.fn(),
    clearCart: vi.fn(),
    updateQuantity: vi.fn(),
    updateItemNotes: vi.fn(),
    removeItem: vi.fn(),
    getItemById: vi.fn(),
  }),
}));
vi.mock("@/services/orderApi", () => ({
  orderApi: { createOrder: vi.fn(), createGuestOrder: vi.fn() },
}));
vi.mock("@/services/api", () => ({
  apiClient: { get: apiGet, post: apiPost },
}));
vi.mock("@/services/menuApi", () => ({
  default: { getRestaurant: vi.fn() },
}));
vi.mock("@tanstack/vue-query", () => ({
  useQuery: () => ({ data: ref({ name: "Demo Restaurant", settings: {} }) }),
  useMutation: () => ({ mutate: sendOrder }),
}));
vi.mock("@/components/CartItemCard.vue", () => ({
  default: { template: "<div />" },
}));

describe("CartView coupon selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reactive(cartState).subtotal = 100;
    reactive(cartState).quantity = 1;
    apiGet.mockResolvedValue([
      {
        id: 1,
        code: "TEN",
        name: "Ten percent",
        discountType: "percentage",
        discountValue: 10,
      },
      {
        id: 2,
        code: "TWENTY",
        name: "Twenty percent",
        discountType: "percentage",
        discountValue: 20,
      },
    ]);
    apiPost.mockImplementation(
      async (_url: string, body: { codes: string[] }) => ({
        valid: true,
        appliedCoupons: body.codes.map((code, i) => ({
          couponId: i + 1,
          code,
          name: code,
          discountAmount: [10, 18, 5][i],
        })),
        discountAmount: [0, 10, 28, 33][body.codes.length],
      }),
    );
  });
  /** The cart page with its coupon dialog open. */
  const render = async () => {
    const wrapper = mount(CartView, {
      props: { restaurantId: "restaurant-1", tableId: 4 },
      attachTo: document.body,
      global: { stubs: { RouterLink: true, teleport: true } },
    });
    await openCoupons(wrapper);
    return wrapper;
  };
  const openCoupons = async (wrapper: VueWrapper) => {
    await wrapper.get('[data-testid="cart-view-coupons"]').trigger("click");
    await flushPromises();
  };
  const dialog = (wrapper: VueWrapper) =>
    wrapper.find('[data-testid="coupon-dialog"]');
  const enterCode = async (wrapper: VueWrapper, code: string) => {
    if (!dialog(wrapper).exists()) await openCoupons(wrapper);
    await wrapper.get('[data-testid="coupon-code"]').setValue(code);
    await wrapper.get('[data-testid="coupon-apply"]').trigger("click");
    await flushPromises();
  };
  const tick = async (wrapper: VueWrapper, name: string) => {
    const row = wrapper.findAll("label").find((each) => {
      return each.text().includes(name);
    })!;
    await row.get('input[type="checkbox"]').setValue(true);
    await flushPromises();
  };
  const chosen = (wrapper: VueWrapper) =>
    wrapper.findAll('[data-testid="selected-coupon"]').map((row) => row.text());
  const submit = (wrapper: VueWrapper) =>
    wrapper.get('[data-testid="submit-order-btn"]');

  it("selects two issued coupons, adds a code, and recomputes after removal", async () => {
    const wrapper = await render();
    await tick(wrapper, "Ten percent");
    await tick(wrapper, "Twenty percent");
    // Picking from the list leaves it open for another one.
    expect(dialog(wrapper).exists()).toBe(true);
    await enterCode(wrapper, " five ");
    expect(dialog(wrapper).exists()).toBe(false);
    expect(apiPost).toHaveBeenLastCalledWith("/coupons/validate", {
      codes: ["TEN", "TWENTY", "FIVE"],
      restaurantId: "restaurant-1",
      orderAmount: 100,
      menuItems: [{ menuItemId: 42, quantity: 1 }],
    });
    expect(chosen(wrapper)).toEqual([
      expect.stringContaining("NT$10"),
      expect.stringContaining("NT$18"),
      expect.stringContaining("NT$5"),
    ]);
    expect(submit(wrapper).text()).toContain("NT$67");
    await wrapper
      .get('[aria-label="cart.removeCoupon TWENTY"]')
      .trigger("click");
    await flushPromises();
    expect(apiPost).toHaveBeenLastCalledWith(
      "/coupons/validate",
      expect.objectContaining({ codes: ["TEN", "FIVE"] }),
    );
    expect(chosen(wrapper)).toHaveLength(2);
    wrapper.unmount();
  });

  it("drops the coupon and unblocks checkout when the shop takes no coupons", async () => {
    const wrapper = await render();
    apiPost.mockRejectedValueOnce({ code: "MODULE_NOT_ENABLED", status: 403 });
    await enterCode(wrapper, "TEN");

    expect(chosen(wrapper)).toHaveLength(0);
    expect(dialog(wrapper).text()).toContain("toast.couponModuleDisabled");
    expect(wrapper.text()).not.toContain("toast.couponValidationError");
    expect(submit(wrapper).attributes("disabled")).toBeUndefined();
    wrapper.unmount();
  });

  it("does not keep a code that does not work, and says why where it was typed", async () => {
    const wrapper = await render();
    await enterCode(wrapper, "TEN");
    apiPost.mockResolvedValueOnce({
      valid: false,
      error: "Incompatible coupons",
    });
    await enterCode(wrapper, "OTHER");

    expect(dialog(wrapper).get('[role="alert"]').text()).toBe(
      "Incompatible coupons",
    );
    const field = wrapper.get<HTMLInputElement>('[data-testid="coupon-code"]');
    expect(field.element.value).toBe("OTHER");
    expect(field.attributes("aria-invalid")).toBe("true");
    // The one that did work is still there, and so is the way to order.
    expect(chosen(wrapper)).toEqual([expect.stringContaining("NT$10")]);
    expect(submit(wrapper).text()).toContain("NT$90");
    expect(submit(wrapper).attributes("disabled")).toBeUndefined();
    wrapper.unmount();
  });

  it("says at the coupon itself why it cannot be added", async () => {
    const wrapper = await render();
    await tick(wrapper, "Ten percent");
    apiPost.mockResolvedValueOnce({ valid: false, error: "Not together" });
    await tick(wrapper, "Twenty percent");

    const [row] = wrapper
      .findAll("label")
      .filter((each) => each.text().includes("Twenty percent"));
    expect(row.get('[role="alert"]').text()).toBe("Not together");
    expect(row.get<HTMLInputElement>("input").element.checked).toBe(false);
    // Nobody typed a code, so the field is not the thing that is wrong.
    expect(
      wrapper.get('[data-testid="coupon-code"]').attributes("aria-invalid"),
    ).toBeUndefined();
    expect(chosen(wrapper)).toEqual([expect.stringContaining("NT$10")]);
    wrapper.unmount();
  });

  it("says so when a coupon does not work after the dialog was closed", async () => {
    const wrapper = await render();
    let answer!: (value: unknown) => void;
    apiPost.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    await tick(wrapper, "Ten percent");
    await wrapper.get('[data-testid="coupons-done"]').trigger("click");
    answer({ valid: false, error: "Used up" });
    await flushPromises();

    expect(chosen(wrapper)).toHaveLength(0);
    expect(toastError).toHaveBeenCalledWith("Used up");
    wrapper.unmount();
  });

  it("holds the order back while a chosen coupon has stopped working", async () => {
    const wrapper = await render();
    await enterCode(wrapper, "TEN");
    await submit(wrapper).trigger("click");
    apiPost.mockResolvedValueOnce({ valid: false, error: "Below the minimum" });
    // The question is on screen while the cart changes under it.
    reactive(cartState).subtotal = 50;
    await flushPromises();
    useConfirmModal().close(true);
    await flushPromises();

    expect(sendOrder).not.toHaveBeenCalled();
    expect(submit(wrapper).attributes("disabled")).toBeDefined();
    expect(wrapper.text()).toContain("Below the minimum");
    expect(wrapper.text()).toContain("cart.couponBlocked");

    await wrapper.get('[aria-label="cart.removeCoupon TEN"]').trigger("click");
    await flushPromises();
    expect(submit(wrapper).attributes("disabled")).toBeUndefined();
    expect(wrapper.text()).not.toContain("cart.couponBlocked");
    wrapper.unmount();
  });

  it("ignores the answer for a coupon that was taken out meanwhile", async () => {
    const wrapper = await render();
    await enterCode(wrapper, "TEN");
    let resolvePreview!: (value: unknown) => void;
    apiPost.mockImplementationOnce(
      () => new Promise((resolve) => (resolvePreview = resolve)),
    );
    reactive(cartState).subtotal = 200;
    await flushPromises();
    expect(submit(wrapper).attributes("disabled")).toBeDefined();
    await wrapper.get('[aria-label="cart.removeCoupon TEN"]').trigger("click");
    resolvePreview({
      valid: true,
      appliedCoupons: [{ code: "TEN", discountAmount: 90 }],
      discountAmount: 90,
    });
    await flushPromises();
    expect(submit(wrapper).text()).toContain("NT$200");
    expect(chosen(wrapper)).toHaveLength(0);
    wrapper.unmount();
  });

  it("revalidates item quantities and ignores an earlier response", async () => {
    const wrapper = await render();
    let resolveFirst!: (value: unknown) => void;
    apiPost.mockImplementationOnce(
      () => new Promise((resolve) => (resolveFirst = resolve)),
    );
    await enterCode(wrapper, "TEN");
    reactive(cartState).quantity = 2;
    await flushPromises();
    expect(apiPost).toHaveBeenLastCalledWith(
      "/coupons/validate",
      expect.objectContaining({ menuItems: [{ menuItemId: 42, quantity: 2 }] }),
    );
    resolveFirst({ valid: false, error: "Old error" });
    await flushPromises();
    expect(wrapper.text()).not.toContain("Old error");
    expect(submit(wrapper).attributes("disabled")).toBeUndefined();
    wrapper.unmount();
  });

  it("offers another try when the coupons cannot be loaded", async () => {
    apiGet.mockRejectedValueOnce(new Error("offline"));
    const wrapper = await render();
    expect(wrapper.text()).not.toContain("cart.noCouponsAvailable");

    await wrapper.get('[data-testid="coupons-retry"]').trigger("click");
    await flushPromises();
    expect(apiGet).toHaveBeenCalledTimes(2);
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(2);
    wrapper.unmount();
  });

  it("has no retry for a shop that takes no coupons", async () => {
    apiGet.mockRejectedValueOnce({ code: "MODULE_NOT_ENABLED", status: 403 });
    const wrapper = await render();
    expect(wrapper.find('[data-testid="coupons-retry"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("cart.noCouponsAvailable");
    wrapper.unmount();
  });

  // formatPrice already carries the symbol; a literal `$` in front of it
  // printed "$NT$20" (#390).
  it("shows the currency symbol once in each fixed discount label", async () => {
    apiGet.mockResolvedValue([
      {
        id: 1,
        code: "TWENTY",
        name: "Twenty off",
        discountType: "fixed",
        discountValue: 20,
      },
    ]);
    const wrapper = await render();
    expect(apiGet).toHaveBeenCalledWith("/coupons/available/restaurant-1");

    await tick(wrapper, "Twenty off");
    expect(wrapper.text().split("NT$20 common.off")).toHaveLength(2);
    expect(wrapper.text()).not.toContain("$NT$");
    wrapper.unmount();
  });
});
