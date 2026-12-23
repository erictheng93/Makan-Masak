import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { z } from "zod";
import { SelectedCustomizationsSchema } from "./customizations-schema";
import type {
  MenuItem,
  SelectedCustomizations,
  CartItem,
} from "@makanmasak/shared-types";

// Zod schemas for localStorage validation (XSS prevention)
const MenuItemSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1).max(200),
    price: z.number().min(0),
  })
  .loose();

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
  .loose();

const ShopCartDataSchema = z.object({
  items: z.array(CartItemSchema).max(100),
  restaurantId: z.string().min(1),
  // Payloads written by older builds carry a phoneLastDigits field; zod strips
  // it. The pickup-digits step is gone — the order number is the pickup
  // identifier now.
  timestamp: z.number().int().positive(),
  fulfillmentType: z
    .enum(["dine-in", "takeaway", "delivery"])
    .optional()
    .default("takeaway"),
  deliveryInfo: z
    .object({
      address: z.string(),
      phone: z.string(),
      instructions: z.string(),
    })
    .nullable()
    .optional()
    .default(null),
  deliveryFee: z.number().optional().default(0),
});

export const useShopCartStore = defineStore("shopCart", () => {
  // State
  const items = ref<CartItem[]>([]);
  const restaurantId = ref<string | null>(null);
  const fulfillmentType = ref<"dine-in" | "takeaway" | "delivery">("takeaway");
  const deliveryInfo = ref<{
    address: string;
    phone: string;
    instructions: string;
  } | null>(null);
  const deliveryFee = ref<number>(0);

  // Getters
  const itemCount = computed(() => {
    return items.value.reduce((total, item) => total + item.quantity, 0);
  });

  const subtotal = computed(() => {
    return items.value.reduce((total, item) => total + item.totalPrice, 0);
  });

  const isEmpty = computed(() => items.value.length === 0);

  const totalWithDelivery = computed((): number => {
    return (
      subtotal.value +
      (fulfillmentType.value === "delivery" ? deliveryFee.value : 0)
    );
  });

  const getItemById = (id: string) => {
    return items.value.find((item) => item.id === id);
  };

  // Actions
  const initializeCart = (restId: string) => {
    // 換一家餐廳就清空購物車
    if (restaurantId.value !== restId) {
      clearCart();
    }

    restaurantId.value = restId;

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
    const unitPrice = calculatePrice(menuItem, customizations);

    // 生成唯一ID（基於菜品ID + 客製化選項）
    const id = generateCartItemId(menuItem.id, customizations, notes);

    // 檢查是否已存在相同配置的項目
    const existingItem = getItemById(id);

    if (existingItem) {
      // 更新數量
      updateQuantity(id, existingItem.quantity + quantity);
    } else {
      // 新增項目
      const cartItem: CartItem = {
        id,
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

  const clearCart = () => {
    const storageKey = getCartStorageKey();
    items.value = [];
    restaurantId.value = null;
    localStorage.removeItem(storageKey);
  };

  const updateItemNotes = (id: string, notes: string) => {
    const item = getItemById(id);
    if (item) {
      item.notes = notes;
      saveCart();
    }
  };

  const setFulfillmentType = (type: "dine-in" | "takeaway" | "delivery") => {
    fulfillmentType.value = type;
    if (type !== "delivery") {
      deliveryInfo.value = null;
    }
    saveCart();
  };

  const setDeliveryInfo = (info: {
    address: string;
    phone: string;
    instructions: string;
  }) => {
    deliveryInfo.value = info;
    saveCart();
  };

  const setDeliveryFee = (fee: number) => {
    deliveryFee.value = fee;
    saveCart();
  };

  // Helper functions
  const calculatePrice = (
    menuItem: MenuItem,
    customizations?: SelectedCustomizations,
  ): number => {
    let price = menuItem.price;

    if (!customizations) return price;

    // 計算尺寸價格調整
    if (customizations.size) {
      price += customizations.size.priceAdjustment || 0;
    }

    // 計算客製化選項價格
    if (customizations.options && customizations.options.length > 0) {
      for (const option of customizations.options) {
        price += option.priceAdjustment || 0;
      }
    }

    // 計算加購項目價格
    if (customizations.addOns && customizations.addOns.length > 0) {
      for (const addOn of customizations.addOns) {
        price += addOn.unitPrice;
      }
    }

    return Math.max(0, price);
  };

  const generateCartItemId = (
    menuItemId: number,
    customizations?: SelectedCustomizations,
    notes?: string,
  ): string => {
    const parts = [menuItemId.toString()];

    if (customizations) {
      if (customizations.size) parts.push(`size:${customizations.size.id}`);

      if (customizations.options && customizations.options.length > 0) {
        const optionIds = customizations.options
          .map((opt) => opt.id)
          .sort()
          .join(",");
        parts.push(`options:${optionIds}`);
      }

      if (customizations.addOns && customizations.addOns.length > 0) {
        const addonIds = customizations.addOns
          .map((addon) => addon.id)
          .sort()
          .join(",");
        parts.push(`addons:${addonIds}`);
      }
    }

    if (notes?.trim()) {
      parts.push(`notes:${notes.trim()}`);
    }

    return parts.join("|");
  };

  /**
   * Keyed on the restaurant alone. The customer's pickup digits used to be part
   * of it, back when the shop flow collected them; carts written under that
   * older key are not read (they expire in two hours regardless).
   */
  const getCartStorageKey = () => {
    return `makanmakan_shop_cart_${restaurantId.value}`;
  };

  const saveCart = () => {
    if (!restaurantId.value) return;

    const cartData = {
      items: items.value,
      restaurantId: restaurantId.value,
      timestamp: Date.now(),
      fulfillmentType: fulfillmentType.value,
      deliveryInfo: deliveryInfo.value,
      deliveryFee: deliveryFee.value,
    };

    try {
      localStorage.setItem(getCartStorageKey(), JSON.stringify(cartData));
    } catch (error) {
      console.warn("保存購物車失敗:", error);
    }
  };

  const restoreCart = () => {
    if (!restaurantId.value) return;

    const discardStoredCart = () => {
      localStorage.removeItem(getCartStorageKey());
    };

    try {
      const saved = localStorage.getItem(getCartStorageKey());
      if (!saved) return;

      // Parse JSON (unsafe until validated)
      const parsed = JSON.parse(saved);

      // Validate with Zod schema to prevent XSS attacks
      const validationResult = ShopCartDataSchema.safeParse(parsed);

      if (!validationResult.success) {
        console.warn(
          "購物車資料驗證失敗 (可能被篡改):",
          validationResult.error,
        );
        discardStoredCart();
        return;
      }

      const {
        items: savedItems,
        timestamp,
        fulfillmentType: savedFulfillmentType,
        deliveryInfo: savedDeliveryInfo,
        deliveryFee: savedDeliveryFee,
      } = validationResult.data;

      // 檢查是否過期（2小時）
      if (Date.now() - timestamp > 2 * 60 * 60 * 1000) {
        discardStoredCart();
        return;
      }

      // Type assertion: Zod validates structure, types are compatible
      items.value = savedItems as unknown as CartItem[];
      fulfillmentType.value = savedFulfillmentType ?? "takeaway";
      deliveryInfo.value = savedDeliveryInfo ?? null;
      deliveryFee.value = savedDeliveryFee ?? 0;
    } catch (error) {
      console.warn("恢復購物車失敗:", error);
      discardStoredCart();
    }
  };

  return {
    // State
    items,
    restaurantId,
    fulfillmentType,
    deliveryInfo,
    deliveryFee,

    // Getters
    itemCount,
    subtotal,
    isEmpty,
    totalWithDelivery,
    getItemById,

    // Actions
    initializeCart,
    addItem,
    updateQuantity,
    removeItem,
    clearCart,
    updateItemNotes,
    setFulfillmentType,
    setDeliveryInfo,
    setDeliveryFee,
  };
});
