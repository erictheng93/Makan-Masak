/** The part of a market refund nobody has yet said which vendor bears. */
import { sql } from "drizzle-orm";
import { orders, paymentTransactions } from "@makanmasak/database";

export const MARKET_REFUND_HELD_PATH = "$.marketRefundHeldCents";

/** Copied onto every child payment of the checkout while it is open. */
export const marketRefundHeldCents = sql<number>`COALESCE(json_extract(${paymentTransactions.metadata}, ${MARKET_REFUND_HELD_PATH}), 0)`;

export const MARKET_REFUND_UNASSIGNED_CODE =
  "MARKET_CHECKOUT_REFUND_UNASSIGNED";
export const MARKET_REFUND_UNASSIGNED_MESSAGE =
  "這筆市集結帳有一筆退款尚未指定由哪一攤負擔，請先聯絡平台管理員處理，再辦理退款";

/**
 * WHERE condition for a vendor's own refund. Until the held amount is
 * assigned, that vendor's money may already be back with the customer.
 */
export const orderHasNoHeldMarketRefund = sql`NOT EXISTS (SELECT 1 FROM ${paymentTransactions} WHERE ${paymentTransactions.transactionId} = ${orders.paymentTransactionId} AND ${marketRefundHeldCents} > 0)`;
