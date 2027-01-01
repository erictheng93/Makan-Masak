import { Hono, type Context } from "hono";
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  or,
  type SQL,
} from "drizzle-orm";
import {
  PAYMENT_AUDIT_EVENT_TYPES,
  createDatabase,
  marketCheckoutChildOrders,
  marketCheckoutPayments,
  marketCheckoutSessions,
  menuItems,
  markets,
  restaurantMarketMemberships,
  restaurants,
  businessTimezoneOffsetMinutes,
  chunkForD1,
  DEFAULT_MARKET_BUSINESS_DAY_CUTOFF_MINUTES,
  isMarketVendorOpenToday,
} from "@makanmasak/database";
import type { Env } from "../../../types/env";
import {
  ApiError,
  badRequest,
  conflict,
  forbidden,
  notFound,
} from "../../../shared/utils/api-error";
import { enforceQuota } from "../../../middleware/quotaGate";
import { ephemeralStore } from "../../../shared/utils/ephemeral-store";
import { meterEmit } from "../../../shared/utils/meter";
import { rateLimitMiddleware } from "../../../middleware/rateLimiter";
import {
  generateGuestToken,
  guestActiveOrderSlotKeys,
  GUEST_ACTIVE_ORDER_LIMIT,
  resolveGuestLockIdentity,
  type GuestLockIdentity,
  type GuestTokenData,
} from "../../../middleware/guestAuth";
import {
  authMiddleware,
  optionalCanonicalCustomerAuthMiddleware,
  requireRole,
} from "../../../middleware/auth";
import { OrdersService } from "../../orders/services/OrdersService";
import type { OrderPaymentStatus, OrderStatus } from "../../orders/types";
import {
  refundPaymentTransaction,
  type RefundPaymentResult,
} from "../../payments/services/refundPayment";
import {
  MARKET_CHECKOUT_AMOUNT_NOT_ALIGNED,
  assertPayableAmountsAligned,
  checkMarketCheckoutPaymentProviderConnectivity,
  createMarketCheckoutPaymentProvider,
  getMarketCheckoutPaymentProviderStatus,
  queryMarketCheckoutProviderSplitStatus,
  refundCreditMarketCheckoutPayment,
  refundMarketCheckoutProviderSplitPayment,
  verifyProviderRefundResult,
  type MarketCheckoutProviderNextAction,
  type MarketCheckoutProviderSplitRefundResult,
  type MarketCheckoutSplitMode,
} from "../services/MarketCheckoutPaymentProvider";
import {
  assertMarketCheckoutNotRefunded,
  SETTLED_PAYMENT_STATUSES,
  assertMarketCheckoutOrdersPayable,
  isMarketCheckoutSettled,
  isStallPaymentProvider,
  marketCheckoutSessionUnsettled,
  readPersistedMarketCheckoutPaymentStatuses,
  recordMarketCheckoutDoubleCollection,
} from "../services/MarketCheckoutPaymentGuards";
import { PaymentAuditService } from "../../billing/services/PaymentAuditService";
import {
  providerAmountToCents,
  type ProviderMoneyIssue,
} from "../../../shared/utils/provider-money";
import {
  isShopWalletPaymentProvider,
  refundShopWalletMarketCheckoutPayment,
  shopWalletProviderFromMethod,
} from "../../shop-payments/services/ShopWalletMarketCheckoutGateway";
import { MarketCheckoutPaymentReconciliationService } from "../services/MarketCheckoutPaymentReconciliationService";
import { MarketCheckoutPaymentWebhookService } from "../services/MarketCheckoutPaymentWebhookService";
import {
  MarketCheckoutVoucherService,
  combineAppliedMarketCheckoutVouchers,
  listAppliedMarketCheckoutVouchers,
  totalAppliedVoucherDiscountCents,
  type AppliedMarketCheckoutVoucher,
} from "../services/MarketCheckoutVoucherService";
import {
  MARKET_CHECKOUT_ORDER_PAYMENT_METHOD,
  assignMarketCheckoutRefund,
  childOwnRefundCents,
  childRemainingCents,
  readMarketCheckoutChildShares,
  settleMarketCheckoutChildOrdersPaid,
  marketCheckoutChildPaymentId,
  type MarketCheckoutChildShare,
  readMarketCheckoutChildRefunds,
  settleMarketCheckoutChildOrdersRefunded,
} from "../services/MarketCheckoutChildOrderSettlement";
import { fromCents } from "../../../shared/utils/money";
import { isFeatureEnabled } from "../../../shared/feature-adoption";
import { toCsv } from "../../../shared/utils/csv";
import { createMarketCheckoutSchema } from "../schemas/validation";
import { z } from "zod";
import {
  generateUUID,
  normalizeCurrencyCode,
  roundToCurrencyCents,
  type CurrencyCode,
} from "@makanmasak/utils";
import {
  countryForCurrency,
  currencyFromRestaurantSettings,
  displayCurrencyFromRestaurantSettings,
  resolveCurrencyForRequest,
  resolveDisplaySharedRestaurantCurrency,
  resolveSharedRestaurantCurrency,
  sharedCurrency,
} from "../../../shared/utils/restaurant-currency";
import { ErrorSanitizer } from "../../../utils/errorSanitizer";

const app = new Hono<{ Bindings: Env }>();
const MARKET_CHECKOUT_INDEX_KEY = "market_checkout:index";
/**
 * Refusals that mean "this checkout cannot be paid", as opposed to "this
 * payment attempt failed". They are answered as errors rather than recorded
 * as a failed attempt, because retrying cannot help and only the merchant can
 * clear them.
 */
const UNPAYABLE_MARKET_CHECKOUT_CODES = new Set<string>([
  MARKET_CHECKOUT_AMOUNT_NOT_ALIGNED,
]);
const MARKET_CHECKOUT_INDEX_LIMIT = 200;

function hasOnlineMarketCheckoutPaymentProvider(
  env: Env,
  method: string,
): boolean {
  if (method === "credits") {
    return isFeatureEnabled(
      { STORED_VALUE_CREDITS_ENABLED: env.STORED_VALUE_CREDITS_ENABLED },
      "storedValueCredits",
    );
  }

  // A shop wallet is available when the shop itself has connected one — a
  // per-restaurant fact, checked when the credential is loaded, so there is no
  // platform-wide switch to consult here.
  if (shopWalletProviderFromMethod(method)) return true;

  return (
    env.MARKET_CHECKOUT_SPLIT_MODE === "provider_split" &&
    Boolean(env.MARKET_CHECKOUT_PROVIDER_SPLIT_URL)
  );
}

const payMarketCheckoutSchema = z.lazy(() =>
  z.object({
    method: z.string().min(1).max(50).default("market_online"),
    // Optional and only compared: the vendors' restaurants decide the
    // currency. A client that still sends these gets CURRENCY_MISMATCH when
    // they disagree, never a charge in the currency it named.
    country: z.enum(["TW", "MY", "VN"]).optional(),
    currency: z.enum(["TWD", "MYR", "VND"]).optional(),
    customerInfo: z
      .object({
        name: z.string().optional(),
        email: z.email().optional(),
        phone: z.string().optional(),
      })
      .optional(),
    providerInput: z.record(z.string(), z.unknown()).optional(),
  }),
);

const recoverMarketCheckoutGuestTokenSchema = z.lazy(() =>
  z.object({
    orderId: z.preprocess((value) => {
      if (typeof value === "number" && Number.isFinite(value)) {
        return String(value);
      }
      return value;
    }, z.string().trim().min(1)),
    phoneLastDigits: z
      .string()
      .regex(/^\d{3}$/)
      .optional(),
  }),
);

const refundMarketCheckoutSchema = z.lazy(() =>
  z.object({
    reason: z.string().max(500).optional(),
  }),
);

app.post("/payment-webhooks/:provider", async (c) => {
  const provider = c.req.param("provider").toLowerCase();
  const rawBody = await c.req.text();

  let result;
  try {
    result = await new MarketCheckoutPaymentWebhookService(c.env).handle(
      provider,
      rawBody,
      c.req.raw.headers,
    );
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw badRequest("Invalid webhook JSON");
    }
    if (error instanceof ApiError) {
      throw error;
    }
    throw new ApiError(
      "MARKET_CHECKOUT_WEBHOOK_SIGNATURE_INVALID",
      error instanceof Error ? error.message : "Invalid webhook signature",
      401,
    );
  }

  return c.json({
    success: true,
    data: result,
  });
});

interface MarketCheckoutChildOrder {
  restaurantId: string;
  restaurantName: string;
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  totalAmountCents?: number | null;
  tokenExpiresAt: string;
  status?: OrderStatus;
  paymentStatus?: OrderPaymentStatus;
  updatedAt?: number;
}

interface MarketCheckoutSession {
  id: string;
  customerId?: string;
  market: {
    id: string;
    slug: string;
    name: string;
    platformFeeRateBps?: number;
  };
  // "submitted" is the happy-path state. The two failure states are only ever
  // written when vendor-order creation aborts mid-loop and the compensating
  // rollback runs: "failed" when every already-created order was successfully
  // unwound, "requires_manual_review" when a compensation step itself failed
  // and live orders/locks may still exist. (The DB `status` column is free
  // text, so this is not a schema change.)
  status: "submitted" | "failed" | "requires_manual_review";
  phoneLastDigits?: string;
  childOrders: MarketCheckoutChildOrder[];
  payment?: MarketCheckoutPaymentSummary;
  /** Set by the admin reads only, where no payment may name it yet. */
  currency?: CurrencyCode;
  subtotal: number;
  /** Voucher(s) applied to this checkout; KV-session scoped. */
  appliedVoucher?: AppliedMarketCheckoutVoucher;
  createdAt: string;
}

/**
 * What a checkout session looks like once it leaves the Worker.
 *
 * `phoneLastDigits` is the recovery credential that `POST /:id/guest-token`
 * compares against: a customer who has lost their guest token proves the
 * checkout is theirs by producing it. `GET /:id` is unauthenticated, and the
 * checkout id travels in the tracking link, so echoing the credential back
 * would hand it to everyone holding that link — precisely the population the
 * comparison exists to filter — and would leave the per-checkout brute-force
 * lockout guarding nothing, because there would be no digits left to guess.
 *
 * An allowlist rather than `{ ...session }` minus a key: a field added to
 * `MarketCheckoutSession` later has to be named here before it reaches a
 * client, so the next secret stored on a session does not ship by default.
 */
export type PublicMarketCheckoutSession = Omit<
  MarketCheckoutSession,
  "phoneLastDigits" | "customerId"
>;

function toPublicMarketCheckout(
  session: MarketCheckoutSession,
): PublicMarketCheckoutSession {
  return {
    id: session.id,
    market: session.market,
    status: session.status,
    childOrders: session.childOrders,
    payment: session.payment,
    subtotal: session.subtotal,
    appliedVoucher: session.appliedVoucher,
    createdAt: session.createdAt,
  };
}

/**
 * What someone holding the tracking link — but not the checkout — may see.
 *
 * The checkout id travels in a shareable URL, so "knows the id" is a wider
 * population than "placed this order": people eating together off one payment
 * legitimately open the same link, and checkouts predating `customer_id` have
 * no owner to match at all. Both need the progress view to keep working, so
 * this stays a 200 with the same shape rather than a 403 — a status split would
 * also turn the endpoint into an oracle for whether a checkout is owned.
 *
 * Same type as the owner payload, deliberately: a second shape would leave the
 * customer app's `MarketCheckoutSummary` type lying about half its responses.
 * What is withheld is the payment plumbing (provider payment/refund ids, raw
 * failure text) and the applied voucher, none of which a bystander needs to
 * read progress.
 */
function toRedactedMarketCheckout(
  session: MarketCheckoutSession,
): PublicMarketCheckoutSession {
  return {
    id: session.id,
    market: session.market,
    status: session.status,
    childOrders: session.childOrders,
    payment: session.payment && {
      status: session.payment.status,
      method: session.payment.method,
      currency: session.payment.currency,
      country: session.payment.country,
      totalAmount: session.payment.totalAmount,
      totalAmountCents: session.payment.totalAmountCents,
      paidAmount: session.payment.paidAmount,
      paidAmountCents: session.payment.paidAmountCents,
      refundedAmount: session.payment.refundedAmount,
      refundedAmountCents: session.payment.refundedAmountCents,
      paidAt: session.payment.paidAt,
      failedAt: session.payment.failedAt,
      refundedAt: session.payment.refundedAt,
      childPayments: session.payment.childPayments.map((child) => ({
        restaurantId: child.restaurantId,
        restaurantName: child.restaurantName,
        orderId: child.orderId,
        orderNumber: child.orderNumber,
        status: child.status,
        amount: child.amount,
        amountCents: child.amountCents,
      })),
      // parentPayment and settlement stay out: provider transaction ids,
      // idempotency keys and per-vendor fee splits are operator data. Written
      // as an allowlist rather than a spread-minus-keys so the next field added
      // to the payment summary has to be named here before a bystander sees it.
    },
    subtotal: session.subtotal,
    createdAt: session.createdAt,
  };
}

interface MarketCheckoutIndexItem {
  id: string;
  market: MarketCheckoutSession["market"];
  status: MarketCheckoutSession["status"];
  paymentStatus: MarketCheckoutPaymentSummary["status"] | "pending";
  subtotal: number;
  /** The payment's currency, or its vendors' while nobody has paid. */
  currency?: MarketCheckoutPaymentSummary["currency"];
  childOrderCount: number;
  operationAlerts?: MarketCheckoutOperationAlert[];
  createdAt: string;
  updatedAt: string;
}

interface MarketCheckoutOperationAlert {
  type:
    | "provider_pending_stale"
    | "provider_webhook_missing"
    | "provider_webhook_failed"
    | "provider_status_mismatch"
    | "provider_refund_pending"
    | "provider_refund_failed"
    | "provider_amount_mismatch"
    | "refund_unassigned";
  label: string;
  severity: "warning" | "critical";
}

interface MarketCheckoutPage {
  limit: number;
  offset: number;
}

export interface MarketCheckoutSummaryItem extends MarketCheckoutIndexItem {
  payment?: MarketCheckoutPaymentSummary;
}

interface MarketCheckoutVendorSettlement {
  restaurantId: string;
  restaurantName: string;
  /** null when this vendor's checkouts were paid in different currencies. */
  currency: string | null;
  checkoutCount: number;
  childOrderCount: number;
  subtotalCents: number;
  paidAmountCents: number;
  refundedAmountCents: number;
  netPaidAmountCents: number;
  platformFeeCents: number;
  vendorNetAmountCents: number;
  refundedPaymentCount: number;
  failedPaymentCount: number;
  platformDiscountCents: number;
  vendorDiscountCents: number;
  settlementBaseCents: number;
}

interface MarketCheckoutSettlementSummary {
  platformFeeRateBps: number;
  platformFeeCents: number;
  vendorNetAmountCents: number;
  vendorAllocations: Array<{
    restaurantId: string;
    restaurantName: string;
    orderId: string;
    orderNumber: string;
    grossAmountCents: number;
    originalAmountCents?: number;
    platformDiscountCents?: number;
    vendorDiscountCents?: number;
    settlementBaseCents?: number;
    refundedAmountCents: number;
    platformFeeCents: number;
    netAmountCents: number;
  }>;
}

interface MarketCheckoutPaymentSummary {
  status:
    | "pending"
    | "partial_paid"
    | "paid"
    | "failed"
    | "refunded"
    | "partial_refunded";
  method: string;
  currency: "TWD" | "MYR" | "VND";
  country: "TW" | "MY" | "VN";
  totalAmount: number;
  totalAmountCents: number;
  paidAmount: number;
  paidAmountCents: number;
  refundedAmount?: number;
  refundedAmountCents?: number;
  paidAt?: string;
  failedAt?: string;
  refundedAt?: string;
  childPayments: Array<{
    restaurantId: string;
    restaurantName: string;
    orderId: string;
    orderNumber: string;
    paymentId?: string;
    refundId?: string;
    status: "paid" | "failed" | "refunded";
    amount: number;
    amountCents: number;
    errorMessage?: string;
    /** Stable code for a failed child payment; safe to branch on. */
    errorCode?: string;
    /** Refunded through the checkout and borne by this vendor. */
    refundedAmountCents?: number;
    /** Most of the unassigned refund this vendor can take. */
    refundableAmountCents?: number;
    /** What the vendor recorded itself; may be the same money. */
    ownRefundCents?: number;
  }>;
  /** Refunded by the provider, vendor not known yet. No vendor is charged. */
  unassignedRefundCents?: number;
  parentPayment?: MarketCheckoutParentPaymentSummary;
  settlement?: MarketCheckoutSettlementSummary;
}

interface MarketCheckoutParentPaymentSummary {
  paymentId: string;
  status: MarketCheckoutPaymentSummary["status"];
  provider: string;
  splitMode: MarketCheckoutSplitMode;
  idempotencyKey: string;
  providerTransactionId?: string;
  nextAction?: MarketCheckoutProviderNextAction;
  lastWebhook?: MarketCheckoutProviderLastWebhook;
  lastReconciliation?: MarketCheckoutProviderLastWebhook;
  lastRefund?: MarketCheckoutProviderLastWebhook;
  amountCents: number;
  paidAmountCents: number;
  refundedAmountCents: number;
  childPaymentIds: string[];
  createdAt: string;
  updatedAt: string;
}

interface MarketCheckoutProviderLastWebhook {
  provider: string;
  eventId?: string | null;
  eventType: string;
  status: string;
  receivedAt: string;
  /** Set when status is "review_required": the money check that failed. */
  reviewReason?: string;
  payload?: unknown;
  payloadSummary?: MarketCheckoutProviderPayloadSummary;
}

interface MarketCheckoutProviderPayloadSummary {
  objectId?: string;
  providerTransactionId?: string;
  status?: string;
  amountCents?: number;
  amountReceivedCents?: number;
  amountRefundedCents?: number;
  currency?: string;
  metadataKeys?: string[];
  failureCode?: string;
  failureReason?: string;
}

