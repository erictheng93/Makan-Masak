/**
 * Settle the *child orders* of a market checkout.
 *
 * A market checkout charges one aggregate amount, but each vendor owns its own
 * `orders` row, and that row is what the kitchen display and the vendor's admin
 * dashboard read. Only the POS path ever wrote those rows
 * (`features/pos/services/MarketCheckoutPOSPaymentService.ts`), so an online
 * checkout could be `market_checkout_payments.status = 'paid'` for the full
 * amount while every vendor still saw `payment_status = 'pending'`.
 *
 * This module is the one place that writes that per-child settlement, so the
 * provider webhook, the reconciliation service and the synchronous `/pay`
 * response (credits, and a gateway that authorizes in-band) all leave a child
 * order in exactly the state the POS path leaves it in:
 *
 * - a `payment_transactions` row for the vendor, in the checkout's currency,
 *   for the amount that vendor's share of the charge was;
 * - `orders.payment_status = 'completed'` (the canonical OrderPaymentStatus,
 *   not the `'paid'` that `payment_transactions` uses — see
 *   `ORDER_PAYMENT_STATUSES`), `payment_method`, `payment_transaction_id` and
 *   `paid_at_ms`.
 *
 * `orders.status` is deliberately untouched, exactly as in the POS path. The
 * workflow status belongs to the vendor, who already received the order over
 * realtime and web push when it was created (`OrdersService.createOrder`);
 * paying for it must never drag an order a vendor has advanced to `preparing`
 * back to an earlier state. For the same reason nothing here broadcasts: the
 * POS path broadcasts nothing on payment either, so a paid market order reaches
 * the kitchen by the one route it always did.
 *
 * Every write is idempotent. The transaction id is derived from
 * (checkout, order) alone, so a webhook redelivery, a reconciliation run after
 * the webhook already settled, and a retried payment all converge on the same
 * row: the insert is `ON CONFLICT DO NOTHING`, `paid_at_ms` is `COALESCE`d, and
 * an order that has since been refunded is excluded rather than flipped back to
 * `completed`.
 */
import { drizzle } from "drizzle-orm/d1";
import { and, eq, inArray, ne, not, notInArray, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  PAYMENT_AUDIT_EVENT_TYPES,
  chunkForD1,
  marketCheckoutChildOrders,
  marketCheckoutSessions,
  orders,
  paymentTransactions,
} from "@makanmasak/database";
import {
  isCurrencyAlignedCents,
  normalizeCurrencyCode,
} from "@makanmasak/utils";
import type { Env } from "../../../types/env";
import { badRequest, conflict } from "../../../shared/utils/api-error";
import { PaymentAuditService } from "../../billing/services/PaymentAuditService";
import {
  isNoChangeAbort,
  prepareAbortIfNoChange,
} from "../../payments/services/refundPayment";
import {
  MARKET_REFUND_HELD_PATH,
  marketRefundHeldCents,
} from "./MarketCheckoutRefundHold";
import {
  orderAlreadyPaid,
  recordMarketCheckoutDoubleCollection,
} from "./MarketCheckoutPaymentGuards";

/** Statuses a settlement must never overwrite on `orders.payment_status`. */
const REFUNDED_ORDER_PAYMENT_STATUSES = ["refunded", "partial_refunded"];

/**
 * What every online market checkout settlement writes to
 * `orders.payment_method`. It is a canonical `OrderPaymentMethod`, unlike the
 * checkout-level method names (`market_online`, `credits`, `shop_*`), which
 * stay where they carry meaning: `payment_transactions.gateway` and the
 * checkout's own payment summary.
 */
export const MARKET_CHECKOUT_ORDER_PAYMENT_METHOD = "online";

export interface MarketCheckoutChildAllocation {
  orderId: string;
  restaurantId: string;
  /** This child's share of the aggregate charge, in internal cents. */
  amountCents: number;
}

