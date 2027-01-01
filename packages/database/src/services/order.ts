import {
  eq,
  and,
  asc,
  desc,
  count,
  sql,
  gte,
  lte,
  inArray,
  notInArray,
  isNull,
  like,
  or,
  type SQL,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { BaseService } from "./base";
import { orderStatusAuditEntry, recordAudit } from "./audit-trail";
import {
  orders,
  orderItems,
  menuItems,
  restaurants,
  tables,
  customers,
  waitingList,
  couponUsage,
  ephemeralKv,
  ORDER_STATUS,
} from "../schema";
import {
  CANCELLABLE_ORDER_STATUSES,
  ORDER_ITEM_STATUSES,
  ORDER_PAYMENT_METHODS,
  ORDER_PAYMENT_STATUSES,
  ORDER_STATUSES,
} from "@makanmasak/shared-types";
import type {
  AppliedCoupon,
  MenuItemOptions as WireMenuItemOptions,
  Order,
  OrderItem,
  OrderItemStatus,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
  SelectedCustomizations,
} from "@makanmasak/shared-types";
import {
  ApiError,
  badRequest,
  conflict,
  computeDiscountCents,
  forbidden,
  formatCurrency,
  paysServiceCharge,
} from "@makanmasak/utils";
import { amountFromCents, fromCents, toRequiredCents } from "../utils/money";
import { chunkForD1 } from "../utils/d1-chunk";
import {
  netOrderRevenueCents,
  revenueReportableOrder,
} from "../utils/order-analytics";
import {
  recoverChargeRate,
  displayRestaurantCurrency,
  requireRestaurantCurrency,
} from "../utils/order-totals";
import { IngredientConsumptionService } from "./ingredient-consumption";
import { loadAssembledMenuItemOptions } from "./menu-options";
import { TenantMemberDirectoryService } from "./TenantMemberDirectoryService";

// Derived from the shared status machine rather than restated. These two used
// to be separate hand-maintained lists and they disagreed; the gap was not
// academic, because PUT /orders/:id/status honoured the wider one while
// restoring no inventory at all, so cancelling a `preparing` order left its
// stock deducted with no way back (#282). A comment saying "keep these in
// step" is not a mechanism — this is.
const cancellableOrderStatuses = CANCELLABLE_ORDER_STATUSES;
// A diner may back out only until the kitchen starts.
const dinerCancellableOrderStatuses = ["pending", "confirmed"];
const preOrderStatuses = ["waiting", "called", "confirmed"];
// Statuses an order passes through, so only ever a small part of the history.
const openOrderStatuses = ["pending", "confirmed", "preparing", "ready"];

// `status` is a workflow state, not proof that no money has moved. The POS
// intentionally supports collecting payment without closing the ticket, so a
// pending/confirmed order may already have a completed payment transaction.
// Repricing one of those orders would leave its receipt and payment ledger at
// different totals. `paid` remains here for legacy rows written before
// `completed` became the canonical payment status.
const FINALIZED_PAYMENT_STATUSES: readonly string[] = [
  "paid",
  "completed",
  "refunded",
  "partial_refunded",
] as const;

/**
 * Money the restaurant is still holding. `cancelOrder` refuses these unless
 * the caller hands it the refund to commit alongside. A fully `refunded` order
 * is deliberately not listed.
 */
export const HELD_PAYMENT_STATUSES: readonly string[] = [
  "paid",
  "completed",
  "partial_refunded",
];

/** A refund that commits in the same batch as the cancellation, or not at all. */
export interface OrderCancellationRefund {
  /** True only while the money held is still exactly what `writes` returns. */
  guard: SQL;
  /** Payment columns the cancelled order ends with. */
  set: {
    paymentStatus: "refunded";
    refundAmountCents: number;
    paymentTransactionId: string;
  };
  /** Ledger writes, run after the cancellation has won. */
  writes: BatchItem<"sqlite">[];
}

function assertOrderTotalIsMutable(order: {
  paymentStatus?: string | null;
  orderSource?: string | null;
}): void {
  const paymentStatus = order.paymentStatus ?? "pending";
  if (FINALIZED_PAYMENT_STATUSES.includes(paymentStatus)) {
    throw new Error(
      `Cannot modify order total after payment is ${paymentStatus}`,
    );
  }

  // Platform adapters can acknowledge, cancel, and update status, but cannot
  // synchronize an item or amount change. Keep the platform's checkout and
  // the local ticket authoritative over the same total by rejecting every
  // non-direct source (including market checkouts) before stock can move.
  const orderSource = order.orderSource ?? "direct";
  if (orderSource !== "direct") {
    throw new Error(
      `Cannot modify order total for a ${orderSource} platform order`,
    );
  }
}

// These predicates repeat the read-time checks in each CAS. A payment or
// platform import arriving between the read and write must make the mutation
// lose, rather than silently change the amount after it has been settled.
const orderTotalPaymentGuard = sql`COALESCE(${orders.paymentStatus}, 'pending') NOT IN ('paid', 'completed', 'refunded', 'partial_refunded')`;
const directOrderSourceGuard = sql`COALESCE(${orders.orderSource}, 'direct') = 'direct'`;

export const orderMenuItemSummaryColumns = {
  id: true,
  name: true,
  nameEn: true,
  description: true,
  imageUrl: true,
  preparationTime: true,
} as const;

export interface CreateOrderData {
  restaurantId: string;
  tableId?: number;
  seatId?: number;
  customerId?: string;
  customerInfo?: { name?: string; phone?: string; email?: string };
  waitingListId?: string;
  waitingListCustomerPhone?: string;
  orderType?: "shop" | "table" | "seat";
  items: Array<{
    menuItemId: number;
    quantity: number;
    customizations?: SelectedCustomizations;
    notes?: string;
  }>;
  notes?: string;
  couponCodes?: string[];
  couponCode?: string;
  couponUserId?: string;
  /** Server-resolved guest identity; never accepted from an order body. */
  couponGuestIdentity?: string;
  /** Generated by guest checkout, never accepted from a request body. */
  guestAccess?: { token: string; slotKeys: string[]; tokenExpiresAt: Date };
  clientMutationId?: string;
  orderSource?:
    | "direct"
    | "market_checkout"
    | "uber_eats"
    | "foodpanda"
    | "grabfood";
  deliveryInfo?: {
    type: "dine_in" | "takeaway" | "delivery";
    address?: string;
    phone?: string;
    instructions?: string;
    deliveryFee?: number;
  };
  /**
   * Written to `ephemeral_kv` in the same batch as the order, with the new
   * order's id added to `value` as `orderId`, so a repeat of this submission
   * can be answered with the order it already created.
   */
  replayRecord?: {
    key: string;
    value: Record<string, unknown>;
    expiresAt: Date;
  };
}

export type AddOrderItemsData = CreateOrderData["items"];

export interface UpdateOrderStatusData {
  status: string;
  notes?: string;
  expectedVersion?: number;
  /** Set by the kitchen, which moves the parent after one dish changed. */
  keepItemStatuses?: boolean;
}

export interface OrderFilters {
  restaurantId?: string;
  tableId?: number;
  customerId?: string;
  status?: string | string[];
  paymentStatus?: string | string[];
  orderType?: "shop" | "table" | "seat";
  fulfillmentType?: "dine_in" | "takeaway" | "delivery";
  orderSource?:
    | "direct"
    | "market_checkout"
    | "uber_eats"
    | "foodpanda"
    | "grabfood";
  search?: string;
  /** Either end may be omitted for an open-ended range. */
  dateRange?: [Date | undefined, Date | undefined];
  minAmount?: number;
  maxAmount?: number;
  sortBy?: "createdAt" | "totalAmount" | "status" | "updatedAt";
  sortOrder?: "asc" | "desc";
}

const ORDER_SORT_COLUMNS = {
  createdAt: orders.createdAt,
  totalAmount: orders.totalAmountCents,
  status: orders.status,
  updatedAt: orders.updatedAt,
} as const;

type MenuItemRecord = Omit<typeof menuItems.$inferSelect, "options"> & {
  options?: WireMenuItemOptions | null;
};
type CatalogMenuItemOptions = NonNullable<MenuItemRecord["options"]>;
type MenuItemCustomizationGroup = NonNullable<
  CatalogMenuItemOptions["customizations"]
>[number];
type MenuItemCustomizationChoice =
  MenuItemCustomizationGroup["choices"][number];
type SelectedCustomizationOption = NonNullable<
  SelectedCustomizations["options"]
>[number];
type SelectedAddOn = NonNullable<SelectedCustomizations["addOns"]>[number];

type PreparedOrderItem = {
  menuItemId: number;
  quantity: number;
  preparationTime: number | null;
  unitPrice: number;
  totalPrice: number;
  unitPriceCents: number;
  totalPriceCents: number;
  unitCostCents: number | null;
  customizations: SelectedCustomizations | undefined;
  notes: string | undefined;
  itemSnapshot: {
    name: string;
    description?: string;
    imageUrl?: string;
    category: string;
    price: number;
    unitPrice: number;
    customizations: SelectedCustomizations | undefined;
  };
};

type PrepTimeOrderItem = {
  quantity: number;
  preparationTime?: number | null;
  customizations?: {
    options?: unknown[];
    addOns?: unknown[];
  };
};

type OrderMenuItemSummary = Pick<
  typeof menuItems.$inferSelect,
  keyof typeof orderMenuItemSummaryColumns
>;

type OrderItemWithRelations = typeof orderItems.$inferSelect & {
  menuItem?: OrderMenuItemSummary | null;
};

type OrderRestaurantRelation = Pick<
  typeof restaurants.$inferSelect,
  "id" | "name"
> &
  Partial<Pick<typeof restaurants.$inferSelect, "phone" | "settings">>;
type OrderTableRelation = Pick<typeof tables.$inferSelect, "id" | "number">;
type OrderCustomerRelation = Pick<
  typeof customers.$inferSelect,
  "id" | "displayName" | "primaryPhone"
>;

type OrderWithRelations = typeof orders.$inferSelect & {
  items?: OrderItemWithRelations[];
  restaurant?: OrderRestaurantRelation | null;
  table?: OrderTableRelation | null;
  customer?: OrderCustomerRelation | null;
};

function resolveMoneyCents(
  cents: number | string | null | undefined,
  label: string,
): number {
  if (cents != null) {
    const normalizedCents = typeof cents === "string" ? Number(cents) : cents;
    if (Number.isFinite(normalizedCents)) {
      return Math.round(normalizedCents);
    }
  }

  throw new Error(`${label} cents are required`);
}

function normalizeMoneyAmount(
  amount: number | null | undefined,
  label: string,
): number {
  if (amount == null) return 0;
  if (!Number.isFinite(amount)) {
    throw new Error(`${label} must be finite`);
  }
  return amount;
}

function findCatalogChoice(
  groups: MenuItemCustomizationGroup[],
  selected: SelectedCustomizationOption,
  menuItemId: number,
): {
  group: MenuItemCustomizationGroup;
  choice: MenuItemCustomizationChoice;
} {
  const selectedChoiceId = selected.choiceId || selected.id;
  const groupCandidates =
    selected.id && selected.id !== selectedChoiceId
      ? groups.filter((group) => group.id === selected.id)
      : groups;

  for (const group of groupCandidates) {
    const choice = group.choices.find(
      (choice) => choice.id === selectedChoiceId || choice.id === selected.id,
    );
    if (choice) return { group, choice };
  }

  throw new Error(
    `Unknown customization choice ${selectedChoiceId} for menu item ${menuItemId}`,
  );
}

/**
 * Group-level rules: whether a group must be answered, and how many answers it
 * takes. Everything else about a selection is checked as it is resolved, but
 * these three can only be judged once the whole item is in hand — "no choice at
 * all" is invisible from inside the loop over what was chosen.
 *
 * They are also the rules the customer app enforces by disabling controls,
 * which is exactly why they need a second home here: a request that never went
 * through that UI would otherwise book a required 辣度 as unanswered, or put
 * five toppings in a group capped at three.
 */
/**
 * Stable prefix so the API layer can answer 400 INVALID_CUSTOMIZATION instead
 * of letting a client mistake surface as a 500. Matching on message text is the
 * convention already in use here ("Menu item N is not available"); a shared
 * prefix keeps it to one pattern instead of three.
 */
export const INVALID_CUSTOMIZATION_PREFIX = "Invalid customization:";

function assertCustomizationGroupRules(
  groups: MenuItemCustomizationGroup[],
  selectedOptions: NonNullable<SelectedCustomizations["options"]>,
  menuItemId: number,
): void {
  const chosenPerGroup = new Map<string, number>();
  for (const option of selectedOptions) {
    chosenPerGroup.set(option.id, (chosenPerGroup.get(option.id) ?? 0) + 1);
  }

  for (const group of groups) {
    const chosen = chosenPerGroup.get(group.id) ?? 0;

    if (group.required && chosen === 0) {
      throw new Error(
        `${INVALID_CUSTOMIZATION_PREFIX} group ${group.id} is required for menu item ${menuItemId}`,
      );
    }

    if (group.type === "single" && chosen > 1) {
      throw new Error(
        `${INVALID_CUSTOMIZATION_PREFIX} group ${group.id} accepts a single choice for menu item ${menuItemId}`,
      );
    }

    if (
      group.type === "multiple" &&
      group.maxSelections != null &&
      chosen > group.maxSelections
    ) {
      throw new Error(
        `${INVALID_CUSTOMIZATION_PREFIX} group ${group.id} allows at most ${group.maxSelections} choices for menu item ${menuItemId}`,
      );
    }
  }
}

/**
 * The owner's manual sold-out switch. It reaches the catalog as
 * `available: false` on the individual size / choice / add-on, and it has to be
 * refused here as well as hidden in the app: the flag is flipped mid-service,
 * so a modal opened a minute earlier still offers what has since run out.
 */
function assertChoiceAvailable(
  option: { available?: boolean },
  label: string,
  menuItemId: number,
): void {
  if (option.available === false) {
    throw new Error(
      `${INVALID_CUSTOMIZATION_PREFIX} ${label} is sold out for menu item ${menuItemId}`,
    );
  }
}

export function resolveCatalogCustomizations(
  menuItem: MenuItemRecord,
  selected: SelectedCustomizations | undefined,
): {
  customizations: SelectedCustomizations | undefined;
  additionalUnitPriceCents: number;
} {
  const catalogOptions = menuItem.options ?? {};
  const customizations: SelectedCustomizations = {};
  let additionalUnitPriceCents = 0;

  if (selected?.size) {
    const size = catalogOptions.sizes?.find(
      (catalogSize) => catalogSize.id === selected.size?.id,
    );
    if (!size) {
      throw new Error(
        `Unknown size ${selected.size.id} for menu item ${menuItem.id}`,
      );
    }

    assertChoiceAvailable(size, `size ${size.id}`, menuItem.id);

    const priceAdjustment = normalizeMoneyAmount(
      size.priceAdjustment,
      `Size ${size.id} price adjustment`,
    );
    additionalUnitPriceCents += toRequiredCents(priceAdjustment);
    customizations.size = {
      id: size.id,
      name: size.name,
      priceAdjustment,
    };
  }

  if (selected?.options?.length) {
    const groups = catalogOptions.customizations ?? [];
    // Keyed with the group: the menu form reuses "choice-1" in every group.
    const seenChoices = new Set<string>();
    customizations.options = selected.options.map((selectedOption) => {
      const { group, choice } = findCatalogChoice(
        groups,
        selectedOption,
        menuItem.id,
      );
      const choiceKey = `${group.id}/${choice.id}`;
      if (seenChoices.has(choiceKey)) {
        throw new Error(
          `Duplicate customization choice ${choice.id} for menu item ${menuItem.id}`,
        );
      }
      seenChoices.add(choiceKey);

      assertChoiceAvailable(choice, `choice ${choice.id}`, menuItem.id);

      const priceAdjustment = normalizeMoneyAmount(
        choice.priceAdjustment,
        `Customization choice ${choice.id} price adjustment`,
      );
      additionalUnitPriceCents += toRequiredCents(priceAdjustment);
      return {
        id: group.id,
        optionName: group.name,
        choiceId: choice.id,
        choiceName: choice.name,
        priceAdjustment,
      };
    });
  }

  if (selected?.addOns?.length) {
    const catalogAddOns = catalogOptions.addOns ?? [];
    const seenAddOnIds = new Set<string>();
    customizations.addOns = selected.addOns.map(
      (selectedAddOn: SelectedAddOn) => {
        const addOn = catalogAddOns.find(
          (catalogAddOn) => catalogAddOn.id === selectedAddOn.id,
        );
        if (!addOn) {
          throw new Error(
            `Unknown add-on ${selectedAddOn.id} for menu item ${menuItem.id}`,
          );
        }
        if (seenAddOnIds.has(addOn.id)) {
          throw new Error(
            `Duplicate add-on ${addOn.id} for menu item ${menuItem.id}`,
          );
        }
        seenAddOnIds.add(addOn.id);
        assertChoiceAvailable(addOn, `add-on ${addOn.id}`, menuItem.id);

        const quantity = selectedAddOn.quantity || 1;
        if (!Number.isInteger(quantity) || quantity < 1) {
          throw new Error(
            `Invalid add-on quantity ${quantity} for menu item ${menuItem.id}`,
          );
        }
        if (addOn.maxQuantity != null && quantity > addOn.maxQuantity) {
          throw new Error(
            `Add-on ${addOn.id} quantity exceeds maximum for menu item ${menuItem.id}`,
          );
        }

        const unitPrice = normalizeMoneyAmount(
          addOn.price,
          `Add-on ${addOn.id} price`,
        );
        const unitPriceCents = toRequiredCents(unitPrice);
        const totalPrice = fromCents(unitPriceCents * quantity);
        additionalUnitPriceCents += unitPriceCents * quantity;
        return {
          id: addOn.id,
          name: addOn.name,
          unitPrice,
          quantity,
          totalPrice,
        };
      },
    );
  }

  if (selected?.specialInstructions) {
    customizations.specialInstructions = selected.specialInstructions;
  }

  assertCustomizationGroupRules(
    catalogOptions.customizations ?? [],
    customizations.options ?? [],
    menuItem.id,
  );

  return {
    customizations:
      Object.keys(customizations).length > 0 ? customizations : undefined,
    additionalUnitPriceCents,
  };
}

// Drizzle's `timestamp_ms` mode returns `Date` objects. The wire contract for
// orders is Unix-ms integers, so convert before leaving the service boundary —
// otherwise `JSON.stringify` silently turns Dates into ISO strings and
// downstream arithmetic like `Date.now() - createdAt` coerces to NaN.
function toMillis(value: Date | number | null | undefined): number | null {
  if (value == null) return null;
  return value instanceof Date ? value.getTime() : value;
}

// `orders.status`, `orders.payment_status`, `orders.payment_method` and
// `order_items.status` are all unconstrained TEXT columns, so the DTO boundary
// is where the canonical value domains get re-established. A value outside its
// domain falls back to the column default rather than being cast through as a
// valid-looking one — that silent cast is what let "unpaid" and friends drift
// into the order surface unnoticed (#206).
function toOrderStatus(value: string): OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value)
    ? (value as OrderStatus)
    : "pending";
}