app.post("/", optionalCanonicalCustomerAuthMiddleware, async (c) => {
  const body = await c.req.json();
  const parsed = createMarketCheckoutSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: parsed.error.flatten().fieldErrors,
        },
      },
      400,
    );
  }

  const data = parsed.data;
  const db = createDatabase(c.env.DB);
  const market = await db
    .select()
    .from(markets)
    .where(and(eq(markets.slug, data.marketSlug), eq(markets.isActive, true)))
    .get();

  if (!market) {
    throw notFound("Market not found");
  }

  const restaurantIds = data.vendors.map((vendor) => vendor.restaurantId);
  if (new Set(restaurantIds).size !== restaurantIds.length) {
    throw badRequest("Each vendor can appear only once in a market checkout");
  }

  // Active-order locks are scoped to the identity this device already holds —
  // its device id, or the guest token it carries when it predates the device
  // id. A brand-new anonymous shopper has neither, so there is nothing to
  // check — deliberately, because the previous IP-derived identifier made a
  // market's shared WiFi (or a carrier's CGNAT address) the lock and let one
  // shopper's open order block every other shopper at every vendor they
  // touched. See the same fix in guest-orders.
  //
  // One identity covers the whole checkout. Keying each vendor's lock on that
  // vendor's own minted token would make the locks unreadable: the customer app
  // can only carry one token as its bearer, so every other vendor's lock would
  // be invisible on the next checkout.
  const requestLockIdentity = resolveGuestLockIdentity(c.req);
  // Per vendor, this device's open-order slots (see guestActiveOrderSlotKeys).
  const activeSlotKeysByRestaurant = new Map(
    requestLockIdentity
      ? restaurantIds.map((restaurantId) => [
          restaurantId,
          guestActiveOrderSlotKeys(restaurantId, requestLockIdentity),
        ])
      : [],
  );

  await Promise.all(
    data.vendors.map((vendor) =>
      enforceQuota(c, "orders.created", {
        restaurantId: vendor.restaurantId,
      }),
    ),
  );

  const vendors = await Promise.all(
    data.vendors.map(async (vendor) => {
      const [restaurant, membership] = await Promise.all([
        db
          .select()
          .from(restaurants)
          .where(eq(restaurants.id, vendor.restaurantId))
          .get(),
        db
          .select()
          .from(restaurantMarketMemberships)
          .where(
            and(
              eq(restaurantMarketMemberships.marketId, market.id),
              eq(restaurantMarketMemberships.restaurantId, vendor.restaurantId),
              isNull(restaurantMarketMemberships.leftAt),
            ),
          )
          .get(),
      ]);

      if (!restaurant || !membership) {
        throw badRequest(
          `Restaurant ${vendor.restaurantId} is not an active vendor in this market`,
        );
      }
      if (!restaurant.isActive || !restaurant.isAvailable) {
        throw badRequest(`Restaurant ${vendor.restaurantId} is unavailable`);
      }

      const settings = restaurant.settings as Record<string, unknown> | null;
      if (settings?.allowGuestOrders === false) {
        throw forbidden(
          `Guest orders are not enabled for restaurant ${vendor.restaurantId}`,
        );
      }

      return { vendor, restaurant, membership };
    }),
  );

  const now = new Date();
  const cutoffMinutes =
    market.businessDayCutoffMinutes ??
    DEFAULT_MARKET_BUSINESS_DAY_CUTOFF_MINUTES;
  const closedRestaurantIds = vendors
    .filter(
      ({ restaurant, membership }) =>
        !isMarketVendorOpenToday(
          membership.openedAt,
          businessTimezoneOffsetMinutes(restaurant.timezone),
          cutoffMinutes,
          now,
        ),
    )
    .map(({ restaurant }) => restaurant.id);
  if (closedRestaurantIds.length > 0) {
    throw new ApiError(
      "VENDOR_NOT_OPEN_TODAY",
      "Some vendors are not open today",
      409,
      { restaurantIds: closedRestaurantIds },
    );
  }

  // One checkout is charged as one sum, so every vendor must price in the
  // same currency. Checked before any child order exists, so a rejection
  // leaves nothing to compensate.
  sharedCurrency(
    vendors.map(({ restaurant }) => ({
      restaurantId: restaurant.id,
      currency: currencyFromRestaurantSettings(
        restaurant.settings,
        restaurant.id,
      ),
    })),
  );

  // Reject a full vendor before creating siblings. Each order also claims
  // its own slot atomically in case the preflight result goes stale.
  const fullVendors = await Promise.all(
    [...activeSlotKeysByRestaurant.values()].map(async (slotKeys) => {
      const holders = await Promise.all(
        slotKeys.map((key) => ephemeralStore(c.env).get(key)),
      );
      return holders.every(Boolean);
    }),
  );
  if (fullVendors.some(Boolean)) {
    throw conflict(
      `You already have ${GUEST_ACTIVE_ORDER_LIMIT} orders in progress at one of these vendors. Ask a member of staff to add to them.`,
      "MARKET_VENDOR_ACTIVE_ORDER_EXISTS",
    );
  }

  for (const vendor of data.vendors) {
    const requestedItemIds = vendor.items.map((item) => item.menuItemId);
    const availableItems = await db
      .select({ id: menuItems.id })
      .from(menuItems)
      .where(
        and(
          eq(menuItems.restaurantId, vendor.restaurantId),
          eq(menuItems.isAvailable, true),
          inArray(menuItems.id, requestedItemIds),
        ),
      )
      .all();
    if (availableItems.length !== new Set(requestedItemIds).size) {
      throw conflict(
        `One or more items are unavailable for restaurant ${vendor.restaurantId}`,
        "MENU_ITEM_UNAVAILABLE",
      );
    }
  }

  const ordersService = new OrdersService(c.env);
  const checkoutId = generateUUID();
  const children = [];
  let checkoutLockIdentity: GuestLockIdentity | null = requestLockIdentity;

  // Compensation ledger. D1 has no cross-statement transaction, so each vendor
  // order is committed independently as the loop advances. If a later vendor's
  // createOrder throws, we must unwind the orders already committed for this
  // checkout — otherwise those vendors see live guest orders (and active-order
  // KV locks) for a checkout that never completed. We record just enough per
  // committed order to void it and clear its locks in reverse order.
  const createdForCompensation: FailedMarketCheckoutCompensationItem[] = [];

  try {
    for (const { vendor, restaurant } of vendors) {
      const guestToken = generateGuestToken();
      const tokenExpiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000);
      // An anonymous checkout shares the first child's bearer across vendors.
      checkoutLockIdentity ??= { kind: "token", value: guestToken };
      const slotKeys =
        activeSlotKeysByRestaurant.get(vendor.restaurantId) ??
        guestActiveOrderSlotKeys(vendor.restaurantId, checkoutLockIdentity);
      const childOrder = await ordersService.createOrder({
        restaurantId: vendor.restaurantId,
        // A shopper with an account still checks out through this guest route,
        // so without this the order lands with a null customer_id and never
        // reaches `GET /customers/me/orders`, which filters on exactly that
        // column. Anonymous shoppers keep an unlinked order, as before.
        customerId: c.get("customer")?.id,
        customerInfo: {
          name: data.guestName,
        },
        items: vendor.items.map((item) => ({
          menuItemId: item.menuItemId,
          quantity: item.quantity,
          customizations: item.customizations,
          notes: item.notes,
        })),
        notes: buildMarketCheckoutOrderNotes({
          marketName: market.name,
          marketSlug: market.slug,
          checkoutId,
          checkoutNotes: data.notes,
          vendorNotes: vendor.notes,
        }),
        orderSource: "market_checkout",
        clientMutationId: vendor.clientMutationId,
        orderType: "shop",
        deliveryInfo: {
          type: "takeaway",
        },
        guestAccess: { token: guestToken, tokenExpiresAt, slotKeys },
      });

      createdForCompensation.push({
        orderId: String(childOrder.id),
        slotKeys,
        guestToken,
      });

      await meterEmit(c, "orders.created", {
        restaurantId: vendor.restaurantId,
      });

      children.push({
        restaurantId: vendor.restaurantId,
        restaurantName: restaurant.name,
        order: childOrder,
        guestToken,
        tokenExpiresAt: tokenExpiresAt.toISOString(),
      });
    }
  } catch (creationError) {
    // A vendor order (or its lock write) failed mid-loop. Roll back every order
    // already committed for this checkout so no vendor is left holding a live
    // order for an aborted checkout, then surface the failure. Retrying the
    // endpoint is safe: compensation clears the active-order locks (and each
    // retry mints a fresh checkoutId), so a fresh attempt starts clean.
    const compensationFailed = await compensateFailedMarketCheckout(c.env, {
      checkoutId,
      ordersService,
      created: createdForCompensation,
      error: creationError,
    });

    await recordFailedMarketCheckoutSession(c.env, {
      checkoutId,
      market,
      customerId: c.get("customer")?.id,
      phoneLastDigits: data.phoneLastDigits,
      children,
      compensationFailed,
    });

    throw creationError;
  }

  const subtotal = children.reduce(
    (sum, child) => sum + orderTotalCents(child.order),
    0,
  );
  const session: MarketCheckoutSession = {
    id: checkoutId,
    customerId: c.get("customer")?.id,
    market: {
      id: market.id,
      slug: market.slug,
      name: market.name,
      platformFeeRateBps: market.platformFeeRateBps,
    },
    status: "submitted",
    phoneLastDigits: data.phoneLastDigits,
    childOrders: children.map((child) => ({
      restaurantId: child.restaurantId,
      restaurantName: child.restaurantName,
      orderId: child.order.id,
      orderNumber: child.order.orderNumber,
      totalAmount: child.order.totalAmount,
      totalAmountCents: orderTotalCents(child.order),
      tokenExpiresAt: child.tokenExpiresAt,
    })),
    subtotal,
    createdAt: new Date().toISOString(),
  };

  await c.env.CACHE_KV.put(
    `market_checkout:${checkoutId}`,
    JSON.stringify(session),
    {
      expirationTtl: 4 * 60 * 60,
    },
  );
  await persistMarketCheckoutSession(c.env, session);
  await upsertMarketCheckoutIndex(c.env.CACHE_KV, session);

  return c.json(
    {
      success: true,
      data: {
        checkout: toPublicMarketCheckout(session),
        childOrders: children,
      },
    },
    201,
  );
});

const applyVoucherSchema = z.lazy(() =>
  z.object({
    code: z.string().min(1).max(64),
  }),
);

// Apply a 卷 (voucher) code to an unpaid market checkout. Supports platform
// vouchers, vendor-scoped vouchers, and stacked voucher bundles.
app.post("/:id/voucher", optionalCanonicalCustomerAuthMiddleware, async (c) => {
  const checkoutId = c.req.param("id") ?? "";
  const stored = await c.env.CACHE_KV.get(`market_checkout:${checkoutId}`);
  const session = stored
    ? (JSON.parse(stored) as MarketCheckoutSession)
    : await readPersistedMarketCheckoutSession(c.env, checkoutId);

  if (!session) {
    throw notFound("Market checkout not found");
  }
  if (!(await isMarketCheckoutOwner(c, session))) {
    throw forbidden(
      "You do not hold this market checkout",
      "MARKET_CHECKOUT_ACCESS_DENIED",
    );
  }
  if (session.payment?.status === "paid") {
    throw badRequest(
      "This checkout is already paid",
      "MARKET_CHECKOUT_ALREADY_PAID",
    );
  }
  if (session.payment?.status === "pending") {
    throw conflict(
      "Cannot modify vouchers while payment is in progress",
      "MARKET_CHECKOUT_PAYMENT_PENDING",
    );
  }

  const body = await c.req.json();
  const parsed = applyVoucherSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: parsed.error.flatten().fieldErrors,
        },
      },
      400,
    );
  }

  const existingVouchers = listAppliedMarketCheckoutVouchers(
    session.appliedVoucher,
  );
  const requestedCode = parsed.data.code.trim().toUpperCase();
  if (existingVouchers.some((voucher) => voucher.code === requestedCode)) {
    throw badRequest(
      "This voucher is already applied",
      "VOUCHER_ALREADY_APPLIED",
    );
  }

  const existingDiscountByOrderId = new Map<string, number>();
  for (const voucher of existingVouchers) {
    for (const alloc of voucher.allocations) {
      existingDiscountByOrderId.set(
        alloc.orderId,
        (existingDiscountByOrderId.get(alloc.orderId) ?? 0) +
          alloc.discountCents,
      );
    }
  }

  const voucherChildOrders = session.childOrders.map((child) => ({
    orderId: child.orderId,
    restaurantId: child.restaurantId,
    amountCents: Math.max(
      0,
      orderChildTotalCents(child) -
        (existingDiscountByOrderId.get(child.orderId) ?? 0),
    ),
  }));
  const subtotalCents = voucherChildOrders.reduce(
    (sum, child) => sum + child.amountCents,
    0,
  );

  const voucherService = new MarketCheckoutVoucherService(c.env);
  const nextVoucher = await voucherService.validateAndPrice({
    code: parsed.data.code,
    subtotalCents,
    childOrders: voucherChildOrders,
    currency: await resolveMarketCheckoutCurrency(c.env, session),
    customerId: c.get("customer")?.id,
  });
  const reservedNextVoucher = await voucherService.reserveUsage(nextVoucher);
  const appliedVoucher = combineAppliedMarketCheckoutVouchers([
    ...existingVouchers,
    reservedNextVoucher,
  ]);

  const updatedSession: MarketCheckoutSession = { ...session, appliedVoucher };
  try {
    await changePersistedMarketCheckoutVoucher(c.env, updatedSession);
    await c.env.CACHE_KV.put(
      `market_checkout:${checkoutId}`,
      JSON.stringify(updatedSession),
      { expirationTtl: 4 * 60 * 60 },
    );
  } catch (error) {
    await voucherService.releaseReservation(reservedNextVoucher);
    throw error;
  }

  return c.json({
    success: true,
    data: {
      checkout: toPublicMarketCheckout(updatedSession),
      voucher: appliedVoucher,
      vouchers: listAppliedMarketCheckoutVouchers(appliedVoucher),
      subtotalCents: session.subtotal,
      discountCents: totalAppliedVoucherDiscountCents(appliedVoucher),
      payableCents: Math.max(
        0,
        session.subtotal - totalAppliedVoucherDiscountCents(appliedVoucher),
      ),
    },
  });
});

// Remove an applied voucher from an unpaid market checkout.
app.delete(
  "/:id/voucher",
  optionalCanonicalCustomerAuthMiddleware,
  async (c) => {
    const checkoutId = c.req.param("id") ?? "";
    const stored = await c.env.CACHE_KV.get(`market_checkout:${checkoutId}`);
    const session = stored
      ? (JSON.parse(stored) as MarketCheckoutSession)
      : await readPersistedMarketCheckoutSession(c.env, checkoutId);

    if (!session) {
      throw notFound("Market checkout not found");
    }
    if (!(await isMarketCheckoutOwner(c, session))) {
      throw forbidden(
        "You do not hold this market checkout",
        "MARKET_CHECKOUT_ACCESS_DENIED",
      );
    }
    if (session.payment?.status === "paid") {
      throw badRequest(
        "This checkout is already paid",
        "MARKET_CHECKOUT_ALREADY_PAID",
      );
    }
    if (session.payment?.status === "pending") {
      throw conflict(
        "Cannot modify vouchers while payment is in progress",
        "MARKET_CHECKOUT_PAYMENT_PENDING",
      );
    }

    const voucherService = new MarketCheckoutVoucherService(c.env);
    const appliedVouchers = listAppliedMarketCheckoutVouchers(
      session.appliedVoucher,
    );
    const { appliedVoucher: _removed, ...rest } = session;
    const updatedSession = rest as MarketCheckoutSession;
    await changePersistedMarketCheckoutVoucher(c.env, updatedSession);
    await c.env.CACHE_KV.put(
      `market_checkout:${checkoutId}`,
      JSON.stringify(updatedSession),
      { expirationTtl: 4 * 60 * 60 },
    );

    // Only once the removal stands: a refused one keeps its reservation.
    for (const voucher of appliedVouchers) {
      await voucherService.releaseReservation(voucher);
    }

    return c.json({
      success: true,
      data: { checkout: toPublicMarketCheckout(updatedSession) },
    });
  },
);

