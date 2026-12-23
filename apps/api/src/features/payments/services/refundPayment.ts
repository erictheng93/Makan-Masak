import { drizzle } from "drizzle-orm/d1";
import { and, eq, notInArray, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Env } from "../../../types/env";
import type { AuthUser } from "../../../middleware/auth";
import { ApiError } from "../../../shared/utils/api-error";
import {
  orders,
  orderStatusAuditEntry,
  paymentTransactions,
  recordAudit,
  refundTransactions,
  restaurants,
} from "@makanmasak/database";
import {
  PAYMENT_AUDIT_EVENT_TYPES,
  PaymentAuditService,
} from "../../billing/services/PaymentAuditService";
import {
  fromCents,
  isCentAlignedAmount,
  toRequiredCents,
} from "../../../shared/utils/money";
import { isCurrencyAlignedCents } from "@makanmasak/utils";
import {
  MARKET_REFUND_UNASSIGNED_MESSAGE,
  marketRefundHeldCents,
  orderHasNoHeldMarketRefund,
} from "../../market-checkouts/services/MarketCheckoutRefundHold";
import { resolveRestaurantCurrency } from "../../../shared/utils/restaurant-currency";

export interface RefundPaymentInput {
  transactionId: string;
  amount?: number;
  reason?: string;
}

export interface RefundPaymentResult {
  refundId: string;
  transactionId: string;
  orderId: string;
  amount: number;
  status: "completed";
  paymentStatus: "refunded" | "partial_refunded";
}

export interface RefundPaymentOptions {
  user?: AuthUser;
}

export async function refundPaymentTransaction(
  env: Env,
  input: RefundPaymentInput,
  options: RefundPaymentOptions = {},
): Promise<RefundPaymentResult> {
  assertAuthenticatedRefundUser(options.user);
  const db = drizzle(env.DB);

  const [row] = await db
    .select({
      id: orders.id,
      restaurantId: orders.restaurantId,
      totalAmountCents: orders.totalAmountCents,
      refundAmountCents: orders.refundAmountCents,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      status: orders.status,
    })
    .from(orders)
    .where(eq(orders.paymentTransactionId, input.transactionId))
    .limit(1);

  if (!row) {
    throw new ApiError("TRANSACTION_NOT_FOUND", "Transaction not found", 404);
  }

  assertRefundAccess(options.user, row.restaurantId);

  if (
    ["pending", "failed", "cancelled", "refunded"].includes(
      row.paymentStatus ?? "",
    )
  ) {
    throw new ApiError(
      "PAYMENT_NOT_REFUNDABLE",
      "Payment is not in a refundable state",
      409,
    );
  }

  // Refund what was collected, not what was priced (#405). An MYR cash
  // payment for a RM10.33 order took RM10.35 off the customer, so refunding
  // the order total would keep 2 sen that is not the restaurant's. The
  // payment row is authoritative for that; orders predating it (and the
  // legacy backfill path below) fall back to the order total, where the two
  // figures are the same by construction.
  const [paymentRow] = await db
    .select({
      amountCents: paymentTransactions.amountCents,
      heldCents: marketRefundHeldCents,
    })
    .from(paymentTransactions)
    .where(eq(paymentTransactions.transactionId, input.transactionId))
    .limit(1);
  if ((paymentRow?.heldCents ?? 0) > 0) {
    throw new ApiError(
      "MARKET_CHECKOUT_REFUND_UNASSIGNED",
      MARKET_REFUND_UNASSIGNED_MESSAGE,
      409,
    );
  }

  const collectedCents = paymentRow?.amountCents ?? row.totalAmountCents ?? 0;
  const currentRefundTotalCents = row.refundAmountCents ?? 0;
  const refundAmount = input.amount ?? fromCents(collectedCents);
  if (!isCentAlignedAmount(refundAmount)) {
    throw new ApiError(
      "INVALID_REFUND_AMOUNT",
      "Refund amount must not have more than two decimal places",
      400,
    );
  }
  const refundAmountCents = toRequiredCents(refundAmount);
  const nextRefundTotalCents = currentRefundTotalCents + refundAmountCents;

  // A typed-in partial refund must be money the restaurant can hand back:
  // whole dollars for TWD/VND, cents for MYR. Refunding exactly what is left
  // is exempt, because a total priced before per-line rounding can itself be
  // off-step (TWD 17050 cents), and that remainder must stay refundable.
  if (refundAmountCents !== collectedCents - currentRefundTotalCents) {
    const currency = await resolveRestaurantCurrency(env.DB, row.restaurantId);
    if (!isCurrencyAlignedCents(refundAmountCents, currency)) {
      throw new ApiError(
        "INVALID_REFUND_AMOUNT",
        `Refund amount must match the precision of ${currency}`,
        400,
        { currency },
      );
    }
  }

  if (nextRefundTotalCents > collectedCents) {
    throw new ApiError(
      "REFUND_AMOUNT_EXCEEDS_PAYMENT",
      "Refund amount exceeds payment total",
      409,
    );
  }

  const isFullRefund = nextRefundTotalCents >= collectedCents;
  const paymentStatus = isFullRefund ? "refunded" : "partial_refunded";
  const refundId = `ref_${input.transactionId}_${Date.now()}`;
  const now = Date.now();
  const timestamp = new Date(now);

  const currentRefundCentsSql = sql<number>`COALESCE(${orders.refundAmountCents}, 0)`;
  const guardedOrderUpdate = db
    .update(orders)
    .set({
      paymentStatus,
      refundAmountCents: sql`${currentRefundCentsSql} + ${refundAmountCents}`,
      status: isFullRefund ? "refunded" : sql`${orders.status}`,
      updatedAt: timestamp,
    })
    .where(
      and(
        eq(orders.id, row.id),
        eq(orders.paymentTransactionId, input.transactionId),
        notInArray(sql`COALESCE(${orders.paymentStatus}, '')`, [
          "pending",
          "failed",
          "cancelled",
          "refunded",
        ]),
        // The ceiling is what the payment collected, which for a rounded MYR
        // cash payment is up to 2 sen above the order total. Bounding the
        // running total in SQL is what makes two concurrent refunds safe;
        // only the bound itself moved (#405).
        sql`${currentRefundCentsSql} + ${refundAmountCents} <= ${collectedCents}`,
        orderHasNoHeldMarketRefund,
      ),
    );

  const paymentAudit = new PaymentAuditService(env.DB);
  try {
    await db.batch([
      guardedOrderUpdate,
      // Must stay immediately after the guarded update (see changes()).
      prepareAbortIfNoChange(db, row.restaurantId),
      preparePaymentLedgerForRefund(db, {
        transactionId: input.transactionId,
        orderId: row.id,
        restaurantId: row.restaurantId,
        amountCents: collectedCents,
        paymentMethod: row.paymentMethod ?? "unknown",
        status: toLedgerPaymentStatus(row.paymentStatus),
        now,
      }),
      db
        .update(paymentTransactions)
        .set({ status: paymentStatus, updatedAt: timestamp })
        .where(eq(paymentTransactions.transactionId, input.transactionId)),
      db.insert(refundTransactions).values({
        refundId,
        paymentTransactionId: input.transactionId,
        orderId: row.id,
        restaurantId: row.restaurantId,
        amountCents: refundAmountCents,
        reason: input.reason ?? null,
        status: "completed",
        createdAt: timestamp,
        updatedAt: timestamp,
        completedAt: timestamp,
      }),
      paymentAudit.buildAppendQuery(db, {
        restaurantId: row.restaurantId,
        paymentTransactionId: input.transactionId,
        eventType: PAYMENT_AUDIT_EVENT_TYPES.REFUND,
        provider: row.paymentMethod ?? "internal",
        amount: refundAmountCents,
        rawPayload: {
          refundId,
          orderId: row.id,
          reason: input.reason ?? null,
          paymentStatus,
        },
        occurredAtMs: now,
      }),
    ] as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  } catch (error) {
    if (!isNoChangeAbort(error)) throw error;
    throw new ApiError(
      "REFUND_AMOUNT_EXCEEDS_PAYMENT",
      "Refund amount exceeds payment total",
      409,
    );
  }

  if (isFullRefund) {
    await recordAudit(db, [
      orderStatusAuditEntry({
        orderId: row.id,
        restaurantId: row.restaurantId,
        from: row.status,
        to: "refunded",
        userId: options.user.id,
        metadata: { refundId, reason: input.reason ?? null },
      }),
    ]);
  }

  return {
    refundId,
    transactionId: input.transactionId,
    orderId: row.id,
    amount: refundAmount,
    status: "completed",
    paymentStatus,
  };
}

/**
 * Batch sentinel: `changes()` observes only the statement right before this
 * one. If that matched no row, writing NULL into a primary key makes D1 roll
 * the whole batch back.
 */
export function prepareAbortIfNoChange(
  db: ReturnType<typeof drizzle>,
  restaurantId: string,
) {
  return db
    .update(restaurants)
    .set({
      id: sql<string>`CASE WHEN changes() = 0 THEN NULL ELSE ${restaurants.id} END`,
    })
    .where(eq(restaurants.id, restaurantId));
}

export function isNoChangeAbort(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e.message.includes("NOT NULL constraint failed: restaurants.id")) {
      return true;
    }
  }
  return false;
}