export interface SettleMarketCheckoutChildOrdersPaidInput {
  checkoutId: string;
  /** `market_checkout_payments.payment_id`, recorded on each child row. */
  marketCheckoutPaymentId: string;
  /** Written to `orders.payment_method`. */
  paymentMethod: string;
  /** Written to `payment_transactions.gateway`. */
  gateway: string;
  /** The checkout's server-resolved currency, as recorded on the payment row. */
  currency: string | null;
  country: string | null;
  /**
   * `market_checkout_payments.amount_cents` — what was actually charged. The
   * allocations must add up to it exactly or nothing is written.
   */
  chargedTotalCents: number;
  providerTransactionId?: string | null;
  /**
   * The provider's own split, when the caller has it (the synchronous `/pay`
   * response). Omitted by the webhook and reconciliation paths, which derive it
   * from the stored child orders instead.
   */
  allocations?: MarketCheckoutChildAllocation[];
  nowMs?: number;
}

export interface MarketCheckoutChildSettlementResult {
  settled: number;
  /** Set when nothing was written; `settled` is then 0. */
  skippedReason?:
    | "no_child_orders"
    | "allocation_total_mismatch"
    | "all_child_orders_cancelled";
}

/**
 * The `payment_transactions.transaction_id` for one vendor's share of a market
 * checkout. Derived from (checkout, order) only, so every settlement path
 * produces the same id for the same money.
 */
export function marketCheckoutChildPaymentId(
  checkoutId: string,
  orderId: string,
): string {
  return `mkt_${checkoutId}_${orderId}`;
}

/**
 * Mark every child order of a paid market checkout as paid. Safe to call more
 * than once for the same checkout.
 */
export async function settleMarketCheckoutChildOrdersPaid(
  env: Env,
  input: SettleMarketCheckoutChildOrdersPaidInput,
): Promise<MarketCheckoutChildSettlementResult> {
  const db = drizzle(env.DB);
  const allocations =
    input.allocations && input.allocations.length > 0
      ? input.allocations
      : await deriveChildAllocations(db, input.checkoutId);

  if (allocations.length === 0) {
    return { settled: 0, skippedReason: "no_child_orders" };
  }

  const allocatedCents = allocations.reduce(
    (sum, allocation) => sum + allocation.amountCents,
    0,
  );
  if (allocatedCents !== input.chargedTotalCents) {
    // The shares do not add up to what the customer was charged, so no share
    // is known to be right. Writing an invented split into a vendor's books is
    // worse than leaving the checkout visibly unsettled for an operator.
    console.error("marketCheckout.childSettlement.allocationMismatch", {
      checkoutId: input.checkoutId,
      chargedTotalCents: input.chargedTotalCents,
      allocatedCents,
      childOrderCount: allocations.length,
    });
    return { settled: 0, skippedReason: "allocation_total_mismatch" };
  }

  const nowMs = input.nowMs ?? Date.now();
  const timestamp = sql`${nowMs}`;
  const statements: Array<BatchItem<"sqlite">> = [];

  // Check current child order statuses so a stall order cancelled while
  // payment was in-flight is never marked paid.
  const orderIds = allocations.map((a) => a.orderId);
  const currentStatuses = await db
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(inArray(orders.id, orderIds));
  const cancelledOrderIds = new Set(
    currentStatuses
      .filter((row) => row.status === "cancelled")
      .map((row) => row.id),
  );

  for (const allocation of allocations) {
    if (cancelledOrderIds.has(allocation.orderId)) {
      console.error("marketCheckout.childSettlement.cancelledChildOrder", {
        checkoutId: input.checkoutId,
        orderId: allocation.orderId,
        amountCents: allocation.amountCents,
      });
      continue;
    }
    const transactionId = marketCheckoutChildPaymentId(
      input.checkoutId,
      allocation.orderId,
    );
    statements.push(
      db
        .insert(paymentTransactions)
        .values({
          transactionId,
          orderId: allocation.orderId,
          restaurantId: allocation.restaurantId,
          amountCents: allocation.amountCents,
          currency: input.currency,
          countryCode: input.country,
          paymentMethod: input.paymentMethod,
          gateway: input.gateway,
          status: "paid",
          idempotencyKey: `market-checkout:${input.checkoutId}:${allocation.orderId}`,
          providerTransactionId: input.providerTransactionId ?? null,
          metadata: {
            source: "market_checkout",
            marketCheckoutId: input.checkoutId,
            marketCheckoutPaymentId: input.marketCheckoutPaymentId,
          },
          createdAt: timestamp,
          updatedAt: timestamp,
          completedAt: timestamp,
        })
        .onConflictDoNothing(),
      db
        .update(orders)
        .set({
          // Canonical OrderPaymentStatus, not the "paid" that
          // payment_transactions and market_checkout_sessions use (#311).
          paymentStatus: "completed",
          paymentMethod: input.paymentMethod,
          paymentTransactionId: transactionId,
          paidAt: sql`COALESCE(${orders.paidAt}, ${nowMs})`,
          updatedAt: timestamp,
        })
        .where(
          and(
            eq(orders.id, allocation.orderId),
            // A stall order cancelled mid-payment must never be marked paid.
            ne(orders.status, "cancelled"),
            // A redelivered webhook must not resurrect an order that has since
            // been refunded.
            notInArray(
              sql`COALESCE(${orders.paymentStatus}, '')`,
              REFUNDED_ORDER_PAYMENT_STATUSES,
            ),
            // Nor may it replace a payment the vendor took at its counter.
            or(
              eq(orders.paymentTransactionId, transactionId),
              not(sql`COALESCE(${orderAlreadyPaid}, 0)`),
            ),
          ),
        ),
    );
  }

  if (statements.length === 0) {
    return { settled: 0, skippedReason: "all_child_orders_cancelled" };
  }

  await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);

  for (const { orderId, amountCents } of allocations) {
    const transactionId = marketCheckoutChildPaymentId(
      input.checkoutId,
      orderId,
    );
    const paidElsewhere = await db
      .select({ transactionId: orders.paymentTransactionId })
      .from(orders)
      .where(
        and(
          eq(orders.id, orderId),
          orderAlreadyPaid,
          ne(sql`COALESCE(${orders.paymentTransactionId}, '')`, transactionId),
        ),
      )
      .get();
    if (paidElsewhere) {
      await recordMarketCheckoutDoubleCollection(env, {
        checkoutId: input.checkoutId,
        orderId,
        heldPayment: paidElsewhere.transactionId ?? orderId,
        extraProvider: input.gateway,
        extraReference: transactionId,
        amountCents,
        currency: input.currency,
      });
    }
  }
  return { settled: allocations.length };
}