app.post("/:id/pay", optionalCanonicalCustomerAuthMiddleware, async (c) => {
  const checkoutId = c.req.param("id") ?? "";
  const stored = await c.env.CACHE_KV.get(`market_checkout:${checkoutId}`);
  let session = stored
    ? (JSON.parse(stored) as MarketCheckoutSession)
    : await readPersistedMarketCheckoutSession(c.env, checkoutId);

  if (!session) {
    throw notFound("Market checkout not found");
  }
  // Ahead of the holder gate on purpose: with no child orders there is nothing
  // to charge and no guest token that could ever match, so the gate would turn
  // a data anomaly into a 403 nobody can clear.
  if (session.childOrders.length === 0) {
    throw badRequest("Market checkout has no child orders to pay");
  }

  if (!(await isMarketCheckoutOwner(c, session))) {
    throw forbidden(
      "You do not hold this market checkout",
      "MARKET_CHECKOUT_ACCESS_DENIED",
    );
  }

  const body = await c.req.json();
  const parsed = payMarketCheckoutSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: parsed.error.flatten().fieldErrors,
        },
      },
      400,
    );
  }

  // The KV session can be stale: a refund or a payment that D1 already holds
  // must not be charged over.
  const persistedStatuses = await readPersistedMarketCheckoutPaymentStatuses(
    c.env,
    checkoutId,
  );
  assertMarketCheckoutNotRefunded([
    session.payment?.status,
    ...persistedStatuses,
  ]);
  if (
    session.payment?.status !== "paid" &&
    persistedStatuses.includes("paid")
  ) {
    const persisted = await readPersistedMarketCheckoutSession(
      c.env,
      checkoutId,
    );
    if (persisted?.payment?.status !== "paid") {
      throw conflict(
        "This checkout has already been paid",
        "MARKET_CHECKOUT_ALREADY_PAID",
      );
    }
    session = persisted;
  }

  if (session.payment?.status === "paid") {
    return c.json({
      success: true,
      data: {
        checkout: toPublicMarketCheckout(session),
        payment: session.payment,
      },
    });
  }

  await assertMarketCheckoutOrdersPayable(
    c.env,
    session.childOrders.map((child) => child.orderId),
  );

  // The vendors' restaurants decide the currency — re-resolved here rather
  // than trusted from creation, since a vendor's setting can change between
  // the two. The client's currency/country, if sent, is only compared.
  const { currency, country } = resolveCurrencyForRequest(
    await resolveSharedRestaurantCurrency(
      c.env.DB,
      session.childOrders.map((child) => child.restaurantId),
    ),
    parsed.data,
  );

  if (!hasOnlineMarketCheckoutPaymentProvider(c.env, parsed.data.method)) {
    throw new ApiError(
      "MARKET_CHECKOUT_PAYMENT_NOT_CONFIGURED",
      "Online payment is not available for this market; pay at the stall",
      409,
    );
  }

  const requestIdempotencyKey = c.req.header("Idempotency-Key");
  const paymentProvider = createMarketCheckoutPaymentProvider(
    c.env,
    parsed.data.method,
  );
  // A shop wallet settles one aggregate authorization against the shop's own
  // merchant account, so it is provider-split regardless of the platform-wide
  // switch — the same reason `credits` is.
  const providerSplitMode =
    parsed.data.method === "credits" ||
    shopWalletProviderFromMethod(parsed.data.method)
      ? "provider_split"
      : c.env.MARKET_CHECKOUT_SPLIT_MODE === "provider_split"
        ? "provider_split"
        : "child_transactions";
  // A 卷 (voucher), if applied, is funded proportionally per vendor: the amount
  // sent to the provider for each child order is reduced by its discount share,
  // so allocations still sum to the aggregate charge (provider contract).
  const voucherService = new MarketCheckoutVoucherService(c.env);
  let paymentSession = session;
  let appliedVoucher = session.appliedVoucher;
  let appliedVouchers = listAppliedMarketCheckoutVouchers(appliedVoucher);
  if (appliedVouchers.length > 0) {
    const reservedVouchers: typeof appliedVouchers = [];
    try {
      for (const voucher of appliedVouchers) {
        reservedVouchers.push(await voucherService.reserveUsage(voucher));
      }
      appliedVoucher = combineAppliedMarketCheckoutVouchers(reservedVouchers);
      paymentSession = { ...session, appliedVoucher };
      appliedVouchers = reservedVouchers;
      await c.env.CACHE_KV.put(
        `market_checkout:${checkoutId}`,
        JSON.stringify(paymentSession),
        { expirationTtl: 4 * 60 * 60 },
      );
      await updatePersistedMarketCheckoutVoucher(c.env, paymentSession);
    } catch (error) {
      for (const voucher of reservedVouchers) {
        await voucherService.releaseReservation(voucher);
      }
      throw error;
    }
  }
  const voucherDiscountByOrderId = new Map<string, number>(
    appliedVoucher?.allocations.map((alloc) => [
      alloc.orderId,
      alloc.discountCents,
    ]) ?? [],
  );
  const payableChildOrders: MarketCheckoutChildOrder[] = appliedVoucher
    ? paymentSession.childOrders.map((child) => {
        const originalCents = orderChildTotalCents(child);
        const netCents = Math.max(
          0,
          originalCents - (voucherDiscountByOrderId.get(child.orderId) ?? 0),
        );
        return {
          ...child,
          totalAmount: fromCents(netCents),
          totalAmountCents: netCents,
        };
      })
    : session.childOrders;
  let providerResult;
  try {
    providerResult = await paymentProvider.process({
      checkoutId,
      marketSlug: session.market.slug,
      childOrders: payableChildOrders,
      existingChildPayments: session.payment?.childPayments,
      method: parsed.data.method,
      country,
      currency,
      customerInfo: parsed.data.customerInfo,
      providerInput: parsed.data.providerInput,
      requestIdempotencyKey: requestIdempotencyKey ?? undefined,
    });
  } catch (error) {
    // If the stall or a webhook settled it meanwhile, the voucher slot is
    // theirs now.
    const releasedVoucher = isMarketCheckoutSettled(
      await readPersistedMarketCheckoutPaymentStatuses(c.env, checkoutId),
    )
      ? appliedVoucher
      : await releaseAppliedVoucherReservations(c.env, appliedVoucher);
    // Three cases, and the difference that matters is whether the customer
    // can get anywhere by trying again.
    //
    // 1. The checkout cannot be paid at all — a child order's stored total is
    //    not a valid amount in this currency. Recording that as a generic
    //    failed payment and answering 202 is what made one legacy off-step
    //    order a dead end: "payment failed", retry, fail identically, forever,
    //    with nothing naming the problem or who can fix it. It is recorded on
    //    the checkout *and* re-thrown, so the unified error handler answers
    //    with the code and a message the customer can act on.
    // 2. A payment attempt that failed for a reason the customer owns (the
    //    balance is short, the PIN is wrong, the card is frozen). That is what
    //    the 202 failed-payment envelope models, and its ApiError message is
    //    written for the customer, so it is kept.
    // 3. An internal fault (a gateway 500, a provider contract violation).
    //    Its message is written for us — "Amount 17050 cents is not aligned to
    //    the TWD step of 100 cents" is the shape this used to hand the
    //    customer — and this is a `success: true` body that never reaches
    //    `ErrorSanitizer`. So the stored message is a fixed, safe one and the
    //    real error goes to the log.
    const namedRefusal = error instanceof ApiError ? error : null;
    const isUnpayable =
      namedRefusal !== null &&
      UNPAYABLE_MARKET_CHECKOUT_CODES.has(namedRefusal.code);
    if (!namedRefusal) {
      console.error(
        `[market-checkout] pay failed for ${checkoutId}:`,
        error instanceof Error ? error.message : String(error),
      );
    }
    const failedPayment = buildFailedMarketCheckoutPayment({
      checkoutId,
      session: paymentSession,
      method: parsed.data.method,
      country,
      currency,
      provider: parsed.data.method,
      splitMode: providerSplitMode,
      idempotencyKey: requestIdempotencyKey ?? `market-checkout:${checkoutId}`,
      errorMessage: namedRefusal
        ? ErrorSanitizer.sanitizeMessage(namedRefusal.message)
        : "Payment could not be completed. Please try again or pay at the stall.",
      errorCode: namedRefusal?.code ?? "MARKET_CHECKOUT_PAYMENT_FAILED",
    });
    const failedSession: MarketCheckoutSession = {
      ...paymentSession,
      appliedVoucher: releasedVoucher,
      payment: failedPayment,
    };

    const recorded = await updatePersistedMarketCheckoutPayment(
      c.env,
      failedSession,
      { keepSettled: true },
    );
    if (recorded) {
      await c.env.CACHE_KV.put(
        `market_checkout:${checkoutId}`,
        JSON.stringify(failedSession),
        { expirationTtl: 4 * 60 * 60 },
      );
      await upsertMarketCheckoutIndex(c.env.CACHE_KV, failedSession);
    }

    // Recorded above; now say why. `app.onError` formats it into the unified
    // error envelope with the code and a sanitized message.
    if (isUnpayable) throw namedRefusal;
    if (!recorded) {
      return c.json({
        success: true,
        data: await readSettledMarketCheckout(c.env, checkoutId),
      });
    }

    return c.json(
      {
        success: true,
        data: {
          checkout: toPublicMarketCheckout(failedSession),
          payment: failedPayment,
        },
      },
      202,
    );
  }
  const childPayments = providerResult.childPayments;
  const paidPayments = childPayments.filter(
    (payment) => payment?.status === "paid",
  );
  const totalAmountCents = payableChildOrders.reduce(
    (sum, child) => sum + orderChildTotalCents(child),
    0,
  );
  const paidAmountCents = paidPayments.reduce(
    (sum, child) => sum + child.amountCents,
    0,
  );
  const paymentStatus =
    providerResult.paymentStatus === "pending"
      ? "pending"
      : paidPayments.length === session.childOrders.length
        ? "paid"
        : paidPayments.length > 0
          ? "partial_paid"
          : "failed";
  const now = new Date().toISOString();
  const paymentBase: MarketCheckoutPaymentSummary = {
    status: paymentStatus,
    method: parsed.data.method,
    currency,
    country,
    totalAmount: fromCents(totalAmountCents),
    totalAmountCents,
    paidAmount: fromCents(paidAmountCents),
    paidAmountCents,
    paidAt: paymentStatus === "paid" ? now : session.payment?.paidAt,
    failedAt: paymentStatus === "failed" ? now : session.payment?.failedAt,
    childPayments: childPayments.filter(
      (
        payment,
      ): payment is MarketCheckoutPaymentSummary["childPayments"][number] =>
        payment !== undefined,
    ),
  };
  const payment: MarketCheckoutPaymentSummary = {
    ...paymentBase,
    parentPayment: buildMarketCheckoutParentPayment({
      checkoutId,
      // This attempt replaces an earlier declined or abandoned one. Keeping
      // the old provider, key or transaction sends the refund to a charge
      // that never happened.
      existing: session.payment?.parentPayment && {
        ...session.payment.parentPayment,
        provider: providerResult.provider,
        splitMode: providerResult.splitMode,
        idempotencyKey: providerResult.idempotencyKey,
        providerTransactionId: providerResult.providerTransactionId,
        nextAction: providerResult.nextAction,
      },
      payment: paymentBase,
      provider: providerResult.provider,
      splitMode: providerResult.splitMode,
      idempotencyKey: providerResult.idempotencyKey,
      providerTransactionId: providerResult.providerTransactionId,
      nextAction: providerResult.nextAction,
      now,
    }),
    settlement: buildMarketCheckoutSettlement(session, paymentBase, currency),
  };

  const updatedSession: MarketCheckoutSession = {
    ...paymentSession,
    payment,
  };

  // The stall or a webhook may have settled the checkout while the provider
  // call was in flight; their record stands.
  const recorded = await updatePersistedMarketCheckoutPayment(
    c.env,
    updatedSession,
    { keepSettled: true },
  );
  if (!recorded) {
    if (paidAmountCents > 0) {
      await reportExtraMarketCheckoutCollection(c.env, checkoutId, {
        provider: providerResult.provider,
        providerTransactionId: providerResult.providerTransactionId,
        amountCents: paidAmountCents,
        currency,
      });
    }
    return c.json({
      success: true,
      data: await readSettledMarketCheckout(c.env, checkoutId),
    });
  }
  await c.env.CACHE_KV.put(
    `market_checkout:${checkoutId}`,
    JSON.stringify(updatedSession),
    {
      expirationTtl: 4 * 60 * 60,
    },
  );
  await upsertMarketCheckoutIndex(c.env.CACHE_KV, updatedSession);

  // A provider that settles in-band (credits, a shop wallet, a gateway that
  // authorizes on the create call) never sends a webhook, so this is the only
  // place its child orders can be marked paid. The provider's own split is
  // passed through rather than re-derived.
  if (payment.status === "paid" && payment.parentPayment) {
    await settleMarketCheckoutChildOrdersPaid(c.env, {
      checkoutId,
      marketCheckoutPaymentId: payment.parentPayment.paymentId,
      paymentMethod: MARKET_CHECKOUT_ORDER_PAYMENT_METHOD,
      gateway: providerResult.provider,
      currency,
      country,
      chargedTotalCents: totalAmountCents,
      providerTransactionId: providerResult.providerTransactionId,
      allocations: paidPayments.map((child) => ({
        orderId: child.orderId,
        restaurantId: child.restaurantId,
        amountCents: child.amountCents,
      })),
    });
  }

  // Record voucher redemption only on verified full payment. Idempotent on
  // replay; a failure here must not fail the payment response (audit-only).
  if (appliedVouchers.length > 0 && updatedSession.payment?.status === "paid") {
    try {
      for (const voucher of appliedVouchers) {
        await voucherService.redeem(voucher);
      }
    } catch (error) {
      console.error(
        `Voucher redemption failed for checkout ${checkoutId}:`,
        error,
      );
    }
  } else if (
    appliedVouchers.length > 0 &&
    updatedSession.payment?.status === "failed"
  ) {
    const releasedVoucher = await releaseAppliedVoucherReservations(
      c.env,
      appliedVoucher,
    );
    const failedSession: MarketCheckoutSession = {
      ...updatedSession,
      appliedVoucher: releasedVoucher,
    };
    await c.env.CACHE_KV.put(
      `market_checkout:${checkoutId}`,
      JSON.stringify(failedSession),
      { expirationTtl: 4 * 60 * 60 },
    );
    await updatePersistedMarketCheckoutVoucher(c.env, failedSession);
    await upsertMarketCheckoutIndex(c.env.CACHE_KV, failedSession);
    return c.json(
      {
        success: true,
        data: {
          checkout: toPublicMarketCheckout(failedSession),
          payment,
        },
      },
      202,
    );
  }

  return c.json(
    {
      success: true,
      data: {
        checkout: toPublicMarketCheckout(updatedSession),
        payment,
      },
    },
    payment.status === "paid" ? 200 : 202,
  );
});

app.post(
  "/:id/guest-token",
  // Per-IP throttle (defense-in-depth). The per-checkout failure counter below
  // is the targeted brute-force defence; this guards against one IP probing
  // many checkouts.
  rateLimitMiddleware({
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 10,
    keyPrefix: "market_guest_token_recover",
    message: "Too many guest token recovery attempts. Please try again later.",
  }),
  optionalCanonicalCustomerAuthMiddleware,
  async (c) => {
    const checkoutId = c.req.param("id") ?? "";
    const body = await c.req.json();
    const parsed = recoverMarketCheckoutGuestTokenSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Validation failed",
            details: parsed.error.flatten().fieldErrors,
          },
        },
        400,
      );
    }

    const stored = await c.env.CACHE_KV.get(`market_checkout:${checkoutId}`);
    const session = stored
      ? (JSON.parse(stored) as MarketCheckoutSession)
      : await readPersistedMarketCheckoutSession(c.env, checkoutId);
    if (!session) {
      throw notFound("Market checkout not found");
    }

    // Both sides must be a real identity. `undefined === undefined` would make
    // every anonymous checkout (and every checkout created before customer_id
    // existed) look owned by every unauthenticated caller, which would skip the
    // phone check entirely — the exact opposite of what this gate is for.
    const signedInCustomerId = c.get("customer")?.id;
    const isOwner =
      signedInCustomerId !== undefined &&
      signedInCustomerId === session.customerId;
    if (!isOwner) {
      // Per-checkout brute-force lockout only applies to the low-entropy
      // phone recovery credential; it must never lock out the account owner.
      const attemptsKey = `market_checkout_recover_attempts:${checkoutId}`;
      const MAX_RECOVER_ATTEMPTS = 5;
      const RECOVER_LOCK_TTL_SECONDS = 60 * 60; // 1 hour
      const priorAttempts = Number(
        (await c.env.CACHE_KV.get(attemptsKey)) ?? 0,
      );
      if (priorAttempts >= MAX_RECOVER_ATTEMPTS) {
        return c.json(
          {
            success: false,
            error: {
              code: "VERIFICATION_ATTEMPTS_EXCEEDED",
              message:
                "Too many failed verification attempts for this checkout. Please try again later.",
            },
          },
          429,
        );
      }

      if (
        !session.phoneLastDigits ||
        session.phoneLastDigits !== parsed.data.phoneLastDigits
      ) {
        await c.env.CACHE_KV.put(attemptsKey, String(priorAttempts + 1), {
          expirationTtl: RECOVER_LOCK_TTL_SECONDS,
        });
        return c.json(
          {
            success: false,
            error: {
              code: "PHONE_VERIFICATION_FAILED",
              message: "Phone verification failed for this market checkout",
            },
          },
          403,
        );
      }

      await c.env.CACHE_KV.delete(attemptsKey);
    }

    const child = session.childOrders.find(
      (order) => String(order.orderId) === parsed.data.orderId,
    );
    if (!child) {
      throw notFound("Child order not found for this market checkout");
    }

    const guestToken = generateGuestToken();
    const tokenData: GuestTokenData = {
      orderId: String(child.orderId),
      restaurantId: child.restaurantId,
      guestName: "Guest",
      createdAt: Date.now(),
    };
    const fourHoursInSeconds = 4 * 60 * 60;
    const tokenExpiresAt = new Date(
      Date.now() + fourHoursInSeconds * 1000,
    ).toISOString();

    await ephemeralStore(c.env).put(
      `guest_token:${guestToken}`,
      JSON.stringify(tokenData),
      { expirationTtl: fourHoursInSeconds },
    );

    return c.json({
      success: true,
      data: {
        orderId: child.orderId,
        restaurantId: child.restaurantId,
        guestToken,
        tokenExpiresAt,
      },
    });
  },
);