function assertAuthenticatedRefundUser(
  user: AuthUser | undefined,
): asserts user is AuthUser {
  if (!user) {
    throw new ApiError("UNAUTHENTICATED", "Authentication required", 403);
  }
}

function assertRefundAccess(user: AuthUser, restaurantId: string) {
  if (![0, 1, 4].includes(user.role)) {
    throw new ApiError("INSUFFICIENT_ROLE", "Insufficient permissions", 403);
  }

  if (user.role !== 0 && String(user.restaurantId ?? "") !== restaurantId) {
    throw new ApiError("FORBIDDEN", "Access denied", 403);
  }
}

export function toExternalPaymentStatus(
  status: string | null | undefined,
): string {
  switch (status) {
    case "paid":
    case "completed":
      return "completed";
    case "refunded":
      return "refunded";
    case "partial_refunded":
      return "partial_refunded";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "processing":
      return "processing";
    default:
      return "pending";
  }
}

function toLedgerPaymentStatus(status: string | null | undefined): string {
  switch (status) {
    case "completed":
      return "paid";
    case "paid":
    case "refunded":
    case "partial_refunded":
    case "failed":
    case "cancelled":
      return status;
    default:
      return "paid";
  }
}

function preparePaymentLedgerForRefund(
  db: ReturnType<typeof drizzle>,
  data: {
    transactionId: string;
    orderId: string;
    restaurantId: string;
    amountCents: number;
    paymentMethod: string;
    status: string;
    now: number;
  },
) {
  return db
    .insert(paymentTransactions)
    .values({
      transactionId: data.transactionId,
      orderId: data.orderId,
      restaurantId: data.restaurantId,
      amountCents: data.amountCents,
      paymentMethod: data.paymentMethod,
      status: data.status as typeof paymentTransactions.$inferInsert.status,
      metadata: { source: "refund_legacy_backfill" },
      createdAt: new Date(data.now),
      updatedAt: new Date(data.now),
      completedAt: new Date(data.now),
    })
    .onConflictDoNothing();
}
