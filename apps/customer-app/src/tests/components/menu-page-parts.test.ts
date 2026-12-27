import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import AppBar from "@/components/AppBar.vue";
import CategoryTabs from "@/components/CategoryTabs.vue";
import DesktopCartPanel from "@/components/DesktopCartPanel.vue";
import type { CartItem, MenuItem } from "@makanmasak/shared-types";

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key, currentLanguage: undefined }),
}));
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: (price: number) => `$${price}` }),
}));

describe("AppBar", () => {
  it("names the page once and asks to go back", async () => {
    const bar = mount(AppBar, {
      props: { title: "示範小館", subtitle: "外帶", backTestid: "shop-back" },
    });

    expect(bar.findAll("h1").map((h1) => h1.text())).toEqual(["示範小館"]);
    expect(bar.text()).toContain("外帶");

    const back = bar.get('[data-testid="shop-back"]');
    expect(back.attributes("aria-label")).toBe("common.back");
    await back.trigger("click");
    expect(bar.emitted("back")).toHaveLength(1);
  });
});

describe("CategoryTabs", () => {
  const categories = [
    { id: 1, label: "主食" },
    { id: 2, label: "飲料" },
  ];
  const pressed = (tabs: ReturnType<typeof mount>) =>
    tabs
      .findAll("button")
      .filter((tab) => tab.attributes("aria-pressed") === "true")
      .map((tab) => tab.text());

  it("starts on the first category and follows the page", async () => {
    const tabs = mount(CategoryTabs, { props: { categories, activeId: null } });
    expect(pressed(tabs)).toEqual(["主食"]);

    await tabs.setProps({ activeId: 2 });
    expect(pressed(tabs)).toEqual(["飲料"]);
  });

  it("asks for the tapped category", async () => {
    const tabs = mount(CategoryTabs, { props: { categories, activeId: 1 } });
    await tabs.findAll("button")[1].trigger("click");
    expect(tabs.emitted("select")).toEqual([[2]]);
  });
});

describe("DesktopCartPanel", () => {
  const line = (quantity: number): CartItem => ({
    id: "42",
    menuItem: { id: 42, name: "珍珠奶茶", price: 65 } as MenuItem,
    quantity,
    price: 65,
    totalPrice: 65 * quantity,
    customizations: {
      addOns: [
        { id: "a", name: "加珍珠", unitPrice: 10, quantity: 2, totalPrice: 20 },
      ],
    },
  });

  it("says the cart is empty instead of offering to order nothing", () => {
    const panel = mount(DesktopCartPanel, {
      props: { items: [], itemCount: 0, subtotal: 0 },
    });

    expect(panel.text()).toContain("shopCart.empty");
    expect(panel.text()).not.toContain("shopCart.confirmOrder");
  });

  it("lists how many portions of an add-on were chosen", () => {
    const panel = mount(DesktopCartPanel, {
      props: { items: [line(1)], itemCount: 1, subtotal: 65 },
    });

    expect(panel.text()).toContain("加珍珠 ×2");
    expect(panel.text()).toContain("shopCart.confirmOrder");
  });

  it("hands on what the diner does to a line", async () => {
    const panel = mount(DesktopCartPanel, {
      props: { items: [line(1)], itemCount: 1, subtotal: 65 },
    });
    expect(
      panel.get('[data-testid="qty-decrease-42"]').attributes("disabled"),
    ).toBeDefined();

    await panel.get('[data-testid="qty-increase-42"]').trigger("click");
    await panel
      .get('[data-testid="cart-item-notes-toggle-42"]')
      .trigger("click");
    await panel.get("textarea").setValue("少冰");
    await panel.get('[data-testid="remove-item"]').trigger("click");

    expect(panel.emitted()).toMatchObject({
      "update-quantity": [["42", 2]],
      "update-notes": [["42", "少冰"]],
      "remove-item": [["42"]],
    });
  });
});