app.post("/:id/refund", authMiddleware, requireRole([0]), async (c) => {
  const checkoutId = c.req.param("id") ?? "";
  const body = await c.req.json().catch(() => ({}));
  const parsed = refundMarketCheckoutSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed",
          details: parsed.error.flatten().fieldErrors,
        },
      },
      400,
    );
  }

  const stored = await c.env.CACHE_KV.get(`market_checkout:${checkoutId}`);
  const session = stored
    ? (JSON.parse(stored) as MarketCheckoutSession)
    : await readPersistedMarketCheckoutSession(c.env, checkoutId);
  if (!session) {
    throw notFound("Market checkout not found");
  }

  if (!session.payment) {
    throw badRequest("Market checkout has no paid child payments to refund");
  }

  // The step the settlement figures are rounded to. The recorded currency is
  // the right answer whenever there is one; a payment row written before the
  // currency column has none, and the vendors are then the authority — read
  // leniently, because this is a figure being reported, not charged.
  const settlementCurrency =
    normalizeCurrencyCode(session.payment.currency) ??
    (await resolveDisplaySharedRestaurantCurrency(
      c.env.DB,
      session.childOrders.map((child) => child.restaurantId),
    ));

  const parentPayment = session.payment.parentPayment;
  if (parentPayment?.splitMode === "provider_split") {
    if (!parentPayment.providerTransactionId) {
      throw badRequest(
        "Market checkout provider payment has no provider transaction to refund",
      );
    }
    if (
      session.payment.status !== "paid" &&
      session.payment.status !== "partial_paid"
    ) {
      throw badRequest("Market checkout provider payment is not refundable");
    }

    const refundableChildPayments = session.payment.childPayments.filter(
      (payment) => payment.status === "paid",
    );
    const paidAllocations =
      refundableChildPayments.length > 0
        ? refundableChildPayments.map((payment) => ({
            restaurantId: payment.restaurantId,
            restaurantName: payment.restaurantName,
            orderId: payment.orderId,
            orderNumber: payment.orderNumber,
            amountCents: payment.amountCents,
          }))
        : session.childOrders.map((child) => ({
            restaurantId: child.restaurantId,
            restaurantName: child.restaurantName,
            orderId: child.orderId,
            orderNumber: child.orderNumber,
            amountCents: orderChildTotalCents(child),
          }));
    // A vendor may already have given some of it back at its counter.
    const childRefunds = await readMarketCheckoutChildRefunds(
      c.env,
      paidAllocations.map((allocation) =>
        marketCheckoutChildPaymentId(checkoutId, allocation.orderId),
      ),
    );
    const allocations = paidAllocations
      .map((allocation) => ({
        ...allocation,
        amountCents:
          allocation.amountCents -
          (childRefunds.get(
            marketCheckoutChildPaymentId(checkoutId, allocation.orderId),
          )?.refundedCents ?? 0),
      }))
      .filter((allocation) => allocation.amountCents > 0);
    const amountCents = allocations.reduce(
      (sum, allocation) => sum + allocation.amountCents,
      0,
    );
    if (amountCents <= 0) {
      throw badRequest("Market checkout provider payment is not refundable");
    }
    // Same refusal as the charge, for the same reason and by the same name.
    // Without it a legacy off-step allocation reached `withProviderWireMoney`,
    // whose bare Error ("Amount 17050 cents is not aligned to the TWD step of
    // 100 cents") is written for us, not for whoever asked for the refund.
    // `settlementCurrency`, not `session.payment.currency`: the latter is
    // typed as present but is absent on a pre-column row, and every currency
    // helper throws on undefined.
    assertPayableAmountsAligned(settlementCurrency, allocations);

    const providerRefund =
      parentPayment.provider === "credit_balance"
        ? await refundCreditMarketCheckoutPayment(c.env, {
            spendIdempotencyKey: parentPayment.idempotencyKey,
            refundIdempotencyKey: `${parentPayment.idempotencyKey}:refund`,
            amountCents,
            currency: session.payment.currency,
            checkoutId,
            providerTransactionId: parentPayment.providerTransactionId,
          })
        : isShopWalletPaymentProvider(parentPayment.provider)
          ? await refundShopWalletMarketCheckoutPayment(c.env, {
              checkoutId,
              paymentId: parentPayment.paymentId,
              provider: parentPayment.provider,
              providerTransactionId: parentPayment.providerTransactionId,
              idempotencyKey: `${parentPayment.idempotencyKey}:refund`,
              amountCents,
              currency: session.payment.currency,
              reason: parsed.data.reason,
              allocations,
            })
          : await refundMarketCheckoutProviderSplitPayment(c.env, {
              checkoutId,
              paymentId: parentPayment.paymentId,
              provider: parentPayment.provider,
              providerTransactionId: parentPayment.providerTransactionId,
              idempotencyKey: `${parentPayment.idempotencyKey}:refund`,
              amountCents,
              currency: session.payment.currency,
              reason: parsed.data.reason,
              allocations,
            });
    // The provider's word on money is checked before it reaches the ledger:
    // the refunded currency must be the payment's and the amount must be
    // above zero and no more than was requested.
    const refundIssue = verifyProviderRefundResult(
      { amountCents, currency: session.payment.currency },
      providerRefund,
    );
    if (refundIssue) {
      await holdMarketCheckoutRefundForReview(c.env, {
        session,
        checkoutId,
        providerRefund,
        requestedAmountCents: amountCents,
        issue: refundIssue,
      });
      throw new ApiError(
        "MARKET_CHECKOUT_PROVIDER_REFUND_MISMATCH",
        `Provider refund response was held for review: ${refundIssue.message}`,
        502,
      );
    }
    const now = new Date().toISOString();
    const lastRefund: MarketCheckoutProviderLastWebhook = {
      provider: providerRefund.provider,
      eventId: providerRefund.eventId ?? providerRefund.refundId,
      eventType:
        providerRefund.eventType ??
        `market_checkout.refund_${providerRefund.status}`,
      status: providerRefund.status,
      receivedAt: now,
      payloadSummary: summarizeProviderPayload({
        providerTransactionId:
          providerRefund.providerTransactionId ??
          parentPayment.providerTransactionId,
        status: providerRefund.status,
        amountRefundedCents: providerRefund.refundedAmountCents,
        currency: providerRefund.currency ?? session.payment.currency,
        providerPayload: providerRefund.providerPayload,
      }),
    };
    const refundCompleted =
      providerRefund.status === "refunded" ||
      providerRefund.status === "partial_refunded";
    const refundedAmountCents = refundCompleted
      ? providerRefund.refundedAmountCents
      : 0;
    // The amount, not the provider's label, decides full vs partial; only a
    // full refund marks the child payments refunded.
    const refundStatus =
      refundedAmountCents === amountCents ? "refunded" : "partial_refunded";
    const refundedAmount = refundedAmountCents / 100;
    const refundedOrderIds = new Set(
      paidAllocations.map((item) => item.orderId),
    );
    const childPayments = session.payment.childPayments.map((payment) =>
      refundCompleted &&
      refundStatus === "refunded" &&
      refundedOrderIds.has(payment.orderId)
        ? {
            ...payment,
            status: "refunded" as const,
            refundId: providerRefund.refundId,
          }
        : payment,
    );
    const paymentBase: MarketCheckoutPaymentSummary = {
      ...session.payment,
      status: refundCompleted ? refundStatus : session.payment.status,
      refundedAmount: (session.payment.refundedAmount ?? 0) + refundedAmount,
      refundedAmountCents:
        (session.payment.refundedAmountCents ?? 0) + refundedAmountCents,
      refundedAt: refundCompleted ? now : session.payment.refundedAt,
      childPayments,
    };
    const payment: MarketCheckoutPaymentSummary = {
      ...paymentBase,
      parentPayment: buildMarketCheckoutParentPayment({
        checkoutId,
        existing: parentPayment,
        payment: paymentBase,
        provider: parentPayment.provider,
        splitMode: parentPayment.splitMode,
        idempotencyKey: parentPayment.idempotencyKey,
        providerTransactionId:
          providerRefund.providerTransactionId ??
          parentPayment.providerTransactionId,
        lastRefund,
        now,
      }),
      settlement: buildMarketCheckoutSettlement(
        session,
        paymentBase,
        settlementCurrency,
      ),
    };
    const updatedSession: MarketCheckoutSession = {
      ...session,
      payment,
    };

    await c.env.CACHE_KV.put(
      `market_checkout:${checkoutId}`,
      JSON.stringify(updatedSession),
      { expirationTtl: 4 * 60 * 60 },
    );
    await updatePersistedMarketCheckoutPayment(c.env, updatedSession);
    await upsertMarketCheckoutIndex(c.env.CACHE_KV, updatedSession);
    if (refundCompleted) {
      // Same reason as the paid side: the vendors' own orders, not only the
      // aggregate payment. Scoped to the child rows this checkout settled, so
      // a POS-paid checkout (whose refunds go through refundPaymentTransaction
      // below) is untouched.
      await settleMarketCheckoutChildOrdersRefunded(c.env, {
        checkoutId,
        status: refundStatus,
        refundedTotalCents: paymentBase.refundedAmountCents ?? 0,
      });
      await markMarketCheckoutVoucherRefunded(c.env, session, [
        ...refundedOrderIds,
      ]);
    }

    return c.json({
      success: true,
      data: {
        checkout: toPublicMarketCheckout(updatedSession),
        payment,
        refunds: [
          {
            refundId: providerRefund.refundId,
            transactionId: parentPayment.paymentId,
            orderId: "unknown",
            amount: providerRefund.refundedAmountCents / 100,
            status: providerRefund.status === "failed" ? "failed" : "completed",
            paymentStatus: providerRefund.status,
            provider: providerRefund.provider,
            providerTransactionId: providerRefund.providerTransactionId,
            restaurantId: session.market.id,
            restaurantName: session.market.name,
            orderNumber: checkoutId,
          },
        ],
      },
    });
  }

  const refundablePayments =
    session.payment?.childPayments.filter(
      (payment) => payment.status === "paid" && payment.paymentId,
    ) ?? [];
  if (refundablePayments.length === 0) {
    throw badRequest("Market checkout has no paid child payments to refund");
  }

  const refunds: Array<
    RefundPaymentResult &
      Pick<
        (typeof refundablePayments)[number],
        "restaurantId" | "restaurantName" | "orderNumber"
      >
  > = [];
  // Refund what is left of each share. One already returned in full, by its
  // vendor or by an earlier run of this loop that stopped halfway, only needs
  // recording on the checkout.
  const childRefunds = await readMarketCheckoutChildRefunds(
    c.env,
    refundablePayments.map((payment) => payment.paymentId!),
  );
  const refundedPaymentIds = new Set<string>();
  for (const payment of refundablePayments) {
    const earlier = childRefunds.get(payment.paymentId!);
    if (earlier?.status === "refunded") {
      refundedPaymentIds.add(payment.paymentId!);
      continue;
    }
    const refund = await refundPaymentTransaction(
      c.env,
      {
        transactionId: payment.paymentId!,
        amount: earlier?.refundedCents
          ? fromCents(payment.amountCents - earlier.refundedCents)
          : undefined,
        reason: parsed.data.reason,
      },
      { user: c.get("user") },
    );
    refundedPaymentIds.add(refund.transactionId);
    refunds.push({
      ...refund,
      restaurantId: payment.restaurantId,
      restaurantName: payment.restaurantName,
      orderNumber: payment.orderNumber,
    });
  }

  const childPayments = session.payment.childPayments.map((payment) =>
    payment.paymentId && refundedPaymentIds.has(payment.paymentId)
      ? {
          ...payment,
          status: "refunded" as const,
          refundId: refunds.find(
            (refund) => refund.transactionId === payment.paymentId,
          )?.refundId,
        }
      : payment,
  );
  const remainingPaidPayments = childPayments.filter(
    (payment) => payment.status === "paid",
  );
  const refundedAmountCents = childPayments.reduce(
    (sum, payment) =>
      payment.status === "refunded" &&
      payment.paymentId &&
      refundedPaymentIds.has(payment.paymentId)
        ? sum + payment.amountCents
        : sum,
    0,
  );
  const now = new Date().toISOString();
  const paymentBase: MarketCheckoutPaymentSummary = {
    ...session.payment,
    status:
      remainingPaidPayments.length === 0 ? "refunded" : "partial_refunded",
    refundedAmount: fromCents(
      (session.payment.refundedAmountCents ?? 0) + refundedAmountCents,
    ),
    refundedAmountCents:
      (session.payment.refundedAmountCents ?? 0) + refundedAmountCents,
    refundedAt: now,
    childPayments,
  };
  const payment: MarketCheckoutPaymentSummary = {
    ...paymentBase,
    parentPayment: session.payment.parentPayment
      ? buildMarketCheckoutParentPayment({
          checkoutId,
          existing: session.payment.parentPayment,
          payment: paymentBase,
          provider: session.payment.parentPayment.provider,
          splitMode: session.payment.parentPayment.splitMode,
          idempotencyKey: session.payment.parentPayment.idempotencyKey,
          providerTransactionId:
            session.payment.parentPayment.providerTransactionId,
          now,
        })
      : undefined,
    settlement: buildMarketCheckoutSettlement(
      session,
      paymentBase,
      settlementCurrency,
    ),
  };

  const updatedSession: MarketCheckoutSession = {
    ...session,
    payment,
  };

  await c.env.CACHE_KV.put(
    `market_checkout:${checkoutId}`,
    JSON.stringify(updatedSession),
    { expirationTtl: 4 * 60 * 60 },
  );
  await updatePersistedMarketCheckoutPayment(c.env, updatedSession);
  await upsertMarketCheckoutIndex(c.env.CACHE_KV, updatedSession);
  await markMarketCheckoutVoucherRefunded(
    c.env,
    session,
    refundablePayments.map((payment) => payment.orderId),
  );

  return c.json({
    success: true,
    data: {
      checkout: toPublicMarketCheckout(updatedSession),
      payment,
      refunds,
    },
  });
});

