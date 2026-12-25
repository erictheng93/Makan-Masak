import type { CartItem } from "@makanmasak/shared-types";
import { useToast } from "vue-toastification";
import UndoToast from "@/components/UndoToast.vue";
import { useI18n } from "@/composables/useI18n";
import { getLocalizedMenuName } from "@/utils/localized-menu-content";

/** The part of either cart store that removing and putting back needs. */
interface UndoableCart {
  items: CartItem[];
  restaurantId: string | null;
  tableId?: number | null;
  seatId?: number | null;
  removeItem: (id: string) => void;
  restoreItem: (line: CartItem, index: number) => void;
}

const owner = (cart: UndoableCart) =>
  `${cart.restaurantId}:${cart.tableId}:${cart.seatId}`;

/** Remove a cart line and say so, with a way to take it back. */
export function useCartUndo() {
  const toast = useToast();
  const { t, tWithParams, currentLanguage } = useI18n();

  function removeWithUndo(cart: UndoableCart, id: string) {
    const index = cart.items.findIndex((line) => line.id === id);
    if (index < 0) return;
    const line = cart.items[index];
    const from = owner(cart);
    cart.removeItem(id);
    toast.success(
      {
        component: UndoToast,
        props: {
          message: tWithParams("toast.itemRemoved", {
            name: getLocalizedMenuName(line.menuItem, currentLanguage?.value),
          }),
          undoLabel: t("cart.undo"),
        },
        listeners: {
          // Not into a cart that has since been sent or swapped.
          undo: () => {
            if (owner(cart) === from) cart.restoreItem(line, index);
          },
        },
      },
      { timeout: 6000, closeOnClick: false },
    );
  }

  return { removeWithUndo };
}
