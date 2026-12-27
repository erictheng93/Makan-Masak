import {
  flushPromises,
  mount,
  RouterLinkStub,
  type VueWrapper,
} from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuItem } from "@makanmasak/shared-types";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useCartStore } from "@/stores/cart";
import CartView from "@/views/CartView.vue";

const settings = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("vue-router", () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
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
  useCurrency: () => ({
    formatPrice: (value: number) => `$${value}`,
    currencyCode: ref("TWD"),
  }),
}));
vi.mock("@/services/api", () => ({ apiClient: { get: vi.fn() } }));
vi.mock("@/services/orderApi", () => ({ orderApi: {} }));
vi.mock("@/services/menuApi", () => ({ default: {} }));
vi.mock("@tanstack/vue-query", () => ({
  useQuery: () => ({
    data: ref({ name: "Demo Restaurant", settings: settings.current }),
  }),
  // The answer never comes: the order is on its way.
  useMutation: () => ({ mutate: vi.fn() }),
}));

let page: VueWrapper;

/** The cart of table 4 with one dish of $100 in it. */
function openCart() {
  const cart = useCartStore();
  cart.initializeCart("restaurant-1", 4);
  cart.addItem({ id: 42, name: "鹽酥雞", price: 100 } as MenuItem, 1);
  page = mount(CartView, {
    props: { restaurantId: "restaurant-1", tableId: 4 },
    global: { stubs: { RouterLink: RouterLinkStub, teleport: true } },
  });
  return cart;
}
const submit = () => page.get('[data-testid="submit-order-btn"]');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  settings.current = {};
  setActivePinia(createPinia());
});
afterEach(() => page.unmount());

describe("the cart of a table", () => {
  it("takes a dish out with a way to put it back", async () => {
    const cart = openCart();
    await page.get('[data-testid="remove-item"]').trigger("click");
    expect(page.text()).toContain("cart.empty");
    expect(page.find('[data-testid="submit-order-btn"]').exists()).toBe(false);

    toast.success.mock.calls[0][0].listeners.undo();
    await flushPromises();
    expect(cart.items).toHaveLength(1);
    expect(submit().text()).toContain("$100");
  });

  it("says how much is missing before the order can be sent", async () => {
    settings.current = { minOrderAmount: 150 };
    const cart = openCart();
    expect(submit().attributes("disabled")).toBeDefined();
    expect(page.text()).toContain("cart.minimumOrderShortfall $50 $150");

    cart.updateQuantity("42", 2);
    await flushPromises();
    expect(submit().attributes("disabled")).toBeUndefined();
    expect(page.text()).not.toContain("cart.minimumOrderShortfall");
  });

  it("holds still while the order is being sent", async () => {
    openCart();
    await submit().trigger("click");
    useConfirmModal().close(true);
    await flushPromises();

    expect(submit().text()).toBe("shopCart.processing");
    expect(submit().attributes("disabled")).toBeDefined();
    for (const control of ["qty-increase-42", "remove-item", "order-notes"]) {
      expect(
        page
          .get(`[data-testid="${control}"]`)
          .element.matches("fieldset:disabled *"),
      ).toBe(true);
    }
  });
});
