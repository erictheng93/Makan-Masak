/**
 * 退款管理服務
 */

import { drizzle } from "drizzle-orm/d1";
import { ZodError } from "zod";
import { eq, and, desc, sql, inArray, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  refunds,
  orders,
  cashMovements,
  cashRegisters,
  cashShifts,
  paymentTransactions,
  users,
  BusinessTimezoneResolver,
  amountFromCents,
  businessNumber,
  dateFromUnixMs,
  orderStatusAuditEntry,
  recordAudit,
  sumMoneyAmount,
} from "@makanmasak/database";
import type { Refund, ProcessRefundRequest } from "../types";
import { processRefundSchema } from "../schemas";
import { toRequiredCents } from "../../../shared/utils/money";
import { generateUUID, isCurrencyAlignedCents } from "@makanmasak/utils";
import { resolveRestaurantCurrency } from "../../../shared/utils/restaurant-currency";
import {
  isNoChangeAbort,
  prepareAbortIfNoChange,
} from "../../payments/services/refundPayment";
import {
  MARKET_REFUND_UNASSIGNED_CODE,
  MARKET_REFUND_UNASSIGNED_MESSAGE,
  marketRefundHeldCents,
  orderHasNoHeldMarketRefund,
} from "../../market-checkouts/services/MarketCheckoutRefundHold";

// K6 release gate: refunds issued while a shift is already closed must not
// mutate the closed ledger totals or post a live cash movement. Instead the
// refund row itself acts as the adjustment/credit-note and the response
// signals `ledgerMutation: false` so the caller can verify the invariant.
type PostCloseRefundResult = Refund & {
  refundId: string;
  adjustmentId: string;
  ledgerMutation: false;
};
type LiveRefundResult = Refund & {
  refundId: string;
  ledgerMutation: true;
};
type PendingApprovalRefundResult = Refund & {
  refundId: string;
  ledgerMutation: false;
  approvalRequired: true;
};
type RefundResult =
  | PostCloseRefundResult
  | LiveRefundResult
  | PendingApprovalRefundResult;

export interface ProcessPosRefundOptions {
  /**
   * Cashiers create an auditable processing record.  They never settle a
   * refund or alter the drawer/order ledger themselves; Admin/Owner approval
   * performs that finalisation through `approveRefund`.
   */
  requireApproval?: boolean;
}

export interface RefundCompletionAlert {
  title: string;
  message: string;
  severity: "error" | "critical";
  metadata: Record<string, unknown>;
}

export interface RefundServiceOptions {
  alertSink?: (alert: RefundCompletionAlert) => Promise<void> | void;
}

/**
 * `orders.payment_status` 是無約束 TEXT，值域只靠寫入端自律，所以這裡列的是
 * 實際會被寫進去、且代表「錢已經收到過」的值，而不是某個 enum：
 *
 * - "completed"：PaymentService 收款成功寫入的 canonical OrderPaymentStatus。
 * - "paid"：#311 修正前寫進去的舊值，正式環境仍有存量資料。
 * - "partial_refunded"：退款流程自己寫回的狀態。部分退款會連續發生，超額由
 *   可退款額度守門擋掉。已全額退款（"refunded"）一律拒絕。
 *
 * 其餘一律拒絕——"pending"、"failed"、NULL，以及任何漂進這個欄位的未知字串。
 * 與 PaymentService 的 isAlreadyFinalized 用同一組值；那邊拿來擋重複收款，
 * 這邊拿來擋「還沒收到錢就退錢」。
 */
const REFUNDABLE_PAYMENT_STATUSES: readonly string[] = [
  "completed",
  "paid",
  "partial_refunded",
];

const EXCEEDS_REFUNDABLE = "退款金額超過可退款額度";

export class RefundService {
  private db;
  private readonly d1: D1Database;
  private businessTimezone;
  private readonly alertSink?: RefundServiceOptions["alertSink"];

  constructor(d1: D1Database, options: RefundServiceOptions = {}) {
    this.d1 = d1;
    this.db = drizzle(d1);
    this.businessTimezone = new BusinessTimezoneResolver(this.db);
    this.alertSink = options.alertSink;
  }

