import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MenuItem } from "@makanmasak/shared-types";
import { useCartUndo } from "@/composables/useCartUndo";
import { useCartStore } from "@/stores/cart";
import { useShopCartStore } from "@/stores/shopCart";

const success = vi.hoisted(() => vi.fn());
vi.mock("vue-toastification", () => ({ useToast: () => ({ success }) }));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: { name: string }) =>
      `${key}:${params.name}`,
  }),
}));

const dish = (id: number, name: string) =>
  ({ id, name, price: 100 }) as MenuItem;
const size = { size: { id: "l", name: "大", priceAdjustment: 10 } };

/** What the diner does by pressing 復原 in the toast. */
const undo = () => success.mock.calls.at(-1)![0].listeners.undo();

const stores = {
  table: () => {
    const store = useCartStore();
    store.initializeCart("r1", 4);
    return store;
  },
  shop: () => {
    const store = useShopCartStore();
    store.initializeCart("r1");
    return store;
  },
};

describe.each(["table", "shop"] as const)(
  "undo a removal (%s cart)",
  (kind) => {
    beforeEach(() => {
      vi.clearAllMocks();
      localStorage.clear();
      setActivePinia(createPinia());
    });

    const filled = () => {
      const store = stores[kind]();
      store.addItem(dish(1, "麵"), 1);
      store.addItem(dish(2, "飯"), 3, size, "不要香菜");
      store.addItem(dish(3, "湯"), 1);
      return store;
    };

    it("puts the same line back in its place", () => {
      const store = filled();
      const before = JSON.parse(JSON.stringify(store.items));

      useCartUndo().removeWithUndo(store, store.items[1].id);
      expect(store.items.map((line) => line.menuItem.id)).toEqual([1, 3]);
      expect(success).toHaveBeenCalledOnce();
      expect(success).toHaveBeenCalledWith(
        expect.objectContaining({
          props: expect.objectContaining({ message: "toast.itemRemoved:飯" }),
        }),
        expect.objectContaining({ closeOnClick: false }),
      );

      undo();
      expect(store.items).toEqual(before);
      expect(
        localStorage.getItem(
          kind === "table" ? "makanmakan_cart_r1_4" : "makanmakan_shop_cart_r1",
        ),
      ).toContain("不要香菜");
    });

    it("adds to the line when the diner has put the dish back already", () => {
      const store = filled();
      useCartUndo().removeWithUndo(store, store.items[0].id);
      store.addItem(dish(1, "麵"), 2);

      undo();

      expect(store.items.find((line) => line.menuItem.id === 1)?.quantity).toBe(
        3,
      );
      expect(store.items).toHaveLength(3);
    });

    it("does nothing once the cart belongs to another order", () => {
      const store = filled();
      useCartUndo().removeWithUndo(store, store.items[0].id);
      store.clearCart();

      undo();

      expect(store.items).toEqual([]);
    });
  },
);