export interface SettleMarketCheckoutChildOrdersRefundedInput {
  checkoutId: string;
  /** `refunded` when the whole charge came back, `partial_refunded` otherwise. */
  status: "refunded" | "partial_refunded";
  /** Everything the provider has returned for this checkout so far. */
  refundedTotalCents: number;
  nowMs?: number;
}

const MARKET_REFUNDED_PATH = "$.marketRefundedCents";
const marketRefundedCents = sql<number>`COALESCE(json_extract(${paymentTransactions.metadata}, ${MARKET_REFUNDED_PATH}), 0)`;

/** One vendor's share of a settled checkout and what has been returned of it. */
export interface MarketCheckoutChildShare {
  checkoutId: string;
  orderId: string;
  restaurantId: string;
  restaurantName: string;
  orderNumber: string;
  transactionId: string;
  amountCents: number;
  currency: string | null;
  status: string | null;
  /** Returned through the checkout's provider and borne by this vendor. */
  marketRefundedCents: number;
  /** Everything recorded on the vendor's order, its own refunds included. */
  orderRefundedCents: number;
  /** Returned by the provider, vendor not known. Same on every child. */
  heldCents: number;
}

/** What this share can still give back. */
export function childRemainingCents(share: MarketCheckoutChildShare) {
  return (
    share.amountCents -
    Math.max(share.orderRefundedCents, share.marketRefundedCents)
  );
}

/** What the vendor recorded itself, outside the checkout's provider. */
export function childOwnRefundCents(share: MarketCheckoutChildShare) {
  return Math.max(0, share.orderRefundedCents - share.marketRefundedCents);
}