  /**
   * 處理退款
   */
  async processRefund(
    data: ProcessRefundRequest,
    registerId: string,
    processedBy: string,
    shiftId?: string,
    options: ProcessPosRefundOptions = {},
  ): Promise<{
    success: boolean;
    data?: RefundResult;
    error?: string;
    code?: string;
  }> {
    try {
      const validatedData = processRefundSchema.parse(data);

      // 檢查原訂單
      const [originalOrder] = await this.db
        .select()
        .from(orders)
        .where(eq(orders.id, validatedData.originalOrderId))
        .limit(1);

      if (!originalOrder) {
        return {
          success: false,
          error: "原訂單不存在",
          code: "ORDER_NOT_FOUND",
        };
      }

      if (originalOrder.paymentStatus === "refunded") {
        return {
          success: false,
          error: "訂單已全額退款",
          code: "ORDER_ALREADY_REFUNDED",
        };
      }

      // 檢查訂單是否已收款。未付款的訂單退款等於憑空付錢出去：現金退款還會
      // 直接從錢櫃扣出一筆 cash_movement。
      if (
        !REFUNDABLE_PAYMENT_STATUSES.includes(originalOrder.paymentStatus ?? "")
      ) {
        return {
          success: false,
          error: "訂單尚未付款，無法退款",
          code: "PAYMENT_NOT_REFUNDABLE",
        };
      }

      // 上限是「實際收到的錢」（MYR 現金進位後可能比訂單金額多 2 sen, #405），
      // 扣掉已退的（含 /payments/refund）與仍待審核的 POS 退款。
      const originalAmountCents = originalOrder.totalAmountCents ?? 0;
      const { collectedCents, heldCents } =
        await this.collectedPayment(originalOrder);
      if (heldCents > 0) {
        return {
          success: false,
          error: MARKET_REFUND_UNASSIGNED_MESSAGE,
          code: MARKET_REFUND_UNASSIGNED_CODE,
        };
      }
      const refundAmountCents = toRequiredCents(validatedData.refundAmount);
      if (refundAmountCents > collectedCents) {
        return {
          success: false,
          error: "退款金額不能超過原訂單金額",
          code: "REFUND_AMOUNT_EXCEEDS_PAYMENT",
        };
      }

      // Completed POS refunds are already in orders.refund_amount_cents.
      const [pendingRefunds] = await this.db
        .select({
          totalRefunded: sumMoneyAmount(refunds.refundAmountCents),
        })
        .from(refunds)
        .where(
          and(
            eq(refunds.originalOrderId, validatedData.originalOrderId),
            eq(refunds.status, "processing"),
          ),
        );

      const remainingCents =
        collectedCents -
        (originalOrder.refundAmountCents ?? 0) -
        toRequiredCents(pendingRefunds?.totalRefunded || 0);
      if (refundAmountCents > remainingCents) {
        return {
          success: false,
          error: EXCEEDS_REFUNDABLE,
          code: "REFUND_AMOUNT_EXCEEDS_PAYMENT",
        };
      }

      // Refunding exactly what is left stays possible even when it is off-step.
      if (refundAmountCents !== remainingCents) {
        const currency = await resolveRestaurantCurrency(
          this.d1,
          originalOrder.restaurantId,
        );
        if (!isCurrencyAlignedCents(refundAmountCents, currency)) {
          return {
            success: false,
            error: `退款金額不符合 ${currency} 的最小單位`,
            code: "CURRENCY_PRECISION",
          };
        }
      }

      // K6: detect post-close adjustment by looking up the referenced shift.
      // Only an explicitly closed shift triggers the no-ledger-mutation path;
      // active/suspended/unknown shifts fall through to the normal refund flow.
      let isPostClose = false;
      if (shiftId) {
        const [shift] = await this.db
          .select({ status: cashShifts.status })
          .from(cashShifts)
          .where(eq(cashShifts.id, shiftId))
          .limit(1);
        isPostClose = shift?.status === "closed";
      }

      const refundId = generateUUID();
      const refundNumber = businessNumber("RF");

      const processedAt = new Date();
      const refundRow = {
        id: refundId,
        originalOrderId: validatedData.originalOrderId,
        registerId,
        shiftId: shiftId || null,
        refundNumber,
        refundType: validatedData.refundType,
        originalAmountCents,
        refundAmountCents,
        refundMethod: validatedData.refundMethod,
        reasonCode: validatedData.reasonCode,
        reasonDescription: validatedData.reasonDescription || null,
        itemsRefunded: JSON.stringify(validatedData.itemsRefunded || []),
        processedBy,
        customerSignature: validatedData.customerSignature || null,
        metadata: JSON.stringify({
          ...(isPostClose ? { postCloseAdjustment: true } : {}),
          ...(options.requireApproval ? { approvalRequired: true } : {}),
        }),
        processedAt,
      };

      // The reads above only produce friendly errors. This condition, inside
      // the batch, is what holds under concurrent refunds.
      const withinCeiling = and(
        eq(orders.id, validatedData.originalOrderId),
        inArray(orders.paymentStatus, [...REFUNDABLE_PAYMENT_STATUSES]),
        sql`COALESCE(${orders.refundAmountCents}, 0) + (SELECT COALESCE(SUM(${refunds.refundAmountCents}), 0) FROM ${refunds} WHERE ${refunds.originalOrderId} = ${validatedData.originalOrderId} AND ${refunds.status} = 'processing') + ${refundAmountCents} <= ${collectedCents}`,
        orderHasNoHeldMarketRefund,
      );
      const abortIfRefused = prepareAbortIfNoChange(
        this.db,
        originalOrder.restaurantId,
      ) as BatchItem<"sqlite">;

      let writeStatements: BatchItem<"sqlite">[];
      if (options.requireApproval) {
        // A cashier's refund stays `processing` until an Admin/Owner approves
        // it; it moves neither cash nor order balances. The order update is a
        // no-op that only asserts the ceiling.
        writeStatements = [
          this.db
            .update(orders)
            .set({ updatedAt: sql`${orders.updatedAt}` })
            .where(withinCeiling),
          abortIfRefused,
          this.db
            .insert(refunds)
            .values({ ...refundRow, status: "processing" }),
        ];
      } else {
        // Owner/Admin refunds settle here: the refund row, order totals, shift
        // total and drawer movement commit together or not at all.
        writeStatements = [
          this.buildOrderRefundUpdate(
            refundAmountCents,
            collectedCents,
            processedAt,
            withinCeiling,
          ),
          abortIfRefused,
          this.db.insert(refunds).values({
            ...refundRow,
            status: "completed",
            completedAt: processedAt,
          }),
        ];
        // Closed shifts must not mutate the reconciled ledger; the refund row
        // itself serves as the adjustment record.
        if (shiftId && !isPostClose) {
          if (validatedData.refundMethod === "cash") {
            writeStatements.push(
              this.buildCashMovementInsert(shiftId, registerId, {
                type: "refund",
                amountCents: -refundAmountCents, // 負數表示流出
                description: `退款 - ${refundNumber}`,
                recordedBy: processedBy,
                referenceId: undefined,
                referenceType: "refund",
              }),
            );
          }
          writeStatements.push(
            this.buildShiftRefundUpdate(shiftId, refundAmountCents),
          );
        }
      }

      try {
        const [updated] = await this.db.batch(
          writeStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
        );
        if (!options.requireApproval) {
          await this.auditOrderRefund(
            originalOrder,
            updated,
            refundId,
            processedBy,
          );
        }
      } catch (error) {
        if (isNoChangeAbort(error)) {
          return {
            success: false,
            error: EXCEEDS_REFUNDABLE,
            code: "REFUND_AMOUNT_EXCEEDS_PAYMENT",
          };
        }
        if (!options.requireApproval) {
          await this.alertRefundCompletionFailure(refundId, error);
        }
        throw error;
      }

      const [refund] = await this.db
        .select()
        .from(refunds)
        .where(eq(refunds.id, refundId))
        .limit(1);

      const base = {
        ...refund,
        originalAmount: amountFromCents(refund.originalAmountCents) ?? 0,
        refundAmount: amountFromCents(refund.refundAmountCents) ?? 0,
        itemsRefunded: JSON.parse((refund.itemsRefunded as string) || "[]"),
        metadata: JSON.parse((refund.metadata as string) || "{}"),
        refundId: refund.id,
      };

      return {
        success: true,
        data: (options.requireApproval
          ? {
              ...base,
              ledgerMutation: false,
              approvalRequired: true,
            }
          : isPostClose
            ? {
                ...base,
                adjustmentId: refund.id,
                ledgerMutation: false,
              }
            : {
                ...base,
                ledgerMutation: true,
              }) as RefundResult,
      };
    } catch (error) {
      // Bad input is the caller's mistake, not a server fault: say which field
      // instead of returning ZodError's JSON dump, and keep it out of error logs.
      if (error instanceof ZodError) {
        return {
          success: false,
          error: error.issues.map((issue) => issue.message).join("; "),
        };
      }
      console.error("處理退款失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "處理退款失敗",
      };
    }
  }

