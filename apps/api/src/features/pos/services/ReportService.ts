/**
 * 報表統計服務
 */

import { drizzle } from "drizzle-orm/d1";
import {
  eq,
  and,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  BusinessTimezoneResolver,
  cashShifts,
  cashRegisters,
  cashMovements,
  receipts,
  orders,
  paymentTransactions,
  marketCheckoutPayments,
  refunds,
  refundTransactions,
  orderItems,
  menuItems,
  shiftReports,
  amountFromCents,
  avgAbsMoneyAmount,
  avgMoneyAmount,
  businessDateRangeMs,
  dateFromUnixMs,
  netOrderRevenueCents,
  revenueRecognisedOrder,
  revenueReportableOrder,
  strftimeFromUnixMs,
  sumMoneyAmount,
} from "@makanmasak/database";
import { generateUUID } from "@makanmasak/utils";
import { ShiftService } from "./ShiftService";

export class ReportService {
  private db;
  private businessTimezone;

  constructor(private readonly d1: D1Database) {
    this.db = drizzle(d1);
    this.businessTimezone = new BusinessTimezoneResolver(this.db);
  }

  /**
   * 生成班次報表
   */
  async generateShiftReport(shiftId: string): Promise<{
    success: boolean;
    data?: Record<string, unknown>;
    error?: string;
  }> {
    try {
      // 獲取班次基本資訊。班次本身沒有 restaurant_id，餐廳歸屬只能經收銀機
      // (cash_shifts.register_id -> cash_registers.restaurant_id) 取得；下面
      // 的訂單統計一定要用它收斂，否則會把全平台的營收算進來。用 innerJoin：
      // 收銀機查不到就代表這個班次無法歸屬到任何餐廳，寧可當成不存在。
      const [shiftRow] = await this.db
        .select({
          shift: cashShifts,
          restaurantId: cashRegisters.restaurantId,
        })
        .from(cashShifts)
        .innerJoin(cashRegisters, eq(cashShifts.registerId, cashRegisters.id))
        .where(eq(cashShifts.id, shiftId))
        .limit(1);

      if (!shiftRow) {
        return {
          success: false,
          error: "班次不存在",
        };
      }

      const { shift, restaurantId } = shiftRow;

      // 獲取現金流動記錄
      const movements = await this.db
        .select()
        .from(cashMovements)
        .where(eq(cashMovements.shiftId, shiftId))
        .orderBy(cashMovements.createdAt);

      // 獲取收據記錄
      const [receiptStats] = await this.db
        .select({
          totalReceipts: sql<number>`COUNT(*)`,
          printedReceipts: sql<number>`COUNT(CASE WHEN ${receipts.printStatus} = 'printed' THEN 1 END)`,
        })
        .from(receipts)
        .where(eq(receipts.shiftId, shiftId));

      // 獲取訂單統計
      const startedAt = shift.startedAt;
      const endedAt = shift.endedAt || new Date();
      const startAmount = amountFromCents(shift.startAmountCents) ?? 0;
      const endAmount = amountFromCents(shift.endAmountCents) ?? 0;
      // 結班時才會把應有現金寫回班次列，在那之前欄位裡只有開班金額。
      const expectedAmount =
        amountFromCents(
          shift.status === "closed"
            ? shift.expectedAmountCents
            : await new ShiftService(this.d1).getExpectedCashCents(shift),
        ) ?? 0;
      const actualAmount = amountFromCents(shift.actualAmountCents) ?? 0;
      const differenceAmount =
        amountFromCents(shift.differenceAmountCents) ?? 0;
      const totalRefunds = amountFromCents(shift.totalRefundsCents) ?? 0;
      const cashSales = amountFromCents(shift.cashSalesCents) ?? 0;
      const cardSales = amountFromCents(shift.cardSalesCents) ?? 0;
      const digitalSales = amountFromCents(shift.digitalSalesCents) ?? 0;

      // 本班收到的款：一般 POS 收款把班次記在 metadata.pos.shiftId，市集收銀台
      // 記在 metadata 最外層。開班前下的單在本班收款也要算進來。
      // 每次重建：.limit() 會改到 builder 本身。
      const paidInShift = () =>
        this.db
          .select({ orderId: paymentTransactions.orderId })
          .from(paymentTransactions)
          .where(
            and(
              eq(paymentTransactions.restaurantId, restaurantId),
              gte(paymentTransactions.createdAt, startedAt),
              sql`COALESCE(json_extract(${paymentTransactions.metadata}, '$.pos.shiftId'), CASE WHEN json_extract(${paymentTransactions.metadata}, '$.source') = 'pos_market_checkout' THEN json_extract(${paymentTransactions.metadata}, '$.shiftId') END) = ${shiftId}`,
              inArray(paymentTransactions.status, [
                "paid",
                "refunded",
                "partial_refunded",
              ]),
            ),
          );
      // 舊資料沒有記班次：本班有銷售額卻連不到任何收款時，退回以下單時間認定。
      const [linkedPayment] = await paidInShift().limit(1);
      const isLegacyShift = !linkedPayment && (shift.totalSalesCents ?? 0) > 0;

      const [orderStats] = await this.db
        .select({
          totalOrders: sql<number>`COUNT(*)`,
          totalSales: sumMoneyAmount(orders.totalAmountCents),
          // 已全額退款的單不在 totalSales 裡，再減 totalRefunds 會扣兩次，
          // 所以淨額逐單計算。
          netSales: sumMoneyAmount(netOrderRevenueCents()),
          avgOrderValue: avgMoneyAmount(orders.totalAmountCents),
          cashOrders: sql<number>`COUNT(CASE WHEN ${orders.paymentMethod} = 'cash' THEN 1 END)`,
          cardOrders: sql<number>`COUNT(CASE WHEN ${orders.paymentMethod} = 'card' THEN 1 END)`,
          digitalOrders: sql<number>`COUNT(CASE WHEN ${orders.paymentMethod} = 'digital_wallet' THEN 1 END)`,
        })
        .from(orders)
        .where(
          and(
            // 沒有這條餐廳條件時，這份彙總是整個平台的營收、單量與付款組合。
            eq(orders.restaurantId, restaurantId),
            // created_at_ms 是 timestamp_ms 欄位，交給 gte/lte 由 Drizzle 把
            // Date 轉成整數毫秒。先前手寫 sql`${orders.createdAt} >= ${startedAt}`
            // 會把 Date 物件原封不動綁進去，D1 直接回 D1_TYPE_ERROR。
            // IN 子查詢讓分次付款的同一張單只算一次。
            isLegacyShift
              ? and(
                  gte(orders.createdAt, startedAt),
                  lte(orders.createdAt, endedAt),
                )
              : inArray(orders.id, paidInShift()),
            // 班次營收同樣只算收到錢的單，否則交班對帳會把沒結帳、
            // 已取消的單當成應收現金 (#354)。部分退款的單仍有收入。
            revenueReportableOrder(),
          ),
        );

      // 現金進位損益 (#405)。馬幣現金付款實收金額會進位到 5 sen，所以抽屜裡的
      // 現金本來就跟訂單總額差最多 2 sen 一筆。那筆差額有出處，不是短溢，
      // 所以這裡單獨加總 rounding_adjustment_cents 成一行，供對帳參考。
      // 班次的現金銷售記的就是進位後的實收金額，應有現金已經含這筆，不能再加。
      // 台幣與越南盾、以及所有電子支付的調整值恆為 0，這行就是 0。
      const [roundingStats] = await this.db
        .select({
          adjustmentCents: sql<number>`COALESCE(SUM(${paymentTransactions.roundingAdjustmentCents}), 0)`,
          roundedPayments: sql<number>`COUNT(CASE WHEN ${paymentTransactions.roundingAdjustmentCents} <> 0 THEN 1 END)`,
        })
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.restaurantId, restaurantId),
            gte(paymentTransactions.createdAt, startedAt),
            lte(paymentTransactions.createdAt, endedAt),
            // 只算真的收到的錢：pending / failed / cancelled 沒有進抽屜。
            // 後來退款的仍然算：收的當下那筆進位確實進了抽屜，退款本身是
            // 另一筆現金流動，由 totalRefunds 那條線處理。
            inArray(paymentTransactions.status, [
              "paid",
              "refunded",
              "partial_refunded",
            ]),
          ),
        );

      const cashRoundingAdjustment =
        amountFromCents(roundingStats?.adjustmentCents ?? 0) ?? 0;

      // 生成報表數據
      const reportData = {
        shift: {
          ...shift,
          duration: shift.endedAt
            ? Math.floor(
                (new Date(shift.endedAt).getTime() -
                  new Date(shift.startedAt).getTime()) /
                  60000,
              )
            : null,
        },
        summary: {
          startAmount,
          endAmount,
          totalSales: orderStats?.totalSales || 0,
          totalRefunds,
          netSales: orderStats?.netSales || 0,
          expectedAmount,
          // 進位損益自成一行，金額與筆數都留著，對帳時看得出它從哪來 (#405)。
          cashRoundingAdjustment,
          roundedCashPayments: roundingStats?.roundedPayments ?? 0,
          expectedCashAmount: expectedAmount,
          actualAmount,
          difference: differenceAmount,
          recordedDifference: differenceAmount,
        },
        breakdown: {
          cashSales,
          cardSales,
          digitalSales,
        },
        orderStats: {
          totalOrders: orderStats?.totalOrders || 0,
          avgOrderValue: orderStats?.avgOrderValue || 0,
          cashOrders: orderStats?.cashOrders || 0,
          cardOrders: orderStats?.cardOrders || 0,
          digitalOrders: orderStats?.digitalOrders || 0,
        },
        movements: movements.map(
          (movement: typeof cashMovements.$inferSelect) => ({
            ...movement,
            amount: amountFromCents(movement.amountCents) ?? 0,
            denominationBreakdown: JSON.parse(
              (movement.denominationBreakdown as string) || "{}",
            ),
            metadata: JSON.parse((movement.metadata as string) || "{}"),
          }),
        ),
        receipts: receiptStats || {
          totalReceipts: 0,
          printedReceipts: 0,
        },
      };

      // 保存報表
      const reportId = generateUUID();
      const generatedAt = new Date();
      await this.db.insert(shiftReports).values({
        id: reportId,
        shiftId,
        registerId: shift.registerId,
        operatorId: shift.operatorId,
        reportData: JSON.stringify(reportData),
        summaryData: JSON.stringify(reportData.summary),
        generatedAt,
      });

      return {
        success: true,
        data: {
          reportId,
          reportData,
        },
      };
    } catch (error) {
      console.error("生成班次報表失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "生成班次報表失敗",
      };
    }
  }

  /**
   * 獲取班次統計
   */
  async getShiftStats(
    restaurantId: string,
    dateRange?: { from: Date; to: Date },
  ): Promise<{
    success: boolean;
    data?: Record<string, unknown>;
    error?: string;
  }> {
    try {
      const conditions: SQL[] = [eq(cashRegisters.restaurantId, restaurantId)];

      if (dateRange) {
        conditions.push(
          sql`${cashShifts.startedAt} >= ${dateRange.from.toISOString()}`,
        );
        conditions.push(
          sql`${cashShifts.startedAt} <= ${dateRange.to.toISOString()}`,
        );
      }

      const [stats] = await this.db
        .select({
          totalShifts: sql<number>`COUNT(*)`,
          totalSales: sumMoneyAmount(cashShifts.totalSalesCents),
          totalRefunds: sumMoneyAmount(cashShifts.totalRefundsCents),
          avgSalesPerShift: avgMoneyAmount(cashShifts.totalSalesCents),
          totalCashSales: sumMoneyAmount(cashShifts.cashSalesCents),
          totalCardSales: sumMoneyAmount(cashShifts.cardSalesCents),
          totalDigitalSales: sumMoneyAmount(cashShifts.digitalSalesCents),
          closedShifts: sql<number>`COUNT(CASE WHEN ${cashShifts.status} = 'closed' THEN 1 END)`,
          avgCashDifference: avgAbsMoneyAmount(
            cashShifts.differenceAmountCents,
          ),
        })
        .from(cashShifts)
        .innerJoin(cashRegisters, eq(cashShifts.registerId, cashRegisters.id))
        .where(and(...conditions));

      return {
        success: true,
        data: stats,
      };
    } catch (error) {
      console.error("獲取班次統計失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "獲取班次統計失敗",
      };
    }
  }

  /**
   * 訂單頁退款與取消已付款訂單寫的是 refund_transactions，收銀台退款寫的是
   * refunds，同一筆退款只會在其中一張表，所以日報要兩邊相加。
   */
  private async getPaymentRefundStats(
    date: string,
    offset: number,
    scope: SQL,
  ) {
    const [stats] = await this.db
      .select({
        totalRefunds: sql<number>`COUNT(*)`,
        totalRefundCents: sql<number>`COALESCE(SUM(${refundTransactions.amountCents}), 0)`,
      })
      .from(refundTransactions)
      .innerJoin(
        paymentTransactions,
        eq(
          refundTransactions.paymentTransactionId,
          paymentTransactions.transactionId,
        ),
      )
      .where(
        and(
          scope,
          eq(refundTransactions.status, "completed"),
          gte(
            refundTransactions.completedAt,
            new Date(businessDateRangeMs(date, offset).startMs),
          ),
          lt(
            refundTransactions.completedAt,
            new Date(businessDateRangeMs(date, offset).endMs),
          ),
        ),
      );
    return stats;
  }

  /**
   * 獲取日營業報表
   */
  async getDailyReport(
    restaurantId: string,
    date?: string,
    registerId?: string,
  ): Promise<{
    success: boolean;
    data?: Record<string, unknown>;
    error?: string;
  }> {
    try {
      // `date` 是店家自己的日曆日，四段查詢必須切在同一個午夜，
      // 否則同一天的班次、訂單、退款會落在不同的日界上 (#329)。
      const offsetMinutes =
        await this.businessTimezone.offsetMinutes(restaurantId);

      date ??= new Date(Date.now() + offsetMinutes * 60_000)
        .toISOString()
        .slice(0, 10);

      const { startMs, endMs } = businessDateRangeMs(date, offsetMinutes);
      const dayStart = new Date(startMs);
      const dayEnd = new Date(endMs);

      // 獲取當日班次
      const shifts = await this.db
        .select()
        .from(cashShifts)
        .innerJoin(cashRegisters, eq(cashShifts.registerId, cashRegisters.id))
        .where(
          and(
            eq(cashRegisters.restaurantId, restaurantId),
            registerId ? eq(cashShifts.registerId, registerId) : undefined,
            registerId
              ? and(
                  lt(cashShifts.startedAt, dayEnd),
                  or(
                    isNull(cashShifts.endedAt),
                    gte(cashShifts.endedAt, dayStart),
                  ),
                )
              : and(
                  gte(cashShifts.startedAt, dayStart),
                  lt(cashShifts.startedAt, dayEnd),
                ),
          ),
        )
        .orderBy(cashShifts.startedAt);

      if (registerId) {
        // Shift counters span midnight. Payment timestamps define today's
        // takings; market child payments must not duplicate the parent sale.
        const [sales] = await this.db
          .select({
            totalOrders: sql<number>`COUNT(*)`,
            totalSalesCents: sql<number>`COALESCE(SUM(${paymentTransactions.amountCents}), 0)`,
          })
          .from(paymentTransactions)
          .where(
            and(
              eq(paymentTransactions.restaurantId, restaurantId),
              sql`json_extract(${paymentTransactions.metadata}, '$.pos.registerId') = ${registerId}`,
              gte(paymentTransactions.completedAt, dayStart),
              lt(paymentTransactions.completedAt, dayEnd),
              inArray(paymentTransactions.status, [
                "paid",
                "refunded",
                "partial_refunded",
              ]),
            ),
          );
        const [marketSales] = await this.db
          .select({
            totalOrders: sql<number>`COUNT(*)`,
            totalSalesCents: sql<number>`COALESCE(SUM(${marketCheckoutPayments.amountCents}), 0)`,
          })
          .from(marketCheckoutPayments)
          .innerJoin(
            cashRegisters,
            sql`${cashRegisters.id} = json_extract(${marketCheckoutPayments.providerPayload}, '$.registerId')`,
          )
          .where(
            and(
              eq(cashRegisters.restaurantId, restaurantId),
              eq(cashRegisters.id, registerId),
              gte(marketCheckoutPayments.completedAt, dayStart),
              lt(marketCheckoutPayments.completedAt, dayEnd),
              inArray(marketCheckoutPayments.status, [
                "paid",
                "refunded",
                "partial_refunded",
              ]),
            ),
          );
        const [refundStats] = await this.db
          .select({
            totalRefunds: sql<number>`COUNT(*)`,
            totalRefundCents: sql<number>`COALESCE(SUM(${refunds.refundAmountCents}), 0)`,
          })
          .from(refunds)
          .where(
            and(
              eq(refunds.registerId, registerId),
              eq(refunds.status, "completed"),
              gte(refunds.processedAt, dayStart),
              lt(refunds.processedAt, dayEnd),
            ),
          );
        // 退款算在實際出錢的收銀機；沒有記錄時才退回原收款的收銀機。
        // 市集子付款把收銀機記在 metadata 最外層，一般收款記在 pos 底下。
        const paymentRefunds = await this.getPaymentRefundStats(
          date,
          offsetMinutes,
          sql`COALESCE(${refundTransactions.registerId}, json_extract(${paymentTransactions.metadata}, '$.pos.registerId'), json_extract(${paymentTransactions.metadata}, '$.registerId')) = ${registerId}`,
        );
        const totalSales =
          amountFromCents(
            (sales?.totalSalesCents ?? 0) + (marketSales?.totalSalesCents ?? 0),
          ) ?? 0;
        const totalOrders =
          (sales?.totalOrders ?? 0) + (marketSales?.totalOrders ?? 0);
        return {
          success: true,
          data: {
            date,
            shifts: shifts.map((s) => s.cash_shifts),
            summary: {
              totalSales,
              totalOrders,
              avgOrderValue: totalOrders ? totalSales / totalOrders : 0,
              totalRefunds:
                (refundStats?.totalRefunds ?? 0) +
                (paymentRefunds?.totalRefunds ?? 0),
              totalRefundAmount:
                amountFromCents(
                  (refundStats?.totalRefundCents ?? 0) +
                    (paymentRefunds?.totalRefundCents ?? 0),
                ) ?? 0,
            },
          },
        };
      }

      // 獲取當日訂單統計
      const [orderStats] = await this.db
        .select({
          totalOrders: sql<number>`COUNT(*)`,
          totalSales: sumMoneyAmount(orders.totalAmountCents),
          netSales: sumMoneyAmount(netOrderRevenueCents()),
          totalTax: sumMoneyAmount(orders.taxAmountCents),
          totalDiscounts: sumMoneyAmount(orders.discountAmountCents),
          avgOrderValue: avgMoneyAmount(orders.totalAmountCents),
          cashOrders: sql<number>`COUNT(CASE WHEN ${orders.paymentMethod} = 'cash' THEN 1 END)`,
          cardOrders: sql<number>`COUNT(CASE WHEN ${orders.paymentMethod} = 'card' THEN 1 END)`,
          digitalOrders: sql<number>`COUNT(CASE WHEN ${orders.paymentMethod} = 'digital_wallet' THEN 1 END)`,
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            gte(orders.createdAt, dayStart),
            lt(orders.createdAt, dayEnd),
            // 收銀台的「今日業績」讀這裡。只算真的收到錢的單 (#354)：
            // 已出餐未結帳、已取消的單都不是業績。
            revenueReportableOrder(),
          ),
        );

      // 獲取退款統計
      const [refundStats] = await this.db
        .select({
          totalRefunds: sql<number>`COUNT(*)`,
          totalRefundCents: sql<number>`COALESCE(SUM(${refunds.refundAmountCents}), 0)`,
        })
        .from(refunds)
        .innerJoin(cashRegisters, eq(refunds.registerId, cashRegisters.id))
        .where(
          and(
            eq(cashRegisters.restaurantId, restaurantId),
            gte(refunds.processedAt, dayStart),
            lt(refunds.processedAt, dayEnd),
            eq(refunds.status, "completed"),
          ),
        );
      const paymentRefunds = await this.getPaymentRefundStats(
        date,
        offsetMinutes,
        eq(refundTransactions.restaurantId, restaurantId),
      );

      // 獲取熱門商品
      const topItems = await this.db
        .select({
          name: menuItems.name,
          totalQuantity: sql<number>`SUM(${orderItems.quantity})`,
          totalRevenue: sumMoneyAmount(orderItems.totalPriceCents),
        })
        .from(orderItems)
        .innerJoin(menuItems, eq(orderItems.menuItemId, menuItems.id))
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            gte(orders.createdAt, dayStart),
            lt(orders.createdAt, dayEnd),
            revenueRecognisedOrder(),
          ),
        )
        .groupBy(menuItems.id, menuItems.name)
        .orderBy(sql`SUM(${orderItems.quantity}) DESC`)
        .limit(10);

      const reportData = {
        date,
        shifts: shifts.map((s) => s.cash_shifts),
        summary: {
          totalOrders: orderStats?.totalOrders || 0,
          totalSales: orderStats?.totalSales || 0,
          totalTax: orderStats?.totalTax || 0,
          totalDiscounts: orderStats?.totalDiscounts || 0,
          totalRefunds:
            (refundStats?.totalRefunds ?? 0) +
            (paymentRefunds?.totalRefunds ?? 0),
          totalRefundAmount:
            amountFromCents(
              (refundStats?.totalRefundCents ?? 0) +
                (paymentRefunds?.totalRefundCents ?? 0),
            ) ?? 0,
          avgOrderValue: orderStats?.avgOrderValue || 0,
          netSales: orderStats?.netSales || 0,
        },
        paymentBreakdown: {
          cashOrders: orderStats?.cashOrders || 0,
          cardOrders: orderStats?.cardOrders || 0,
          digitalOrders: orderStats?.digitalOrders || 0,
        },
        topItems,
      };

      return {
        success: true,
        data: reportData,
      };
    } catch (error) {
      console.error("獲取日營業報表失敗:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "獲取日營業報表失敗",
      };
    }
  }

  /**
   * 獲取收銀機使用統計
   */
  async getRegisterUsageStats(
    restaurantId: string,
    period: "day" | "week" | "month" = "day",
  ): Promise<{
    success: boolean;
    data?: Record<string, unknown>;
    error?: string;
  }> {
    try {
      const offsetMinutes =
        await this.businessTimezone.offsetMinutes(restaurantId);
      let dateFilter: SQL;
      let groupByExpr: SQL;

      switch (period) {
        case "day":
          dateFilter = sql`${cashShifts.startedAt} >= (unixepoch('now', '-7 days') * 1000)`;
          groupByExpr = dateFromUnixMs(cashShifts.startedAt, offsetMinutes);
          break;
        case "week":
          dateFilter = sql`${cashShifts.startedAt} >= (unixepoch('now', '-4 weeks') * 1000)`;
          groupByExpr = strftimeFromUnixMs(
            "%Y-%W",
            cashShifts.startedAt,
            offsetMinutes,
          );
          break;
        case "month":
          dateFilter = sql`${cashShifts.startedAt} >= (unixepoch('now', '-12 months') * 1000)`;
          groupByExpr = strftimeFromUnixMs(
            "%Y-%m",
            cashShifts.startedAt,
            offsetMinutes,
          );
          break;
      }

      const stats = await this.db
        .select({
          registerName: cashRegisters.name,
          period: groupByExpr,
          shiftCount: sql<number>`COUNT(${cashShifts.id})`,
          totalSales: sumMoneyAmount(cashShifts.totalSalesCents),
          totalTransactions: sql<number>`SUM(${cashShifts.totalTransactions})`,
          avgSalesPerShift: avgMoneyAmount(cashShifts.totalSalesCents),
        })
        .from(cashRegisters)
        .leftJoin(
          cashShifts,
          and(eq(cashRegisters.id, cashShifts.registerId), dateFilter),
        )
        .where(eq(cashRegisters.restaurantId, restaurantId))
        .groupBy(cashRegisters.id, groupByExpr)
        .orderBy(sql`${groupByExpr} DESC`, cashRegisters.name);

      return {
        success: true,
        data: {
          period,
          stats,
        },
      };
    } catch (error) {
      console.error("獲取收銀機使用統計失敗:", error);
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "獲取收銀機使用統計失敗",
      };
    }
  }
}
