/** Payment-state rules shared by every writer of a market checkout payment. */
import { drizzle } from "drizzle-orm/d1";
import {
  and,
  eq,
  inArray,
  lte,
  notExists,
  notInArray,
  notLike,
  or,
} from "drizzle-orm";
import {
  PAYMENT_AUDIT_EVENT_TYPES,
  marketCheckoutChildOrders,
  marketCheckoutPayments,
  marketCheckoutSessions,
  orders,
} from "@makanmasak/database";
import type { Env } from "../../../types/env";
import { ApiError } from "../../../shared/utils/api-error";
import { raiseDoubleCollectionAlert } from "../../alerts/producers";
import { PaymentAuditService } from "../../billing/services/PaymentAuditService";

/** Money has been collected (and perhaps returned): nothing may start over. */
export const SETTLED_PAYMENT_STATUSES = [
  "paid",
  "refunded",
  "partial_refunded",
] as const;

/** Statuses each provider status may replace: payments only move forward. */
const PAYMENT_STATUS_PREDECESSORS = {
  pending: [],
  paid: ["pending", "failed", "partial_paid"],
  failed: ["pending"],
  partial_refunded: ["pending", "failed", "partial_paid", "paid"],
  refunded: ["pending", "failed", "partial_paid", "paid", "partial_refunded"],
} as const;

/** The stall collected this one (`pos_cash`, `pos_card`), not a provider. */
export function isStallPaymentProvider(provider: string) {
  return provider.startsWith("pos_");
}

/**
 * The only WHERE a provider webhook or status lookup may update a payment row
 * with. The same status again is not a step back (a further partial refund, or
 * a retry finishing its later writes); a stall-collected row is never theirs.
 */
export function forwardPaymentTransition(
  paymentId: string,
  status: keyof typeof PAYMENT_STATUS_PREDECESSORS,
  refundedAmountCents: number,
) {
  return and(
    eq(marketCheckoutPayments.paymentId, paymentId),
    notLike(marketCheckoutPayments.provider, "pos_%"),
    or(
      inArray(marketCheckoutPayments.status, [
        ...PAYMENT_STATUS_PREDECESSORS[status],
      ]),
      and(
        eq(marketCheckoutPayments.status, status),
        lte(marketCheckoutPayments.refundedAmountCents, refundedAmountCents),
      ),
    ),
  );
}

/** Neither the session nor any payment row of it has settled. */
export function marketCheckoutSessionUnsettled(env: Env, checkoutId: string) {
  return and(
    notInArray(marketCheckoutSessions.paymentStatus, [
      ...SETTLED_PAYMENT_STATUSES,
    ]),
    notExists(
      drizzle(env.DB)
        .select({ paymentId: marketCheckoutPayments.paymentId })
        .from(marketCheckoutPayments)
        .where(
          and(
            eq(marketCheckoutPayments.checkoutId, checkoutId),
            inArray(marketCheckoutPayments.status, [
              ...SETTLED_PAYMENT_STATUSES,
            ]),
          ),
        ),
    ),
  );
}

export function isMarketCheckoutSettled(statuses: string[]) {
  return statuses.some((status) =>
    (SETTLED_PAYMENT_STATUSES as readonly string[]).includes(status),
  );
}

/**
 * A second collection for a checkout that was already paid. Nothing is
 * refunded automatically: an audit row, an owner alert per vendor and a log
 * line put it in front of a person.
 */