  /**
   * 獲取退款記錄
   */
  async getRefunds(
    registerId: string,
    options?: {
      startDate?: string;
      endDate?: string;
      status?: string;
      orderId?: string;
      page?: number;
      limit?: number;
    },
  ): Promise<{
    success: boolean;
    data?: {
      refunds: (typeof refunds.$inferSelect & {
        itemsRefunded: unknown;
        metadata: unknown;
      })[];
      pagination: { page: number; limit: number; hasMore: boolean };
    };
    error?: string;
  }> {
    try {
      const {
        startDate,
        endDate,
        status,
        orderId,
        page = 1,
        limit = 20,
      } = options || {};
      const offset = (page - 1) * limit;

      const conditions: SQL[] = [eq(refunds.registerId, registerId)];

      // Calendar-day bounds are the operator's days, so they are cut at the
      // register's own midnight rather than a fixed +8 (#329).
      const offsetMinutes =
        await this.businessTimezone.offsetMinutesForCashRegister(registerId);

      if (startDate) {
        conditions.push(
          sql`${dateFromUnixMs(refunds.processedAt, offsetMinutes)} >= ${startDate}`,
        );
      }

      if (endDate) {
        conditions.push(
          sql`${dateFromUnixMs(refunds.processedAt, offsetMinutes)} <= ${endDate}`,
        );
      }

      if (status) {
        conditions.push(eq(refunds.status, status));
      }

      if (orderId) {
        conditions.push(eq(refunds.originalOrderId, orderId));
      }

      const refundList = await this.db
        .select()
        .from(refunds)
        .where(and(...conditions))
        .orderBy(desc(refunds.processedAt))
        .limit(limit)
        .offset(offset);

      return {
        success: true,
        data: {
          refunds: refundList.map((refund: typeof refunds.$inferSelect) => ({
            ...refund,
            itemsRefunded: JSON.parse((refund.itemsRefunded as string) || "[]"),
            metadata: JSON.parse((refund.metadata as string) || "{}"),
          })),
          pagination: {
            page,
            limit,
            hasMore: refundList.length === limit,
          },
        },
      };
    } catch (error) {
      console.error("獲取退款記錄失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "獲取退款記錄失敗",
      };
    }
  }

