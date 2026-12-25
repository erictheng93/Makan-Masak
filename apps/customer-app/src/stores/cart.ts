import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { z } from "zod";
import { SelectedCustomizationsSchema } from "./customizations-schema";
import {
  cartLineId,
  cartUnitPrice,
  freeLineId,
  sameLine,
} from "@/utils/cart-line";
import type {
  MenuItem,
  SelectedCustomizations,
  CartItem,
} from "@makanmasak/shared-types";

// Zod schemas for localStorage validation (XSS prevention)
// Using passthrough() to allow additional fields while validating critical ones
const MenuItemSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1).max(200),
    price: z.number().min(0),
  })
  .loose(); // Allow additional MenuItem fields

const CartItemSchema = z
  .object({
    id: z.string().min(1).max(500),
    menuItem: MenuItemSchema,
    quantity: z.number().int().min(1).max(100),
    customizations: SelectedCustomizationsSchema,
    notes: z.string().max(500).optional(),
    price: z.number().min(0),
    totalPrice: z.number().min(0),
  })
  .loose(); // Allow additional CartItem fields

const CartDataSchema = z.object({
  items: z.array(CartItemSchema).max(100),
  restaurantId: z.string().min(1),
  tableId: z.number().int().positive(),
  seatId: z.number().int().positive().optional(),
  timestamp: z.number().int().positive(),
});

export const useCartStore = defineStore("cart", () => {
  // State
  const items = ref<CartItem[]>([]);
  const restaurantId = ref<string | null>(null);
  const tableId = ref<number | null>(null);
  const seatId = ref<number | null>(null);

  // Getters
  const itemCount = computed(() => {
    return items.value.reduce((total, item) => total + item.quantity, 0);
  });

  const subtotal = computed(() => {
    return items.value.reduce((total, item) => total + item.totalPrice, 0);
  });

  const isEmpty = computed(() => items.value.length === 0);

  const getItemById = (id: string) => {
    return items.value.find((item) => item.id === id);
  };

  // Actions
  const initializeCart = (
    restId: string,
    tblId: number,
    seat?: number | null,
  ) => {
    const normalizedSeatId =
      Number.isInteger(seat) && Number(seat) > 0 ? Number(seat) : null;

    // 如果是不同的餐廳/桌台/座位，只清空記憶體再讀取新 context。
    // 其他座位的 localStorage 購物車仍應保留，才能支援一位一碼。
    if (
      restaurantId.value !== restId ||
      tableId.value !== tblId ||
      seatId.value !== normalizedSeatId
    ) {
      items.value = [];
    }

    restaurantId.value = restId;
    tableId.value = tblId;
    seatId.value = normalizedSeatId;

    // 從 localStorage 恢復購物車
    restoreCart();
  };

  const addItem = (
    menuItem: MenuItem,
    quantity: number = 1,
    customizations?: SelectedCustomizations,
    notes?: string,
  ) => {
    // 計算客製化後的價格
    const unitPrice = cartUnitPrice(menuItem, customizations);

    // 檢查是否已存在相同配置的項目
    const existingItem = sameLine(items.value, {
      menuItem,
      customizations,
      notes,
    });

    if (existingItem) {
      // 更新數量
      updateQuantity(existingItem.id, existingItem.quantity + quantity);
    } else {
      // 新增項目
      const cartItem: CartItem = {
        id: freeLineId(
          items.value,
          cartLineId(menuItem.id, customizations, notes),
        ),
        menuItem,
        quantity,
        customizations,
        notes,
        price: unitPrice,
        totalPrice: unitPrice * quantity,
      };

      items.value.push(cartItem);
    }

    saveCart();
  };

  const updateQuantity = (id: string, quantity: number) => {
    const item = getItemById(id);
    if (!item) return;

    if (quantity <= 0) {
      removeItem(id);
    } else {
      item.quantity = quantity;
      item.totalPrice = item.price * quantity;
      saveCart();
    }
  };

  const removeItem = (id: string) => {
    const index = items.value.findIndex((item) => item.id === id);
    if (index > -1) {
      items.value.splice(index, 1);
      saveCart();
    }
  };

  /** Undo of removeItem: the same line, back where it was. */
  const restoreItem = (line: CartItem, index: number) => {
    const again = sameLine(items.value, line);
    if (again) {
      updateQuantity(again.id, Math.min(99, again.quantity + line.quantity));
      return;
    }
    const id = freeLineId(items.value, line.id);
    items.value.splice(index, 0, { ...line, id });
    saveCart();
  };

  const clearCart = () => {
    const storageKey = getCartStorageKey();
    items.value = [];
    localStorage.removeItem(storageKey);
    restaurantId.value = null;
    tableId.value = null;
    seatId.value = null;
  };

  const updateItemNotes = (id: string, notes: string) => {
    const item = getItemById(id);
    if (item) {
      item.notes = notes;
      saveCart();
    }
  };

  // Helper functions
  const getCartStorageKey = () => {
    const baseKey = `makanmakan_cart_${restaurantId.value}_${tableId.value}`;
    return seatId.value ? `${baseKey}_seat_${seatId.value}` : baseKey;
  };

  const saveCart = () => {
    if (!restaurantId.value || !tableId.value) return;

    const cartData = {
      items: items.value,
      restaurantId: restaurantId.value,
      tableId: tableId.value,
      seatId: seatId.value ?? undefined,
      timestamp: Date.now(),
    };

    try {
      localStorage.setItem(getCartStorageKey(), JSON.stringify(cartData));
    } catch (error) {
      console.warn("保存購物車失敗:", error);
    }
  };

  const restoreCart = () => {
    if (!restaurantId.value || !tableId.value) return;

    try {
      const saved = localStorage.getItem(getCartStorageKey());
      if (!saved) return;

      // Parse JSON (unsafe until validated)
      const parsed = JSON.parse(saved);

      // Validate with Zod schema to prevent XSS attacks
      const validationResult = CartDataSchema.safeParse(parsed);

      if (!validationResult.success) {
        console.warn(
          "購物車資料驗證失敗 (可能被篡改):",
          validationResult.error,
        );
        localStorage.removeItem(getCartStorageKey());
        return;
      }

      const { items: savedItems, timestamp } = validationResult.data;

      // 檢查是否過期（2小時）
      if (Date.now() - timestamp > 2 * 60 * 60 * 1000) {
        localStorage.removeItem(getCartStorageKey());
        return;
      }

      // Type assertion: Zod validates structure, types are compatible
      items.value = savedItems as unknown as CartItem[];
    } catch (error) {
      console.warn("恢復購物車失敗:", error);
      localStorage.removeItem(getCartStorageKey());
    }
  };

  return {
    // State
    items,
    restaurantId,
    tableId,
    seatId,

    // Getters
    itemCount,
    subtotal,
    isEmpty,
    getItemById,

    // Actions
    initializeCart,
    addItem,
    updateQuantity,
    removeItem,
    restoreItem,
    clearCart,
    updateItemNotes,
  };
});