function toOrderPaymentStatus(value: string | null): OrderPaymentStatus {
  // Legacy spelling of `completed`; reading it as unpaid would hide the money
  // a cancellation is about to refund.
  if (value === "paid") return "completed";
  return value !== null &&
    (ORDER_PAYMENT_STATUSES as readonly string[]).includes(value)
    ? (value as OrderPaymentStatus)
    : "pending";
}

function toOrderPaymentMethod(
  value: string | null,
): OrderPaymentMethod | undefined {
  return value !== null &&
    (ORDER_PAYMENT_METHODS as readonly string[]).includes(value)
    ? (value as OrderPaymentMethod)
    : undefined;
}

function toOrderItemStatus(value: string): OrderItemStatus {
  return (ORDER_ITEM_STATUSES as readonly string[]).includes(value)
    ? (value as OrderItemStatus)
    : "pending";
}

export class OrderService extends BaseService {
  /**
   * What re-pricing an existing order needs from its restaurant: the currency
   * every derived amount is rounded to, and the configured rates that
   * `recoverChargeRate` prefers over the stored ratio.
   */
  private async loadRepricingContext(
    restaurantId: string,
    fulfillment?: string,
  ) {
    const restaurant = await this.db.query.restaurants.findFirst({
      where: eq(restaurants.id, restaurantId),
      columns: { settings: true },
    });
    const settings = restaurant?.settings ?? {};
    return {
      currency: requireRestaurantCurrency(settings.currency, restaurantId),
      taxRate: settings.taxRate,
      serviceChargeRate: paysServiceCharge(settings, fulfillment)
        ? settings.serviceChargeRate
        : 0,
    };
  }

  /**
   * Restaurant settings are optional JSON, so absence must be an explicit
   * opt-out rather than a truthy UI default. The API service calls this after
   * creating a pending order, then drives the ordinary confirmation workflow.
   */
  async isAutoAcceptOrdersEnabled(restaurantId: string): Promise<boolean> {
    const restaurant = await this.db.query.restaurants.findFirst({
      where: eq(restaurants.id, restaurantId),
      columns: { settings: true },
    });

    return restaurant?.settings?.autoAcceptOrders === true;
  }

  // 獲取餐廳最低消費設定
  async getMinimumOrderAmount(
    restaurantId: string,
  ): Promise<{ minOrderAmount: number; enabled: boolean }> {
    try {
      const restaurant = await this.db.query.restaurants.findFirst({
        where: eq(restaurants.id, restaurantId),
        columns: {
          settings: true,
          isAvailable: true,
        },
      });

      if (!restaurant) {
        throw new Error("Restaurant not found");
      }

      const settings = restaurant.settings || {};
      const minOrderAmount = settings.minOrderAmount || 0;

      return {
        minOrderAmount,
        enabled: minOrderAmount > 0 && restaurant.isAvailable,
      };
    } catch (error) {
      this.handleError(error, "getMinimumOrderAmount");
    }
  }