  /** Refunds waiting for an Admin/Owner, across every register of the shop. */
  async getPendingRefunds(restaurantId: string) {
    const rows = await this.db
      .select({
        id: refunds.id,
        orderNumber: orders.orderNumber,
        amountCents: refunds.refundAmountCents,
        refundMethod: refunds.refundMethod,
        reasonCode: refunds.reasonCode,
        reasonDescription: refunds.reasonDescription,
        requestedByName: users.fullName,
        requestedByUsername: users.username,
        requestedAt: refunds.processedAt,
        shiftStatus: cashShifts.status,
        registerName: cashRegisters.name,
      })
      .from(refunds)
      .innerJoin(orders, eq(refunds.originalOrderId, orders.id))
      .leftJoin(users, eq(refunds.processedBy, users.id))
      .leftJoin(cashShifts, eq(refunds.shiftId, cashShifts.id))
      .leftJoin(cashRegisters, eq(refunds.registerId, cashRegisters.id))
      .where(
        and(
          eq(orders.restaurantId, restaurantId),
          eq(refunds.status, "processing"),
        ),
      )
      .orderBy(refunds.processedAt)
      .limit(100);

    return rows.map(
      ({ amountCents, requestedByName, requestedByUsername, ...row }) => ({
        ...row,
        amount: amountFromCents(amountCents) ?? 0,
        requestedBy: requestedByName || requestedByUsername || "",
        shiftClosed: row.shiftStatus === "closed",
      }),
    );
  }

