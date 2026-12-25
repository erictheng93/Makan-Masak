import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import type { CartItem, MenuItem } from "@makanmasak/shared-types";
import CartItemCard from "@/components/CartItemCard.vue";

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key, currentLanguage: undefined }),
}));
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: (price: number) => `$${price}` }),
}));

const line = (overrides: Partial<CartItem> = {}): CartItem => ({
  id: "42",
  menuItem: { id: 42, name: "牛肉麵", price: 90 } as MenuItem,
  quantity: 1,
  price: 105,
  totalPrice: 105,
  ...overrides,
});
const open = (overrides?: Partial<CartItem>) =>
  mount(CartItemCard, {
    props: { item: line(overrides) },
    attachTo: document.body,
  });

describe("a line in the cart", () => {
  it("says what was chosen, the note and what the line costs", () => {
    const card = open({
      quantity: 2,
      totalPrice: 210,
      customizations: { size: { id: "l", name: "大碗", priceAdjustment: 15 } },
      notes: "不要香菜",
    });

    for (const text of ["牛肉麵", "大碗", "不要香菜", "$210"]) {
      expect(card.text()).toContain(text);
    }
    expect(card.get("output").text()).toBe("2");
    card.unmount();
  });

  it("stops at one portion; taking the dish out is a button of its own", async () => {
    const card = open();
    const fewer = card.get('[data-testid="qty-decrease-42"]');
    expect(fewer.attributes("disabled")).toBeDefined();

    await card.get('[data-testid="qty-increase-42"]').trigger("click");
    expect(card.emitted("update-quantity")).toEqual([["42", 2]]);

    const takeOut = card.get('[data-testid="remove-item"]');
    expect(takeOut.attributes("aria-label")).toBe("cart.remove 牛肉麵");
    await takeOut.trigger("click");
    expect(card.emitted("remove")).toEqual([["42"]]);
    card.unmount();
  });

  it("does not go past the most portions an order takes", () => {
    const card = open({ quantity: 99 });
    expect(
      card.get('[data-testid="qty-increase-42"]').attributes("disabled"),
    ).toBeDefined();
    card.unmount();
  });

  it("takes a note where the dish is, ready to type", async () => {
    const card = open();
    const toggle = card.get('[data-testid="cart-item-notes-toggle-42"]');
    expect(toggle.text()).toBe("cart.addNotes");
    expect(card.find("textarea").exists()).toBe(false);

    await toggle.trigger("click");
    const field = card.get<HTMLTextAreaElement>(
      '[data-testid="cart-item-notes-42"]',
    );
    expect(document.activeElement).toBe(field.element);
    expect(field.attributes("maxlength")).toBe("200");

    await field.setValue("少冰");
    expect(card.emitted("update-notes")).toEqual([["42", "少冰"]]);
    card.unmount();
  });

  it("shows the note as text again once it is done, and lets it be changed", async () => {
    const card = open({ notes: "少冰" });
    const toggle = card.get('[data-testid="cart-item-notes-toggle-42"]');
    expect(toggle.text()).toBe("cart.editNotes");

    await toggle.trigger("click");
    expect(card.get("textarea").element.value).toBe("少冰");
    expect(toggle.text()).toBe("cart.done");

    await toggle.trigger("click");
    expect(card.find("textarea").exists()).toBe(false);
    expect(card.text()).toContain("少冰");
    card.unmount();
  });
});