  // 創建訂單
  async createOrder(data: CreateOrderData): Promise<Order> {
    try {
      // 驗證餐廳、桌子、候位預點與餐點品項（唯讀前置檢查並行執行，維持既有錯誤優先順序）
      // Convert restaurantId to string for UUID comparison
      const restaurantIdStr = String(data.restaurantId);
      const [
        restaurantOutcome,
        tableOutcome,
        waitingListOutcome,
        preparedItemsOutcome,
      ] = await Promise.allSettled([
        this.db.query.restaurants.findFirst({
          where: eq(restaurants.id, restaurantIdStr),
        }),
        data.tableId
          ? this.db.query.tables.findFirst({
              columns: {
                id: true,
                number: true,
                isActive: true,
                restaurantId: true,
              },
              where: eq(tables.id, data.tableId),
            })
          : Promise.resolve(undefined),
        data.waitingListId
          ? this.validateWaitingListPreOrder(
              data.waitingListId,
              data.restaurantId,
              data.waitingListCustomerPhone,
            )
          : Promise.resolve(undefined),
        this.prepareOrderItems(restaurantIdStr, data.items),
      ]);

      if (restaurantOutcome.status === "rejected") {
        throw restaurantOutcome.reason;
      }
      const restaurant = restaurantOutcome.value;

      // 這些是顧客請求本身的問題，不是伺服器故障。丟 ApiError（來自
      // @makanmasak/utils，與 API 層 re-export 的是同一個類別）讓
      // app-factory 的 `err instanceof ApiError` 分支直接輸出 4xx，
      // 而不是掉進 ErrorSanitizer 變成 500 GENERIC_ERROR（#352）。
      if (!restaurant || !restaurant.isAvailable) {
        throw conflict("Restaurant is not available", "RESTAURANT_UNAVAILABLE");
      }

      // 平台示範店（0033）：onboarding 首頁讓潛在店家親手走一次點餐，
      // 但任何訂單路徑（訪客、會員、揪團、市集結帳）都不能真的成立。
      if (restaurant.isDemo) {
        throw forbidden(
          "This is a demo restaurant. Orders and bookings are not accepted.",
          "DEMO_RESTAURANT",
        );
      }

      // 外送必須由店家開啟才收單。前端只是不顯示外送選項，直接打 API 帶
      // `deliveryInfo.type = "delivery"` 一樣建得起來（#295）。守門放在這裡而
      // 不是路由層，因為 orders / guest-orders / market-checkouts / group-orders
      // 四條路徑都經過 createOrder。
      //
      // 判斷條件與 `hasEnabledFulfillmentMethod`（探索頁與餐廳清單用來標「可外
      // 送」的那一個）相同：settings 旗標或 supports_delivery 欄位任一為真即
      // 放行，否則探索頁掛著「可外送」的店會拒收自己招來的訂單。
      //
      // 只擋外送。內用與外帶沒有相同處理：`enableDineIn` / `enableTakeaway` 對
      // 從未存過設定的店家是 undefined，在這裡當成「關閉」會把現有的內用與外帶
      // 訂單全部擋掉（market-checkouts 每一張都是 takeaway）。外送的 undefined
      // 本來就等於關閉 —— 前端也是 `?? false` —— 所以這道門只會擋掉 UI 從未
      // 提供過的訂單。
      const settings = restaurant.settings || {};
      // Every derived amount below is rounded to this currency's precision.
      const currency = requireRestaurantCurrency(
        settings.currency,
        restaurantIdStr,
      );
      if (data.deliveryInfo?.type === "delivery") {
        if (!settings.enableDelivery && !restaurant.supportsDelivery) {
          throw new Error("DELIVERY_NOT_ENABLED");
        }
      }

      let orderTable: OrderTableRelation | undefined;
      // Only validate table for dine-in orders (tableId provided)
      if (data.tableId) {
        if (tableOutcome.status === "rejected") {
          throw tableOutcome.reason;
        }
        const table = tableOutcome.value;

        if (
          !table ||
          !table.isActive ||
          String(table.restaurantId) !== restaurantIdStr
        ) {
          throw conflict("Table is not available", "TABLE_UNAVAILABLE");
        }
        orderTable = { id: table.id, number: table.number };
      }

      if (waitingListOutcome.status === "rejected") {
        throw waitingListOutcome.reason;
      }

      if (preparedItemsOutcome.status === "rejected") {
        throw preparedItemsOutcome.reason;
      }
      const {
        subtotalCents,
        orderItemsData,
        requestedQuantities,
        menuItemMap,
      } = preparedItemsOutcome.value;

      const subtotal = fromCents(subtotalCents);

      // 優惠券驗證和折扣計算
      let discountAmount = 0;
      let appliedCoupons: AppliedCoupon[] = [];
      let couponService: InstanceType<
        typeof import("./coupon").CouponService
      > | null = null;

      if (data.couponCode !== undefined && data.couponCodes !== undefined) {
        throw badRequest(
          "Supply couponCode or couponCodes, not both",
          "COUPON_INVALID",
        );
      }
      const couponCodes =
        data.couponCodes ?? (data.couponCode ? [data.couponCode] : []);
      if (couponCodes.length) {
        const { CouponService } = await import("./coupon");
        couponService = new CouponService(this.d1, this.env);
        const validationResult = await couponService.validateCoupons({
          codes: couponCodes,
          restaurantId: data.restaurantId.toString(),
          orderAmount: subtotal,
          userId: data.couponUserId,
          menuItems: data.items,
          currency,
          guestIdentity: data.couponGuestIdentity,
        });
        if (!validationResult.valid) {
          throw badRequest(
            `優惠券驗證失敗: ${validationResult.error}`,
            "COUPON_INVALID",
          );
        }
        discountAmount = validationResult.discountAmount ?? 0;
        appliedCoupons = validationResult.appliedCoupons ?? [];
      }

      // 驗證最低消費（在折扣後但在計算稅金前）
      const minOrderAmount = settings.minOrderAmount || 0;
      const orderAmountAfterDiscount = subtotal - discountAmount;

      if (minOrderAmount > 0 && orderAmountAfterDiscount < minOrderAmount) {
        const shortfall = minOrderAmount - orderAmountAfterDiscount;
        // 幣別跟著店家設定走。這裡曾經硬寫 `RM`，所以一家 TWD 的店會告訴
        // 顧客「最低消費 RM300」（#352）。details 帶結構化數字，前端可以自己
        // 排版，不必去 parse 這句話。
        throw badRequest(
          `訂單未達最低消費標準。最低消費：${formatCurrency(
            minOrderAmount,
            currency,
          )}，目前金額：${formatCurrency(
            orderAmountAfterDiscount,
            currency,
          )}，還需：${formatCurrency(shortfall, currency)}`,
          "MINIMUM_ORDER_NOT_MET",
          {
            minOrderAmount,
            currentAmount: orderAmountAfterDiscount,
            shortfall,
            currency,
          },
        );
      }

      // 外送費一律由店家設定決定。請求 body 帶的 `deliveryFee` 只當顯示值，
      // 不參與計價 —— 否則顧客自己填 0 元外送費就成立（#295）。
      const deliveryFee =
        data.deliveryInfo?.type === "delivery"
          ? (settings.deliveryFee ?? 0)
          : 0;

      // 計算稅金和服務費（考慮折扣）
      const taxRate = settings.taxRate || 0;
      const serviceChargeRate = paysServiceCharge(
        settings,
        data.deliveryInfo?.type,
      )
        ? settings.serviceChargeRate || 0
        : 0;
      const {
        taxAmountCents,
        serviceChargeCents,
        discountAmountCents,
        deliveryFeeCents,
        totalAmountCents,
      } = this.calculateOrderTotal({
        currency,
        subtotalCents,
        taxRate,
        serviceChargeRate,
        discountCents: toRequiredCents(discountAmount),
        deliveryFeeCents: toRequiredCents(deliveryFee),
      });

      // 寫回伺服器端算出的金額，覆蓋顧客送上來的。除了不信任來源之外，
      // `addItemsToOrder` 重算總額時也是從這裡把外送費讀回來的，兩者必須是
      // 同一個數字。非外送單一律寫 0，順便洗掉客戶端硬塞的運費。
      const deliveryInfo = data.deliveryInfo
        ? { ...data.deliveryInfo, deliveryFee: fromCents(deliveryFeeCents) }
        : undefined;

      // 生成訂單號碼
      const orderNumber = this.generateOrderNumber(data.restaurantId);

      // ---- 原子寫入階段 ----
      // 生產環境 D1 不支援互動式 BEGIN（db.transaction 必定失敗），
      // 唯一的原子提交原語是 db.batch：整批語句在單一交易中循序執行，
      // 任一失敗即全部回滾 — 不會留下孤兒訂單、優惠券消耗或庫存漂移。
      // orders.id 是 UUID text，order_items / coupon_usage 透過唯一的
      // order_number 子查詢在同一批次內回填外鍵。
      const orderIdRef = sql<string>`(select ${orders.id} from ${orders} where ${orders.orderNumber} = ${orderNumber})`;

      // One statement per chunk: D1 binds at most 100 parameters each.
      const itemInserts = chunkForD1(orderItemsData, orderItems).map((chunk) =>
        this.db
          .insert(orderItems)
          .values(
            chunk.map((item) => ({
              ...this.toOrderItemInsert(item),
              orderId: orderIdRef as unknown as string,
            })),
          )
          .returning(),
      );

      const writeStatements: BatchItem<"sqlite">[] = [
        this.db
          .insert(orders)
          .values({
            // A ticket may close after validation. No matching row yields
            // NULL, so orders.restaurant_id aborts the entire D1 batch.
            restaurantId: data.waitingListId
              ? sql<string>`(SELECT ${waitingList.restaurantId} FROM ${waitingList}
                  WHERE ${waitingList.id} = ${data.waitingListId}
                  AND ${waitingList.restaurantId} = ${data.restaurantId}
                  AND ${waitingList.customerPhone} = ${data.waitingListCustomerPhone}
                  AND ${inArray(waitingList.status, preOrderStatuses)})`
              : data.restaurantId,
            tableId: data.tableId,
            seatId: data.seatId,
            customerId: data.customerId,
            waitingListId: data.waitingListId,
            orderNumber,
            orderType: data.orderType,
            subtotalCents,
            taxAmountCents,
            serviceChargeCents,
            discountAmountCents,
            totalAmountCents,
            customerInfo: data.customerInfo,
            notes: data.notes,
            couponCode: appliedCoupons[0]?.code,
            appliedCoupons: appliedCoupons.map(
              ({ discountAmount, ...coupon }) => ({
                ...coupon,
                discountAmountCents: toRequiredCents(discountAmount),
              }),
            ),
            ...(data.clientMutationId
              ? { clientMutationId: data.clientMutationId }
              : {}),
            orderSource: data.orderSource || "direct",
            deliveryInfo,
            estimatedPrepTime: this.calculateEstimatedPrepTime(orderItemsData),
          })
          .returning(),
        ...itemInserts,
      ];

      if (data.guestAccess) {
        const { token, slotKeys, tokenExpiresAt } = data.guestAccess;
        const now = Date.now();
        const expiresAt = new Date(now + 2 * 60 * 60 * 1000);
        const lookup = sql<string>`'guest_active_lookup:' || ${orderIdRef}`;
        // Pick a free slot inside the order transaction. A full device has
        // no match, so the NOT NULL value constraint rolls back the order.
        const slot = sql<string>`(
          SELECT candidate.value FROM json_each(${JSON.stringify(slotKeys)}) AS candidate
          WHERE NOT EXISTS (
            SELECT 1 FROM ${ephemeralKv}
            WHERE ${ephemeralKv.key} = candidate.value AND ${ephemeralKv.expiresAt} > ${now}
          ) ORDER BY candidate.key LIMIT 1
        )`;
        writeStatements.push(
          this.db
            .insert(ephemeralKv)
            .values({ key: lookup, value: slot, expiresAt }),
          this.db
            .insert(ephemeralKv)
            .values({
              key: sql<string>`(SELECT ${ephemeralKv.value} FROM ${ephemeralKv} WHERE ${ephemeralKv.key} = ${lookup})`,
              value: orderIdRef,
              expiresAt,
            })
            .onConflictDoUpdate({
              target: ephemeralKv.key,
              set: { value: orderIdRef, expiresAt },
            }),
          this.db.insert(ephemeralKv).values({
            key: `guest_token:${token}`,
            value: sql<string>`json_object('orderId', ${orderIdRef}, 'restaurantId', ${restaurantIdStr}, 'guestName', ${data.customerInfo?.name ?? ""}, 'createdAt', ${now})`,
            expiresAt: tokenExpiresAt,
          }),
        );
      }

      if (data.replayRecord) {
        const { key, expiresAt } = data.replayRecord;
        const value = sql<string>`json_set(${JSON.stringify(data.replayRecord.value)}, '$.orderId', ${orderIdRef})`;
        writeStatements.push(
          this.db
            .insert(ephemeralKv)
            .values({ key, value, expiresAt })
            .onConflictDoUpdate({
              target: ephemeralKv.key,
              set: { value, expiresAt },
            }),
        );
      }

      // 優惠券名額仍須先佔用；其餘庫存與帳本寫入一律留在下面同一個
      // D1 batch，不能靠補償交易修復。
      const claimedCouponIds: number[] = [];
      const releaseClaimedCoupons = async () => {
        const releases = await Promise.allSettled(
          claimedCouponIds.map((id) => couponService!.releaseUsageSlot(id)),
        );
        const failure = releases.find((result) => result.status === "rejected");
        if (failure?.status === "rejected") throw failure.reason;
      };
      const ingredientConsumption = new IngredientConsumptionService(this.db);
      for (const coupon of appliedCoupons) {
        writeStatements.push(
          this.db.insert(couponUsage).values({
            couponId: coupon.couponId,
            orderId: orderIdRef as unknown as string,
            userId: data.couponUserId,
            guestIdentity: data.couponGuestIdentity,
            discountAmountCents: toRequiredCents(coupon.discountAmount),
            originalAmountCents: subtotalCents,
            finalAmountCents: totalAmountCents,
            status: "active",
          }),
        );
      }

      writeStatements.push(
        ...this.menuStockWrites(restaurantIdStr, requestedQuantities),
        ...(await ingredientConsumption.buildConsumptionWrites(
          data.restaurantId,
          data.items,
          { orderId: orderIdRef },
        )),
      );

      writeStatements.push(
        this.db
          .update(restaurants)
          .set({
            totalOrders: sql`${restaurants.totalOrders} + 1`,
          })
          .where(eq(restaurants.id, data.restaurantId)),
      );

      let batchResults: unknown[];
      try {
        for (const coupon of appliedCoupons) {
          await couponService!.claimUsageSlot(coupon.couponId);
          claimedCouponIds.push(coupon.couponId);
        }
        batchResults = await this.db.batch(
          writeStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
        );
      } catch (error) {
        await releaseClaimedCoupons();
        if (
          error instanceof Error &&
          /COUPON_GUEST_LIMIT_REACHED/.test(error.message)
        ) {
          throw badRequest("您已達到此優惠券的使用次數上限", "COUPON_INVALID");
        }
        if (
          error instanceof Error &&
          /NOT NULL constraint failed: restaurants\.id/i.test(error.message)
        ) {
          // 有人在這張單準備期間把庫存買走了。與改單路徑
          // (`mapOrderItemMutationError`) 對外同一個代碼與狀態碼，顧客端才
          // 不會因為走哪條路而看到兩種結果。
          throw conflict("Insufficient inventory", "INSUFFICIENT_INVENTORY");
        }
        throw error;
      }

      const [order] = batchResults[0] as (typeof orders.$inferSelect)[];
      const items = batchResults
        .slice(1, 1 + itemInserts.length)
        .flat() as (typeof orderItems.$inferSelect)[];

      await this.recomputeMemberProjection(order);

      // Only member orders need the customer relation, which wasn't read during validation.
      if (order.customerId) {
        try {
          const fullOrder = await this.getOrder(order.id);
          if (fullOrder) return fullOrder;
        } catch {
          // A read failure after commit must not turn a successful order into a retry.
        }
      }
      return this.mapToOrder({
        ...order,
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          phone: restaurant.phone,
          settings: restaurant.settings,
        },
        table: orderTable,
        items: items.map((item) => {
          const menu = menuItemMap.get(item.menuItemId);
          if (!menu) return item;
          const { id, name, nameEn, description, imageUrl, preparationTime } =
            menu;
          return {
            ...item,
            menuItem: {
              id,
              name,
              nameEn,
              description,
              imageUrl,
              preparationTime,
            },
          };
        }),
      });
    } catch (error) {
      // A business-rule rejection raised above already carries its code and
      // status. Everything below this line inspects `message` and ends at
      // `handleError`, which rebuilds the error as a plain `Error` — so
      // without this line an ApiError loses its identity here and surfaces
      // as a 500 anyway (#352).
      if (error instanceof ApiError) throw error;

      const message = error instanceof Error ? error.message : String(error);
      if (
        data.guestAccess &&
        /NOT NULL constraint failed: ephemeral_kv\.value/i.test(message)
      ) {
        if (data.orderSource === "market_checkout") {
          throw conflict(
            "No open order slots at this vendor",
            "MARKET_VENDOR_ACTIVE_ORDER_EXISTS",
          );
        }
        throw new ApiError(
          "ACTIVE_GUEST_ORDER_EXISTS",
          "No open order slots at this restaurant",
          429,
        );
      }
      if (
        data.waitingListId &&
        /NOT NULL constraint failed: orders\.restaurant_id/i.test(message)
      ) {
        throw new Error("WAITING_LIST_TICKET_NOT_ACTIVE");
      }
      // Different SQLite / D1 surfaces quote the UNIQUE violation column
      // differently:
      //   - local miniflare:    "UNIQUE constraint failed: orders.restaurant_id, orders.client_mutation_id"
      //   - CI wrangler dev D1: "Failed query: insert into \"orders\" (..., \"client_mutation_id\", ...)"
      // Match on the column name alone so both formats map to the
      // same CLIENT_MUTATION_DUPLICATE path that the route translates
      // to 409.
      if (
        message.includes("UNIQUE constraint failed") &&
        message.includes("client_mutation_id")
      ) {
        throw new Error("CLIENT_MUTATION_DUPLICATE");
      }

      if (
        message.includes("UNIQUE constraint failed") &&
        message.includes("waiting_list_id")
      ) {
        throw new Error("WAITING_LIST_PREORDER_EXISTS");
      }

      this.handleError(error, "createOrder");
    }
  }

  private async validateWaitingListPreOrder(
    waitingListId: string,
    restaurantId: string,
    customerPhone?: string,
  ): Promise<void> {
    const entry = await this.db.query.waitingList.findFirst({
      where: eq(waitingList.id, waitingListId),
    });

    if (!entry || entry.restaurantId !== restaurantId) {
      throw new Error("WAITING_LIST_TICKET_NOT_FOUND");
    }

    if (!preOrderStatuses.includes(entry.status)) {
      throw new Error("WAITING_LIST_TICKET_NOT_ACTIVE");
    }

    if (!customerPhone || entry.customerPhone !== customerPhone) {
      throw new Error("WAITING_LIST_PHONE_MISMATCH");
    }
  }

  async confirmWaitingListPreOrders(
    waitingListId: string,
    tableId: number,
  ): Promise<Order[]> {
    const now = new Date();
    const changed = await this.db
      .update(orders)
      .set({
        tableId,
        status: ORDER_STATUS.CONFIRMED,
        version: sql`${orders.version} + 1`,
        confirmedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(orders.waitingListId, waitingListId),
          eq(orders.status, ORDER_STATUS.PENDING),
        ),
      )
      .returning({ id: orders.id, restaurantId: orders.restaurantId });
    await recordAudit(
      this.db,
      changed.map((order) =>
        orderStatusAuditEntry({
          orderId: order.id,
          restaurantId: order.restaurantId,
          from: ORDER_STATUS.PENDING,
          to: ORDER_STATUS.CONFIRMED,
          metadata: { source: "waiting_list", waitingListId },
        }),
      ),
    );

    const confirmedOrders = await this.db.query.orders.findMany({
      where: and(
        eq(orders.waitingListId, waitingListId),
        eq(orders.status, ORDER_STATUS.CONFIRMED),
      ),
      with: {
        restaurant: {
          columns: { id: true, name: true, settings: true },
        },
        table: {
          columns: { id: true, number: true },
        },
        items: {
          with: {
            menuItem: {
              columns: orderMenuItemSummaryColumns,
            },
          },
        },
      },
    });

    return confirmedOrders.map((order) => this.mapToOrder(order));
  }

  async cancelWaitingListPreOrders(waitingListId: string): Promise<void> {
    // This used to flip the status with a bare UPDATE, which put back nothing
    // -- not the menu-item inventory the pre-order held, and (once #278 landed)
    // not the ingredients it consumed either. Cancelling is not a status
    // change; it is a status change plus two restores, and cancelOrder is the
    // one place that knows that. Duplicating it here is how the halves drift
    // apart.
    const pending = await this.db
      .select({ id: orders.id, restaurantId: orders.restaurantId })
      .from(orders)
      .where(
        and(
          eq(orders.waitingListId, waitingListId),
          eq(orders.status, ORDER_STATUS.PENDING),
        ),
      );

    for (const { id, restaurantId } of pending) {
      try {
        await this.cancelOrder(id, "Waiting list entry cancelled");
        await recordAudit(this.db, [
          orderStatusAuditEntry({
            orderId: id,
            restaurantId,
            from: ORDER_STATUS.PENDING,
            to: ORDER_STATUS.CANCELLED,
            metadata: { source: "waiting_list", waitingListId },
          }),
        ]);
      } catch (error) {
        // A pre-order that moved out of pending between the read and the
        // cancel is somebody else's business now. Losing one must not leave
        // the rest of the list uncancelled.
        console.error(
          `Waiting list pre-order ${id} could not be cancelled:`,
          error,
        );
      }
    }
  }

  // 獲取訂單詳情
  async getOrder(
    id: string,
    /** Restrict the read to one customer's own order. */
    scope?: { customerId: string },
  ): Promise<Order | null> {
    try {
      const order = await this.db.query.orders.findFirst({
        where: scope
          ? and(eq(orders.id, id), eq(orders.customerId, scope.customerId))
          : eq(orders.id, id),
        with: {
          restaurant: {
            columns: {
              id: true,
              name: true,
              phone: true,
              settings: true,
            },
          },
          table: {
            columns: {
              id: true,
              number: true,
            },
          },
          customer: {
            columns: {
              id: true,
              displayName: true,
              primaryPhone: true,
            },
          },
          items: {
            with: {
              menuItem: {
                columns: orderMenuItemSummaryColumns,
              },
            },
          },
        },
      });

      return order ? this.mapToOrder(order) : null;
    } catch (error) {
      this.handleError(error, "getOrder");
    }
  }

  async addItemsToOrder(
    id: string,
    items: AddOrderItemsData,
    expectedVersion?: number,
  ): Promise<Order> {
    try {
      if (!items.length) {
        throw new Error("Order must contain at least one item");
      }

      const existingOrder = await this.db.query.orders.findFirst({
        where: eq(orders.id, id),
      });
      if (!existingOrder) {
        throw new Error("Order not found");
      }
      const canAddItems = [ORDER_STATUS.PENDING, ORDER_STATUS.CONFIRMED].some(
        (status) => status === existingOrder.status,
      );
      if (!canAddItems) {
        throw new Error(
          `Cannot add items to an order with status: ${existingOrder.status}`,
        );
      }
      if (existingOrder.couponCode || existingOrder.appliedCoupons?.length) {
        throw badRequest(
          "Cancel and reorder to change items on a coupon order",
          "COUPON_ORDER_IMMUTABLE",
        );
      }
      assertOrderTotalIsMutable(existingOrder);
      // Compared here rather than at the route, and that placement is the
      // whole point: this read is the one that feeds the CAS below, so
      // "caller's version == this read" plus "this read == write-time version"
      // together mean the caller's version held for the entire operation. The
      // same check one layer up leaves a window between its read and this one.
      if (
        expectedVersion != null &&
        existingOrder.version !== expectedVersion
      ) {
        throw new Error("Order version conflict");
      }

      const {
        subtotalCents: addedSubtotalCents,
        orderItemsData,
        requestedQuantities,
      } = await this.prepareOrderItems(existingOrder.restaurantId, items);

      const currentSubtotalCents = resolveMoneyCents(
        existingOrder.subtotalCents,
        "Order subtotal",
      );
      const currentTaxCents = resolveMoneyCents(
        existingOrder.taxAmountCents,
        "Order tax amount",
      );
      const currentServiceChargeCents = resolveMoneyCents(
        existingOrder.serviceChargeCents,
        "Order service charge",
      );
      const currentDiscountCents = resolveMoneyCents(
        existingOrder.discountAmountCents,
        "Order discount amount",
      );
      const pricing = await this.loadRepricingContext(
        existingOrder.restaurantId,
        existingOrder.deliveryInfo?.type,
      );
      const taxRate = recoverChargeRate(
        pricing.taxRate,
        currentSubtotalCents,
        currentTaxCents,
        pricing.currency,
        currentDiscountCents,
      );
      const serviceChargeRate = recoverChargeRate(
        pricing.serviceChargeRate,
        currentSubtotalCents,
        currentServiceChargeCents,
        pricing.currency,
        currentDiscountCents,
      );
      // 這裡是重算整張訂單的總額，不是加總差額 —— 沒有把外送費帶進來，加點
      // 就會把它從 total 裡抹掉。運費不隨品項變動，原封讀回原本存下的那筆。
      const deliveryFee =
        existingOrder.deliveryInfo?.type === "delivery"
          ? (existingOrder.deliveryInfo.deliveryFee ?? 0)
          : 0;
      const {
        subtotalCents,
        taxAmountCents,
        serviceChargeCents,
        totalAmountCents,
      } = this.calculateOrderTotal({
        currency: pricing.currency,
        subtotalCents: currentSubtotalCents + addedSubtotalCents,
        taxRate,
        serviceChargeRate,
        discountCents: currentDiscountCents,
        deliveryFeeCents: toRequiredCents(deliveryFee),
      });

      // A version is not an attempt identity: a later writer can legitimately
      // reach the same version. The immediate assertion below converts a
      // zero-row state UPDATE into a SQLite constraint error, which aborts the
      // D1 batch before any dependent write can execute.
      const observedVersion = existingOrder.version;
      const ingredientConsumption = new IngredientConsumptionService(this.db);
      const writeStatements: BatchItem<"sqlite">[] = [
        this.db
          .update(orders)
          .set({
            subtotalCents,
            taxAmountCents,
            serviceChargeCents,
            totalAmountCents,
            version: sql`${orders.version} + 1`,
            estimatedPrepTime: Math.max(
              existingOrder.estimatedPrepTime ?? 0,
              this.calculateEstimatedPrepTime(orderItemsData),
            ),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(orders.id, id),
              eq(orders.version, observedVersion),
              inArray(orders.status, [
                ORDER_STATUS.PENDING,
                ORDER_STATUS.CONFIRMED,
              ]),
              orderTotalPaymentGuard,
              directOrderSourceGuard,
            ),
          )
          .returning({ id: orders.id }),
        // This must immediately follow the CAS above: SQLite's changes()
        // reports its preceding statement. The parent id is NOT NULL/PK, so a
        // stale add attempts to set it NULL and aborts the entire batch;
        // success writes the same id and is a harmless no-op.
        this.db
          .update(restaurants)
          .set({
            id: sql<string>`CASE WHEN changes() = 0 THEN NULL ELSE ${restaurants.id} END`,
          })
          .where(
            eq(restaurants.id, existingOrder.restaurantId),
          ) as BatchItem<"sqlite">,
      ];

      for (const item of orderItemsData) {
        writeStatements.push(
          this.db.insert(orderItems).values({
            ...this.toOrderItemInsert(item),
            orderId: id,
          }) as BatchItem<"sqlite">,
        );
      }

      writeStatements.push(
        ...this.menuStockWrites(
          existingOrder.restaurantId,
          requestedQuantities,
        ),
        ...(await ingredientConsumption.buildConsumptionWrites(
          existingOrder.restaurantId,
          items,
          { orderId: id },
        )),
      );

      try {
        const batchResults = await this.db.batch(
          writeStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
        );
        const advanced = batchResults[0] as Array<{ id: string }>;
        if (advanced.length === 0) throw new Error("Order cannot accept items");
      } catch (error) {
        if (
          error instanceof Error &&
          /NOT NULL constraint failed: restaurants\.id/i.test(error.message)
        ) {
          throw new Error("Order cannot accept items");
        }
        throw error;
      }

      const updatedOrder = await this.getOrder(id);
      if (!updatedOrder) {
        throw new Error("Order not found");
      }
      await this.recomputeMemberProjection(updatedOrder);
      return updatedOrder;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      this.handleError(error, "addItemsToOrder");
    }
  }

  /**
   * Set the order-level discount and recompute the total from it.
   *
   * The counter needs this because the server is the only authority on what an
   * order costs: `PaymentService` compares the client's `amount` and
   * `expectedTotal` against `orders.total_amount_cents` and refuses anything
   * else. A discount applied only in the till's own state therefore cannot be
   * paid at all -- it turns into PAYMENT_AMOUNT_MISMATCH (#327).
   *
   * Takes a *percentage*, never an amount. The money is derived here, from
   * this order's own stored cents, so no float from a caller ever becomes a
   * price -- a client-supplied total is exactly what #295 established must not
   * be trusted, and keeping the arithmetic in the cents layer avoids a
   * major-unit round trip that can land a half cent off.
   *
   * Guarded on `version` like `addItemsToOrder`, and on status via the same
   * conditional UPDATE, so a discount cannot land on an order that another
   * writer has just closed. The payable set is wider than PENDING/CONFIRMED --
   * the till works on `ready` and `delivered` orders -- so the guard is stated
   * as "not yet finalized" instead, matching what PaymentService will accept.
   */
  async applyOrderDiscount(
    id: string,
    discountPercent: number,
    expectedVersion?: number,
  ): Promise<Order> {
    try {
      const existingOrder = await this.db.query.orders.findFirst({
        where: eq(orders.id, id),
      });
      if (!existingOrder) {
        throw new Error("Order not found");
      }
      assertOrderTotalIsMutable(existingOrder);
      if (
        expectedVersion !== undefined &&
        existingOrder.version !== expectedVersion
      ) {
        throw new Error("Order version conflict");
      }
      // `discount_amount_cents` is one column holding one figure, and the
      // coupon path already owns it. Writing a manual discount over it would
      // silently cancel the customer's coupon while `coupon_code` went on
      // claiming otherwise, so the counter has to void and re-ring instead.
      // Separating the two is a schema change (#327).
      if (existingOrder.couponCode) {
        throw new Error("Order already carries a coupon discount");
      }

      const currentSubtotalCents = resolveMoneyCents(
        existingOrder.subtotalCents,
        "Order subtotal",
      );
      const currentTaxCents = resolveMoneyCents(
        existingOrder.taxAmountCents,
        "Order tax amount",
      );
      const currentServiceChargeCents = resolveMoneyCents(
        existingOrder.serviceChargeCents,
        "Order service charge",
      );

      const currentDiscountCents = resolveMoneyCents(
        existingOrder.discountAmountCents,
        "Order discount amount",
      );

      // Tax and service charge follow the discounted amount, at the rates the
      // order was charged: a rate changed in settings since then must not
      // silently reprice it.
      const pricing = await this.loadRepricingContext(
        existingOrder.restaurantId,
        existingOrder.deliveryInfo?.type,
      );
      const { currency } = pricing;
      const taxRate = recoverChargeRate(
        pricing.taxRate,
        currentSubtotalCents,
        currentTaxCents,
        currency,
        currentDiscountCents,
      );
      const serviceChargeRate = recoverChargeRate(
        pricing.serviceChargeRate,
        currentSubtotalCents,
        currentServiceChargeCents,
        currency,
        currentDiscountCents,
      );
      const deliveryFee =
        existingOrder.deliveryInfo?.type === "delivery"
          ? (existingOrder.deliveryInfo.deliveryFee ?? 0)
          : 0;

      // The percentage comes off the food alone. Tax and service charge
      // shrink with it, and the delivery fee is carriage, not consumption:
      // discounting it would be giving away the courier.
      if (!Number.isFinite(discountPercent)) {
        throw new Error("Discount percent must be a number");
      }
      if (discountPercent < 0 || discountPercent > 100) {
        throw new Error("Discount percent must be between 0 and 100");
      }
      // Rounded to the currency's precision (TWD: whole dollars) and still
      // capped at the subtotal — the helper floors a legacy fractional one.
      const requestedDiscountCents = computeDiscountCents(
        { discountType: "percentage", percent: discountPercent },
        currentSubtotalCents,
        currency,
      );

      const {
        taxAmountCents,
        serviceChargeCents,
        discountAmountCents,
        totalAmountCents,
      } = this.calculateOrderTotal({
        currency,
        subtotalCents: currentSubtotalCents,
        taxRate,
        serviceChargeRate,
        discountCents: requestedDiscountCents,
        deliveryFeeCents: toRequiredCents(deliveryFee),
      });

      const observedVersion = existingOrder.version;
      const updated = await this.db
        .update(orders)
        .set({
          taxAmountCents,
          serviceChargeCents,
          discountAmountCents,
          totalAmountCents,
          version: sql`${orders.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(orders.id, id),
            eq(orders.version, observedVersion),
            notInArray(orders.status, [
              ORDER_STATUS.CANCELLED,
              ORDER_STATUS.PAID,
              ORDER_STATUS.REFUNDED,
            ]),
            orderTotalPaymentGuard,
            directOrderSourceGuard,
          ),
        )
        .returning({ id: orders.id });

      if (updated.length === 0) {
        // Either another writer moved the version, or the order reached a
        // finalized status between the read and the write. Both mean the
        // caller's view is stale; the distinction is not worth a second query.
        throw new Error("Order version conflict");
      }

      return (await this.getOrder(id)) as Order;
    } catch (error) {
      this.handleError(error, "applyOrderDiscount");
    }
  }

  /**
   * Change one existing line's quantity, or remove the line entirely.
   *
   * The inverse of `addItemsToOrder`, and deliberately the same shape: one
   * conditional UPDATE on `orders` guarded by `version` and status, an
   * immediate `changes()` sentinel that turns a lost race into a constraint
   * failure so D1 rolls the whole batch back, then every dependent write.
   * Nothing here is compensatable after the fact -- stock and the ingredient
   * ledger must move with the order row or not at all.
   *
   * `newQuantity === 0` deletes the row rather than marking it cancelled.
   * `order_items.status` does carry a `cancelled` value, but ReceiptService
   * and the POS read `order_items` with no status predicate, so a soft-
   * cancelled line would print on the customer's bill at full price. The
   * history lives in `audit_logs.changes` instead, which is what an
   * amount-affecting operation is supposed to leave behind (#273 section 6).
   */
  async changeOrderItemQuantity(
    orderId: string,
    orderItemId: number,
    newQuantity: number,
    expectedVersion?: number,
  ): Promise<Order> {
    try {
      if (!Number.isInteger(newQuantity) || newQuantity < 0) {
        throw new Error("Quantity must be a non-negative integer");
      }

      const existingOrder = await this.db.query.orders.findFirst({
        where: eq(orders.id, orderId),
      });
      if (!existingOrder) {
        throw new Error("Order not found");
      }
      const modifiable = [ORDER_STATUS.PENDING, ORDER_STATUS.CONFIRMED].some(
        (status) => status === existingOrder.status,
      );
      if (!modifiable) {
        throw new Error(
          `Cannot modify items on an order with status: ${existingOrder.status}`,
        );
      }
      if (existingOrder.couponCode || existingOrder.appliedCoupons?.length) {
        throw badRequest(
          "Cancel and reorder to change items on a coupon order",
          "COUPON_ORDER_IMMUTABLE",
        );
      }
      assertOrderTotalIsMutable(existingOrder);
      if (
        expectedVersion != null &&
        existingOrder.version !== expectedVersion
      ) {
        throw new Error("Order version conflict");
      }

      // Scope the lookup by orderId as well as by id. The route already checks
      // the caller owns the order, but an item id belonging to a *different*
      // order would otherwise be edited under this order's permission check.
      const currentItems = await this.db
        .select({
          id: orderItems.id,
          menuItemId: orderItems.menuItemId,
          quantity: orderItems.quantity,
          unitPriceCents: orderItems.unitPriceCents,
        })
        .from(orderItems)
        .where(eq(orderItems.orderId, orderId));

      const target = currentItems.find((item) => item.id === orderItemId);
      if (!target) {
        throw new Error("Order item not found");
      }
      if (newQuantity === 0 && currentItems.length === 1) {
        throw new Error(
          "Cannot remove the last item from an order. Cancel the order instead",
        );
      }

      const delta = newQuantity - target.quantity;
      if (delta === 0) {
        const unchanged = await this.getOrder(orderId);
        if (!unchanged) throw new Error("Order not found");
        return unchanged;
      }

      const unitPriceCents = resolveMoneyCents(
        target.unitPriceCents,
        "Order item unit price",
      );
      const currentSubtotalCents = resolveMoneyCents(
        existingOrder.subtotalCents,
        "Order subtotal",
      );
      const currentTaxCents = resolveMoneyCents(
        existingOrder.taxAmountCents,
        "Order tax amount",
      );
      const currentServiceChargeCents = resolveMoneyCents(
        existingOrder.serviceChargeCents,
        "Order service charge",
      );
      const currentDiscountCents = resolveMoneyCents(
        existingOrder.discountAmountCents,
        "Order discount amount",
      );
      const pricing = await this.loadRepricingContext(
        existingOrder.restaurantId,
        existingOrder.deliveryInfo?.type,
      );
      const taxRate = recoverChargeRate(
        pricing.taxRate,
        currentSubtotalCents,
        currentTaxCents,
        pricing.currency,
        currentDiscountCents,
      );
      const serviceChargeRate = recoverChargeRate(
        pricing.serviceChargeRate,
        currentSubtotalCents,
        currentServiceChargeCents,
        pricing.currency,
        currentDiscountCents,
      );
      const nextSubtotalCents = Math.max(
        0,
        currentSubtotalCents + unitPriceCents * delta,
      );
      // Same whole-order recompute as addItemsToOrder: the delivery fee does
      // not move with the item count, so it is read back from the stored
      // delivery info rather than dropped from the new total.
      const deliveryFee =
        existingOrder.deliveryInfo?.type === "delivery"
          ? (existingOrder.deliveryInfo.deliveryFee ?? 0)
          : 0;
      const totals = this.calculateOrderTotal({
        currency: pricing.currency,
        subtotalCents: nextSubtotalCents,
        taxRate,
        serviceChargeRate,
        discountCents: currentDiscountCents,
        deliveryFeeCents: toRequiredCents(deliveryFee),
      });
      const totalAmountCents = Math.max(0, totals.totalAmountCents);

      const observedVersion = existingOrder.version;
      const ingredientConsumption = new IngredientConsumptionService(this.db);
      const changedItems = [
        { menuItemId: target.menuItemId, quantity: Math.abs(delta) },
      ];
      const ingredientWrites =
        delta > 0
          ? await ingredientConsumption.buildConsumptionWrites(
              existingOrder.restaurantId,
              changedItems,
              { orderId },
            )
          : await ingredientConsumption.buildRestoreWritesForItems(
              existingOrder.restaurantId,
              changedItems,
              { orderId },
            );

      // Each armed guard needs its own sentinel immediately after it, because
      // changes() only ever reports the statement directly before it.
      const sentinel = () =>
        this.db
          .update(restaurants)
          .set({
            id: sql<string>`CASE WHEN changes() = 0 THEN NULL ELSE ${restaurants.id} END`,
          })
          .where(
            eq(restaurants.id, existingOrder.restaurantId),
          ) as BatchItem<"sqlite">;

      const writeStatements: BatchItem<"sqlite">[] = [
        this.db
          .update(orders)
          .set({
            subtotalCents: totals.subtotalCents,
            taxAmountCents: totals.taxAmountCents,
            serviceChargeCents: totals.serviceChargeCents,
            // Capped when fewer items are left than it took off.
            discountAmountCents: totals.discountAmountCents,
            totalAmountCents,
            version: sql`${orders.version} + 1`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(orders.id, orderId),
              eq(orders.version, observedVersion),
              inArray(orders.status, [
                ORDER_STATUS.PENDING,
                ORDER_STATUS.CONFIRMED,
              ]),
              orderTotalPaymentGuard,
              directOrderSourceGuard,
            ),
          )
          .returning({ id: orders.id }),
        sentinel(),
      ];

      writeStatements.push(
        newQuantity === 0
          ? (this.db
              .delete(orderItems)
              .where(
                and(
                  eq(orderItems.id, orderItemId),
                  eq(orderItems.orderId, orderId),
                ),
              ) as BatchItem<"sqlite">)
          : (this.db
              .update(orderItems)
              .set({
                quantity: newQuantity,
                totalPriceCents: unitPriceCents * newQuantity,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(orderItems.id, orderItemId),
                  eq(orderItems.orderId, orderId),
                ),
              ) as BatchItem<"sqlite">),
      );

      // Signed, so one statement covers both directions: a positive delta
      // consumes stock, a negative one puts it back. orderCount is floored
      // because it is a lifetime popularity counter, not a balance.
      writeStatements.push(
        this.db
          .update(menuItems)
          .set({
            inventoryCount: sql`CASE WHEN ${menuItems.inventoryCount} IS NULL THEN NULL ELSE ${menuItems.inventoryCount} - ${delta} END`,
            orderCount: sql`MAX(0, ${menuItems.orderCount} + ${delta})`,
          })
          .where(
            and(
              eq(menuItems.id, target.menuItemId),
              // Only an increase can run the shelf empty; a decrease has no
              // stock precondition to meet.
              delta > 0
                ? sql`(${menuItems.inventoryCount} IS NULL OR ${menuItems.inventoryCount} >= ${delta})`
                : undefined,
            ),
          ),
      );
      if (delta > 0) {
        writeStatements.push(sentinel());
      }

      writeStatements.push(...ingredientWrites);

      try {
        const batchResults = await this.db.batch(
          writeStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
        );
        const advanced = batchResults[0] as Array<{ id: string }>;
        if (advanced.length === 0) {
          throw new Error("Order version conflict");
        }
      } catch (error) {
        if (
          error instanceof Error &&
          /NOT NULL constraint failed: restaurants\.id/i.test(error.message)
        ) {
          // Two guards arm a sentinel: the CAS, and on an increase the stock
          // predicate. Re-read to report which one actually refused.
          const current = await this.db.query.orders.findFirst({
            where: eq(orders.id, orderId),
          });
          if (!current || current.version !== observedVersion) {
            throw new Error("Order version conflict");
          }
          throw new Error("Insufficient inventory for this quantity");
        }
        throw error;
      }

      const updatedOrder = await this.getOrder(orderId);
      if (!updatedOrder) {
        throw new Error("Order not found");
      }
      await this.recomputeMemberProjection(updatedOrder);
      return updatedOrder;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      this.handleError(error, "changeOrderItemQuantity");
    }
  }

  // 根據訂單號獲取訂單
  async getOrderByNumber(orderNumber: string): Promise<Order | null> {
    try {
      const order = await this.db.query.orders.findFirst({
        where: eq(orders.orderNumber, orderNumber),
        with: {
          restaurant: true,
          table: true,
          customer: true,
          items: {
            with: {
              menuItem: true,
            },
          },
        },
      });

      return order ? this.mapToOrder(order) : null;
    } catch (error) {
      this.handleError(error, "getOrderByNumber");
    }
  }

  // 獲取訂單列表
  async getOrders(
    filters: OrderFilters = {},
    page: number = 1,
    limit: number = 20,
  ) {
    try {
      const { offset } = this.createPagination(page, limit);
      const conditions = [];

      if (filters.restaurantId) {
        conditions.push(eq(orders.restaurantId, filters.restaurantId));
      }

      if (filters.tableId) {
        conditions.push(eq(orders.tableId, filters.tableId));
      }

      if (filters.customerId) {
        conditions.push(eq(orders.customerId, filters.customerId));
      }

      if (filters.orderType) {
        conditions.push(eq(orders.orderType, filters.orderType));
      }

      if (filters.fulfillmentType === "delivery") {
        conditions.push(
          sql`json_extract(${orders.deliveryInfo}, '$.type') = 'delivery'`,
        );
      } else if (filters.fulfillmentType === "takeaway") {
        conditions.push(
          or(
            sql`json_extract(${orders.deliveryInfo}, '$.type') = 'takeaway'`,
            eq(orders.orderType, "shop"),
          ),
        );
      } else if (filters.fulfillmentType === "dine_in") {
        conditions.push(
          or(
            sql`json_extract(${orders.deliveryInfo}, '$.type') = 'dine_in'`,
            inArray(orders.orderType, ["table", "seat"]),
          ),
        );
      }

      if (filters.orderSource) {
        conditions.push(eq(orders.orderSource, filters.orderSource));
      }

      if (filters.search) {
        const pattern = `%${filters.search}%`;
        conditions.push(
          or(
            like(orders.orderNumber, pattern),
            like(orders.notes, pattern),
            sql`json_extract(${orders.customerInfo}, '$.name') LIKE ${pattern}`,
          ),
        );
      }

      if (filters.status !== undefined && filters.status !== null) {
        if (Array.isArray(filters.status)) {
          // Handle status array with inArray
          conditions.push(inArray(orders.status, filters.status));
        } else {
          // Handle single status with eq
          conditions.push(eq(orders.status, filters.status));
        }
      }

      if (
        filters.paymentStatus !== undefined &&
        filters.paymentStatus !== null
      ) {
        conditions.push(
          Array.isArray(filters.paymentStatus)
            ? inArray(orders.paymentStatus, filters.paymentStatus)
            : eq(orders.paymentStatus, filters.paymentStatus),
        );
      }

      if (filters.dateRange) {
        const [startDate, endDate] = filters.dateRange;
        if (startDate) conditions.push(gte(orders.createdAt, startDate));
        if (endDate) conditions.push(lte(orders.createdAt, endDate));
      }

      if (filters.minAmount) {
        conditions.push(
          gte(orders.totalAmountCents, toRequiredCents(filters.minAmount)),
        );
      }

      if (filters.maxAmount) {
        conditions.push(
          lte(orders.totalAmountCents, toRequiredCents(filters.maxAmount)),
        );
      }

      const whereClause =
        conditions.length > 0 ? and(...conditions) : undefined;

      const sortDirection = filters.sortOrder === "asc" ? asc : desc;
      const sortColumn =
        ORDER_SORT_COLUMNS[filters.sortBy ?? "createdAt"] ?? orders.createdAt;
      // Unary + hides the sort column from the planner, which would otherwise
      // walk all history in date order to find a few open rows. Listing several
      // statuses is the only case that does; one status reads them in order.
      const openOnly =
        !!filters.restaurantId &&
        Array.isArray(filters.status) &&
        filters.status.length > 1 &&
        filters.status.every((status) => openOrderStatuses.includes(status));
      const sortKey = openOnly ? sql`+${sortColumn}` : sortColumn;

      const [orderList, countResult] = await this.db.batch([
        this.db.query.orders.findMany({
          where: whereClause,
          with: {
            restaurant: {
              columns: { id: true, name: true, settings: true },
            },
            table: {
              columns: { id: true, number: true },
            },
            items: {
              with: {
                menuItem: {
                  columns: orderMenuItemSummaryColumns,
                },
              },
            },
          },
          orderBy: sortDirection(sortKey),
          limit,
          offset,
        }),
        this.db.select({ totalCount: count() }).from(orders).where(whereClause),
      ]);

      const totalCount = countResult?.[0]?.totalCount ?? 0;

      return {
        orders: orderList.map((order) => this.mapToOrder(order)),
        pagination: {
          page,
          limit,
          total: totalCount,
          totalPages: Math.ceil(totalCount / limit),
        },
      };
    } catch (error) {
      this.handleError(error, "getOrders");
    }
  }

  // 更新訂單狀態
  async updateOrderStatus(
    id: string,
    data: UpdateOrderStatusData,
  ): Promise<Order> {
    // Cancelling is not a status change -- it is a status change plus two
    // inventory restores plus a ledger entry. Doing it here with a bare UPDATE
    // left menu-item stock and ingredient stock deducted forever, with no way
    // back once the status was no longer cancellable (#282). Delegate rather
    // than reimplement: cancelWaitingListPreOrders proved that two copies of
    // "cancel" drift apart.
    //
    // Outside the try so cancelOrder's own handleError is not wrapped twice.
    if (data.status === ORDER_STATUS.CANCELLED) {
      return this.cancelOrder(id, data.notes, data.expectedVersion);
    }

    try {
      const statusField = `${data.status}At`;
      const updateData: Record<string, unknown> = {
        status: data.status,
        version: sql`${orders.version} + 1`,
        updatedAt: new Date(),
      };

      // 設置狀態時間戳
      if (
        [
          "confirmed",
          "preparing",
          "ready",
          "delivered",
          "paid",
          "cancelled",
        ].includes(data.status)
      ) {
        updateData[statusField] = new Date();
      }

      // 添加備註
      if (data.notes) {
        updateData.internalNotes = data.notes;
      }

      const [order] = await this.db
        .update(orders)
        .set(updateData)
        .where(
          data.expectedVersion == null
            ? eq(orders.id, id)
            : and(eq(orders.id, id), eq(orders.version, data.expectedVersion)),
        )
        .returning();

      if (!order) {
        if (data.expectedVersion != null) {
          throw new Error("Order version conflict");
        }
        throw new Error("Order not found");
      }

      // Moved directly (not dish by dish), so the dishes follow the order.
      if (
        !data.keepItemStatuses &&
        (data.status === ORDER_STATUS.PREPARING ||
          data.status === ORDER_STATUS.READY)
      ) {
        const now = new Date();
        const ready = data.status === ORDER_STATUS.READY;
        await this.db
          .update(orderItems)
          .set({
            status: ready ? "ready" : "preparing",
            updatedAt: now,
            ...(ready ? { preparedAt: now } : {}),
          })
          .where(
            and(
              eq(orderItems.orderId, id),
              inArray(
                orderItems.status,
                ready ? ["pending", "preparing"] : ["pending"],
              ),
            ),
          );
      }

      // 如果訂單完成，釋放桌子（僅限有桌號的訂單）。送達不等於吃完：
      // 尚未付款的客人還在座位上，付款時 PaymentService 會釋放桌子。
      if (
        order.tableId &&
        (data.status === ORDER_STATUS.PAID ||
          (data.status === ORDER_STATUS.DELIVERED &&
            FINALIZED_PAYMENT_STATUSES.includes(
              order.paymentStatus ?? "pending",
            )))
      ) {
        await this.releaseTableAfterOrder(
          order.id,
          order.restaurantId,
          order.tableId,
        );
      }

      await this.recomputeMemberProjection(order);

      return this.mapToOrder(order);
    } catch (error) {
      this.handleError(error, "updateOrderStatus");
    }
  }

  /**
   * Free the table unless another order still holds it, in which case only move
   * `currentOrderId` on to that order. An order holds its table until it is
   * closed, or both served and paid.
   */
  private async releaseTableAfterOrder(
    orderId: string,
    restaurantId: string,
    tableId: number,
  ): Promise<void> {
    const otherOpen = sql`FROM ${orders} WHERE ${orders.tableId} = ${tableId} AND ${orders.restaurantId} = ${restaurantId} AND ${orders.id} <> ${orderId} AND ${orders.status} NOT IN ('paid', 'cancelled', 'refunded') AND NOT (${orders.status} = 'delivered' AND COALESCE(${orders.paymentStatus}, 'pending') IN ${[...FINALIZED_PAYMENT_STATUSES]})`;
    const tableScope = and(
      eq(tables.id, tableId),
      eq(tables.restaurantId, restaurantId),
    );

    await this.db.batch([
      this.db
        .update(tables)
        .set({
          currentOrderId: sql`(SELECT ${orders.id} ${otherOpen} ORDER BY ${orders.createdAt} ASC LIMIT 1)`,
        })
        .where(
          and(
            tableScope,
            eq(tables.currentOrderId, orderId),
            sql`EXISTS (SELECT 1 ${otherOpen})`,
          ),
        ),
      this.db
        .update(tables)
        .set({
          isOccupied: false,
          currentOrderId: null,
          occupiedAt: null,
          occupiedBy: null,
        })
        .where(and(tableScope, sql`NOT EXISTS (SELECT 1 ${otherOpen})`)),
    ]);
  }

  async claimDelivery(id: string, userId: string): Promise<Order | null> {
    const now = new Date();
    const [order] = await this.db
      .update(orders)
      .set({
        deliveryAssignedTo: userId,
        deliveryStartTime: now,
        version: sql`${orders.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(orders.id, id),
          eq(orders.status, ORDER_STATUS.READY),
          isNull(orders.deliveryAssignedTo),
        ),
      )
      .returning();

    return order ? this.mapToOrder(order) : null;
  }

  // 取消訂單
  async cancelOrder(
    id: string,
    reason?: string,
    expectedVersion?: number,
    /** Required to cancel an order whose payment is still held. */
    refund?: OrderCancellationRefund,
    /** A diner's own cancel ends when the kitchen starts. */
    byDiner = false,
  ): Promise<Order> {
    const allowedStatuses = byDiner
      ? dinerCancellableOrderStatuses
      : cancellableOrderStatuses;
    try {
      const order = await this.getOrder(id);
      if (!order) {
        throw new Error("Order not found");
      }

      if (!allowedStatuses.includes(order.status)) {
        throw new Error("Order cannot be cancelled");
      }

      const now = new Date();

      // Build the inverse ingredient writes before the CAS, but execute them
      // only after the CAS and its immediate assertion in the same D1 batch.
      // The ledger (not the live recipe) is the source of truth for restores.
      const ingredientConsumption = new IngredientConsumptionService(this.db);
      const ingredientRestoreWrites =
        await ingredientConsumption.buildRestoreWritesForOrder(
          order.restaurantId,
          id,
        );
      const observedVersion = order.version ?? 0;

      // One restore per dish, not per line: repeated additions leave an order
      // with any number of lines, but only as many dishes as the menu has.
      const restoreQuantities = new Map<number, number>();
      for (const item of order.items || []) {
        restoreQuantities.set(
          item.menuItemId,
          (restoreQuantities.get(item.menuItemId) ?? 0) + item.quantity,
        );
      }
      // The CAS/sentinel below is first in the batch. Its success is the
      // authorization for every dependent restore.
      const writeStatements: BatchItem<"sqlite">[] = [...restoreQuantities].map(
        ([menuItemId, quantity]) =>
          this.db
            .update(menuItems)
            .set({
              inventoryCount: sql`CASE WHEN ${menuItems.inventoryCount} IS NULL THEN NULL ELSE ${menuItems.inventoryCount} + ${quantity} END`,
              // Keep the sold-count reversal with the inventory reversal in
              // this CAS-authorized batch. A duplicate cancellation aborts
              // before either change can run.
              orderCount: sql`MAX(0, ${menuItems.orderCount} - ${quantity})`,
            })
            .where(eq(menuItems.id, menuItemId)),
      );

      writeStatements.unshift(
        this.db
          .update(orders)
          .set({
            status: ORDER_STATUS.CANCELLED,
            // 內部備註，不是顧客備註 —— 後者存的是「不要香菜」這類顧客自己
            // 寫的內容，被取消原因蓋掉就永遠找不回來了。
            internalNotes: reason,
            cancelledAt: now,
            updatedAt: now,
            version: sql`${orders.version} + 1`,
            ...refund?.set,
          })
          .where(
            and(
              eq(orders.id, id),
              eq(orders.version, observedVersion),
              inArray(orders.status, [...allowedStatuses]),
              expectedVersion == null
                ? undefined
                : eq(orders.version, expectedVersion),
              // Payments and refunds do not move `version`, so either can land
              // after the read above and has to be caught here.
              refund
                ? refund.guard
                : sql`COALESCE(${orders.paymentStatus}, 'pending') NOT IN ${[...HELD_PAYMENT_STATUSES]}`,
            ),
          )
          .returning({ id: orders.id }),
        // Keep this immediately after the CAS. `changes()` observes that
        // statement only; stale requests set the parent PK to NULL and force
        // SQLite/D1 to roll back the entire batch before any restore runs.
        this.db
          .update(restaurants)
          .set({
            id: sql<string>`CASE WHEN changes() = 0 THEN NULL ELSE ${restaurants.id} END`,
          })
          .where(eq(restaurants.id, order.restaurantId)) as BatchItem<"sqlite">,
      );
      writeStatements.push(...ingredientRestoreWrites);
      if (order.couponCode || order.appliedCoupons?.length) {
        const { CouponService } = await import("./coupon");
        writeStatements.push(
          ...(await new CouponService(
            this.d1,
            this.env,
          ).buildCancelledUsageWrites(id)),
        );
      }
      if (refund) writeStatements.push(...refund.writes);

      let batchResults: unknown[];
      try {
        batchResults = await this.db.batch(
          writeStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
        );
      } catch (error) {
        if (
          error instanceof Error &&
          /NOT NULL constraint failed: restaurants\.id/i.test(error.message)
        ) {
          const current = await this.getOrder(id);
          if (current && allowedStatuses.includes(current.status)) {
            if (!refund && (await this.hasHeldPayment(id))) {
              throw new Error("Paid order cannot be cancelled");
            }
            // Still cancellable, so a refund's guard failed: the money held
            // changed after the caller read it.
            if (
              refund ||
              (expectedVersion != null && current.version !== expectedVersion)
            ) {
              throw new Error("Order version conflict");
            }
          }
          throw new Error("Order cannot be cancelled");
        }
        throw error;
      }
      const cancelledRows = batchResults[0] as Array<{ id: string }>;
      if (cancelledRows.length === 0) {
        // Two different conflicts land here and the API maps them to two
        // different codes (ORDER_VERSION_CONFLICT vs ORDER_NOT_CANCELLABLE),
        // so tell them apart rather than collapsing both into "not
        // cancellable". Re-reading after the fact is only for the message; the
        // authoritative decision was the conditional UPDATE above.
        if (expectedVersion != null) {
          const current = await this.getOrder(id);
          if (
            current &&
            allowedStatuses.includes(current.status) &&
            current.version !== expectedVersion
          ) {
            throw new Error("Order version conflict");
          }
        }
        throw new Error("Order cannot be cancelled");
      }

      const cancelledOrder = await this.getOrder(id);
      if (!cancelledOrder) {
        throw new Error("Order not found");
      }
      await this.recomputeMemberProjection(cancelledOrder);
      return cancelledOrder;
    } catch (error) {
      this.handleError(error, "cancelOrder");
    }
  }

  /** Reads the column itself: the Order DTO shows legacy "paid" as pending. */
  private async hasHeldPayment(id: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.id, id),
          inArray(orders.paymentStatus, [...HELD_PAYMENT_STATUSES]),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** Projection failures must not turn an already-committed order into a retry. */
  private async recomputeMemberProjection(order: {
    restaurantId: string;
    customerId?: string | null;
  }) {
    if (!order.customerId) return;
    try {
      await new TenantMemberDirectoryService(
        this.d1,
        this.env,
      ).recomputeForCustomer(
        { restaurantId: order.restaurantId },
        order.customerId,
      );
    } catch (error) {
      console.error("Member projection recompute failed", {
        restaurantId: order.restaurantId,
        customerId: order.customerId,
        error,
      });
    }
  }

  // 獲取餐廳當日訂單統計
  async getOrderStatistics(restaurantId: string) {
    try {
      const stats = await this.db
        .select({
          totalOrders: count(),
          totalRevenue: sql<number>`COALESCE(SUM(${netOrderRevenueCents()}) / 100.0, 0)`,
          avgOrderValue: sql<number>`COALESCE(AVG(CASE WHEN ${revenueReportableOrder()} THEN ${netOrderRevenueCents()} END) / 100.0, 0)`,
          pendingOrders: sql<number>`SUM(CASE WHEN ${orders.status} = 'pending' THEN 1 ELSE 0 END)`,
          preparingOrders: sql<number>`SUM(CASE WHEN ${orders.status} IN ('confirmed', 'preparing', 'ready') THEN 1 ELSE 0 END)`,
          completedOrders: sql<number>`SUM(CASE WHEN ${orders.status} IN ('delivered', 'paid') THEN 1 ELSE 0 END)`,
          cancelledOrders: sql<number>`SUM(CASE WHEN ${orders.status} = 'cancelled' THEN 1 ELSE 0 END)`,
        })
        .from(orders)
        .where(eq(orders.restaurantId, restaurantId));

      return (
        stats[0] ?? {
          totalOrders: 0,
          totalRevenue: 0,
          avgOrderValue: 0,
          pendingOrders: 0,
          preparingOrders: 0,
          completedOrders: 0,
          cancelledOrders: 0,
        }
      );
    } catch (error) {
      this.handleError(error, "getOrderStatistics");
    }
  }

  async getDailyOrderStats(restaurantId: string, date: Date = new Date()) {
    try {
      const startOfDay = new Date(date);
      startOfDay.setHours(0, 0, 0, 0);

      const endOfDay = new Date(date);
      endOfDay.setHours(23, 59, 59, 999);

      const stats = await this.db
        .select({
          totalOrders: count(),
          totalRevenue: sql<number>`COALESCE(SUM(${netOrderRevenueCents()}) / 100.0, 0)`,
          avgOrderValue: sql<number>`COALESCE(AVG(CASE WHEN ${revenueReportableOrder()} THEN ${netOrderRevenueCents()} END) / 100.0, 0)`,
          pendingOrders: sql<number>`SUM(CASE WHEN ${orders.status} = 'pending' THEN 1 ELSE 0 END)`,
          confirmedOrders: sql<number>`SUM(CASE WHEN ${orders.status} = 'confirmed' THEN 1 ELSE 0 END)`,
          completedOrders: sql<number>`SUM(CASE WHEN ${orders.status} IN ('delivered', 'paid') THEN 1 ELSE 0 END)`,
          cancelledOrders: sql<number>`SUM(CASE WHEN ${orders.status} = 'cancelled' THEN 1 ELSE 0 END)`,
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            gte(orders.createdAt, startOfDay),
            lte(orders.createdAt, endOfDay),
          ),
        );

      return (
        stats[0] || {
          totalOrders: 0,
          totalRevenue: 0,
          avgOrderValue: 0,
          pendingOrders: 0,
          confirmedOrders: 0,
          completedOrders: 0,
          cancelledOrders: 0,
        }
      );
    } catch (error) {
      this.handleError(error, "getDailyOrderStats");
    }
  }

  // Customizations stay on separate lines, but stock and sales are per dish.
  private menuStockWrites(
    restaurantId: string,
    quantities: Map<number, number>,
  ): BatchItem<"sqlite">[] {
    const writes: BatchItem<"sqlite">[] = [];
    for (const [menuItemId, quantity] of quantities) {
      writes.push(
        this.db
          .update(menuItems)
          .set({
            // NULL stock means unlimited and stays NULL after subtraction.
            inventoryCount: sql`${menuItems.inventoryCount} - ${quantity}`,
            orderCount: sql`${menuItems.orderCount} + ${quantity}`,
          })
          .where(
            and(
              eq(menuItems.id, menuItemId),
              eq(menuItems.restaurantId, restaurantId),
              eq(menuItems.isAvailable, true),
              isNull(menuItems.deletedAt),
              sql`(${menuItems.inventoryCount} IS NULL OR ${menuItems.inventoryCount} >= ${quantity})`,
            ),
          ),
        // A zero-row update must abort the batch before any ledger writes.
        this.db
          .update(restaurants)
          .set({
            id: sql<string>`CASE WHEN changes() = 0 THEN NULL ELSE ${restaurants.id} END`,
          })
          .where(eq(restaurants.id, restaurantId)) as BatchItem<"sqlite">,
      );
    }
    return writes;
  }

  private async prepareOrderItems(
    restaurantId: string,
    items: CreateOrderData["items"],
  ): Promise<{
    subtotalCents: number;
    orderItemsData: PreparedOrderItem[];
    requestedQuantities: Map<number, number>;
    menuItemMap: Map<number, OrderMenuItemSummary>;
  }> {
    let subtotalCents = 0;
    const orderItemsData: PreparedOrderItem[] = [];

    const menuItemIds = [...new Set(items.map((item) => item.menuItemId))];
    const fetchedMenuItems = (
      await Promise.all(
        chunkForD1(menuItemIds, 1, 1).map((ids) =>
          this.db.query.menuItems.findMany({
            where: and(
              eq(menuItems.restaurantId, restaurantId),
              isNull(menuItems.deletedAt),
              inArray(menuItems.id, ids),
            ),
          }),
        ),
      )
    ).flat();
    const assembledOptions = await loadAssembledMenuItemOptions(
      this.db,
      fetchedMenuItems,
    );
    const menuItemMap = new Map(
      fetchedMenuItems.map((item) => [
        item.id,
        { ...item, options: assembledOptions.get(item.id) },
      ]),
    );
    const requestedQuantities = new Map<number, number>();

    for (const item of items) {
      const menuItem = menuItemMap.get(item.menuItemId);

      // Both of these are the request's fault, so they carry their own code and
      // status rather than a message for someone downstream to pattern-match
      // (#352). The message text is unchanged so existing assertions and logs
      // still read the same; what is new is that `details` names the item, and
      // that the authenticated orders route stops answering 500 for them —
      // only the guest route ever translated the first, and neither translated
      // the second.
      if (!menuItem || !menuItem.isAvailable) {
        throw new ApiError(
          "MENU_ITEM_UNAVAILABLE",
          `Menu item ${item.menuItemId} is not available`,
          409,
          {
            menuItemId: item.menuItemId,
            ...(menuItem && { name: menuItem.name }),
          },
        );
      }

      const requestedTotal =
        (requestedQuantities.get(item.menuItemId) ?? 0) + item.quantity;
      requestedQuantities.set(item.menuItemId, requestedTotal);
      if (
        menuItem.inventoryCount !== null &&
        menuItem.inventoryCount < requestedTotal
      ) {
        // `requested` is the running total for this menu item, not this line's
        // quantity: two lines of the same dish are what tips a cart over the
        // stock it has, and a client that only sees its own line cannot tell
        // why 6 was refused when 6 were in stock.
        throw new ApiError(
          "INSUFFICIENT_INVENTORY",
          `Insufficient inventory for ${menuItem.name}`,
          409,
          {
            menuItemId: item.menuItemId,
            name: menuItem.name,
            requested: requestedTotal,
            available: menuItem.inventoryCount,
          },
        );
      }

      let unitPriceCents = resolveMoneyCents(
        menuItem.priceCents,
        `Menu item ${menuItem.id} price`,
      );
      const { customizations, additionalUnitPriceCents } =
        resolveCatalogCustomizations(menuItem, item.customizations);
      unitPriceCents += additionalUnitPriceCents;

      const totalPriceCents = unitPriceCents * item.quantity;
      const unitPrice = fromCents(unitPriceCents);
      const totalPrice = fromCents(totalPriceCents);
      subtotalCents += totalPriceCents;

      orderItemsData.push({
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        preparationTime: menuItem.preparationTime,
        unitPrice,
        totalPrice,
        unitPriceCents,
        totalPriceCents,
        // Cost at sale time, so a later cost edit cannot rewrite past COGS.
        unitCostCents: menuItem.costPriceCents ?? null,
        customizations,
        notes: item.notes,
        itemSnapshot: {
          name: menuItem.name,
          description: menuItem.description || undefined,
          imageUrl: menuItem.imageUrl || undefined,
          category: String(menuItem.categoryId),
          price: amountFromCents(menuItem.priceCents) ?? 0,
          unitPrice,
          customizations,
        },
      });
    }

    return { subtotalCents, orderItemsData, requestedQuantities, menuItemMap };
  }

  // 計算預估準備時間
  private calculateEstimatedPrepTime(orderItems: PrepTimeOrderItem[]): number {
    let maxPrepTime = 0;
    let totalComplexity = 0;

    for (const item of orderItems) {
      // 基礎準備時間（預設 15 分鐘）
      const basePrepTime = item.preparationTime ?? 15;

      // 根據客製化增加時間
      let itemComplexity = 1;
      const customizations = item.customizations;
      if (customizations?.options?.length) {
        itemComplexity += customizations.options.length * 0.2;
      }
      if (customizations?.addOns?.length) {
        itemComplexity += customizations.addOns.length * 0.1;
      }

      const itemPrepTime = basePrepTime * itemComplexity * item.quantity;
      maxPrepTime = Math.max(maxPrepTime, itemPrepTime);
      totalComplexity += itemComplexity;
    }

    // 綜合計算：取最長時間和平均複雜度的平衡
    return Math.ceil(Math.max(maxPrepTime, totalComplexity * 10));
  }

  private toOrderItemInsert(item: PreparedOrderItem) {
    const { unitPrice, totalPrice, preparationTime, ...insertItem } = item;
    void unitPrice;
    void totalPrice;
    void preparationTime;
    return insertItem;
  }

  // 資料轉換
  private mapToOrder(order: OrderWithRelations): Order {
    let restaurantInfo: Order["restaurant"];
    let restaurantSettings: OrderRestaurantRelation["settings"];
    if (order.restaurant) {
      const { settings, ...info } = order.restaurant;
      restaurantInfo = info;
      restaurantSettings = settings;
    }
    // Present whenever the query loaded the restaurant's settings. A customer's
    // order history spans restaurants, so each order has to say what currency
    // its amounts are in. Display only — displayRestaurantCurrency falls back
    // to the default for an unset or invalid setting rather than failing the
    // whole list over one merchant's broken JSON.
    const currency =
      restaurantSettings !== undefined
        ? displayRestaurantCurrency(restaurantSettings?.currency)
        : undefined;
    const mapOrderItem = (item: OrderItemWithRelations): OrderItem => {
      const snapshot = item.itemSnapshot ?? undefined;
      const menuItem = item.menuItem ?? undefined;
      const snapshotMenuItem = snapshot
        ? {
            ...(menuItem ?? { id: item.menuItemId }),
            name: snapshot.name,
            description: snapshot.description,
            imageUrl: snapshot.imageUrl,
            price: snapshot.price ?? amountFromCents(item.unitPriceCents) ?? 0,
          }
        : menuItem;

      return {
        id: item.id,
        orderId: item.orderId,
        menuItemId: item.menuItemId,
        name: snapshot?.name ?? menuItem?.name,
        description:
          snapshot?.description ?? menuItem?.description ?? undefined,
        imageUrl: snapshot?.imageUrl ?? menuItem?.imageUrl ?? undefined,
        quantity: item.quantity,
        unitPrice: amountFromCents(item.unitPriceCents) ?? 0,
        totalPrice: amountFromCents(item.totalPriceCents) ?? 0,
        customizations: item.customizations ?? undefined,
        itemSnapshot: snapshot,
        notes: item.notes ?? undefined,
        status: toOrderItemStatus(item.status),
        menuItem: snapshotMenuItem,
        createdAt: toMillis(item.createdAt)!,
        updatedAt: toMillis(item.updatedAt)!,
      };
    };

    return {
      id: order.id,
      restaurantId: order.restaurantId,
      tableId: order.tableId ?? undefined,
      seatId: order.seatId ?? undefined,
      customerId: order.customerId ?? undefined,
      waitingListId: order.waitingListId ?? undefined,
      orderNumber: order.orderNumber,
      orderType: order.orderType ?? undefined,
      status: toOrderStatus(order.status),
      version: order.version,
      orderSource: order.orderSource ?? undefined,
      // The *_cents columns are nullable; an order that never had an amount
      // written reads as 0 rather than as a null masquerading as a number.
      subtotal: amountFromCents(order.subtotalCents) ?? 0,
      taxAmount: amountFromCents(order.taxAmountCents) ?? undefined,
      serviceCharge: amountFromCents(order.serviceChargeCents) ?? undefined,
      discountAmount: amountFromCents(order.discountAmountCents) ?? undefined,
      couponCode: order.couponCode ?? undefined,
      appliedCoupons:
        order.appliedCoupons?.map(({ discountAmountCents, ...coupon }) => ({
          ...coupon,
          discountAmount: fromCents(discountAmountCents),
        })) ?? undefined,
      totalAmount: amountFromCents(order.totalAmountCents) ?? 0,
      ...(order.refundAmountCents
        ? { refundAmount: fromCents(order.refundAmountCents) }
        : {}),
      customerInfo: order.customerInfo ?? undefined,
      estimatedPrepTime: order.estimatedPrepTime ?? undefined,
      actualPrepTime: order.actualPrepTime ?? undefined,
      confirmedAt: toMillis(order.confirmedAt),
      preparingAt: toMillis(order.preparingAt),
      readyAt: toMillis(order.readyAt),
      deliveredAt: toMillis(order.deliveredAt),
      deliveryAssignedTo: order.deliveryAssignedTo ?? undefined,
      deliveryStartTime: toMillis(order.deliveryStartTime),
      paidAt: toMillis(order.paidAt),
      cancelledAt: toMillis(order.cancelledAt),
      paymentMethod: toOrderPaymentMethod(order.paymentMethod),
      paymentStatus: toOrderPaymentStatus(order.paymentStatus),
      paymentTransactionId: order.paymentTransactionId ?? undefined,
      rating: order.rating ?? undefined,
      reviewComment: order.reviewComment ?? undefined,
      notes: order.notes ?? undefined,
      internalNotes: order.internalNotes ?? undefined,
      deliveryInfo: order.deliveryInfo ?? undefined,
      items: order.items?.map(mapOrderItem) || [],
      // The restaurant's settings are loaded only to name the currency; the
      // rest of that JSON (rates, fees, flags) is not the order's to expose.
      restaurant: restaurantInfo,
      ...(currency ? { currency } : {}),
      table: order.table ?? undefined,
      // `customers.display_name` / `primary_phone` are the columns the relation
      // selects; CustomerProfile names them fullName / phone, so consumers
      // reading `order.customer.fullName` used to always see undefined.
      customer: order.customer
        ? {
            id: order.customer.id,
            fullName: order.customer.displayName,
            phone: order.customer.primaryPhone ?? undefined,
          }
        : undefined,
      createdAt: toMillis(order.createdAt)!,
      updatedAt: toMillis(order.updatedAt)!,
    };
  }
}