export async function readMarketCheckoutChildShares(
  env: Env,
  checkoutIds: string[],
): Promise<Map<string, MarketCheckoutChildShare[]>> {
  const db = drizzle(env.DB);
  const rows = (
    await Promise.all(
      chunkForD1(checkoutIds, 1).map((ids) =>
        db
          .select({
            checkoutId: marketCheckoutChildOrders.checkoutId,
            orderId: marketCheckoutChildOrders.orderId,
            restaurantId: marketCheckoutChildOrders.restaurantId,
            restaurantName: marketCheckoutChildOrders.restaurantName,
            orderNumber: marketCheckoutChildOrders.orderNumber,
            transactionId: paymentTransactions.transactionId,
            amountCents: paymentTransactions.amountCents,
            currency: paymentTransactions.currency,
            status: paymentTransactions.status,
            marketRefundedCents,
            orderRefundedCents: sql<number>`COALESCE(${orders.refundAmountCents}, 0)`,
            heldCents: marketRefundHeldCents,
          })
          .from(marketCheckoutChildOrders)
          .innerJoin(
            paymentTransactions,
            eq(
              paymentTransactions.transactionId,
              sql`'mkt_' || ${marketCheckoutChildOrders.checkoutId} || '_' || ${marketCheckoutChildOrders.orderId}`,
            ),
          )
          .leftJoin(
            orders,
            eq(orders.paymentTransactionId, paymentTransactions.transactionId),
          )
          .where(inArray(marketCheckoutChildOrders.checkoutId, ids))
          .all(),
      ),
    )
  ).flat();
  const byCheckout = new Map<string, MarketCheckoutChildShare[]>();
  for (const row of rows) {
    const shares = byCheckout.get(row.checkoutId) ?? [];
    shares.push(row);
    byCheckout.set(row.checkoutId, shares);
  }
  return byCheckout;
}

interface ChildRefundEntry {
  share: MarketCheckoutChildShare;
  /** Added to what this vendor bears of the checkout's refunds. */
  marketCents: number;
  /** Added to the refund recorded on its order. */
  orderCents: number;
}

/**
 * Write refund entries and the new held amount as one batch, only if nothing
 * about the shares changed since they were read. False means read again.
 */
async function writeChildRefunds(
  db: ReturnType<typeof drizzle>,
  shares: MarketCheckoutChildShare[],
  entries: ChildRefundEntry[],
  heldCents: number,
  nowMs: number,
  extra: BatchItem<"sqlite">[] = [],
): Promise<boolean> {
  const timestamp = sql`${nowMs}`;
  const ids = shares.map((share) => share.transactionId);
  const sum = (pick: (share: MarketCheckoutChildShare) => number) =>
    shares.reduce((total, share) => total + pick(share), 0);
  const first = shares[0]!;
  const statements: BatchItem<"sqlite">[] = [
    db
      .update(paymentTransactions)
      .set({ updatedAt: timestamp })
      .where(
        and(
          eq(paymentTransactions.transactionId, first.transactionId),
          sql`(SELECT SUM(${marketRefundedCents}) FROM ${paymentTransactions} WHERE ${inArray(paymentTransactions.transactionId, ids)}) = ${sum((share) => share.marketRefundedCents)}`,
          sql`(SELECT MAX(${marketRefundHeldCents}) FROM ${paymentTransactions} WHERE ${inArray(paymentTransactions.transactionId, ids)}) = ${first.heldCents}`,
          sql`(SELECT COALESCE(SUM(${orders.refundAmountCents}), 0) FROM ${orders} WHERE ${inArray(orders.paymentTransactionId, ids)}) = ${sum((share) => share.orderRefundedCents)}`,
        ),
      ),
    prepareAbortIfNoChange(db, first.restaurantId) as BatchItem<"sqlite">,
    db
      .update(paymentTransactions)
      .set({
        metadata: sql`json_set(COALESCE(${paymentTransactions.metadata}, '{}'), ${MARKET_REFUND_HELD_PATH}, ${heldCents})`,
      })
      .where(inArray(paymentTransactions.transactionId, ids)),
  ];
  for (const { share, marketCents, orderCents } of entries) {
    const market = share.marketRefundedCents + marketCents;
    const total = Math.max(share.orderRefundedCents + orderCents, market);
    const status = total >= share.amountCents ? "refunded" : "partial_refunded";
    statements.push(
      db
        .update(paymentTransactions)
        .set({
          status,
          metadata: sql`json_set(${paymentTransactions.metadata}, ${MARKET_REFUNDED_PATH}, ${market})`,
          updatedAt: timestamp,
        })
        .where(eq(paymentTransactions.transactionId, share.transactionId)),
    );
    if (orderCents > 0) {
      statements.push(
        db
          .update(orders)
          .set({
            paymentStatus: status,
            refundAmountCents: share.orderRefundedCents + orderCents,
            updatedAt: timestamp,
          })
          .where(
            and(
              eq(orders.id, share.orderId),
              eq(orders.paymentTransactionId, share.transactionId),
            ),
          ),
      );
    }
  }
  try {
    await db.batch([...statements, ...extra] as [
      BatchItem<"sqlite">,
      ...BatchItem<"sqlite">[],
    ]);
    return true;
  } catch (error) {
    if (isNoChangeAbort(error)) return false;
    throw error;
  }
}