export async function recordMarketCheckoutDoubleCollection(
  env: Env,
  input: {
    checkoutId: string;
    /** Set when only this vendor's order was paid twice. */
    orderId?: string;
    /** The payment the books hold. */
    heldPayment: string;
    /** The extra collection that was not applied. */
    extraProvider: string;
    extraReference: string;
    amountCents: number;
    currency: string | null;
  },
) {
  console.error("marketCheckout.doubleCollection", input);
  await new PaymentAuditService(env.DB).append({
    paymentTransactionId: input.heldPayment,
    eventType: PAYMENT_AUDIT_EVENT_TYPES.FAILURE,
    provider: input.extraProvider,
    providerEventId: `${input.checkoutId}:double-collection:${input.extraReference}`,
    amount: input.amountCents,
    currency: input.currency,
    rawPayload: input,
    errorCode: "MARKET_CHECKOUT_DOUBLE_COLLECTION",
    errorMessage: "Payment collected twice; check and refund one by hand",
  });

  const vendors = await drizzle(env.DB)
    .select({
      restaurantId: marketCheckoutChildOrders.restaurantId,
      orderNumber: marketCheckoutChildOrders.orderNumber,
    })
    .from(marketCheckoutChildOrders)
    .where(
      and(
        eq(marketCheckoutChildOrders.checkoutId, input.checkoutId),
        input.orderId
          ? eq(marketCheckoutChildOrders.orderId, input.orderId)
          : undefined,
      ),
    )
    .all();
  for (const vendor of vendors) {
    await raiseDoubleCollectionAlert(env, { ...input, ...vendor });
  }
}

/**
 * The payment statuses D1 holds for a checkout. The KV session can be stale,
 * and a webhook writes the payment row before the session row, so both count.
 */
export async function readPersistedMarketCheckoutPaymentStatuses(
  env: Env,
  checkoutId: string,
): Promise<string[]> {
  const db = drizzle(env.DB);
  const [sessions, payments] = await Promise.all([
    db
      .select({ status: marketCheckoutSessions.paymentStatus })
      .from(marketCheckoutSessions)
      .where(eq(marketCheckoutSessions.id, checkoutId))
      .all(),
    db
      .select({ status: marketCheckoutPayments.status })
      .from(marketCheckoutPayments)
      .where(eq(marketCheckoutPayments.checkoutId, checkoutId))
      .all(),
  ]);
  return [...sessions, ...payments].map((row) => row.status);
}

/** A refunded checkout must never be charged, or marked paid, again. */
export function assertMarketCheckoutNotRefunded(
  statuses: Array<string | undefined>,
) {
  if (
    statuses.some(
      (status) => status === "refunded" || status === "partial_refunded",
    )
  ) {
    throw new ApiError(
      "MARKET_CHECKOUT_REFUNDED",
      "This checkout has been refunded and cannot be paid again",
      409,
    );
  }
}

/** This order's money was collected, whatever happened to it since. */
export const orderAlreadyPaid = inArray(orders.paymentStatus, [
  "completed",
  ...SETTLED_PAYMENT_STATUSES,
]);

/**
 * The stored checkout snapshot does not know that a vendor cancelled an order,
 * or took payment for it at its own counter.
 */
export async function assertMarketCheckoutOrdersPayable(
  env: Env,
  orderIds: string[],
) {
  const blocked = await drizzle(env.DB)
    .select({ orderNumber: orders.orderNumber, status: orders.status })
    .from(orders)
    .where(
      and(
        inArray(orders.id, orderIds),
        or(eq(orders.status, "cancelled"), orderAlreadyPaid),
      ),
    )
    .all();
  if (blocked.length === 0) return;

  const cancelled = blocked.filter((order) => order.status === "cancelled");
  const orderNumbers = (cancelled.length > 0 ? cancelled : blocked).map(
    (order) => order.orderNumber,
  );
  throw cancelled.length > 0
    ? new ApiError(
        "MARKET_CHECKOUT_ORDER_CANCELLED",
        `Cannot pay: cancelled order(s) ${orderNumbers.join(", ")}`,
        409,
        { orderNumbers },
      )
    : new ApiError(
        "MARKET_CHECKOUT_ORDER_ALREADY_PAID",
        `Cannot pay: order(s) ${orderNumbers.join(", ")} already paid; pay the others at their own stall`,
        409,
        { orderNumbers },
      );
}
