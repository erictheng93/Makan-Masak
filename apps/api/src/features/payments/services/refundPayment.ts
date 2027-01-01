import { drizzle } from "drizzle-orm/d1";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { Env } from "../../../types/env";
import type { AuthUser } from "../../../middleware/auth";
import { ApiError } from "../../../shared/utils/api-error";
import {
  cashMovements,
  cashRegisters,
  cashShifts,
  HELD_PAYMENT_STATUSES,
  type OrderCancellationRefund,
  orders,
  orderStatusAuditEntry,
  paymentTransactions,
  recordAudit,
  refunds,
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
import { generateUUID, isCurrencyAlignedCents } from "@makanmasak/utils";
import {
  MARKET_REFUND_UNASSIGNED_CODE,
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
      metadata: paymentTransactions.metadata,
    })
    .from(paymentTransactions)
    .where(eq(paymentTransactions.transactionId, input.transactionId))
    .limit(1);
  if ((paymentRow?.heldCents ?? 0) > 0) {
    throw new ApiError(
      MARKET_REFUND_UNASSIGNED_CODE,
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

  // Money taken at a till comes back out of the drawer, as it does when a paid
  // order is cancelled. Market POS child payments keep shiftId at the top
  // level: a `pos` block would count them as sales of their own.
  const rawMetadata = (paymentRow?.metadata ?? {}) as PaymentMetadata & {
    shiftId?: string;
    marketCheckoutId?: string;
  };
  const posShiftId = rawMetadata.pos?.shiftId ?? rawMetadata.shiftId;
  const drawerWrites = posShiftId
    ? await prepareDrawerRefundWrites(db, {
        shiftId: posShiftId,
        restaurantId: row.restaurantId,
        orderId: row.id,
        transactionId: input.transactionId,
        marketCheckoutId: rawMetadata.marketCheckoutId,
        refundId,
        refundAmountCents,
        description: "Order refund",
        recordedBy: options.user.id,
        now,
      })
    : [];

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
        // The drawer's cash part was worked out from the total read above, so
        // that total must not have moved.
        drawerWrites.length > 0
          ? sql`${currentRefundCentsSql} = ${currentRefundTotalCents}`
          : undefined,
        sql`${currentRefundCentsSql} + ${refundAmountCents} <= ${collectedCents}`,
        orderHasNoHeldMarketRefund,
      ),
    );

  try {
    await db.batch([
      guardedOrderUpdate,
      // Must stay immediately after the guarded update (see changes()).
      prepareAbortIfNoChange(db, row.restaurantId),
      ...prepareRefundLedgerWrites(env, db, {
        refundId,
        transactionId: input.transactionId,
        order: row,
        collectedCents,
        refundAmountCents,
        paymentStatus,
        reason: input.reason,
        now,
      }),
      ...drawerWrites,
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

interface PaymentMetadata {
  marketCheckoutId?: string;
  pos?: { shiftId?: string };
}

export type CancellationRefundActor =
  | Pick<AuthUser, "id" | "role" | "restaurantId">
  /** The delivery platform cancelled; no member of staff did. */
  | "platform";

/**
 * The refund that has to commit together with cancelling a paid order: hand it
 * to `OrderService.cancelOrder`, which runs it in the cancellation's own batch.
 * Undefined when the order holds no money.
 */
export async function prepareCancellationRefund(
  env: Env,
  input: { orderId: string; reason: string; actor?: CancellationRefundActor },
): Promise<OrderCancellationRefund | undefined> {
  const db = drizzle(env.DB);
  const [row] = await db
    .select({
      id: orders.id,
      restaurantId: orders.restaurantId,
      totalAmountCents: orders.totalAmountCents,
      refundAmountCents: orders.refundAmountCents,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      paymentTransactionId: orders.paymentTransactionId,
    })
    .from(orders)
    .where(eq(orders.id, input.orderId))
    .limit(1);
  if (!row || !HELD_PAYMENT_STATUSES.includes(row.paymentStatus ?? "")) {
    return undefined;
  }

  const actor = input.actor;
  if (actor !== "platform") {
    assertAuthenticatedRefundUser(actor);
    assertRefundAccess(actor, row.restaurantId);
  }

  // Orders marked paid before the payment ledger existed carry no transaction.
  const transactionId = row.paymentTransactionId ?? `legacy_${row.id}`;
  const [payment] = await db
    .select({
      amountCents: paymentTransactions.amountCents,
      metadata: paymentTransactions.metadata,
    })
    .from(paymentTransactions)
    .where(eq(paymentTransactions.transactionId, transactionId))
    .limit(1);
  const metadata = (payment?.metadata ?? {}) as PaymentMetadata;

  // One market payment covers several vendors, so this order's share can only
  // be returned by refunding the checkout.
  if (metadata.marketCheckoutId || transactionId.startsWith("mkt_")) {
    throw new ApiError(
      "MARKET_PAID_ORDER_REFUND_FIRST",
      "This order was paid through a market checkout. Refund the market checkout before cancelling it.",
      409,
    );
  }

  const collectedCents = payment?.amountCents ?? row.totalAmountCents ?? 0;
  const refundedCents = row.refundAmountCents ?? 0;
  const refundAmountCents = Math.max(0, collectedCents - refundedCents);
  const now = Date.now();
  const refundId = `ref_${transactionId}_${now}`;

  return {
    guard: and(
      eq(sql`COALESCE(${orders.paymentStatus}, '')`, row.paymentStatus),
      sql`${orders.paymentTransactionId} IS ${row.paymentTransactionId}`,
      sql`COALESCE(${orders.refundAmountCents}, 0) = ${refundedCents}`,
    )!,
    set: {
      paymentStatus: "refunded",
      refundAmountCents: refundedCents + refundAmountCents,
      paymentTransactionId: transactionId,
    },
    writes: [
      ...prepareRefundLedgerWrites(env, db, {
        refundId,
        transactionId,
        order: row,
        collectedCents,
        refundAmountCents,
        paymentStatus: "refunded",
        reason: input.reason,
        now,
      }),
      // Whoever cancels, and whatever a delivery platform refunds on its own:
      // money taken at this till has to come back out of it.
      ...(!metadata.pos?.shiftId
        ? []
        : await prepareDrawerRefundWrites(db, {
            shiftId: metadata.pos.shiftId,
            restaurantId: row.restaurantId,
            orderId: row.id,
            transactionId,
            refundId,
            refundAmountCents,
            description: "Order cancelled",
            recordedBy: actor === "platform" ? null : actor.id,
            now,
          })),
    ],
  };
}

/**
 * The open shift whose drawer the money leaves. A closed shift is reconciled
 * and must not change, but staff refunding yesterday's order still hand over
 * cash from a drawer that is open now, and unrecorded it reads as a shortage.
 * Undefined when several drawers are open and none is on the paying register:
 * nothing here says which one was used.
 */
async function findRefundShift(
  db: ReturnType<typeof drizzle>,
  input: { shiftId: string; restaurantId: string; recordedBy: string | null },
): Promise<string | undefined> {
  // Check the originating shift directly first: for multi-vendor market POS
  // checkouts, the paying register can belong to a different stall than the
  // refunded child order.
  const [paidIn] = await db
    .select({
      id: cashShifts.id,
      registerId: cashShifts.registerId,
      status: cashShifts.status,
    })
    .from(cashShifts)
    .where(eq(cashShifts.id, input.shiftId))
    .limit(1);
  if (paidIn?.status === "active") return paidIn.id;

  // A platform cancelled on its own: no one here is handing over cash now.
  if (input.recordedBy === null) return undefined;

  if (paidIn?.registerId) {
    const [sameRegisterOpen] = await db
      .select({ id: cashShifts.id })
      .from(cashShifts)
      .where(
        and(
          eq(cashShifts.registerId, paidIn.registerId),
          eq(cashShifts.status, "active"),
        ),
      )
      .limit(1);
    if (sameRegisterOpen) return sameRegisterOpen.id;
  }

  const open = await db
    .select({ id: cashShifts.id, registerId: cashShifts.registerId })
    .from(cashShifts)
    .innerJoin(cashRegisters, eq(cashShifts.registerId, cashRegisters.id))
    .where(
      and(
        eq(cashRegisters.restaurantId, input.restaurantId),
        eq(cashShifts.status, "active"),
      ),
    );
  if (open.length === 0) return undefined;
  return (
    open.find((shift) => shift.registerId === paidIn?.registerId) ??
    (open.length === 1 ? open[0] : undefined)
  )?.id;
}

/**
 * Reverse the till entries PaymentService posted for this payment and record
 * the register on the refund. Every write requires the shift to still be
 * active at commit. Must run after the refund_transactions insert.
 */
async function prepareDrawerRefundWrites(
  db: ReturnType<typeof drizzle>,
  input: {
    /** The shift that took the payment. */
    shiftId: string;
    restaurantId: string;
    orderId: string;
    transactionId: string;
    marketCheckoutId?: string;
    refundId: string;
    refundAmountCents: number;
    description: string;
    /** Null when no member of staff cancelled: the shift's operator is used. */
    recordedBy: string | null;
    now: number;
  },
): Promise<BatchItem<"sqlite">[]> {
  const refundShiftId = await findRefundShift(db, input);
  if (!refundShiftId) return [];

  const saleMatch = input.marketCheckoutId
    ? sql`(json_extract(${cashMovements.metadata}, '$.paymentId') = ${input.transactionId} OR json_extract(${cashMovements.metadata}, '$.marketCheckoutId') = ${input.marketCheckoutId})`
    : sql`json_extract(${cashMovements.metadata}, '$.paymentId') = ${input.transactionId}`;

  const [[sale], [returned], [reversed]] = await Promise.all([
    db
      .select({ amountCents: cashMovements.amountCents })
      .from(cashMovements)
      .where(
        and(
          eq(cashMovements.shiftId, input.shiftId),
          eq(cashMovements.type, "sale"),
          saleMatch,
        ),
      )
      .limit(1),
    // Cash a POS refund already took out of the drawer for this order.
    db
      .select({
        cashCents: sql<number>`COALESCE(SUM(${refunds.refundAmountCents}), 0)`,
      })
      .from(refunds)
      .where(
        and(
          eq(refunds.originalOrderId, input.orderId),
          eq(refunds.refundMethod, "cash"),
          eq(refunds.status, "completed"),
        ),
      ),
    // Cash an earlier refund through this function took out (negative rows).
    db
      .select({
        cashCents: sql<number>`COALESCE(SUM(-${cashMovements.amountCents}), 0)`,
      })
      .from(cashMovements)
      .where(
        and(
          // Any shift: an earlier part may have been refunded on another day.
          inArray(
            cashMovements.registerId,
            db
              .select({ id: cashRegisters.id })
              .from(cashRegisters)
              .where(eq(cashRegisters.restaurantId, input.restaurantId)),
          ),
          eq(cashMovements.type, "refund"),
          sql`json_extract(${cashMovements.metadata}, '$.paymentId') = ${input.transactionId}`,
        ),
      ),
  ]);
  // Only the cash part of a split payment went into the drawer.
  // ponytail: a partial refund of a split payment is taken as cash first; ask
  // staff for the method if shops need to return the card part first.
  const cashCents = Math.min(
    input.refundAmountCents,
    Math.max(
      0,
      (sale?.amountCents ?? 0) -
        (returned?.cashCents ?? 0) -
        (reversed?.cashCents ?? 0),
    ),
  );
  const activeShift = and(
    eq(cashShifts.id, refundShiftId),
    eq(cashShifts.status, "active"),
  );

  const writes: BatchItem<"sqlite">[] = [
    db
      .update(cashShifts)
      .set({
        totalRefundsCents: sql`COALESCE(${cashShifts.totalRefundsCents}, 0) + ${input.refundAmountCents}`,
      })
      .where(activeShift),
    db
      .update(refundTransactions)
      .set({
        registerId: sql`(${db
          .select({ registerId: cashShifts.registerId })
          .from(cashShifts)
          .where(activeShift)})`,
      })
      .where(eq(refundTransactions.refundId, input.refundId)),
  ];
  if (cashCents > 0) {
    writes.push(
      db.insert(cashMovements).select(
        db
          .select({
            id: sql<string>`${generateUUID()}`.as("id"),
            shiftId: cashShifts.id,
            registerId: cashShifts.registerId,
            type: sql<string>`'refund'`.as("type"),
            // Negative: money leaving the drawer.
            amountCents: sql<number>`${-cashCents}`.as("amount_cents"),
            description:
              sql<string>`${`${input.description} - ${input.refundId}`}`.as(
                "description",
              ),
            referenceId: sql<null>`NULL`.as("reference_id"),
            referenceType: sql<string>`'refund'`.as("reference_type"),
            paymentMethod: sql<string>`'cash'`.as("payment_method"),
            denominationBreakdown: sql<string>`'{}'`.as(
              "denomination_breakdown",
            ),
            recordedBy:
              sql<string>`${input.recordedBy ?? cashShifts.operatorId}`.as(
                "recorded_by",
              ),
            approvedBy: sql<null>`NULL`.as("approved_by"),
            approvalStatus: sql<string>`'approved'`.as("approval_status"),
            receiptNumber: sql<null>`NULL`.as("receipt_number"),
            metadata: sql<string>`${JSON.stringify({
              orderId: input.orderId,
              paymentId: input.transactionId,
              refundId: input.refundId,
            })}`.as("metadata"),
            createdAt: sql<Date>`${input.now}`.as("created_at_ms"),
          })
          .from(cashShifts)
          .where(activeShift),
      ),
    );
  }
  return writes;
}

/** The payment-side record of one refund, for use inside a guarded batch. */
function prepareRefundLedgerWrites(
  env: Env,
  db: ReturnType<typeof drizzle>,
  data: {
    refundId: string;
    transactionId: string;
    order: {
      id: string;
      restaurantId: string;
      paymentMethod: string | null;
      paymentStatus: string | null;
    };
    collectedCents: number;
    refundAmountCents: number;
    paymentStatus: "refunded" | "partial_refunded";
    reason?: string;
    now: number;
  },
): BatchItem<"sqlite">[] {
  const { order, now } = data;
  const timestamp = new Date(now);
  return [
    preparePaymentLedgerForRefund(db, {
      transactionId: data.transactionId,
      orderId: order.id,
      restaurantId: order.restaurantId,
      amountCents: data.collectedCents,
      paymentMethod: order.paymentMethod ?? "unknown",
      status: toLedgerPaymentStatus(order.paymentStatus),
      now,
    }),
    db
      .update(paymentTransactions)
      .set({ status: data.paymentStatus, updatedAt: timestamp })
      .where(eq(paymentTransactions.transactionId, data.transactionId)),
    db.insert(refundTransactions).values({
      refundId: data.refundId,
      paymentTransactionId: data.transactionId,
      orderId: order.id,
      restaurantId: order.restaurantId,
      amountCents: data.refundAmountCents,
      reason: data.reason ?? null,
      status: "completed",
      createdAt: timestamp,
      updatedAt: timestamp,
      completedAt: timestamp,
    }),
    new PaymentAuditService(env.DB).buildAppendQuery(db, {
      restaurantId: order.restaurantId,
      paymentTransactionId: data.transactionId,
      eventType: PAYMENT_AUDIT_EVENT_TYPES.REFUND,
      provider: order.paymentMethod ?? "internal",
      amount: data.refundAmountCents,
      rawPayload: {
        refundId: data.refundId,
        orderId: order.id,
        reason: data.reason ?? null,
        paymentStatus: data.paymentStatus,
      },
      occurredAtMs: now,
    }),
  ];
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

function assertAuthenticatedRefundUser<T>(
  user: T | undefined,
): asserts user is T {
  if (!user) {
    throw new ApiError("UNAUTHENTICATED", "Authentication required", 403);
  }
}

function assertRefundAccess(
  user: Pick<AuthUser, "role" | "restaurantId">,
  restaurantId: string,
) {
  // Not cashiers: theirs is the till refund, which waits for an owner's
  // approval (RefundService). Settling one here would let them balance the
  // drawer for cash they kept.
  if (![0, 1].includes(user.role)) {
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