/**
 * Carry a market checkout refund down to the child orders this module settled.
 *
 * The provider returns one aggregate amount and does not say whose food it was
 * for. It is written to a vendor only when that is certain: everything came
 * back, or a single vendor is left that it can belong to. Otherwise it is held
 * on the checkout, no vendor's figures move, and the vendors cannot refund it
 * again until an administrator assigns it (`assignMarketCheckoutRefund`).
 *
 * `refundedTotalCents` is cumulative and each child remembers how much of it
 * it already took, so a redelivery adds nothing. A POS-paid checkout has no
 * such children; the POS refund path owns those.
 */
export async function settleMarketCheckoutChildOrdersRefunded(
  env: Env,
  input: SettleMarketCheckoutChildOrdersRefundedInput,
): Promise<MarketCheckoutChildSettlementResult> {
  const db = drizzle(env.DB);
  const child = await db
    .select({ orderId: marketCheckoutChildOrders.orderId })
    .from(marketCheckoutChildOrders)
    .where(eq(marketCheckoutChildOrders.checkoutId, input.checkoutId))
    .limit(1)
    .get();
  if (!child) return { settled: 0, skippedReason: "no_child_orders" };

  for (let attempt = 0; attempt < 3; attempt++) {
    const shares =
      (await readMarketCheckoutChildShares(env, [input.checkoutId])).get(
        input.checkoutId,
      ) ?? [];
    const incoming =
      input.refundedTotalCents -
      shares.reduce((sum, share) => sum + share.marketRefundedCents, 0);
    if (shares.length === 0 || incoming <= 0) return { settled: 0 };

    // Shares the provider has not returned in full: it can only be one of them.
    const open = shares.filter(
      (share) => share.marketRefundedCents < share.amountCents,
    );
    const unreturned = open.reduce(
      (sum, share) => sum + share.amountCents - share.marketRefundedCents,
      0,
    );
    let entries: ChildRefundEntry[] = [];
    if (input.status === "refunded") {
      entries = open.map((share) => ({
        share,
        // A full refund asked for after a vendor refunded at its own counter
        // returns only the rest, and only that rest is borne here.
        marketCents:
          incoming >= unreturned
            ? share.amountCents - share.marketRefundedCents
            : childRemainingCents(share),
        orderCents: childRemainingCents(share),
      }));
    } else if (open.length === 1) {
      const share = open[0]!;
      const cents = Math.min(incoming, unreturned);
      entries = [
        {
          share,
          marketCents: cents,
          orderCents: Math.min(cents, childRemainingCents(share)),
        },
      ];
    }
    const heldCents = entries.length > 0 ? 0 : incoming;
    if (entries.length === 0 && heldCents === shares[0]!.heldCents) {
      return { settled: 0 };
    }
    if (
      await writeChildRefunds(
        db,
        shares,
        entries,
        heldCents,
        input.nowMs ?? Date.now(),
      )
    ) {
      return { settled: entries.length };
    }
  }
  throw new Error(
    `Market checkout ${input.checkoutId} refund kept changing while it was being recorded`,
  );
}