const assignRefundSchema = z.object({
  assignments: z
    .array(
      z.object({
        orderId: z.string().min(1),
        amountCents: z.number().int().positive(),
        alreadyRecorded: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(100),
});

app.post(
  "/:id/refund-assignments",
  authMiddleware,
  requireRole([0]),
  async (c) => {
    const checkoutId = c.req.param("id") ?? "";
    const parsed = assignRefundSchema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success) {
      throw badRequest(
        "Validation failed",
        "VALIDATION_ERROR",
        parsed.error.flatten().fieldErrors,
      );
    }
    await assignMarketCheckoutRefund(c.env, {
      checkoutId,
      assignments: parsed.data.assignments,
      userId: String(c.get("user").id),
    });
    const session = await readPersistedMarketCheckoutSession(c.env, checkoutId);
    if (!session) throw notFound("Market checkout not found");
    return c.json({
      success: true,
      data: {
        checkout: toPublicMarketCheckout(
          await hydrateMarketCheckoutSession(session, c.env),
        ),
      },
    });
  },
);

app.get("/admin/summary", authMiddleware, requireRole([0]), async (c) => {
  const { items } = await readMarketCheckoutAdminItems(c);

  return c.json({
    success: true,
    data: buildMarketCheckoutAdminSummary(items),
  });
});

app.get("/admin", authMiddleware, requireRole([0]), async (c) => {
  const page = coercePositiveInt(c.req.query("page"), 1);
  const limit = Math.min(coercePositiveInt(c.req.query("limit"), 20), 100);
  const { items, total } = await readMarketCheckoutAdminItems(c, {
    status: c.req.query("status"),
    operationAlert: c.req.query("operationAlert"),
    page: { limit, offset: (page - 1) * limit },
  });

  return c.json({
    success: true,
    data: {
      // The list never carries payment details; those are for one checkout.
      checkouts: items.map((item) => ({ ...item, payment: undefined })),
      total,
      page,
      limit,
    },
  });
});

app.get("/admin/export", authMiddleware, requireRole([0]), async (c) => {
  const { items } = await readMarketCheckoutAdminItems(c, {
    status: c.req.query("status"),
    operationAlert: c.req.query("operationAlert"),
  });

  const csv = buildMarketCheckoutCsv(items);
  const suffix = new Date().toISOString().slice(0, 10);

  return c.body(csv, 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="market-checkouts-${suffix}.csv"`,
  });
});

app.get("/admin/vendors", authMiddleware, requireRole([0]), async (c) => {
  const sessions = await readPersistedMarketCheckoutOpsSessions(
    c.env,
    marketCheckoutAdminFilter(c),
  );

  return c.json({
    success: true,
    data: {
      vendors: buildMarketCheckoutVendorSettlements(sessions),
    },
  });
});

app.get(
  "/admin/vendors/export",
  authMiddleware,
  requireRole([0]),
  async (c) => {
    const sessions = await readPersistedMarketCheckoutOpsSessions(
      c.env,
      marketCheckoutAdminFilter(c),
    );
    const csv = buildMarketCheckoutVendorSettlementCsv(
      buildMarketCheckoutVendorSettlements(sessions),
    );
    const suffix = new Date().toISOString().slice(0, 10);

    return c.body(csv, 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="market-checkout-vendors-${suffix}.csv"`,
    });
  },
);

app.get(
  "/admin/accounting/export",
  authMiddleware,
  requireRole([0]),
  async (c) => {
    const sessions = await readPersistedMarketCheckoutOpsSessions(
      c.env,
      marketCheckoutAdminFilter(c),
    );
    const csv = buildMarketCheckoutAccountingCsv(sessions);
    const suffix = new Date().toISOString().slice(0, 10);

    return c.body(csv, 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="market-checkout-accounting-${suffix}.csv"`,
    });
  },
);

app.get("/admin/provider-status", authMiddleware, requireRole([0]), async (c) =>
  c.json({
    success: true,
    data: getMarketCheckoutPaymentProviderStatus(c.env),
  }),
);

app.post(
  "/admin/provider-status/check",
  authMiddleware,
  requireRole([0]),
  async (c) =>
    c.json({
      success: true,
      data: await checkMarketCheckoutPaymentProviderConnectivity(c.env),
    }),
);

app.post(
  "/admin/:id/reconcile",
  authMiddleware,
  requireRole([0]),
  async (c) => {
    const checkoutId = c.req.param("id") ?? "";
    const reconciliationService =
      new MarketCheckoutPaymentReconciliationService(c.env);
    const statusInput =
      await reconciliationService.getStatusLookupInput(checkoutId);
    let providerStatus;
    try {
      providerStatus = await queryMarketCheckoutProviderSplitStatus(
        c.env,
        statusInput,
      );
    } catch (error) {
      throw new ApiError(
        "MARKET_CHECKOUT_PROVIDER_STATUS_LOOKUP_FAILED",
        error instanceof Error
          ? error.message
          : "Market checkout provider status lookup failed",
        502,
      );
    }
    const reconciliation = await reconciliationService.reconcile(
      checkoutId,
      providerStatus,
    );

    return c.json({
      success: true,
      data: {
        reconciliation,
      },
    });
  },
);

app.get("/admin/:id", authMiddleware, requireRole([0]), async (c) => {
  const checkoutId = c.req.param("id") ?? "";
  const persisted = await readPersistedMarketCheckoutSession(c.env, checkoutId);
  if (persisted) {
    const checkout = toPublicMarketCheckout(
      await hydrateMarketCheckoutSession(persisted, c.env),
    );

    return c.json({
      success: true,
      data: {
        checkout,
      },
    });
  }

  const stored = await c.env.CACHE_KV.get(`market_checkout:${checkoutId}`);
  if (!stored) {
    throw notFound("Market checkout not found");
  }

  const session = JSON.parse(stored) as MarketCheckoutSession;
  const checkout = toPublicMarketCheckout(
    await hydrateMarketCheckoutSession(session, c.env),
  );

  return c.json({
    success: true,
    data: {
      checkout,
    },
  });
});

app.get("/:id", optionalCanonicalCustomerAuthMiddleware, async (c) => {
  const checkoutId = c.req.param("id") ?? "";
  const persisted = await readPersistedMarketCheckoutSession(c.env, checkoutId);
  if (persisted) {
    const hydrated = await hydrateMarketCheckoutSession(persisted, c.env);
    const checkout = (await isMarketCheckoutOwner(c, hydrated))
      ? toPublicMarketCheckout(hydrated)
      : toRedactedMarketCheckout(hydrated);

    return c.json({
      success: true,
      data: {
        checkout: await withDisplayCurrency(c.env, checkout),
      },
    });
  }

  const stored = await c.env.CACHE_KV.get(`market_checkout:${checkoutId}`);
  if (!stored) {
    throw notFound("Market checkout not found");
  }

  const session = JSON.parse(stored) as MarketCheckoutSession;
  const hydrated = await hydrateMarketCheckoutSession(session, c.env);
  const checkout = (await isMarketCheckoutOwner(c, hydrated))
    ? toPublicMarketCheckout(hydrated)
    : toRedactedMarketCheckout(hydrated);

  return c.json({
    success: true,
    data: {
      checkout: await withDisplayCurrency(c.env, checkout),
    },
  });
});

export default app;

/** Names the currency the amounts are in, before any payment records one. */
async function withDisplayCurrency(
  env: Env,
  checkout: PublicMarketCheckoutSession,
) {
  return {
    ...checkout,
    currency:
      checkout.payment?.currency ??
      (await resolveDisplaySharedRestaurantCurrency(
        env.DB,
        checkout.childOrders.map((child) => child.restaurantId),
      )),
  };
}

async function isMarketCheckoutOwner(
  c: Context<{ Bindings: Env }>,
  session: MarketCheckoutSession,
): Promise<boolean> {
  // See the note in POST /:id/guest-token: an absent customer must never match
  // an unowned session.
  const signedInCustomerId = c.get("customer")?.id;
  if (
    signedInCustomerId !== undefined &&
    signedInCustomerId === session.customerId
  ) {
    return true;
  }

  // Two places to look, because `Authorization` holds one credential at a time.
  // An anonymous shopper's browser puts the guest token there; a signed-in
  // shopper's puts the customer JWT there, which would leave them unable to
  // prove they hold a checkout placed before they signed in (or before
  // customer_id existed). The dedicated header carries the guest token in that
  // case without displacing the JWT.
  const authorization = c.req.header("Authorization");
  const candidates = [
    c.req.header("X-Guest-Token"),
    authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : undefined,
  ].filter((token): token is string => Boolean(token));

  for (const token of candidates) {
    const rawGuestOrder = await ephemeralStore(c.env).get(
      `guest_token:${token}`,
    );
    if (!rawGuestOrder) continue;

    try {
      const guestOrder = JSON.parse(rawGuestOrder) as GuestTokenData;
      if (
        session.childOrders.some(
          (child) => String(child.orderId) === guestOrder.orderId,
        )
      ) {
        return true;
      }
    } catch {
      continue;
    }
  }

  return false;
}

async function hydrateMarketCheckoutSession(
  session: MarketCheckoutSession,
  env: Env,
): Promise<MarketCheckoutSession> {
  const ordersService = new OrdersService(env);
  const childOrders = await Promise.all(
    session.childOrders.map(async (child) => {
      try {
        const order = await ordersService.getOrder(child.orderId);
        if (!order) return child;

        return {
          ...child,
          orderNumber: order.orderNumber,
          totalAmount: order.totalAmount,
          totalAmountCents: orderTotalCents(order),
          status: order.status,
          paymentStatus: order.paymentStatus,
          updatedAt: order.updatedAt,
        };
      } catch {
        return child;
      }
    }),
  );

  const hydratedSession = {
    ...session,
    childOrders,
  };

  const [settled] = await applyMarketCheckoutChildShares(env, [
    await hydrateMarketCheckoutParentPayment(hydratedSession, env),
  ]);
  return settled!;
}

/**
 * Replace the payment snapshot's per-vendor figures with what the vendors'
 * payment rows hold. The snapshot is taken when the customer pays; webhooks
 * and refund assignments that come later only reach the rows.
 */
async function applyMarketCheckoutChildShares(
  env: Env,
  sessions: MarketCheckoutSession[],
): Promise<MarketCheckoutSession[]> {
  const sharesByCheckout = await readMarketCheckoutChildShares(
    env,
    sessions
      .filter(
        (session) =>
          session.payment?.parentPayment?.splitMode === "provider_split",
      )
      .map((session) => session.id),
  );
  return sessions.map((session) => {
    const shares = sharesByCheckout.get(session.id);
    const currency = normalizeCurrencyCode(
      shares?.[0]?.currency ?? session.payment?.currency,
    );
    if (!shares || !session.payment || !currency) return session;
    const payment: MarketCheckoutPaymentSummary = {
      ...session.payment,
      unassignedRefundCents: shares[0]!.heldCents,
      childPayments: shares.map((share) =>
        toMarketCheckoutChildPayment(
          share,
          session.payment!.childPayments.find(
            (item) => item.orderId === share.orderId,
          ),
        ),
      ),
    };
    return {
      ...session,
      payment: {
        ...payment,
        settlement: buildMarketCheckoutSettlement(session, payment, currency),
      },
    };
  });
}

function toMarketCheckoutChildPayment(
  share: MarketCheckoutChildShare,
  existing: MarketCheckoutPaymentSummary["childPayments"][number] | undefined,
): MarketCheckoutPaymentSummary["childPayments"][number] {
  return {
    ...existing,
    restaurantId: share.restaurantId,
    restaurantName: share.restaurantName,
    orderId: share.orderId,
    orderNumber: share.orderNumber,
    paymentId: existing?.paymentId ?? share.transactionId,
    // Money the vendor handed back itself does not change what it is owed.
    status:
      share.marketRefundedCents >= share.amountCents ? "refunded" : "paid",
    amount: fromCents(share.amountCents),
    amountCents: share.amountCents,
    refundedAmountCents: share.marketRefundedCents,
    refundableAmountCents: childRemainingCents(share),
    ownRefundCents: childOwnRefundCents(share),
  };
}

/** The checkouts among these whose refund no vendor has been assigned. */
async function readUnassignedRefunds(
  env: Env,
  rows: Array<{ id: string; paymentStatus: string }>,
): Promise<Map<string, number>> {
  const shares = await readMarketCheckoutChildShares(
    env,
    rows
      .filter((row) => row.paymentStatus === "partial_refunded")
      .map((row) => row.id),
  );
  return new Map(
    [...shares].map(([id, [share]]) => [id, share?.heldCents ?? 0]),
  );
}

async function hydrateMarketCheckoutParentPayment(
  session: MarketCheckoutSession,
  env: Env,
): Promise<MarketCheckoutSession> {
  const row = await env.DB.prepare(
    `SELECT payment_id, provider, split_mode, idempotency_key, status,
            amount_cents, paid_amount_cents, refunded_amount_cents,
            currency, country_code, child_payment_ids,
            provider_transaction_id, provider_payload, created_at_ms, updated_at_ms
       FROM market_checkout_payments
      WHERE checkout_id = ?
      ORDER BY updated_at_ms DESC
      LIMIT 1`,
  )
    .bind(session.id)
    .first<{
      payment_id: string;
      provider: string;
      split_mode: MarketCheckoutSplitMode;
      idempotency_key: string | null;
      status: MarketCheckoutPaymentSummary["status"];
      amount_cents: number;
      paid_amount_cents: number;
      refunded_amount_cents: number;
      currency: MarketCheckoutPaymentSummary["currency"] | null;
      country_code: MarketCheckoutPaymentSummary["country"] | null;
      child_payment_ids: string | null;
      provider_transaction_id: string | null;
      provider_payload: string | null;
      created_at_ms: number;
      updated_at_ms: number;
    }>();

  if (!row) return session;

  const childPaymentIds = parseJsonStringArray(row.child_payment_ids);
  const providerPayload = parseProviderPayload(row.provider_payload);
  const parentPayment: MarketCheckoutParentPaymentSummary = {
    paymentId: row.payment_id,
    status: row.status,
    provider: row.provider,
    splitMode: row.split_mode,
    idempotencyKey: row.idempotency_key ?? `market-checkout:${session.id}`,
    providerTransactionId: row.provider_transaction_id ?? undefined,
    nextAction: providerPayload.nextAction,
    lastWebhook: providerPayload.lastWebhook,
    lastReconciliation: providerPayload.lastReconciliation,
    lastRefund: providerPayload.lastRefund,
    amountCents: row.amount_cents,
    paidAmountCents: row.paid_amount_cents,
    refundedAmountCents: row.refunded_amount_cents,
    childPaymentIds,
    createdAt: toIsoString(new Date(row.created_at_ms)),
    updatedAt: toIsoString(new Date(row.updated_at_ms)),
  };

  const existingPayment = session.payment;
  // A parent row predating the currency column has none; the vendors'
  // restaurants are the authority for it, not a hard-coded TWD — but this is
  // a GET, so it resolves leniently. The strict resolver would answer
  // MIXED_CURRENCY_CHECKOUT, RESTAURANT_CURRENCY_INVALID or
  // RESTAURANT_NOT_FOUND for a checkout that was paid perfectly well before
  // one of its vendors changed or was removed, and nobody reading the page
  // can clear any of those. Charging still resolves strictly.
  const fallbackCurrency =
    row.currency ??
    existingPayment?.currency ??
    (await resolveDisplaySharedRestaurantCurrency(
      env.DB,
      session.childOrders.map((child) => child.restaurantId),
    ));
  const payment: MarketCheckoutPaymentSummary = existingPayment
    ? {
        ...existingPayment,
        status: row.status,
        totalAmount: row.amount_cents / 100,
        totalAmountCents: row.amount_cents,
        paidAmount: row.paid_amount_cents / 100,
        paidAmountCents: row.paid_amount_cents,
        refundedAmount: row.refunded_amount_cents / 100,
        refundedAmountCents: row.refunded_amount_cents,
        currency: row.currency ?? existingPayment.currency,
        country: row.country_code ?? existingPayment.country,
        parentPayment,
      }
    : {
        status: row.status,
        method: row.provider,
        currency: fallbackCurrency,
        country: row.country_code ?? countryForCurrency(fallbackCurrency),
        totalAmount: row.amount_cents / 100,
        totalAmountCents: row.amount_cents,
        paidAmount: row.paid_amount_cents / 100,
        paidAmountCents: row.paid_amount_cents,
        refundedAmount: row.refunded_amount_cents / 100,
        refundedAmountCents: row.refunded_amount_cents,
        childPayments: [],
        parentPayment,
      };

  return {
    ...session,
    payment,
  };
}

function orderTotalCents(order: {
  totalAmount: number;
  totalAmountCents?: number | null;
}) {
  return Number(
    order.totalAmountCents ?? Math.round(Number(order.totalAmount ?? 0) * 100),
  );
}

function buildMarketCheckoutOrderNotes(input: {
  marketName: string;
  marketSlug: string;
  checkoutId: string;
  checkoutNotes?: string;
  vendorNotes?: string;
}) {
  return [
    `市場結帳：${input.marketName} / ${input.marketSlug} / ${input.checkoutId}`,
    input.checkoutNotes,
    input.vendorNotes,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildFailedMarketCheckoutPayment(input: {
  checkoutId: string;
  session: MarketCheckoutSession;
  method: string;
  country: "TW" | "MY" | "VN";
  currency: "TWD" | "MYR" | "VND";
  provider: string;
  splitMode: MarketCheckoutSplitMode;
  idempotencyKey: string;
  errorMessage: string;
  errorCode: string;
}): MarketCheckoutPaymentSummary {
  const now = new Date().toISOString();
  const totalAmountCents = input.session.childOrders.reduce(
    (sum, child) => sum + orderChildTotalCents(child),
    0,
  );
  const paymentBase: MarketCheckoutPaymentSummary = {
    status: "failed",
    method: input.method,
    currency: input.currency,
    country: input.country,
    totalAmount: fromCents(totalAmountCents),
    totalAmountCents,
    paidAmount: 0,
    paidAmountCents: 0,
    failedAt: now,
    childPayments: input.session.childOrders.map((child) => ({
      restaurantId: child.restaurantId,
      restaurantName: child.restaurantName,
      orderId: child.orderId,
      orderNumber: child.orderNumber,
      status: "failed" as const,
      amount: Number(child.totalAmount ?? 0),
      amountCents: orderChildTotalCents(child),
      errorMessage: input.errorMessage,
      errorCode: input.errorCode,
    })),
  };

  return {
    ...paymentBase,
    parentPayment: buildMarketCheckoutParentPayment({
      checkoutId: input.checkoutId,
      existing: input.session.payment?.parentPayment,
      payment: paymentBase,
      provider: input.provider,
      splitMode: input.splitMode,
      idempotencyKey: input.idempotencyKey,
      now,
    }),
    settlement: buildMarketCheckoutSettlement(
      input.session,
      paymentBase,
      input.currency,
    ),
  };
}

/**
 * The currency a checkout's money is in, for discount rounding.
 *
 * A checkout that already has a payment uses its recorded currency; otherwise
 * the vendors' shared currency (`resolveSharedRestaurantCurrency`: unset is
 * the platform default, an unsupported value fails closed, mixed vendors are
 * MIXED_CURRENCY_CHECKOUT).
 */
async function resolveMarketCheckoutCurrency(
  env: Env,
  session: MarketCheckoutSession,
): Promise<CurrencyCode> {
  const paymentCurrency = normalizeCurrencyCode(session.payment?.currency);
  if (paymentCurrency) return paymentCurrency;

  const restaurantIds = session.childOrders
    .map((child) => child.restaurantId)
    .filter((id): id is string => typeof id === "string" && id !== "");
  // A voucher discount is money, so this fails closed like the rest of the
  // money paths. With no vendor there is no currency to round on and no
  // subtotal to discount, and answering TWD would price the discount on a
  // guess — refuse instead.
  if (restaurantIds.length === 0) {
    throw badRequest(
      "Market checkout has no vendors to price a voucher against",
      "MARKET_CHECKOUT_NO_VENDORS",
    );
  }
  return resolveSharedRestaurantCurrency(env.DB, restaurantIds);
}

/**
 * Record a provider refund response that failed verification: lastRefund is
 * persisted as review_required (raising provider_amount_mismatch) with the
 * payment's status and amounts untouched, and a failure audit row keeps what
 * the provider reported.
 */
async function holdMarketCheckoutRefundForReview(
  env: Env,
  input: {
    session: MarketCheckoutSession;
    checkoutId: string;
    providerRefund: MarketCheckoutProviderSplitRefundResult;
    requestedAmountCents: number;
    issue: ProviderMoneyIssue;
  },
) {
  const payment = input.session.payment!;
  const parentPayment = payment.parentPayment!;
  const now = new Date().toISOString();
  const lastRefund: MarketCheckoutProviderLastWebhook = {
    provider: input.providerRefund.provider,
    eventId: input.providerRefund.eventId ?? input.providerRefund.refundId,
    eventType:
      input.providerRefund.eventType ??
      `market_checkout.refund_${input.providerRefund.status}`,
    status: "review_required",
    reviewReason: input.issue.code,
    receivedAt: now,
    payloadSummary: summarizeProviderPayload({
      providerTransactionId:
        input.providerRefund.providerTransactionId ??
        parentPayment.providerTransactionId,
      status: input.providerRefund.status,
      amountRefundedCents: input.providerRefund.refundedAmountCents,
      currency: input.providerRefund.currency,
      providerPayload: input.providerRefund.providerPayload,
    }),
  };
  const updatedSession: MarketCheckoutSession = {
    ...input.session,
    payment: {
      ...payment,
      parentPayment: { ...parentPayment, lastRefund, updatedAt: now },
    },
  };

  await new PaymentAuditService(env.DB).append({
    paymentTransactionId: parentPayment.paymentId,
    eventType: PAYMENT_AUDIT_EVENT_TYPES.FAILURE,
    provider: input.providerRefund.provider,
    providerEventId: `${input.providerRefund.refundId}:review`,
    providerEventType: lastRefund.eventType,
    amount: input.providerRefund.refundedAmountCents,
    currency: input.providerRefund.currency ?? null,
    rawPayload: {
      checkoutId: input.checkoutId,
      source: "refund",
      requestedAmountCents: input.requestedAmountCents,
      expectedCurrency: payment.currency,
      providerRefund: input.providerRefund,
    },
    errorCode: `MARKET_CHECKOUT_REFUND_${input.issue.code}`,
    errorMessage: input.issue.message,
  });
  await env.CACHE_KV.put(
    `market_checkout:${input.checkoutId}`,
    JSON.stringify(updatedSession),
    { expirationTtl: 4 * 60 * 60 },
  );
  await updatePersistedMarketCheckoutPayment(env, updatedSession);
  await upsertMarketCheckoutIndex(env.CACHE_KV, updatedSession);
}

/**
 * `currency` is passed in rather than read off `payment.currency` because a
 * payment row written before the currency column has none, and this decides
 * the step every `platformFeeCents` — and so every vendor payout — is rounded
 * to. Falling back to TWD there rounded an RM1.60 fee on an MYR checkout up to
 * RM2.00 and took the difference out of the vendor's payout. Callers resolve
 * it from the payment when it has one and from the vendors when it does not.
 */
function buildMarketCheckoutSettlement(
  session: MarketCheckoutSession,
  payment: MarketCheckoutPaymentSummary,
  currency: CurrencyCode,
): MarketCheckoutSettlementSummary {
  const paymentByOrderId = new Map(
    payment.childPayments.map((childPayment) => [
      childPayment.orderId,
      childPayment,
    ]),
  );
  const platformFeeRateBps = clampPlatformFeeRateBps(
    session.market.platformFeeRateBps,
  );
  // The fee is on the currency's step so each vendor's net payout is a real
  // amount (no NT$5.60 fee on a NT$160 order).
  const voucherDiscountsByOrderId = buildVoucherDiscountAttribution(session);
  const vendorAllocations = session.childOrders.map((child) => {
    const childPayment = paymentByOrderId.get(child.orderId);
    const originalAmountCents = orderChildTotalCents(child);
    const voucherDiscounts = voucherDiscountsByOrderId.get(child.orderId) ?? {
      platformDiscountCents: 0,
      vendorDiscountCents: 0,
    };
    const isSettled =
      childPayment?.status === "paid" || childPayment?.status === "refunded";
    const grossAmountCents = isSettled ? childPayment.amountCents : 0;
    const refundedAmountCents =
      childPayment?.refundedAmountCents ??
      (childPayment?.status === "refunded" ? childPayment.amountCents : 0);
    const settlementBaseCents =
      childPayment?.status === "paid"
        ? Math.max(
            0,
            originalAmountCents -
              voucherDiscounts.vendorDiscountCents -
              refundedAmountCents,
          )
        : 0;
    const platformFeeCents = roundToCurrencyCents(
      (settlementBaseCents * platformFeeRateBps) / 10000,
      currency,
    );

    return {
      restaurantId: child.restaurantId,
      restaurantName: child.restaurantName,
      orderId: child.orderId,
      orderNumber: child.orderNumber,
      grossAmountCents,
      originalAmountCents,
      platformDiscountCents:
        childPayment?.status === "paid"
          ? voucherDiscounts.platformDiscountCents
          : 0,
      vendorDiscountCents:
        childPayment?.status === "paid"
          ? voucherDiscounts.vendorDiscountCents
          : 0,
      settlementBaseCents,
      refundedAmountCents,
      platformFeeCents,
      netAmountCents: settlementBaseCents - platformFeeCents,
    };
  });
  const platformFeeCents = vendorAllocations.reduce(
    (sum, allocation) => sum + allocation.platformFeeCents,
    0,
  );
  const vendorNetAmountCents = vendorAllocations.reduce(
    (sum, allocation) => sum + allocation.netAmountCents,
    0,
  );

  return {
    platformFeeRateBps,
    platformFeeCents,
    vendorNetAmountCents,
    vendorAllocations,
  };
}

function buildVoucherDiscountAttribution(session: MarketCheckoutSession) {
  const discountsByOrderId = new Map<
    string,
    { platformDiscountCents: number; vendorDiscountCents: number }
  >();

  for (const voucher of listAppliedMarketCheckoutVouchers(
    session.appliedVoucher,
  )) {
    for (const alloc of voucher.allocations) {
      const discounts = discountsByOrderId.get(alloc.orderId) ?? {
        platformDiscountCents: 0,
        vendorDiscountCents: 0,
      };
      if (voucher.fundedBy === "vendor") {
        discounts.vendorDiscountCents += alloc.discountCents;
      } else {
        discounts.platformDiscountCents += alloc.discountCents;
      }
      discountsByOrderId.set(alloc.orderId, discounts);
    }
  }

  return discountsByOrderId;
}

async function markMarketCheckoutVoucherRefunded(
  env: Env,
  session: MarketCheckoutSession,
  orderIds: string[],
): Promise<void> {
  const appliedVouchers = listAppliedMarketCheckoutVouchers(
    session.appliedVoucher,
  );
  if (appliedVouchers.length === 0 || orderIds.length === 0) return;

  try {
    const voucherService = new MarketCheckoutVoucherService(env);
    for (const voucher of appliedVouchers) {
      const voucherOrderIds = voucher.allocations
        .map((alloc) => alloc.orderId)
        .filter((orderId) => orderIds.includes(orderId));
      await voucherService.markRefunded({
        couponId: voucher.couponId,
        orderIds: voucherOrderIds,
      });
    }
  } catch (error) {
    console.error(
      `Voucher refund marking failed for market checkout ${session.id}:`,
      error,
    );
  }
}

async function releaseAppliedVoucherReservations(
  env: Env,
  appliedVoucher: AppliedMarketCheckoutVoucher | undefined,
): Promise<AppliedMarketCheckoutVoucher | undefined> {
  const appliedVouchers = listAppliedMarketCheckoutVouchers(appliedVoucher);
  if (appliedVouchers.length === 0) return appliedVoucher;

  const voucherService = new MarketCheckoutVoucherService(env);
  const releasedVouchers: typeof appliedVouchers = [];
  for (const voucher of appliedVouchers) {
    releasedVouchers.push(await voucherService.releaseReservation(voucher));
  }
  return combineAppliedMarketCheckoutVouchers(releasedVouchers);
}

function buildMarketCheckoutParentPayment(input: {
  checkoutId: string;
  existing?: MarketCheckoutParentPaymentSummary;
  payment: MarketCheckoutPaymentSummary;
  provider: string;
  splitMode: MarketCheckoutSplitMode;
  idempotencyKey: string;
  providerTransactionId?: string;
  nextAction?: MarketCheckoutProviderNextAction;
  lastRefund?: MarketCheckoutProviderLastWebhook;
  now: string;
}): MarketCheckoutParentPaymentSummary {
  const childPaymentIds = input.payment.childPayments
    .map((childPayment) => childPayment.paymentId)
    .filter((paymentId): paymentId is string => Boolean(paymentId));

  return {
    paymentId: input.existing?.paymentId ?? `market_pay_${input.checkoutId}`,
    status: input.payment.status,
    provider: input.existing?.provider ?? input.provider,
    splitMode: input.existing?.splitMode ?? input.splitMode,
    idempotencyKey: input.existing?.idempotencyKey ?? input.idempotencyKey,
    providerTransactionId:
      input.existing?.providerTransactionId ?? input.providerTransactionId,
    nextAction: input.nextAction ?? input.existing?.nextAction,
    lastWebhook: input.existing?.lastWebhook,
    lastReconciliation: input.existing?.lastReconciliation,
    lastRefund: input.lastRefund ?? input.existing?.lastRefund,
    amountCents: input.payment.totalAmountCents,
    paidAmountCents: input.payment.paidAmountCents,
    refundedAmountCents: input.payment.refundedAmountCents ?? 0,
    childPaymentIds,
    createdAt: input.existing?.createdAt ?? input.now,
    updatedAt: input.now,
  };
}

function clampPlatformFeeRateBps(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(10000, Math.max(0, Math.trunc(value)));
}

interface FailedMarketCheckoutCompensationItem {
  orderId: string;
  slotKeys: string[];
  guestToken: string;
}

/**
 * Best-effort rollback of a market checkout whose vendor-order loop aborted
 * mid-way. Cancels every already-committed child order (in reverse order) and
 * clears its guest token + active-order KV locks. Returns true when ANY
 * compensation step failed, so the caller can flag the session for manual
 * review. Never throws — compensation failures are logged loudly (with the
 * checkout id) so the original creation error stays the surfaced failure.
 */
async function compensateFailedMarketCheckout(
  env: Env,
  params: {
    checkoutId: string;
    ordersService: OrdersService;
    created: FailedMarketCheckoutCompensationItem[];
    error: unknown;
  },
): Promise<boolean> {
  const { checkoutId, ordersService, created, error } = params;
  console.error(
    `[market-checkout ${checkoutId}] vendor-order creation failed after ${created.length} committed order(s); rolling back`,
    error instanceof Error ? error.message : error,
  );

  let compensationFailed = false;
  // Unwind in reverse creation order so the most-recently committed order is
  // voided first.
  for (const item of [...created].reverse()) {
    try {
      const cancelled = await ordersService.cancelOrder(
        item.orderId,
        `Market checkout ${checkoutId} rolled back: a sibling vendor order failed`,
      );
      if (!cancelled) {
        compensationFailed = true;
        console.error(
          `[market-checkout ${checkoutId}] compensating cancel returned no order for ${item.orderId}`,
        );
      }
    } catch (cancelError) {
      compensationFailed = true;
      console.error(
        `[market-checkout ${checkoutId}] failed to cancel compensating order ${item.orderId}`,
        cancelError instanceof Error ? cancelError.message : cancelError,
      );
    }

    const cleanup = await Promise.allSettled([
      ephemeralStore(env).delete(`guest_token:${item.guestToken}`),
      ...item.slotKeys.map((key) =>
        ephemeralStore(env).delete(key, item.orderId),
      ),
      ephemeralStore(env).delete(`guest_active_lookup:${item.orderId}`),
    ]);
    if (cleanup.some((result) => result.status === "rejected")) {
      compensationFailed = true;
      console.error(
        `[market-checkout ${checkoutId}] failed to clear KV locks for compensating order ${item.orderId}`,
      );
    }
  }

  return compensationFailed;
}

/**
 * Record a market checkout that aborted during vendor-order creation so it is
 * visible for ops/manual review. Status is "failed" when compensation fully
 * unwound the committed orders, or "requires_manual_review" when a compensation
 * step itself failed and live orders/locks may remain. Every sink (KV, DB,
 * index) is best-effort — a failure here must not mask the original creation
 * error the caller re-throws.
 */
async function recordFailedMarketCheckoutSession(
  env: Env,
  params: {
    checkoutId: string;
    market: {
      id: string;
      slug: string;
      name: string;
      platformFeeRateBps?: number;
    };
    phoneLastDigits?: string;
    customerId?: string;
    children: Array<{
      restaurantId: string;
      restaurantName: string;
      order: {
        id: string | number;
        orderNumber: string;
        totalAmount: number;
        totalAmountCents?: number | null;
      };
      tokenExpiresAt: string;
    }>;
    compensationFailed: boolean;
  },
): Promise<void> {
  const {
    checkoutId,
    market,
    customerId,
    phoneLastDigits,
    children,
    compensationFailed,
  } = params;

  const failedSession: MarketCheckoutSession = {
    id: checkoutId,
    market: {
      id: market.id,
      slug: market.slug,
      name: market.name,
      platformFeeRateBps: market.platformFeeRateBps,
    },
    status: compensationFailed ? "requires_manual_review" : "failed",
    customerId,
    phoneLastDigits,
    childOrders: children.map((child) => ({
      restaurantId: child.restaurantId,
      restaurantName: child.restaurantName,
      orderId: String(child.order.id),
      orderNumber: child.order.orderNumber,
      totalAmount: child.order.totalAmount,
      totalAmountCents: orderTotalCents(child.order),
      tokenExpiresAt: child.tokenExpiresAt,
    })),
    subtotal: children.reduce(
      (sum, child) => sum + orderTotalCents(child.order),
      0,
    ),
    createdAt: new Date().toISOString(),
  };

  try {
    await env.CACHE_KV.put(
      `market_checkout:${checkoutId}`,
      JSON.stringify(failedSession),
      { expirationTtl: 4 * 60 * 60 },
    );
  } catch (kvError) {
    console.error(
      `[market-checkout ${checkoutId}] failed to cache failed-checkout session`,
      kvError,
    );
  }

  try {
    await persistMarketCheckoutSession(env, failedSession);
  } catch (persistError) {
    console.error(
      `[market-checkout ${checkoutId}] failed to persist failed-checkout session`,
      persistError,
    );
  }

  try {
    await upsertMarketCheckoutIndex(env.CACHE_KV, failedSession);
  } catch (indexError) {
    console.error(
      `[market-checkout ${checkoutId}] failed to index failed-checkout session`,
      indexError,
    );
  }
}

async function persistMarketCheckoutSession(
  env: Env,
  session: MarketCheckoutSession,
) {
  const db = createDatabase(env.DB);
  const createdAt = new Date(session.createdAt);

  const sessionInsert = db.insert(marketCheckoutSessions).values({
    id: session.id,
    marketId: session.market.id,
    marketSlug: session.market.slug,
    marketName: session.market.name,
    platformFeeRateBps: clampPlatformFeeRateBps(
      session.market.platformFeeRateBps,
    ),
    status: session.status,
    paymentStatus: session.payment?.status ?? "pending",
    customerId: session.customerId ?? null,
    phoneLastDigits: session.phoneLastDigits ?? null,
    subtotalCents: session.subtotal,
    childOrderCount: session.childOrders.length,
    paymentSummary: serializePaymentSummary(session.payment),
    appliedVoucher: serializeAppliedVoucher(session.appliedVoucher),
    createdAt,
    updatedAt: createdAt,
  });

  // 20 vendors at 9 columns each is past D1's bound-parameter limit, so the
  // child rows go in chunks, in one batch with their session.
  const childRows = session.childOrders.map((child) => ({
    checkoutId: session.id,
    restaurantId: child.restaurantId,
    restaurantName: child.restaurantName,
    orderId: child.orderId,
    orderNumber: child.orderNumber,
    totalAmountCents: orderChildTotalCents(child),
    tokenExpiresAt: new Date(child.tokenExpiresAt),
    createdAt,
  }));
  await db.batch([
    sessionInsert,
    ...chunkForD1(childRows, marketCheckoutChildOrders).map((chunk) =>
      db.insert(marketCheckoutChildOrders).values(chunk),
    ),
  ]);
}

async function updatePersistedMarketCheckoutVoucher(
  env: Env,
  session: MarketCheckoutSession,
) {
  await createDatabase(env.DB)
    .update(marketCheckoutSessions)
    .set({
      appliedVoucher: serializeAppliedVoucher(session.appliedVoucher),
      updatedAt: new Date(),
    })
    .where(eq(marketCheckoutSessions.id, session.id));
}

/**
 * A diner adding or removing a voucher: refused once a payment is open or
 * settled, because that payment was quoted with the vouchers as they were. The
 * KV session the routes check first can be stale; this is the check that holds.
 * A new checkout is "pending" too, so an open payment is one with a summary.
 */
async function changePersistedMarketCheckoutVoucher(
  env: Env,
  session: MarketCheckoutSession,
) {
  const updated = await createDatabase(env.DB)
    .update(marketCheckoutSessions)
    .set({
      appliedVoucher: serializeAppliedVoucher(session.appliedVoucher),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(marketCheckoutSessions.id, session.id),
        marketCheckoutSessionUnsettled(env, session.id),
        or(
          ne(marketCheckoutSessions.paymentStatus, "pending"),
          isNull(marketCheckoutSessions.paymentSummary),
        ),
      ),
    );
  if (updated?.meta?.changes === 0) {
    throw conflict(
      "Cannot modify vouchers while payment is in progress",
      "MARKET_CHECKOUT_PAYMENT_PENDING",
    );
  }
}

/**
 * `keepSettled` is for the pay path: it must not overwrite a checkout that D1
 * already holds as paid or refunded. Returns false when it wrote nothing.
 */
async function updatePersistedMarketCheckoutPayment(
  env: Env,
  session: MarketCheckoutSession,
  options: { keepSettled?: boolean } = {},
): Promise<boolean> {
  if (!session.payment) return true;

  const db = createDatabase(env.DB);
  const updated = await db
    .update(marketCheckoutSessions)
    .set({
      paymentStatus: session.payment.status,
      paymentSummary: serializePaymentSummary(session.payment),
      appliedVoucher: serializeAppliedVoucher(session.appliedVoucher),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(marketCheckoutSessions.id, session.id),
        options.keepSettled
          ? marketCheckoutSessionUnsettled(env, session.id)
          : undefined,
      ),
    );
  if (options.keepSettled && updated?.meta?.changes === 0) return false;

  return upsertMarketCheckoutParentPayment(env, session, options);
}

/** The answer for a pay request that lost to another settlement. */
async function readSettledMarketCheckout(env: Env, checkoutId: string) {
  assertMarketCheckoutNotRefunded(
    await readPersistedMarketCheckoutPaymentStatuses(env, checkoutId),
  );
  const session = await readPersistedMarketCheckoutSession(env, checkoutId);
  if (session?.payment?.status !== "paid") {
    throw conflict(
      "This checkout has already been paid",
      "MARKET_CHECKOUT_ALREADY_PAID",
    );
  }
  return {
    checkout: toPublicMarketCheckout(session),
    payment: session.payment,
  };
}

/**
 * The pay path collected money it could not record. The same provider
 * transaction as the stored one is that collection seen twice, not two.
 */
async function reportExtraMarketCheckoutCollection(
  env: Env,
  checkoutId: string,
  extra: {
    provider: string;
    providerTransactionId?: string;
    amountCents: number;
    currency: string;
  },
) {
  try {
    const held = await createDatabase(env.DB)
      .select({
        paymentId: marketCheckoutPayments.paymentId,
        provider: marketCheckoutPayments.provider,
        providerTransactionId: marketCheckoutPayments.providerTransactionId,
      })
      .from(marketCheckoutPayments)
      .where(eq(marketCheckoutPayments.checkoutId, checkoutId))
      .get();
    if (!held) return;
    const sameCollection =
      !isStallPaymentProvider(held.provider) &&
      held.provider === extra.provider &&
      (held.providerTransactionId ?? undefined) === extra.providerTransactionId;
    if (sameCollection) return;

    await recordMarketCheckoutDoubleCollection(env, {
      checkoutId,
      heldPayment: held.paymentId,
      extraProvider: extra.provider,
      extraReference: extra.providerTransactionId ?? `${checkoutId}:online`,
      amountCents: extra.amountCents,
      currency: extra.currency,
    });
  } catch (error) {
    console.error("marketCheckout.doubleCollection.recordFailed", {
      checkoutId,
      ...extra,
      error,
    });
  }
}

async function upsertMarketCheckoutParentPayment(
  env: Env,
  session: MarketCheckoutSession,
  options: { keepSettled?: boolean },
): Promise<boolean> {
  const parentPayment = session.payment?.parentPayment;
  if (!session.payment || !parentPayment) return true;

  const updatedAt = parseTimestampMs(parentPayment.updatedAt) ?? Date.now();
  const createdAt =
    parseTimestampMs(parentPayment.createdAt) ??
    parseTimestampMs(session.createdAt) ??
    updatedAt;
  const completedAt =
    session.payment.status === "paid"
      ? (parseTimestampMs(session.payment.paidAt) ?? updatedAt)
      : null;
  const refundedAt =
    session.payment.status === "refunded" ||
    session.payment.status === "partial_refunded"
      ? (parseTimestampMs(session.payment.refundedAt) ?? updatedAt)
      : null;
  const failedAt =
    session.payment.status === "failed"
      ? (parseTimestampMs(session.payment.failedAt) ?? updatedAt)
      : null;

  const keepSettled = options.keepSettled
    ? `WHERE market_checkout_payments.status NOT IN (${SETTLED_PAYMENT_STATUSES.map((status) => `'${status}'`).join(", ")})`
    : "";
  const upserted = await env.DB.prepare(
    `INSERT INTO market_checkout_payments (
        payment_id, checkout_id, market_id, provider, split_mode,
        idempotency_key, status, amount_cents, paid_amount_cents,
        refunded_amount_cents, currency, country_code, child_payment_ids,
        provider_transaction_id, provider_payload, created_at_ms,
        updated_at_ms, completed_at_ms, refunded_at_ms, failed_at_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(payment_id) DO UPDATE SET
        checkout_id = excluded.checkout_id,
        market_id = excluded.market_id,
        provider = excluded.provider,
        split_mode = excluded.split_mode,
        idempotency_key = excluded.idempotency_key,
        status = excluded.status,
        amount_cents = excluded.amount_cents,
        paid_amount_cents = excluded.paid_amount_cents,
        refunded_amount_cents = excluded.refunded_amount_cents,
        currency = excluded.currency,
        country_code = excluded.country_code,
        child_payment_ids = excluded.child_payment_ids,
        provider_transaction_id = excluded.provider_transaction_id,
        provider_payload = excluded.provider_payload,
        updated_at_ms = excluded.updated_at_ms,
        completed_at_ms = COALESCE(excluded.completed_at_ms, market_checkout_payments.completed_at_ms),
        refunded_at_ms = COALESCE(excluded.refunded_at_ms, market_checkout_payments.refunded_at_ms),
        failed_at_ms = COALESCE(excluded.failed_at_ms, market_checkout_payments.failed_at_ms)
      ${keepSettled}`,
  )
    .bind(
      parentPayment.paymentId,
      session.id,
      session.market.id,
      parentPayment.provider,
      parentPayment.splitMode,
      parentPayment.idempotencyKey,
      parentPayment.status,
      parentPayment.amountCents,
      parentPayment.paidAmountCents,
      parentPayment.refundedAmountCents,
      session.payment.currency,
      session.payment.country,
      JSON.stringify(parentPayment.childPaymentIds),
      parentPayment.providerTransactionId ?? null,
      JSON.stringify({
        source: "market-checkouts",
        splitMode: parentPayment.splitMode,
        nextAction: parentPayment.nextAction ?? null,
        lastWebhook: parentPayment.lastWebhook ?? null,
        lastReconciliation: parentPayment.lastReconciliation ?? null,
        lastRefund: parentPayment.lastRefund ?? null,
        settlement: session.payment.settlement ?? null,
      }),
      createdAt,
      updatedAt,
      completedAt,
      refundedAt,
      failedAt,
    )
    .run();
  return !(options.keepSettled && upserted.meta?.changes === 0);
}

function parseTimestampMs(value: string | undefined): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : timestamp;
}

function parseJsonStringArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function parseProviderPayload(value: string | null | undefined): {
  nextAction?: MarketCheckoutProviderNextAction;
  lastWebhook?: MarketCheckoutProviderLastWebhook;
  lastReconciliation?: MarketCheckoutProviderLastWebhook;
  lastRefund?: MarketCheckoutProviderLastWebhook;
} {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as {
      nextAction?: unknown;
      lastWebhook?: unknown;
      lastReconciliation?: unknown;
      lastRefund?: unknown;
    };

    return {
      nextAction: parseProviderPayloadNextAction(parsed.nextAction),
      lastWebhook: parseProviderPayloadLastWebhook(parsed.lastWebhook),
      lastReconciliation: parseProviderPayloadLastWebhook(
        parsed.lastReconciliation,
      ),
      lastRefund: parseProviderPayloadLastWebhook(parsed.lastRefund),
    };
  } catch {
    return {};
  }
}

function parseProviderPayloadNextAction(
  value: unknown,
): MarketCheckoutProviderNextAction | undefined {
  if (!value || typeof value !== "object") return undefined;
  const action = value as Partial<MarketCheckoutProviderNextAction>;
  if (
    action.type !== "redirect" &&
    action.type !== "client_secret" &&
    action.type !== "sdk_confirmation"
  ) {
    return undefined;
  }

  return {
    type: action.type,
    redirectUrl:
      typeof action.redirectUrl === "string" ? action.redirectUrl : undefined,
    clientSecret:
      typeof action.clientSecret === "string" ? action.clientSecret : undefined,
    expiresAt:
      typeof action.expiresAt === "string" ? action.expiresAt : undefined,
    providerPayload:
      action.providerPayload && typeof action.providerPayload === "object"
        ? (action.providerPayload as Record<string, unknown>)
        : undefined,
  };
}

function parseProviderPayloadLastWebhook(
  value: unknown,
): MarketCheckoutProviderLastWebhook | undefined {
  if (!value || typeof value !== "object") return undefined;
  const webhook = value as Partial<MarketCheckoutProviderLastWebhook>;
  if (
    typeof webhook.provider !== "string" ||
    typeof webhook.eventType !== "string" ||
    typeof webhook.status !== "string" ||
    typeof webhook.receivedAt !== "string"
  ) {
    return undefined;
  }

  return {
    provider: webhook.provider,
    eventId:
      typeof webhook.eventId === "string" || webhook.eventId === null
        ? webhook.eventId
        : undefined,
    eventType: webhook.eventType,
    status: webhook.status,
    receivedAt: webhook.receivedAt,
    reviewReason:
      typeof webhook.reviewReason === "string"
        ? webhook.reviewReason
        : undefined,
    payloadSummary: summarizeProviderPayload(webhook.payload, webhook.provider),
  };
}

/**
 * Admin-facing digest of a provider payload. Amounts come out in internal
 * cents: a raw provider object (`data.object`, e.g. a Stripe PaymentIntent)
 * is converted with that provider's unit for its currency — Stripe VND
 * `amount: 100000` is ₫100,000, i.e. 10,000,000 cents — while our adapter's
 * `amountCents` / `amountReceivedCents` / `amountRefundedCents` are already
 * internal cents. An amount whose unit cannot be determined is left out
 * rather than shown wrong.
 */
function summarizeProviderPayload(
  value: unknown,
  provider = "",
): MarketCheckoutProviderPayloadSummary | undefined {
  if (!value || typeof value !== "object") return undefined;
  const payload = value as Record<string, unknown>;
  const nestedObject = objectRecord(objectRecord(payload.data)?.object);
  const providerAmount = (amount: unknown) => {
    if (typeof amount !== "number") return undefined;
    const converted = providerAmountToCents(
      provider,
      nestedObject?.currency,
      amount,
    );
    return converted.ok ? converted.cents : undefined;
  };
  const providerPayload = objectRecord(payload.providerPayload);
  const nestedFailure = objectRecord(
    nestedObject?.last_payment_error ??
      nestedObject?.failure ??
      nestedObject?.error,
  );
  const providerFailure = objectRecord(
    providerPayload?.failure ?? providerPayload?.error,
  );
  const summary: MarketCheckoutProviderPayloadSummary = {
    objectId: stringValue(nestedObject?.id ?? payload.id),
    providerTransactionId: stringValue(payload.providerTransactionId),
    status: stringValue(nestedObject?.status ?? payload.status),
    amountCents:
      providerAmount(nestedObject?.amount) ?? numberValue(payload.amountCents),
    amountReceivedCents:
      providerAmount(nestedObject?.amount_received) ??
      numberValue(payload.amountReceivedCents),
    amountRefundedCents:
      providerAmount(nestedObject?.amount_refunded) ??
      numberValue(payload.amountRefundedCents),
    currency: stringValue(nestedObject?.currency ?? payload.currency),
    metadataKeys: metadataKeysFrom(
      nestedObject?.metadata ?? payload.metadata ?? providerPayload?.metadata,
    ),
    failureCode: stringValue(
      nestedFailure?.code ??
        providerFailure?.code ??
        payload.failureCode ??
        payload.errorCode,
    ),
    failureReason: stringValue(
      nestedFailure?.message ??
        nestedFailure?.reason ??
        providerFailure?.message ??
        providerFailure?.reason ??
        payload.failureReason ??
        payload.errorMessage ??
        payload.message,
    ),
  };

  const compact = Object.fromEntries(
    Object.entries(summary).filter(([, fieldValue]) =>
      Array.isArray(fieldValue)
        ? fieldValue.length > 0
        : fieldValue !== undefined,
    ),
  ) as MarketCheckoutProviderPayloadSummary;

  return Object.keys(compact).length > 0 ? compact : undefined;
}

function objectRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;
}

function metadataKeysFrom(value: unknown): string[] | undefined {
  const metadata = objectRecord(value);
  if (!metadata) return undefined;
  const keys = Object.keys(metadata).sort();
  return keys.length > 0 ? keys : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value)
    : undefined;
}

/**
 * Currency per checkout, for the admin lists. One that nobody has paid yet has
 * no payment to name it; its vendors, who all share one, do.
 */
async function readMarketCheckoutCurrencies(
  env: Env,
  rows: Array<{ id: string; paymentSummary: unknown }>,
): Promise<Map<string, CurrencyCode>> {
  const currencies = new Map<string, CurrencyCode>();
  const unpaidIds: string[] = [];
  for (const row of rows) {
    const currency = paymentCurrencyOf(row.paymentSummary);
    if (currency) currencies.set(row.id, currency);
    else unpaidIds.push(row.id);
  }
  const db = createDatabase(env.DB);
  const vendors = await Promise.all(
    chunkForD1(unpaidIds, 1).map((ids) =>
      db
        .select({
          checkoutId: marketCheckoutChildOrders.checkoutId,
          settings: restaurants.settings,
        })
        .from(marketCheckoutChildOrders)
        .innerJoin(
          restaurants,
          eq(restaurants.id, marketCheckoutChildOrders.restaurantId),
        )
        .where(inArray(marketCheckoutChildOrders.checkoutId, ids))
        .all(),
    ),
  );
  for (const vendor of vendors.flat()) {
    currencies.set(
      vendor.checkoutId,
      displayCurrencyFromRestaurantSettings(vendor.settings),
    );
  }
  return currencies;
}

/**
 * Checkouts for the admin list, summary and export: every match, newest
 * first, or one page of them. `total` counts every match either way.
 */
async function readMarketCheckoutAdminItems(
  c: { env: Env; req: { query: (key: string) => string | undefined } },
  options: {
    status?: string;
    operationAlert?: string;
    page?: MarketCheckoutPage;
  } = {},
): Promise<{ items: MarketCheckoutSummaryItem[]; total: number }> {
  const { status, operationAlert, page } = options;
  const db = createDatabase(c.env.DB);
  const filter = and(
    marketCheckoutAdminFilter(c),
    status ? eq(marketCheckoutSessions.status, status) : undefined,
  );

  // Alerts come from the payment JSON and the clock, so SQL cannot page them.
  if (page && !operationAlert) {
    const [items, counted] = await Promise.all([
      readPersistedMarketCheckoutSummaryItems(c.env, filter, page),
      db
        .select({ total: count() })
        .from(marketCheckoutSessions)
        .where(filter)
        .get(),
    ]);
    if (counted?.total) return { items, total: counted.total };
  }

  let items = await readPersistedMarketCheckoutSummaryItems(c.env, filter);
  // The cached index stands in for an empty table only. When the table has
  // checkouts and none match, the cache may still hold one as it used to be.
  if (
    items.length === 0 &&
    !(await db
      .select({ id: marketCheckoutSessions.id })
      .from(marketCheckoutSessions)
      .limit(1)
      .get())
  ) {
    items = await readCachedMarketCheckoutItems(c, status);
  }
  if (operationAlert) {
    items = items.filter((item) =>
      item.operationAlerts?.some((alert) => alert.type === operationAlert),
    );
  }
  return {
    items: page ? items.slice(page.offset, page.offset + page.limit) : items,
    total: items.length,
  };
}

async function readCachedMarketCheckoutItems(
  c: { env: Env; req: { query: (key: string) => string | undefined } },
  status: string | undefined,
): Promise<MarketCheckoutSummaryItem[]> {
  const marketSlug = c.req.query("marketSlug");
  const paymentStatus = c.req.query("paymentStatus");
  const dateRange = parseMarketCheckoutDateRange(c);
  return (await readMarketCheckoutIndex(c.env.CACHE_KV)).filter(
    (item) =>
      (!marketSlug || item.market.slug === marketSlug) &&
      (!paymentStatus || item.paymentStatus === paymentStatus) &&
      (!status || item.status === status) &&
      isWithinMarketCheckoutDateRange(item.createdAt, dateRange),
  );
}

async function readPersistedMarketCheckoutSummaryItems(
  env: Env,
  filter: SQL | undefined,
  page?: MarketCheckoutPage,
): Promise<MarketCheckoutSummaryItem[]> {
  const db = createDatabase(env.DB);
  const matching = db
    .select()
    .from(marketCheckoutSessions)
    .where(filter)
    // The id settles ties, or a checkout could land on two pages.
    .orderBy(
      desc(marketCheckoutSessions.createdAt),
      desc(marketCheckoutSessions.id),
    );
  const rows = await (
    page ? matching.limit(page.limit).offset(page.offset) : matching
  ).all();
  const [unassigned, currencies] = await Promise.all([
    readUnassignedRefunds(env, rows),
    readMarketCheckoutCurrencies(env, rows),
  ]);

  return rows.map((row) => ({
    id: row.id,
    market: {
      id: row.marketId,
      slug: row.marketSlug,
      name: row.marketName,
      platformFeeRateBps: row.platformFeeRateBps,
    },
    status: row.status as MarketCheckoutSession["status"],
    paymentStatus:
      row.paymentStatus as MarketCheckoutIndexItem["paymentStatus"],
    subtotal: row.subtotalCents,
    currency: currencies.get(row.id),
    childOrderCount: row.childOrderCount,
    payment: (row.paymentSummary ?? undefined) as
      | MarketCheckoutPaymentSummary
      | undefined,
    operationAlerts: buildMarketCheckoutOperationAlerts(
      row.paymentSummary
        ? {
            ...(row.paymentSummary as unknown as MarketCheckoutPaymentSummary),
            unassignedRefundCents: unassigned.get(row.id),
          }
        : undefined,
    ),
    createdAt: toIsoString(row.createdAt),
    updatedAt: toIsoString(row.updatedAt),
  }));
}

/** The admin reports' shared query filters, as the SQL condition they read by. */
function marketCheckoutAdminFilter(c: {
  req: { query: (key: string) => string | undefined };
}) {
  const marketSlug = c.req.query("marketSlug");
  const paymentStatus = c.req.query("paymentStatus");
  const { from, to } = parseMarketCheckoutDateRange(c);
  return and(
    marketSlug ? eq(marketCheckoutSessions.marketSlug, marketSlug) : undefined,
    paymentStatus
      ? eq(marketCheckoutSessions.paymentStatus, paymentStatus)
      : undefined,
    from !== null
      ? gte(marketCheckoutSessions.createdAt, new Date(from))
      : undefined,
    to !== null
      ? lte(marketCheckoutSessions.createdAt, new Date(to))
      : undefined,
  );
}

/**
 * Every checkout that matches, never the newest N: these are the money
 * reports, and a cap drops older sales from them without saying so.
 *
 * ponytail: the whole range is held in memory and joined 100 ids at a time.
 * A range too big for that fails the request; aggregate in SQL if it happens.
 */
async function readPersistedMarketCheckoutOpsSessions(
  env: Env,
  filter: SQL | undefined,
): Promise<MarketCheckoutSession[]> {
  const db = createDatabase(env.DB);
  const rows = await db
    .select()
    .from(marketCheckoutSessions)
    .where(filter)
    .orderBy(desc(marketCheckoutSessions.createdAt))
    .all();

  if (rows.length === 0) return [];

  const checkoutIds = rows.map((row) => row.id);
  // More ids than one statement can bind.
  const [childRows, currencies] = await Promise.all([
    Promise.all(
      chunkForD1(checkoutIds, 1).map((ids) =>
        db
          .select()
          .from(marketCheckoutChildOrders)
          .where(inArray(marketCheckoutChildOrders.checkoutId, ids))
          .all(),
      ),
    ),
    readMarketCheckoutCurrencies(env, rows),
  ]);
  const children = childRows.flat();
  const childrenByCheckout = new Map<string, typeof children>();
  for (const child of children) {
    const existing = childrenByCheckout.get(child.checkoutId) ?? [];
    existing.push(child);
    childrenByCheckout.set(child.checkoutId, existing);
  }

  const sessions = rows.map(
    (row): MarketCheckoutSession => ({
      id: row.id,
      market: {
        id: row.marketId,
        slug: row.marketSlug,
        name: row.marketName,
        platformFeeRateBps: row.platformFeeRateBps,
      },
      currency: currencies.get(row.id),
      status: row.status as MarketCheckoutSession["status"],
      customerId: row.customerId ?? undefined,
      phoneLastDigits: row.phoneLastDigits ?? undefined,
      childOrders: (childrenByCheckout.get(row.id) ?? []).map((child) => ({
        restaurantId: child.restaurantId,
        restaurantName: child.restaurantName,
        orderId: child.orderId,
        orderNumber: child.orderNumber,
        totalAmount: fromCents(child.totalAmountCents),
        totalAmountCents: child.totalAmountCents,
        tokenExpiresAt: toIsoString(child.tokenExpiresAt),
      })),
      payment: (row.paymentSummary ?? undefined) as
        | MarketCheckoutPaymentSummary
        | undefined,
      appliedVoucher: (row.appliedVoucher ?? undefined) as
        | AppliedMarketCheckoutVoucher
        | undefined,
      subtotal: row.subtotalCents,
      createdAt: toIsoString(row.createdAt),
    }),
  );
  return applyMarketCheckoutChildShares(env, sessions);
}

function buildMarketCheckoutAdminSummary(items: MarketCheckoutSummaryItem[]) {
  const paymentStatusCounts: Record<string, number> = {
    pending: 0,
    partial_paid: 0,
    paid: 0,
    failed: 0,
    refunded: 0,
    partial_refunded: 0,
  };
  const markets = new Map<
    string,
    {
      id: string;
      slug: string;
      name: string;
      currency: string | null | undefined;
      checkoutCount: number;
      subtotalCents: number;
      paidAmountCents: number;
      refundedAmountCents: number;
    }
  >();

  // Sums are only meaningful in one currency: `currency` is that currency,
  // or null once checkouts in different currencies have been added together.
  let currency: string | null | undefined;
  let subtotalCents = 0;
  let paidAmountCents = 0;
  let refundedAmountCents = 0;
  let childOrderCount = 0;

  for (const item of items) {
    const status = item.paymentStatus ?? "pending";
    paymentStatusCounts[status] = (paymentStatusCounts[status] ?? 0) + 1;
    const itemCurrency = item.payment?.currency ?? item.currency;
    currency = mergeSummaryCurrency(currency, itemCurrency);
    subtotalCents += item.subtotal;
    paidAmountCents += item.payment?.paidAmountCents ?? 0;
    refundedAmountCents += item.payment?.refundedAmountCents ?? 0;
    childOrderCount += item.childOrderCount;

    const market = markets.get(item.market.slug) ?? {
      id: item.market.id,
      slug: item.market.slug,
      name: item.market.name,
      currency: undefined,
      checkoutCount: 0,
      subtotalCents: 0,
      paidAmountCents: 0,
      refundedAmountCents: 0,
    };
    market.currency = mergeSummaryCurrency(market.currency, itemCurrency);
    market.checkoutCount += 1;
    market.subtotalCents += item.subtotal;
    market.paidAmountCents += item.payment?.paidAmountCents ?? 0;
    market.refundedAmountCents += item.payment?.refundedAmountCents ?? 0;
    markets.set(item.market.slug, market);
  }

  return {
    totalCheckouts: items.length,
    currency: currency ?? null,
    totalSubtotalCents: subtotalCents,
    paidAmountCents,
    refundedAmountCents,
    netPaidAmountCents: paidAmountCents - refundedAmountCents,
    averageCheckoutCents:
      items.length > 0 ? Math.round(subtotalCents / items.length) : 0,
    childOrderCount,
    paymentStatusCounts,
    topMarkets: Array.from(markets.values())
      .map((market) => ({ ...market, currency: market.currency ?? null }))
      .sort((a, b) => b.subtotalCents - a.subtotalCents)
      .slice(0, 5),
  };
}

/** undefined = nothing seen yet, null = more than one currency seen. */
function mergeSummaryCurrency(
  current: string | null | undefined,
  next: string | undefined,
): string | null | undefined {
  if (!next || current === null) return current;
  if (current === undefined) return next;
  return current === next ? current : null;
}

function paymentCurrencyOf(
  paymentSummary: unknown,
): MarketCheckoutPaymentSummary["currency"] | undefined {
  const currency = normalizeCurrencyCode(
    (paymentSummary as { currency?: unknown } | null | undefined)?.currency,
  );
  return currency ?? undefined;
}

function buildMarketCheckoutVendorSettlements(
  sessions: MarketCheckoutSession[],
): MarketCheckoutVendorSettlement[] {
  const vendors = new Map<
    string,
    Omit<MarketCheckoutVendorSettlement, "currency"> & {
      currency: string | null | undefined;
      checkoutIds: Set<string>;
    }
  >();

  for (const session of sessions) {
    const allocationsByOrderId = new Map(
      session.payment?.settlement?.vendorAllocations.map((allocation) => [
        allocation.orderId,
        allocation,
      ]) ?? [],
    );

    for (const child of session.childOrders) {
      const payment = session.payment?.childPayments.find(
        (childPayment) => childPayment.orderId === child.orderId,
      );
      const allocation = allocationsByOrderId.get(child.orderId);
      const settlement = vendors.get(child.restaurantId) ?? {
        restaurantId: child.restaurantId,
        restaurantName: child.restaurantName,
        currency: undefined,
        checkoutCount: 0,
        childOrderCount: 0,
        subtotalCents: 0,
        paidAmountCents: 0,
        refundedAmountCents: 0,
        netPaidAmountCents: 0,
        platformFeeCents: 0,
        vendorNetAmountCents: 0,
        refundedPaymentCount: 0,
        failedPaymentCount: 0,
        platformDiscountCents: 0,
        vendorDiscountCents: 0,
        settlementBaseCents: 0,
        checkoutIds: new Set<string>(),
      };

      settlement.checkoutIds.add(session.id);
      settlement.currency = mergeSummaryCurrency(
        settlement.currency,
        session.currency,
      );
      settlement.childOrderCount += 1;
      settlement.subtotalCents += orderChildTotalCents(child);

      if (allocation) {
        settlement.paidAmountCents += allocation.grossAmountCents;
        settlement.refundedAmountCents += allocation.refundedAmountCents;
        settlement.platformFeeCents += allocation.platformFeeCents;
        settlement.vendorNetAmountCents += allocation.netAmountCents;
        settlement.platformDiscountCents +=
          allocation.platformDiscountCents ?? 0;
        settlement.vendorDiscountCents += allocation.vendorDiscountCents ?? 0;
        settlement.settlementBaseCents += allocation.settlementBaseCents ?? 0;
      } else if (payment?.status === "paid" || payment?.status === "refunded") {
        settlement.paidAmountCents += payment.amountCents;
        if (payment.status === "refunded") {
          settlement.refundedAmountCents += payment.amountCents;
        }
      }

      if (payment?.status === "refunded") {
        settlement.refundedPaymentCount += 1;
      }
      if (payment?.status === "failed") {
        settlement.failedPaymentCount += 1;
      }
      vendors.set(child.restaurantId, settlement);
    }
  }

  return Array.from(vendors.values())
    .map(({ checkoutIds, ...vendor }) => ({
      ...vendor,
      currency: vendor.currency ?? null,
      checkoutCount: checkoutIds.size,
      netPaidAmountCents: vendor.paidAmountCents - vendor.refundedAmountCents,
      vendorNetAmountCents:
        vendor.platformFeeCents > 0 || vendor.vendorNetAmountCents > 0
          ? vendor.vendorNetAmountCents
          : vendor.paidAmountCents - vendor.refundedAmountCents,
    }))
    .sort((a, b) => b.subtotalCents - a.subtotalCents);
}

function buildMarketCheckoutCsv(items: MarketCheckoutSummaryItem[]) {
  const headers = [
    "checkout_id",
    "market_slug",
    "market_name",
    "status",
    "payment_status",
    "payment_method",
    "payment_provider",
    "split_mode",
    "parent_payment_id",
    "provider_transaction_id",
    "last_webhook_status",
    "last_webhook_event_type",
    "last_webhook_received_at",
    "last_reconciliation_status",
    "last_reconciliation_event_type",
    "last_reconciliation_received_at",
    "child_order_count",
    "child_payment_count",
    "failed_child_payment_count",
    "subtotal_cents",
    "paid_amount_cents",
    "refunded_amount_cents",
    "net_paid_amount_cents",
    "created_at",
    "updated_at",
  ];
  const rows = items.map((item) => {
    const payment = item.payment;
    const parentPayment = payment?.parentPayment;
    const paidAmountCents = item.payment?.paidAmountCents ?? 0;
    const refundedAmountCents = item.payment?.refundedAmountCents ?? 0;
    const childPayments = payment?.childPayments ?? [];
    const failedChildPaymentCount = childPayments.filter(
      (childPayment) => childPayment.status === "failed",
    ).length;
    return [
      item.id,
      item.market.slug,
      item.market.name,
      item.status,
      item.paymentStatus,
      payment?.method ?? "",
      parentPayment?.provider ?? payment?.method ?? "",
      parentPayment?.splitMode ?? "",
      parentPayment?.paymentId ?? "",
      parentPayment?.providerTransactionId ?? "",
      parentPayment?.lastWebhook?.status ?? "",
      parentPayment?.lastWebhook?.eventType ?? "",
      parentPayment?.lastWebhook?.receivedAt ?? "",
      parentPayment?.lastReconciliation?.status ?? "",
      parentPayment?.lastReconciliation?.eventType ?? "",
      parentPayment?.lastReconciliation?.receivedAt ?? "",
      item.childOrderCount,
      childPayments.length,
      failedChildPaymentCount,
      item.subtotal,
      paidAmountCents,
      refundedAmountCents,
      paidAmountCents - refundedAmountCents,
      item.createdAt,
      item.updatedAt,
    ];
  });

  return toCsv([headers, ...rows]);
}

function buildMarketCheckoutVendorSettlementCsv(
  vendors: MarketCheckoutVendorSettlement[],
) {
  const headers = [
    "restaurant_id",
    "restaurant_name",
    "checkout_count",
    "child_order_count",
    "subtotal_cents",
    "paid_amount_cents",
    "refunded_amount_cents",
    "net_paid_amount_cents",
    "platform_discount_cents",
    "vendor_discount_cents",
    "settlement_base_cents",
    "platform_fee_cents",
    "vendor_net_amount_cents",
    "refunded_payment_count",
    "failed_payment_count",
  ];
  const rows = vendors.map((vendor) => [
    vendor.restaurantId,
    vendor.restaurantName,
    vendor.checkoutCount,
    vendor.childOrderCount,
    vendor.subtotalCents,
    vendor.paidAmountCents,
    vendor.refundedAmountCents,
    vendor.netPaidAmountCents,
    vendor.platformDiscountCents,
    vendor.vendorDiscountCents,
    vendor.settlementBaseCents,
    vendor.platformFeeCents,
    vendor.vendorNetAmountCents,
    vendor.refundedPaymentCount,
    vendor.failedPaymentCount,
  ]);

  return toCsv([headers, ...rows]);
}

function buildMarketCheckoutAccountingCsv(sessions: MarketCheckoutSession[]) {
  const headers = [
    "entry_date",
    "checkout_id",
    "market_slug",
    "market_name",
    "restaurant_id",
    "restaurant_name",
    "order_id",
    "order_number",
    "payment_provider",
    "split_mode",
    "provider_transaction_id",
    "last_webhook_status",
    "last_webhook_received_at",
    "last_reconciliation_status",
    "last_reconciliation_received_at",
    "account_code",
    "account_name",
    "direction",
    "amount_cents",
    "currency",
    "source_type",
    "source_id",
    "memo",
  ];
  const rows: Array<Array<string | number>> = [];

  for (const session of sessions) {
    const payment = session.payment;
    if (!payment?.settlement) continue;

    for (const allocation of payment.settlement.vendorAllocations) {
      const netBeforeFeeCents =
        allocation.grossAmountCents - allocation.refundedAmountCents;
      const base = [
        payment.paidAt ?? session.createdAt,
        session.id,
        session.market.slug,
        session.market.name,
        allocation.restaurantId,
        allocation.restaurantName,
        allocation.orderId,
        allocation.orderNumber,
        payment.parentPayment?.provider ?? payment.method,
        payment.parentPayment?.splitMode ?? "",
        payment.parentPayment?.providerTransactionId ?? "",
        payment.parentPayment?.lastWebhook?.status ?? "",
        payment.parentPayment?.lastWebhook?.receivedAt ?? "",
        payment.parentPayment?.lastReconciliation?.status ?? "",
        payment.parentPayment?.lastReconciliation?.receivedAt ?? "",
      ] satisfies Array<string | number>;
      const sourceId =
        payment.parentPayment?.paymentId ??
        payment.childPayments.find(
          (childPayment) => childPayment.orderId === allocation.orderId,
        )?.paymentId ??
        session.id;
      // Credit-funded checkouts draw down the stored-value liability (2100)
      // instead of external payment clearing (1100).
      const customerClearing =
        payment.parentPayment?.provider === "credit_balance"
          ? { code: "2100", name: "credits_liability" }
          : { code: "1100", name: "payment_clearing" };

      if (netBeforeFeeCents > 0) {
        rows.push([
          ...base,
          customerClearing.code,
          customerClearing.name,
          "debit",
          netBeforeFeeCents,
          payment.currency,
          "market_checkout_settlement",
          sourceId,
          "net paid amount before platform fee",
        ]);
      }
      if ((allocation.platformDiscountCents ?? 0) > 0) {
        rows.push([
          ...base,
          "5000",
          "discounts_contra_revenue",
          "debit",
          allocation.platformDiscountCents ?? 0,
          payment.currency,
          "market_checkout_settlement",
          sourceId,
          "platform-funded voucher discount",
        ]);
      }
      if (allocation.netAmountCents > 0) {
        rows.push([
          ...base,
          "2200",
          "vendor_payable",
          "credit",
          allocation.netAmountCents,
          payment.currency,
          "market_checkout_settlement",
          sourceId,
          "vendor net payable",
        ]);
      }
      if (allocation.platformFeeCents > 0) {
        rows.push([
          ...base,
          "4100",
          "platform_fee_revenue",
          "credit",
          allocation.platformFeeCents,
          payment.currency,
          "market_checkout_settlement",
          sourceId,
          "platform fee revenue",
        ]);
      }
      if (allocation.refundedAmountCents > 0) {
        rows.push([
          ...base,
          "1300",
          "refund_clearing",
          "debit",
          allocation.refundedAmountCents,
          payment.currency,
          "market_checkout_refund",
          sourceId,
          "refund issued to customer",
        ]);
        rows.push([
          ...base,
          customerClearing.code,
          customerClearing.name,
          "credit",
          allocation.refundedAmountCents,
          payment.currency,
          "market_checkout_refund",
          sourceId,
          "cash clearing reversal for refund",
        ]);
      }
    }

    // Money that left the platform with no vendor charged for it yet.
    const unassigned = payment.unassignedRefundCents ?? 0;
    if (unassigned > 0) {
      const base = [
        payment.paidAt ?? session.createdAt,
        session.id,
        session.market.slug,
        session.market.name,
        "",
        "",
        "",
        "",
        payment.parentPayment?.provider ?? payment.method,
        payment.parentPayment?.splitMode ?? "",
        payment.parentPayment?.providerTransactionId ?? "",
        payment.parentPayment?.lastWebhook?.status ?? "",
        payment.parentPayment?.lastWebhook?.receivedAt ?? "",
        payment.parentPayment?.lastReconciliation?.status ?? "",
        payment.parentPayment?.lastReconciliation?.receivedAt ?? "",
      ];
      const [code, name] =
        payment.parentPayment?.provider === "credit_balance"
          ? ["2100", "credits_liability"]
          : ["1100", "payment_clearing"];
      const source = [
        unassigned,
        payment.currency,
        "market_checkout_refund",
        payment.parentPayment?.paymentId ?? session.id,
        "refund not yet assigned to a vendor",
      ];
      rows.push([...base, "1300", "refund_clearing", "debit", ...source]);
      rows.push([...base, code, name, "credit", ...source]);
    }
  }

  return toCsv([headers, ...rows]);
}

async function readPersistedMarketCheckoutSession(
  env: Env,
  checkoutId: string,
): Promise<MarketCheckoutSession | null> {
  const db = createDatabase(env.DB);
  const row = await db
    .select()
    .from(marketCheckoutSessions)
    .where(eq(marketCheckoutSessions.id, checkoutId))
    .get();
  if (!row) return null;

  const children = await db
    .select()
    .from(marketCheckoutChildOrders)
    .where(eq(marketCheckoutChildOrders.checkoutId, checkoutId))
    .all();

  return {
    id: row.id,
    market: {
      id: row.marketId,
      slug: row.marketSlug,
      name: row.marketName,
      platformFeeRateBps: row.platformFeeRateBps,
    },
    status: row.status as MarketCheckoutSession["status"],
    customerId: row.customerId ?? undefined,
    phoneLastDigits: row.phoneLastDigits ?? undefined,
    childOrders: children.map((child) => ({
      restaurantId: child.restaurantId,
      restaurantName: child.restaurantName,
      orderId: child.orderId,
      orderNumber: child.orderNumber,
      totalAmount: fromCents(child.totalAmountCents),
      totalAmountCents: child.totalAmountCents,
      tokenExpiresAt: toIsoString(child.tokenExpiresAt),
    })),
    payment: (row.paymentSummary ?? undefined) as
      | MarketCheckoutPaymentSummary
      | undefined,
    appliedVoucher: (row.appliedVoucher ?? undefined) as
      | AppliedMarketCheckoutVoucher
      | undefined,
    subtotal: row.subtotalCents,
    createdAt: toIsoString(row.createdAt),
  };
}

function orderChildTotalCents(child: MarketCheckoutChildOrder) {
  return Number(
    child.totalAmountCents ?? Math.round(Number(child.totalAmount ?? 0) * 100),
  );
}

function toIsoString(value: Date | number | string) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? new Date().toISOString()
    : date.toISOString();
}

function serializePaymentSummary(
  payment: MarketCheckoutPaymentSummary | undefined,
): Record<string, unknown> | null {
  if (!payment) return null;
  return JSON.parse(JSON.stringify(payment)) as Record<string, unknown>;
}

function serializeAppliedVoucher(
  appliedVoucher: AppliedMarketCheckoutVoucher | undefined,
): Record<string, unknown> | null {
  if (!appliedVoucher) return null;
  return JSON.parse(JSON.stringify(appliedVoucher)) as Record<string, unknown>;
}

async function readMarketCheckoutIndex(
  kv: KVNamespace,
): Promise<MarketCheckoutIndexItem[]> {
  const stored = await kv.get(MARKET_CHECKOUT_INDEX_KEY);
  if (!stored) return [];

  try {
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isMarketCheckoutIndexItem)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  } catch {
    return [];
  }
}

async function upsertMarketCheckoutIndex(
  kv: KVNamespace,
  session: MarketCheckoutSession,
) {
  const summary: MarketCheckoutIndexItem = {
    id: session.id,
    market: session.market,
    status: session.status,
    paymentStatus: session.payment?.status ?? "pending",
    subtotal: session.subtotal,
    currency: session.payment?.currency,
    childOrderCount: session.childOrders.length,
    operationAlerts: buildMarketCheckoutOperationAlerts(session.payment),
    createdAt: session.createdAt,
    updatedAt: new Date().toISOString(),
  };
  const nextIndex = [
    summary,
    ...(await readMarketCheckoutIndex(kv)).filter(
      (checkout) => checkout.id !== session.id,
    ),
  ].slice(0, MARKET_CHECKOUT_INDEX_LIMIT);

  await kv.put(MARKET_CHECKOUT_INDEX_KEY, JSON.stringify(nextIndex), {
    expirationTtl: 4 * 60 * 60,
  });
}

function isMarketCheckoutIndexItem(
  value: unknown,
): value is MarketCheckoutIndexItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<MarketCheckoutIndexItem>;
  return (
    typeof item.id === "string" &&
    item.market !== undefined &&
    typeof item.market.id === "string" &&
    typeof item.market.slug === "string" &&
    typeof item.market.name === "string" &&
    (item.status === "submitted" ||
      item.status === "failed" ||
      item.status === "requires_manual_review") &&
    typeof item.subtotal === "number" &&
    typeof item.childOrderCount === "number" &&
    typeof item.createdAt === "string" &&
    typeof item.updatedAt === "string"
  );
}

function buildMarketCheckoutOperationAlerts(
  payment: MarketCheckoutPaymentSummary | undefined,
  nowMs = Date.now(),
): MarketCheckoutOperationAlert[] {
  const parentPayment = payment?.parentPayment;
  if (!parentPayment || parentPayment.splitMode !== "provider_split") {
    return [];
  }

  const alerts: MarketCheckoutOperationAlert[] = [];
  if ((payment?.unassignedRefundCents ?? 0) > 0) {
    alerts.push({
      type: "refund_unassigned",
      label: "退款待指定攤位",
      severity: "critical",
    });
  }
  if (parentPayment.status === "pending") {
    const updatedAtMs = Date.parse(parentPayment.updatedAt);
    if (Number.isFinite(updatedAtMs) && nowMs - updatedAtMs > 30 * 60 * 1000) {
      alerts.push({
        type: "provider_pending_stale",
        label: "待對帳",
        severity: "warning",
      });
    }
    if (!parentPayment.lastWebhook) {
      alerts.push({
        type: "provider_webhook_missing",
        label: "未收到 webhook",
        severity: "warning",
      });
    }
  }
  if (parentPayment.lastWebhook?.status === "failed") {
    alerts.push({
      type: "provider_webhook_failed",
      label: "webhook 失敗",
      severity: "critical",
    });
  }
  if (
    parentPayment.status === "pending" &&
    parentPayment.lastWebhook?.status === "paid"
  ) {
    alerts.push({
      type: "provider_status_mismatch",
      label: "狀態不一致",
      severity: "critical",
    });
  }
  if (parentPayment.lastRefund?.status === "pending") {
    alerts.push({
      type: "provider_refund_pending",
      label: "退款處理中",
      severity: "warning",
    });
  }
  if (parentPayment.lastRefund?.status === "failed") {
    alerts.push({
      type: "provider_refund_failed",
      label: "退款失敗",
      severity: "critical",
    });
  }
  // A provider reported money (amount or currency) that does not match the
  // payment, and the event was held instead of applied.
  if (
    [
      parentPayment.lastWebhook,
      parentPayment.lastReconciliation,
      parentPayment.lastRefund,
    ].some((event) => event?.status === "review_required")
  ) {
    alerts.push({
      type: "provider_amount_mismatch",
      label: "金額不符待審",
      severity: "critical",
    });
  }

  return alerts;
}

function coercePositiveInt(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseMarketCheckoutDateRange(c: {
  req: { query: (key: string) => string | undefined };
}) {
  return {
    from: parseDateBoundary(c.req.query("dateFrom"), "start"),
    to: parseDateBoundary(c.req.query("dateTo"), "end"),
  };
}

function parseDateBoundary(
  value: string | undefined,
  boundary: "start" | "end",
) {
  if (!value) return null;
  const normalized =
    /^\d{4}-\d{2}-\d{2}$/.test(value) && boundary === "start"
      ? `${value}T00:00:00.000Z`
      : /^\d{4}-\d{2}-\d{2}$/.test(value) && boundary === "end"
        ? `${value}T23:59:59.999Z`
        : value;
  const time = new Date(normalized).getTime();
  return Number.isNaN(time) ? null : time;
}

function isWithinMarketCheckoutDateRange(
  createdAt: string,
  dateRange: { from: number | null; to: number | null },
) {
  const createdTime = new Date(createdAt).getTime();
  if (Number.isNaN(createdTime)) return true;
  if (dateRange.from !== null && createdTime < dateRange.from) return false;
  if (dateRange.to !== null && createdTime > dateRange.to) return false;
  return true;
}