  /**
   * 獲取退款詳情
   */
  async getRefundDetail(refundId: string): Promise<{
    success: boolean;
    data?: typeof refunds.$inferSelect & {
      itemsRefunded: unknown;
      metadata: unknown;
    };
    error?: string;
  }> {
    try {
      const [refund] = await this.db
        .select()
        .from(refunds)
        .where(eq(refunds.id, refundId))
        .limit(1);

      if (!refund) {
        return {
          success: false,
          error: "退款記錄不存在",
        };
      }

      return {
        success: true,
        data: {
          ...refund,
          itemsRefunded: JSON.parse((refund.itemsRefunded as string) || "[]"),
          metadata: JSON.parse((refund.metadata as string) || "{}"),
        },
      };
    } catch (error) {
      console.error("獲取退款詳情失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "獲取退款詳情失敗",
      };
    }
  }

  /**
   * 取消退款
   */
  async cancelRefund(
    refundId: string,
    cancelledBy: string,
    reason?: string,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const metadata = reason
        ? JSON.stringify({ cancellation_reason: reason })
        : "{}";

      await this.db
        .update(refunds)
        .set({
          status: "cancelled",
          metadata,
          approvedBy: cancelledBy,
        })
        .where(
          and(
            eq(refunds.id, refundId),
            inArray(refunds.status, ["pending", "processing"]),
          ),
        );

      return { success: true };
    } catch (error) {
      console.error("取消退款失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "取消退款失敗",
      };
    }
  }

  /**
   * 審核退款
   */
  async approveRefund(
    refundId: string,
    approvedBy: string,
  ): Promise<{ success: boolean; error?: string; code?: string }> {
    try {
      // New POS refunds settle synchronously. This endpoint remains the
      // Admin/Owner-only finaliser for a cashier's `processing` refund (and
      // recovery path for legacy processing rows).
      return await this.completeRefund(refundId, approvedBy);
    } catch (error) {
      console.error("審核退款失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "審核退款失敗",
      };
    }
  }

  /**
   * 拒絕退款
   */
  async rejectRefund(
    refundId: string,
    rejectedBy: string,
    reason?: string,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const metadata = reason
        ? JSON.stringify({ rejection_reason: reason })
        : "{}";

      await this.db
        .update(refunds)
        .set({
          status: "failed",
          approvedBy: rejectedBy,
          metadata,
        })
        .where(and(eq(refunds.id, refundId), eq(refunds.status, "processing")));

      return { success: true };
    } catch (error) {
      console.error("拒絕退款失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "拒絕退款失敗",
      };
    }
  }

  /**
   * 記錄現金流動
   */
  private buildCashMovementInsert(
    shiftId: string,
    registerId: string,
    movement: {
      type: string;
      amountCents: number;
      description: string;
      recordedBy: string;
      referenceId?: number;
      referenceType?: string;
    },
  ): BatchItem<"sqlite"> {
    const movementId = generateUUID();
    const now = new Date();

    return this.db.insert(cashMovements).values({
      id: movementId,
      shiftId,
      registerId,
      type: movement.type,
      amountCents: movement.amountCents,
      description: movement.description,
      referenceId: movement.referenceId || null,
      referenceType: movement.referenceType || null,
      denominationBreakdown: "{}",
      recordedBy: movement.recordedBy,
      approvalStatus: "approved",
      metadata: "{}",
      createdAt: now,
    });
  }

  /**
   * What the order's payment actually took, else the order total, and any
   * market refund still waiting for a vendor to be named.
   */
  private async collectedPayment(order: {
    paymentTransactionId: string | null;
    totalAmountCents: number | null;
  }): Promise<{ collectedCents: number; heldCents: number }> {
    if (order.paymentTransactionId) {
      const [payment] = await this.db
        .select({
          amountCents: paymentTransactions.amountCents,
          heldCents: marketRefundHeldCents,
        })
        .from(paymentTransactions)
        .where(
          eq(paymentTransactions.transactionId, order.paymentTransactionId),
        )
        .limit(1);
      if (payment?.amountCents != null) {
        return {
          collectedCents: payment.amountCents,
          heldCents: payment.heldCents ?? 0,
        };
      }
    }
    return { collectedCents: order.totalAmountCents ?? 0, heldCents: 0 };
  }

  private buildOrderRefundUpdate(
    refundAmountCents: number,
    collectedCents: number,
    now: Date,
    where: SQL | undefined,
  ): BatchItem<"sqlite"> {
    const nextRefundTotalCents = sql<number>`COALESCE(${orders.refundAmountCents}, 0) + ${refundAmountCents}`;
    const isFullyRefunded = sql<boolean>`${nextRefundTotalCents} >= ${collectedCents}`;

    return this.db
      .update(orders)
      .set({
        refundAmountCents: nextRefundTotalCents,
        paymentStatus: sql`CASE WHEN ${isFullyRefunded} THEN 'refunded' ELSE 'partial_refunded' END`,
        status: sql`CASE WHEN ${isFullyRefunded} THEN 'refunded' ELSE ${orders.status} END`,
        updatedAt: now,
      })
      .where(where)
      .returning({ status: orders.status });
  }

  /** `updated` is what `buildOrderRefundUpdate` returned from the batch. */
  private async auditOrderRefund(
    order: { id: string; restaurantId: string; status: string },
    updated: unknown,
    refundId: string,
    userId: string,
  ): Promise<void> {
    const status = (updated as Array<{ status: string }> | undefined)?.[0]
      ?.status;
    if (!status || status === order.status) return;
    await recordAudit(this.db, [
      orderStatusAuditEntry({
        orderId: order.id,
        restaurantId: order.restaurantId,
        from: order.status,
        to: status,
        userId,
        metadata: { refundId },
      }),
    ]);
  }

  private buildShiftRefundUpdate(
    shiftId: string,
    refundAmountCents: number,
  ): BatchItem<"sqlite"> {
    // A refund against a closed shift is an adjustment note only. It must
    // never rewrite the already-reconciled closed ledger.
    return this.db
      .update(cashShifts)
      .set({
        totalRefundsCents: sql`COALESCE(${cashShifts.totalRefundsCents}, 0) + ${refundAmountCents}`,
      })
      .where(and(eq(cashShifts.id, shiftId), eq(cashShifts.status, "active")));
  }

  /**
   * Finalise a `processing` refund. The status transition and all its effects
   * are one batch: on failure nothing changes and the row stays `processing`,
   * so it can be approved again or rejected. A replay changes nothing.
   */
  private async completeRefund(
    refundId: string,
    approvedBy: string,
  ): Promise<{ success: boolean; error?: string; code?: string }> {
    const refund = await this.findRefund(refundId);
    if (!refund) {
      return { success: false, error: "退款記錄不存在" };
    }
    if (refund.status !== "processing") {
      return replayResult(refund.status);
    }

    try {
      const [order] = await this.db
        .select()
        .from(orders)
        .where(eq(orders.id, refund.originalOrderId))
        .limit(1);
      if (!order) {
        return { success: false, error: "原訂單不存在" };
      }

      const metadata = parseRefundMetadata(refund.metadata);
      const refundAmountCents = refund.refundAmountCents ?? 0;
      const { collectedCents, heldCents } = await this.collectedPayment(order);
      if (heldCents > 0) {
        return {
          success: false,
          error: MARKET_REFUND_UNASSIGNED_MESSAGE,
          code: MARKET_REFUND_UNASSIGNED_CODE,
        };
      }
      const completedAt = new Date();

      let targetShiftId = refund.shiftId;
      let shouldRecordCashMovement = false;
      if (
        metadata.approvalRequired === true &&
        metadata.postCloseAdjustment !== true &&
        refund.refundMethod === "cash"
      ) {
        let activeShiftId: string | null = null;
        if (refund.shiftId) {
          const [shift] = await this.db
            .select({ id: cashShifts.id, status: cashShifts.status })
            .from(cashShifts)
            .where(eq(cashShifts.id, refund.shiftId))
            .limit(1);
          if (shift?.status === "active") {
            activeShiftId = refund.shiftId;
          }
        }
        if (!activeShiftId) {
          const [currentShift] = await this.db
            .select({ id: cashShifts.id })
            .from(cashShifts)
            .where(
              and(
                eq(cashShifts.registerId, refund.registerId),
                eq(cashShifts.status, "active"),
              ),
            )
            .limit(1);
          activeShiftId = currentShift?.id ?? null;
        }
        if (!activeShiftId) {
          return {
            success: false,
            error: "目前沒有開啟中的班次，無法核准現金退款，請先開班後再核准",
            code: "SHIFT_REQUIRED",
          };
        }
        targetShiftId = activeShiftId;
        shouldRecordCashMovement = true;
      }

      const statements: BatchItem<"sqlite">[] = [
        this.buildOrderRefundUpdate(
          refundAmountCents,
          collectedCents,
          completedAt,
          and(
            eq(orders.id, refund.originalOrderId),
            inArray(orders.paymentStatus, [...REFUNDABLE_PAYMENT_STATUSES]),
            sql`EXISTS (SELECT 1 FROM ${refunds} WHERE ${refunds.id} = ${refundId} AND ${refunds.status} = 'processing')`,
            sql`COALESCE(${orders.refundAmountCents}, 0) + ${refundAmountCents} <= ${collectedCents}`,
            orderHasNoHeldMarketRefund,
          ),
        ),
        prepareAbortIfNoChange(
          this.db,
          order.restaurantId,
        ) as BatchItem<"sqlite">,
        this.db
          .update(refunds)
          .set({
            status: "completed",
            completedAt,
            approvedBy,
            ...(targetShiftId && targetShiftId !== refund.shiftId
              ? { shiftId: targetShiftId }
              : {}),
          })
          .where(
            and(eq(refunds.id, refundId), eq(refunds.status, "processing")),
          ),
      ];

      if (targetShiftId) {
        statements.push(
          this.buildShiftRefundUpdate(targetShiftId, refundAmountCents),
        );
        // A cashier has not handed out cash while the record awaits approval,
        // so the drawer movement is posted now. Legacy processing rows do not
        // carry `approvalRequired` and already have theirs.
        if (shouldRecordCashMovement) {
          statements.push(
            this.buildCashMovementInsert(targetShiftId, refund.registerId, {
              type: "refund",
              amountCents: -refundAmountCents,
              description: `退款 - 待審核 ${refundId}`,
              recordedBy: approvedBy,
              referenceId: undefined,
              referenceType: "refund",
            }),
          );
        }
      }

      const [updated] = await this.db.batch(
        statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
      );
      await this.auditOrderRefund(order, updated, refundId, approvedBy);
      return { success: true };
    } catch (error) {
      if (isNoChangeAbort(error)) {
        // Either a concurrent approval won, or the ceiling is used up.
        const current = await this.findRefund(refundId);
        return current && current.status !== "processing"
          ? replayResult(current.status)
          : { success: false, error: EXCEEDS_REFUNDABLE };
      }
      await this.alertRefundCompletionFailure(refundId, error);
      throw error;
    }
  }

  private async findRefund(refundId: string) {
    const [refund] = await this.db
      .select()
      .from(refunds)
      .where(eq(refunds.id, refundId))
      .limit(1);
    return refund;
  }

  private async alertRefundCompletionFailure(
    refundId: string,
    completionError: unknown,
  ): Promise<void> {
    if (!this.alertSink) {
      return;
    }

    try {
      await this.alertSink({
        title: "Refund completion failed",
        message: "Refund completion failed; no ledger changes were committed.",
        severity: "error",
        metadata: {
          refundId,
          completionError: errorMessage(completionError),
        },
      });
    } catch (alertError) {
      console.error("Refund failure alert failed:", alertError);
    }
  }
}

function replayResult(status: string): { success: boolean; error?: string } {
  return status === "completed"
    ? { success: true }
    : { success: false, error: "退款記錄不是待審核狀態" };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseRefundMetadata(value: unknown): Record<string, unknown> {
  if (typeof value !== "string") return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