export interface MarketCheckoutRefundAssignment {
  orderId: string;
  amountCents: number;
  /** The vendor already entered this same refund itself; do not add it again. */
  alreadyRecorded?: boolean;
}

/** An administrator says which vendors bear the held refund, in full. */
export async function assignMarketCheckoutRefund(
  env: Env,
  input: {
    checkoutId: string;
    assignments: MarketCheckoutRefundAssignment[];
    userId: string;
  },
): Promise<void> {
  const db = drizzle(env.DB);
  const shares =
    (await readMarketCheckoutChildShares(env, [input.checkoutId])).get(
      input.checkoutId,
    ) ?? [];
  const heldCents = shares[0]?.heldCents ?? 0;
  if (heldCents <= 0) {
    throw conflict(
      "This checkout has no refund waiting to be assigned",
      "MARKET_CHECKOUT_NO_UNASSIGNED_REFUND",
    );
  }
  const assigned = input.assignments.reduce(
    (sum, item) => sum + item.amountCents,
    0,
  );
  const orderIds = new Set(input.assignments.map((item) => item.orderId));
  if (assigned !== heldCents || orderIds.size !== input.assignments.length) {
    throw badRequest(
      "Assigned amounts must add up to the refund waiting to be assigned",
      "MARKET_CHECKOUT_REFUND_ASSIGNMENT_TOTAL",
      { heldCents, assignedCents: assigned },
    );
  }

  const currency = normalizeCurrencyCode(shares[0]!.currency);
  const entries = input.assignments.map((item): ChildRefundEntry => {
    const share = shares.find((row) => row.orderId === item.orderId);
    const limit = !share
      ? 0
      : item.alreadyRecorded
        ? childOwnRefundCents(share)
        : childRemainingCents(share);
    if (!share || item.amountCents > limit) {
      throw badRequest(
        "Assigned amount is more than this vendor's order allows",
        "MARKET_CHECKOUT_REFUND_ASSIGNMENT_LIMIT",
        { orderId: item.orderId, limitCents: limit },
      );
    }
    // What is held, or left, can itself be off-step; anything else may not be.
    if (
      currency &&
      item.amountCents !== limit &&
      isCurrencyAlignedCents(heldCents, currency) &&
      !isCurrencyAlignedCents(item.amountCents, currency)
    ) {
      throw badRequest(
        `Assigned amount must match the precision of ${currency}`,
        "CURRENCY_PRECISION",
        { orderId: item.orderId, currency },
      );
    }
    return {
      share,
      marketCents: item.amountCents,
      orderCents: item.alreadyRecorded ? 0 : item.amountCents,
    };
  });

  const nowMs = Date.now();
  const audit = new PaymentAuditService(env.DB);
  const written = await writeChildRefunds(
    db,
    shares,
    entries,
    0,
    nowMs,
    entries.map(
      ({ share, marketCents, orderCents }) =>
        audit.buildAppendQuery(db, {
          restaurantId: share.restaurantId,
          paymentTransactionId: share.transactionId,
          eventType: PAYMENT_AUDIT_EVENT_TYPES.REFUND,
          provider: "market_checkout",
          amount: marketCents,
          currency: share.currency,
          rawPayload: {
            source: "refund_assignment",
            checkoutId: input.checkoutId,
            orderId: share.orderId,
            alreadyRecorded: orderCents === 0,
            assignedBy: input.userId,
          },
          occurredAtMs: nowMs,
        }) as BatchItem<"sqlite">,
    ),
  );
  if (!written) {
    throw conflict(
      "The refund changed while it was being assigned; reload and try again",
      "MARKET_CHECKOUT_REFUND_CHANGED",
    );
  }
}

