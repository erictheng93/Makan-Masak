import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useCartStore } from "@/stores/cart";
import type { MenuItem } from "@makanmasak/shared-types";

function menuItem(overrides: Partial<MenuItem> = {}): MenuItem {
  return {
    id: 42,
    restaurantId: "restaurant-1",
    categoryId: 10,
    catalogType: "menu_item",
    name: "Beef Noodles",
    price: 100,
    spiceLevel: 0,
    sortOrder: 1,
    isAvailable: true,
    isFeatured: false,
    inventoryCount: null,
    orderCount: 0,
    createdAt: 1786_000_000_000,
    updatedAt: 1786_000_000_000,
    ...overrides,
  };
}

describe("useCartStore", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it("scopes dine-in carts by seat when a seat id is present", () => {
    const store = useCartStore();

    store.initializeCart("restaurant-1", 4, 6);
    store.addItem(menuItem(), 1);

    expect(store.seatId).toBe(6);
    expect(localStorage.getItem("makanmakan_cart_restaurant-1_4")).toBeNull();
    expect(
      localStorage.getItem("makanmakan_cart_restaurant-1_4_seat_6"),
    ).toContain("Beef Noodles");

    store.initializeCart("restaurant-1", 4, 7);

    expect(store.items).toEqual([]);
    expect(store.seatId).toBe(7);
    expect(
      localStorage.getItem("makanmakan_cart_restaurant-1_4_seat_6"),
    ).toContain("Beef Noodles");
  });

  it("restores a persisted cart only for the matching seat", () => {
    localStorage.setItem(
      "makanmakan_cart_restaurant-1_4_seat_6",
      JSON.stringify({
        items: [
          {
            id: "42",
            menuItem: menuItem(),
            quantity: 2,
            price: 100,
            totalPrice: 200,
          },
        ],
        restaurantId: "restaurant-1",
        tableId: 4,
        seatId: 6,
        timestamp: Date.now(),
      }),
    );

    const store = useCartStore();
    store.initializeCart("restaurant-1", 4, 6);
    expect(store.items).toHaveLength(1);

    store.initializeCart("restaurant-1", 4, 7);
    expect(store.items).toEqual([]);
  });
});

describe("useCartStore after a reload", () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  // The ids CustomizationOptions emits are strings.
  const customizations = {
    size: { id: "size-large", name: "Large", priceAdjustment: 20 },
    options: [
      {
        id: "extra-spicy",
        optionName: "Spice level",
        choiceId: "extra-spicy",
        choiceName: "Extra spicy",
        priceAdjustment: 5,
      },
    ],
    addOns: [
      { id: "egg", name: "Egg", unitPrice: 15, quantity: 1, totalPrice: 15 },
    ],
  };

  it("keeps a customised item, its price and its customisations", () => {
    const store = useCartStore();
    store.initializeCart("restaurant-1", 4);
    store.addItem(menuItem(), 2, customizations);

    setActivePinia(createPinia());
    const reloaded = useCartStore();
    reloaded.initializeCart("restaurant-1", 4);

    expect(reloaded.items).toHaveLength(1);
    expect(reloaded.items[0]).toMatchObject({ price: 140, totalPrice: 280 });
    expect(reloaded.items[0].customizations).toEqual(customizations);
  });
});
