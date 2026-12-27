import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useCartStore } from "@/stores/cart";
import { useMarketCartStore } from "@/stores/marketCart";
import { useShopCartStore } from "@/stores/shopCart";
import { cartLineId, choicesText } from "@/utils/cart-line";
import type {
  CartItem,
  MenuItem,
  SelectedCustomizations,
} from "@makanmasak/shared-types";

const noodles = { id: 42, name: "Beef Noodles", price: 100 } as MenuItem;
const eggs = (quantity: number): SelectedCustomizations => ({
  addOns: [{ id: "egg", name: "加蛋", unitPrice: 15, quantity, totalPrice: 0 }],
});

type Add = (chosen: SelectedCustomizations) => CartItem[];
const carts: Record<string, () => Add> = {
  "table cart": () => {
    const cart = useCartStore();
    cart.initializeCart("restaurant-1", 4);
    return (chosen) => (cart.addItem(noodles, 1, chosen), cart.items);
  },
  "shop cart": () => {
    const cart = useShopCartStore();
    cart.initializeCart("restaurant-1");
    return (chosen) => (cart.addItem(noodles, 1, chosen), cart.items);
  },
  "market basket": () => {
    const cart = useMarketCartStore();
    return (customizations) => {
      cart.addItem({
        marketSlug: "fengjia",
        marketName: "逢甲夜市",
        restaurantId: "restaurant-1",
        restaurantName: "麵攤",
        item: noodles,
        quantity: 1,
        customizations,
      });
      return cart.cartForMarket("fengjia")!.vendors[0].items;
    };
  },
};

describe.each(Object.entries(carts))("add-ons in the %s", (_name, open) => {
  let add: Add;
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    add = open();
  });

  it("charges for every portion", () => {
    expect(add(eggs(3))[0]).toMatchObject({ price: 145, totalPrice: 145 });
  });

  it("keeps a dish with another number of portions on its own line", () => {
    add(eggs(1));
    add(eggs(2));
    const lines = add(eggs(2));
    expect(lines.map(({ price, quantity }) => [price, quantity])).toEqual([
      [115, 1],
      [130, 2],
    ]);
  });
});

describe.each([
  [
    "table cart",
    () => {
      const cart = useCartStore();
      cart.initializeCart("restaurant-1", 4);
      return cart;
    },
  ],
  [
    "shop cart",
    () => {
      const cart = useShopCartStore();
      cart.initializeCart("restaurant-1");
      return cart;
    },
  ],
])("a note changed in the %s", (_name, open) => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("stays with its own portion when the same dish is ordered again", () => {
    const cart = open();
    cart.addItem(noodles, 1);
    cart.updateItemNotes(cart.items[0].id, "不要香菜");
    cart.addItem(noodles, 1);
    cart.addItem(noodles, 1);

    expect(cart.items.map((line) => [line.notes ?? "", line.quantity])).toEqual(
      [
        ["不要香菜", 1],
        ["", 2],
      ],
    );
    expect(new Set(cart.items.map((line) => line.id)).size).toBe(2);
  });

  it("is what the next portion with that note joins", () => {
    const cart = open();
    cart.addItem(noodles, 1);
    cart.updateItemNotes(cart.items[0].id, "不要香菜");
    cart.addItem(noodles, 2, undefined, "不要香菜");

    expect(cart.items).toHaveLength(1);
    expect(cart.items[0].quantity).toBe(3);
  });

  it("comes back with an undo, even if the plain dish took its place", () => {
    const cart = open();
    cart.addItem(noodles, 1);
    cart.updateItemNotes(cart.items[0].id, "不要香菜");
    const [removed] = cart.items;
    cart.removeItem(removed.id);
    cart.addItem(noodles, 1);
    cart.restoreItem(removed, 0);

    expect(cart.items.map((line) => line.notes ?? "")).toEqual([
      "不要香菜",
      "",
    ]);
    expect(new Set(cart.items.map((line) => line.id)).size).toBe(2);
  });
});

// Choice ids repeat from group to group, so the group is part of the choice.
it("keeps half sugar with no ice apart from no sugar with half ice", () => {
  const drink = (sugar: string, ice: string): SelectedCustomizations => ({
    options: [
      { id: "g1", optionName: "甜度", choiceId: sugar, choiceName: sugar },
      { id: "g2", optionName: "冰塊", choiceId: ice, choiceName: ice },
    ],
  });
  expect(cartLineId(1, drink("choice-1", "choice-2"))).not.toBe(
    cartLineId(1, drink("choice-2", "choice-1")),
  );
});

it("says how many portions were ordered, in the diner's words", () => {
  expect(
    choicesText({
      size: { id: "l", name: "大" },
      options: [
        { id: "x", optionName: "辣度", choiceId: "x", choiceName: "小辣" },
      ],
      addOns: [...eggs(2).addOns!, ...eggs(1).addOns!],
    }),
  ).toBe("大、小辣、加蛋 ×2、加蛋");
  expect(choicesText(undefined)).toBe("");
});
