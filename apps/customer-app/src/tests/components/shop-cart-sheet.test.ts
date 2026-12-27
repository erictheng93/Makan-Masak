import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuItem } from "@makanmasak/shared-types";
import ShopCartModal from "@/components/ShopCartModal.vue";
import { useShopCartStore } from "@/stores/shopCart";

const post = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("vue-toastification", () => ({ useToast: () => toast }));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: Record<string, unknown>) =>
      `${key} ${Object.values(params).join(" ")}`,
    currentLanguage: ref("zh-TW"),
  }),
}));
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: (value: number) => `$${value}` }),
}));
vi.mock("@/services/api", () => ({ apiClient: { get: vi.fn(), post } }));

const everyWay = { dineIn: true, takeaway: true, delivery: true };
let sheet: VueWrapper;

/** The cart sheet of a shop with one dish of $100 in it. */
function openSheet(props: Record<string, unknown> = {}) {
  const cart = useShopCartStore();
  cart.initializeCart("restaurant-1");
  cart.addItem({ id: 42, name: "鹽酥雞", price: 100 } as MenuItem, 1);
  sheet = mount(ShopCartModal, {
    props: {
      show: true,
      restaurantId: "restaurant-1",
      fulfillment: everyWay,
      ...props,
    },
    attachTo: document.body,
    global: { stubs: { teleport: true, transition: false } },
  });
  return cart;
}
const button = (text: string) =>
  sheet.findAll("button").find((each) => each.text() === text)!;
const submit = () => sheet.get('[data-testid="submit-order-btn"]');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setActivePinia(createPinia());
  post.mockResolvedValue({ order: { id: "501" } });
});
afterEach(() => sheet.unmount());

describe("the cart sheet of a shop", () => {
  it("asks for the amount the shop will charge", async () => {
    openSheet({
      settings: {
        serviceChargeRate: 0.1,
        serviceChargeOnTakeaway: true,
        deliveryFee: 30,
      },
    });
    expect(submit().text()).toContain("$110");

    await button("shopCart.delivery").trigger("click");
    expect(submit().text()).toContain("$130");
    expect(sheet.text()).toContain("shopCart.deliveryFee");
  });

  it("points at the delivery fields that are wrong instead of sending", async () => {
    openSheet();
    await button("shopCart.delivery").trigger("click");
    await submit().trigger("click");
    await flushPromises();

    expect(post).not.toHaveBeenCalled();
    expect(sheet.findAll('[role="alert"]').map((each) => each.text())).toEqual([
      "toast.deliveryAddressRequired",
      "toast.invalidPhoneNumber",
    ]);
    const address = sheet.get("#shop-delivery-address");
    expect(document.activeElement).toBe(address.element);

    await address.setValue("中山路 1 號");
    expect(address.attributes("aria-invalid")).toBeUndefined();
    await sheet.get("#shop-delivery-phone").setValue("0912-345-678");
    await submit().trigger("click");
    await flushPromises();

    expect(post).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledWith(
      "/guest-orders",
      expect.objectContaining({
        deliveryInfo: expect.objectContaining({
          type: "delivery",
          address: "中山路 1 號",
          phone: "0912-345-678",
        }),
      }),
    );
  });

  it("keeps the address while the diner looks at the menu again", async () => {
    openSheet();
    await button("shopCart.delivery").trigger("click");
    await sheet.get("#shop-delivery-address").setValue("中山路 1 號");
    await sheet.setProps({ show: false });
    await sheet.setProps({ show: true });

    expect(
      sheet.get<HTMLTextAreaElement>("#shop-delivery-address").element.value,
    ).toBe("中山路 1 號");
  });

  it("takes a dish out with a way to put it back", async () => {
    const cart = openSheet();
    await sheet.get('[data-testid="remove-item"]').trigger("click");
    expect(sheet.text()).toContain("shopCart.empty");
    expect(toast.success).toHaveBeenCalledOnce();

    toast.success.mock.calls[0][0].listeners.undo();
    expect(cart.items).toHaveLength(1);
  });

  it("says why an order cannot be sent", async () => {
    openSheet({ settings: { minOrderAmount: 300 } });
    expect(submit().attributes("disabled")).toBeDefined();
    expect(sheet.text()).toContain("cart.minimumOrderShortfall $200");

    await sheet.setProps({ settings: {}, orderingDisabled: true });
    expect(submit().attributes("disabled")).toBeDefined();
    expect(sheet.text()).toContain("shopCart.orderingUnavailable");

    await sheet.setProps({ orderingDisabled: false });
    expect(submit().attributes("disabled")).toBeUndefined();
  });

  it("does not leave the order on a way the shop does not offer", () => {
    // The store starts on takeaway.
    const cart = openSheet({
      fulfillment: { dineIn: true, takeaway: false, delivery: true },
    });

    expect(cart.fulfillmentType).toBe("dine-in");
    expect(button("orderTypeLanding.dineIn").attributes("aria-pressed")).toBe(
      "true",
    );
    expect(button("shopCart.takeaway")).toBeUndefined();
  });

  it("gives the pick-up time the shop has set", async () => {
    openSheet({
      settings: { estimatedPrepTimeMin: 30, estimatedPrepTimeMax: 45 },
    });
    expect(sheet.text()).toContain("shopCart.estimatedTime 30-45");

    await sheet.setProps({
      settings: { estimatedPrepTimeMin: 20, estimatedPrepTimeMax: 20 },
    });
    expect(sheet.text()).toContain("shopCart.estimatedTime 20");
    expect(sheet.text()).not.toContain("20-20");
  });

  it("holds still while the order is being sent", async () => {
    post.mockReturnValue(new Promise(() => {}));
    openSheet();
    await submit().trigger("click");
    await flushPromises();

    expect(submit().text()).toBe("shopCart.processing");
    expect(submit().attributes("disabled")).toBeDefined();
    expect(
      sheet
        .get('[data-testid="qty-increase-42"]')
        .element.matches("fieldset:disabled *"),
    ).toBe(true);
  });
});