/** What each child's own refunds (POS, /payments/refund) already gave back. */
export async function readMarketCheckoutChildRefunds(
  env: Env,
  paymentIds: string[],
): Promise<Map<string, { status: string | null; refundedCents: number }>> {
  if (paymentIds.length === 0) return new Map();
  const rows = await drizzle(env.DB)
    .select({
      paymentId: orders.paymentTransactionId,
      status: orders.paymentStatus,
      refundedCents: orders.refundAmountCents,
    })
    .from(orders)
    .where(inArray(orders.paymentTransactionId, paymentIds))
    .all();
  return new Map(
    rows.map((row) => [
      String(row.paymentId),
      { status: row.status, refundedCents: row.refundedCents ?? 0 },
    ]),
  );
}

/**
 * What each vendor's share of the charge was, for a caller that does not hold
 * the provider's own split: the stored child order total, less that child's
 * share of any 卷 (voucher) discount — which is exactly how `/pay` computed the
 * amount it sent to the provider.
 */
async function deriveChildAllocations(
  db: ReturnType<typeof drizzle>,
  checkoutId: string,
): Promise<MarketCheckoutChildAllocation[]> {
  const [children, session] = await Promise.all([
    db
      .select({
        orderId: marketCheckoutChildOrders.orderId,
        restaurantId: marketCheckoutChildOrders.restaurantId,
        totalAmountCents: marketCheckoutChildOrders.totalAmountCents,
      })
      .from(marketCheckoutChildOrders)
      .where(eq(marketCheckoutChildOrders.checkoutId, checkoutId))
      .all(),
    db
      .select({
        appliedVoucher: sql<
          string | null
        >`${marketCheckoutSessions.appliedVoucher}`,
      })
      .from(marketCheckoutSessions)
      .where(eq(marketCheckoutSessions.id, checkoutId))
      .limit(1)
      .get(),
  ]);

  const discountByOrderId = voucherDiscountsByOrderId(session?.appliedVoucher);
  return children.map((child) => ({
    orderId: child.orderId,
    restaurantId: child.restaurantId,
    amountCents: Math.max(
      0,
      child.totalAmountCents - (discountByOrderId.get(child.orderId) ?? 0),
    ),
  }));
}

/**
 * Per-child voucher discount out of the stored `applied_voucher` JSON, for a
 * single voucher or a stacked bundle.
 *
 * Read structurally rather than through `MarketCheckoutVoucherService`'s
 * reader: that one requires a numeric `orderId`, while `orders.id` has been
 * TEXT UUID v7 for some time, so it rejects every real allocation. Anything it
 * cannot read yields no discount here, which fails the allocation-total check
 * rather than under-charging a vendor.
 */
function voucherDiscountsByOrderId(
  rawAppliedVoucher: string | Record<string, unknown> | null | undefined,
): Map<string, number> {
  const discounts = new Map<string, number>();
  const applied = parseJson(rawAppliedVoucher);
  if (!applied || typeof applied !== "object") return discounts;

  const candidates: unknown[] = Array.isArray(
    (applied as { vouchers?: unknown }).vouchers,
  )
    ? ((applied as { vouchers: unknown[] }).vouchers ?? [])
    : [applied];

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const allocations = (candidate as { allocations?: unknown }).allocations;
    if (!Array.isArray(allocations)) continue;

    for (const allocation of allocations) {
      if (!allocation || typeof allocation !== "object") continue;
      const { orderId, discountCents } = allocation as {
        orderId?: unknown;
        discountCents?: unknown;
      };
      const key =
        typeof orderId === "string" || typeof orderId === "number"
          ? String(orderId)
          : undefined;
      if (key === undefined) continue;
      if (
        typeof discountCents !== "number" ||
        !Number.isFinite(discountCents)
      ) {
        continue;
      }
      discounts.set(key, (discounts.get(key) ?? 0) + discountCents);
    }
  }

  return discounts;
}

function parseJson(
  value: string | Record<string, unknown> | null | undefined,
): unknown {
  if (!value) return null;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}
