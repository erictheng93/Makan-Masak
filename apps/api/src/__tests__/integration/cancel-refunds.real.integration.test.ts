import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  menuItems,
  orderItems,
  OrderService,
  orders,
  paymentTransactions,
} from "@makanmasak/database";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import { OrdersService } from "../../features/orders/services/OrdersService";
import { ReportService } from "../../features/pos/services/ReportService";
import { RefundService } from "../../features/pos/services/RefundService";
import { PaymentService } from "../../features/payments/services/PaymentService";
import {
  prepareCancellationRefund,
  refundPaymentTransaction,
} from "../../features/payments/services/refundPayment";

const REGISTER_ID = "018f0000-0000-7000-8000-0000000000a1";
const SHIFT_ID = "018f0000-0000-7000-8000-0000000000b1";

/**
 * Cancelling a paid order must return its money. The cancellation, the stock,
 * the payment ledger and the drawer share one D1 batch, which only a real
 * database can show committing or rolling back.
 */
describe("cancelling a paid order - real D1", () => {
  let testApp: RealIntegrationTestApp;
  let seed: ReturnType<typeof buildSeedHelpers>;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  }, 60_000);

  afterAll(async () => {
    await testApp?.dispose();
  });

  beforeEach(async () => {
    await testApp.testDb.truncateAll();
  });

  async function run(sql: string, ...values: unknown[]) {
    await testApp.env.DB.prepare(sql)
      .bind(...values)
      .run();
  }

  /** A NT$120 order for two of a dish with 8 left, optionally paid at a till. */
  async function setup(options: { paid?: boolean } = {}) {
    const restaurant = await seed.restaurant();
    const restaurantId = String(restaurant.id);
    const owner = await seed.user({ role: 1, restaurantId });
    const item = await seed.menuItem(restaurantId, { inventoryCount: 8 });
    const order = await seed.order(restaurantId, { status: "confirmed" });
    const orderId = String(order.id);
    await testApp.testDb.drizzle.insert(orderItems).values({
      orderId,
      menuItemId: item.id,
      quantity: 2,
      unitPriceCents: 6000,
      totalPriceCents: 12000,
      itemName: "Dish",
    } as never);
    const now = Date.now();
    await run(
      `INSERT INTO cash_registers (id, name, restaurant_id, created_at_ms, updated_at_ms)
       VALUES (?, 'Front', ?, ?, ?)`,
      REGISTER_ID,
      restaurantId,
      now,
      now,
    );
    await run(
      `INSERT INTO cash_shifts (id, register_id, operator_id, started_at_ms, status)
       VALUES (?, ?, ?, ?, 'active')`,
      SHIFT_ID,
      REGISTER_ID,
      owner.id,
      now - 60_000,
    );
    const shop = { restaurantId, ownerId: owner.id, orderId, itemId: item.id };
    if (options.paid !== false) await pay(shop);
    return shop;
  }
  type Shop = {
    restaurantId: string;
    ownerId: string;
    orderId: string;
    itemId: number;
  };

  const staff = (shop: Shop, role = 1) => ({
    id: shop.ownerId,
    username: "staff",
    role,
    restaurantId: shop.restaurantId,
  });

  async function pay(shop: Shop, how: object = { paymentMode: "full" }) {
    await new PaymentService(testApp.env).processPayment(
      {
        orderId: shop.orderId,
        ...how,
        amount: 120,
        expectedTotal: 120,
        method: "cash",
        closeOrder: false,
      } as never,
      {
        actor: { kind: "staff", user: staff(shop) },
        pos: {
          registerId: REGISTER_ID,
          shiftId: SHIFT_ID,
          operatorId: shop.ownerId,
        },
      },
    );
  }

  function cancel(shop: Shop, role = 1, env = testApp.env) {
    return new OrdersService(env).cancelOrder(
      shop.orderId,
      "Sold out",
      shop.ownerId,
      {
        userId: shop.ownerId,
        userRole: role,
        userRestaurantId: shop.restaurantId,
      },
    );
  }

  async function refund(shop: Shop, amount: number, role = 1) {
    const [order] = await testApp.testDb.drizzle
      .select({ transactionId: orders.paymentTransactionId })
      .from(orders)
      .where(eq(orders.id, shop.orderId));
    return refundPaymentTransaction(
      testApp.env,
      { transactionId: order!.transactionId!, amount },
      { user: staff(shop, role) },
    );
  }

  function state(shop: Shop) {
    return testApp.env.DB.prepare(
      `SELECT o.status, o.payment_status AS paymentStatus,
              o.refund_amount_cents AS refunded,
              (SELECT inventory_count FROM menu_items WHERE id = ?) AS stock,
              (SELECT group_concat(status) FROM payment_transactions) AS payments,
              (SELECT COUNT(*) FROM refund_transactions) AS refundRows,
              (SELECT SUM(amount_cents) FROM refund_transactions) AS refundRowCents,
              (SELECT SUM(amount_cents) FROM cash_movements) AS drawerCents,
              (SELECT total_refunds_cents FROM cash_shifts) AS shiftRefunds
         FROM orders o WHERE o.id = ?`,
    )
      .bind(shop.itemId, shop.orderId)
      .first();
  }

  const REFUNDED = {
    status: "cancelled",
    paymentStatus: "refunded",
    refunded: 12000,
    stock: 10,
    payments: "refunded",
    refundRows: 1,
    refundRowCents: 12000,
    drawerCents: 0,
    shiftRefunds: 12000,
  };
  const PAID = {
    status: "confirmed",
    paymentStatus: "completed",
    refunded: null,
    stock: 8,
    payments: "paid",
    refundRows: 0,
    refundRowCents: null,
    drawerCents: 12000,
    shiftRefunds: null,
  };

  it("returns the money, the stock and the drawer cash together", async () => {
    const shop = await setup();
    expect(await state(shop)).toEqual(PAID);

    await expect(cancel(shop)).resolves.toMatchObject({ status: "cancelled" });

    expect(await state(shop)).toEqual(REFUNDED);
    const audit = await testApp.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM payment_audit_log WHERE event_type = 'refund'`,
    ).first();
    expect(audit).toEqual({ n: 1 });
  });

  it("refunds once under two concurrent cancels", async () => {
    const shop = await setup();
    const results = await Promise.allSettled([cancel(shop), cancel(shop)]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await state(shop)).toEqual(REFUNDED);
  });

  it("refunds only what an earlier partial refund left", async () => {
    const shop = await setup();
    await refund(shop, 50);
    await cancel(shop);

    const { results } = await testApp.env.DB.prepare(
      `SELECT amount_cents AS amount FROM refund_transactions ORDER BY id`,
    ).all();
    expect(results).toEqual([{ amount: 5000 }, { amount: 7000 }]);
    expect(await state(shop)).toMatchObject({
      status: "cancelled",
      paymentStatus: "refunded",
      refunded: 12000,
      drawerCents: 0,
      shiftRefunds: 12000,
    });
  });

  it("takes an orders-page refund out of the drawer and into both reports", async () => {
    const shop = await setup();
    const report = new ReportService(testApp.env.DB);
    const figures = async () => {
      const shift = await report.generateShiftReport(SHIFT_ID);
      const till = await report.getDailyReport(
        shop.restaurantId,
        undefined,
        REGISTER_ID,
      );
      const daily = await report.getDailyReport(shop.restaurantId);
      const pick = (r: typeof till) =>
        (r.data!.summary as { totalRefundAmount: number }).totalRefundAmount;
      return [
        (shift.data!.reportData as { summary: { expectedCashAmount: number } })
          .summary.expectedCashAmount,
        pick(till),
        pick(daily),
      ];
    };
    // The shift is still open: the live drawer, not the opening float.
    expect(await figures()).toEqual([120, 0, 0]);

    await refund(shop, 50);
    expect(await state(shop)).toMatchObject({
      drawerCents: 7000,
      shiftRefunds: 5000,
    });
    expect(await figures()).toEqual([70, 50, 50]);

    await cancel(shop);
    expect(await figures()).toEqual([0, 120, 120]);
  });

  it("refuses a cashier, whose refunds need an owner's approval", async () => {
    const shop = await setup();
    await expect(refund(shop, 120, 4)).rejects.toMatchObject({
      code: "INSUFFICIENT_ROLE",
      status: 403,
    });
    expect(await state(shop)).toEqual(PAID);
  });

  it("never takes more cash out than a split payment put in", async () => {
    const shop = await setup({ paid: false });
    await pay(shop, {
      paymentMode: "partial",
      payments: [
        { method: "cash", amount: 60 },
        { method: "card", amount: 60 },
      ],
    });
    await Promise.allSettled([refund(shop, 50), refund(shop, 50)]);
    const after = await state(shop);
    expect(after!.refundRowCents).toBe(after!.refunded);
    expect(after!.drawerCents).toBeGreaterThanOrEqual(0);
  });

  it("returns only the cash part of a split payment, once", async () => {
    const shop = await setup({ paid: false });
    await pay(shop, {
      paymentMode: "partial",
      payments: [
        { method: "cash", amount: 60 },
        { method: "card", amount: 60 },
      ],
    });
    await refund(shop, 50);
    expect(await state(shop)).toMatchObject({ drawerCents: 1000 });
    await cancel(shop);
    expect(await state(shop)).toMatchObject({
      refunded: 12000,
      drawerCents: 0,
      shiftRefunds: 12000,
    });
  });

  describe("when the shift that took the cash is closed", () => {
    const NEXT = "018f0000-0000-7000-8000-0000000000b2";
    const OTHER = "018f0000-0000-7000-8000-0000000000b3";
    const OTHER_REGISTER = "018f0000-0000-7000-8000-0000000000a2";

    async function openShift(id: string, registerId: string, shop: Shop) {
      await run(
        `INSERT OR IGNORE INTO cash_registers (id, name, restaurant_id, created_at_ms, updated_at_ms)
         VALUES (?, 'Side', ?, 1, 1)`,
        registerId,
        shop.restaurantId,
      );
      await run(
        `INSERT INTO cash_shifts (id, register_id, operator_id, started_at_ms, status)
         VALUES (?, ?, ?, ?, 'active')`,
        id,
        registerId,
        shop.ownerId,
        Date.now(),
      );
    }
    async function refundsByShift() {
      const { results } = await testApp.env.DB.prepare(
        `SELECT s.id, s.total_refunds_cents AS total,
                (SELECT SUM(amount_cents) FROM cash_movements m
                  WHERE m.shift_id = s.id AND m.type = 'refund') AS cash
           FROM cash_shifts s ORDER BY s.id`,
      ).all();
      return results.map((r) => [r.id, r.total, r.cash]);
    }

    it("uses the open shift on the same register, across several days", async () => {
      const shop = await setup();
      await refund(shop, 20);
      await run("UPDATE cash_shifts SET status = 'closed'");
      await openShift(NEXT, REGISTER_ID, shop);
      await openShift(OTHER, OTHER_REGISTER, shop);
      await refund(shop, 30);
      await cancel(shop);

      expect(await refundsByShift()).toEqual([
        [SHIFT_ID, 2000, -2000],
        [NEXT, 10000, -10000],
        [OTHER, null, null],
      ]);
      const report = await new ReportService(
        testApp.env.DB,
      ).generateShiftReport(NEXT);
      expect(report.data).toMatchObject({
        reportData: { summary: { expectedCashAmount: -100 } },
      });
    });

    it("uses the shop's only open drawer", async () => {
      const shop = await setup();
      await run("UPDATE cash_shifts SET status = 'closed'");
      await openShift(OTHER, OTHER_REGISTER, shop);
      await cancel(shop);
      expect(await refundsByShift()).toEqual([
        [SHIFT_ID, null, null],
        [OTHER, 12000, -12000],
      ]);
      // The daily report agrees: the register that paid it out, not the one
      // that took the payment.
      const refundedAt = async (registerId: string) =>
        (
          await new ReportService(testApp.env.DB).getDailyReport(
            shop.restaurantId,
            undefined,
            registerId,
          )
        ).data!.summary;
      expect(await refundedAt(OTHER_REGISTER)).toMatchObject({
        totalRefunds: 1,
        totalRefundAmount: 120,
      });
      expect(await refundedAt(REGISTER_ID)).toMatchObject({
        totalRefunds: 0,
        totalRefundAmount: 0,
      });
    });

    it("does not guess between two other drawers, or use another shop's", async () => {
      const shop = await setup();
      await run("UPDATE cash_shifts SET status = 'closed'");
      const other = await seed.restaurant();
      const stranger = { ...shop, restaurantId: String(other.id) };
      await openShift(OTHER, OTHER_REGISTER, stranger);
      await refund(shop, 20);
      expect((await refundsByShift())[1]).toEqual([OTHER, null, null]);

      const THIRD = "018f0000-0000-7000-8000-0000000000a3";
      const FOURTH = "018f0000-0000-7000-8000-0000000000a4";
      await openShift("018f0000-0000-7000-8000-0000000000b4", THIRD, shop);
      await openShift("018f0000-0000-7000-8000-0000000000b5", FOURTH, shop);
      await cancel(shop);
      expect(
        (await refundsByShift()).every(([, total]) => total === null),
      ).toBe(true);
    });

    it("leaves today's drawer alone when a platform cancels", async () => {
      const shop = await setup();
      await run("UPDATE cash_shifts SET status = 'closed'");
      await openShift(NEXT, REGISTER_ID, shop);
      await new OrdersService(testApp.env).cancelOrder(
        shop.orderId,
        "Cancelled on uber_eats",
        undefined,
        undefined,
        undefined,
        { byPlatform: true },
      );
      expect((await refundsByShift())[1]).toEqual([NEXT, null, null]);
    });
  });

  it("does not touch a closed shift when refunding from the orders page", async () => {
    const shop = await setup();
    await run("UPDATE cash_shifts SET status = 'closed'");
    await refund(shop, 120);
    expect(await state(shop)).toMatchObject({
      paymentStatus: "refunded",
      drawerCents: 12000,
      shiftRefunds: null,
    });
    // No drawer paid it out, so the till report keeps it on the paying register.
    const till = await new ReportService(testApp.env.DB).getDailyReport(
      shop.restaurantId,
      undefined,
      REGISTER_ID,
    );
    expect(till.data).toMatchObject({ summary: { totalRefundAmount: 120 } });
  });

  it.each([
    [
      "a further partial refund",
      (shop: Shop) => refund(shop, 50),
      { paymentStatus: "partial_refunded", refunded: 7000 },
    ],
    [
      "a refund recorded by status only",
      (shop: Shop) =>
        run(
          "UPDATE orders SET payment_status = 'refunded' WHERE id = ?",
          shop.orderId,
        ),
      { paymentStatus: "refunded", refunded: 2000 },
    ],
  ])(
    "cancels nothing when %s lands after the amount was read",
    async (_name, intrude, expected) => {
      const shop = await setup();
      await refund(shop, 20);
      const prepared = await prepareCancellationRefund(testApp.env, {
        orderId: shop.orderId,
        reason: "Sold out",
        actor: staff(shop),
      });
      await intrude(shop);

      await expect(
        new OrderService(testApp.env.DB, testApp.env as never).cancelOrder(
          shop.orderId,
          "Sold out",
          undefined,
          prepared,
        ),
      ).rejects.toThrow("Order version conflict");
      expect(await state(shop)).toMatchObject({
        status: "confirmed",
        stock: 8,
        ...expected,
      });
    },
  );

  it("refuses to cancel as unpaid once a payment has landed", async () => {
    const shop = await setup({ paid: false });
    let paid = false;
    // The payment commits after the cancel read the order, before it writes.
    const DB = new Proxy(testApp.env.DB, {
      get(db, key) {
        if (key === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            if (!paid) {
              paid = true;
              await pay(shop);
            }
            return db.batch(statements);
          };
        }
        const value = Reflect.get(db, key, db);
        return typeof value === "function" ? value.bind(db) : value;
      },
    });

    await expect(cancel(shop, 1, { ...testApp.env, DB })).rejects.toMatchObject(
      { code: "ORDER_VERSION_CONFLICT", status: 409 },
    );
    expect(paid).toBe(true);
    expect(await state(shop)).toEqual(PAID);

    await cancel(shop);
    expect(await state(shop)).toEqual(REFUNDED);
  });

  it("never returns more than was paid when a cancel races a refund", async () => {
    const shop = await setup();
    await Promise.allSettled([cancel(shop), refund(shop, 50)]);

    const after = await state(shop);
    expect(after!.refundRowCents).toBe(after!.refunded);
    expect(after).toMatchObject(
      after!.status === "cancelled"
        ? { refunded: 12000, stock: 10 }
        : { refunded: 5000, stock: 8 },
    );
  });

  it.each(["refund_transactions", "payment_audit_log", "cash_movements"])(
    "rolls everything back when the write to %s fails",
    async (table) => {
      const shop = await setup();
      await run(
        `CREATE TRIGGER fail_cancel BEFORE INSERT ON ${table}
         BEGIN SELECT RAISE(ABORT, 'injected'); END`,
      );
      try {
        await expect(cancel(shop)).rejects.toThrow();
      } finally {
        await run("DROP TRIGGER fail_cancel");
      }
      expect(await state(shop)).toEqual(PAID);

      await cancel(shop);
      expect(await state(shop)).toEqual(REFUNDED);
    },
  );

  it("takes out of the drawer only the cash still in it", async () => {
    const shop = await setup({ paid: false });
    await pay(shop, {
      paymentMode: "partial",
      payments: [
        { method: "cash", amount: 60 },
        { method: "card", amount: 60 },
      ],
    });
    // A till refund already handed back NT$50 of the NT$60 in cash.
    await expect(
      new RefundService(testApp.env.DB).processRefund(
        {
          originalOrderId: shop.orderId,
          refundType: "partial",
          refundAmount: 50,
          refundMethod: "cash",
          reasonCode: "customer_request",
        },
        REGISTER_ID,
        shop.ownerId,
        SHIFT_ID,
      ),
    ).resolves.toMatchObject({ success: true });

    await cancel(shop);

    expect(await state(shop)).toMatchObject({
      paymentStatus: "refunded",
      refunded: 12000,
      refundRowCents: 7000,
      drawerCents: 0,
      shiftRefunds: 12000,
    });
  });

  it("nets a refund out of the POS reports once", async () => {
    const shop = await setup();
    const report = new ReportService(testApp.env.DB);
    const expectNetSales = async (netSales: number) => {
      const shift = await report.generateShiftReport(SHIFT_ID);
      const daily = await report.getDailyReport(shop.restaurantId);
      expect(shift.data).toMatchObject({
        reportData: { summary: { netSales } },
      });
      expect(daily.data).toMatchObject({ summary: { netSales } });
    };
    await expectNetSales(120);

    await refund(shop, 50);
    await expectNetSales(70);

    await cancel(shop);
    await expectNetSales(0);
  });

  it("leaves a closed shift's ledger alone", async () => {
    const shop = await setup();
    await run("UPDATE cash_shifts SET status = 'closed'");
    await cancel(shop);

    expect(await state(shop)).toEqual({
      ...REFUNDED,
      drawerCents: 12000,
      shiftRefunds: null,
    });
  });

  it.each([2, 3])("refuses role %i with 403", async (role) => {
    const shop = await setup();
    await expect(cancel(shop, role)).rejects.toMatchObject({
      code: "INSUFFICIENT_ROLE",
      status: 403,
    });
    expect(await state(shop)).toEqual(PAID);
  });

  it("refunds an order marked paid before the payment ledger existed", async () => {
    const shop = await setup({ paid: false });
    await testApp.testDb.drizzle
      .update(orders)
      .set({ paymentStatus: "paid" })
      .where(eq(orders.id, shop.orderId));

    await cancel(shop);

    expect(await state(shop)).toEqual({
      ...REFUNDED,
      drawerCents: null,
      shiftRefunds: null,
    });
  });

  it("cancels an unpaid order without recording a refund", async () => {
    const shop = await setup({ paid: false });
    await cancel(shop);

    expect(await state(shop)).toMatchObject({
      status: "cancelled",
      paymentStatus: "pending",
      stock: 10,
      refundRows: 0,
    });
  });

  it("takes cash collected here back out of the drawer when a platform cancels", async () => {
    const shop = await setup();
    await new OrdersService(testApp.env).cancelOrder(
      shop.orderId,
      "Cancelled on uber_eats",
      undefined,
      undefined,
      undefined,
      { byPlatform: true },
    );

    expect(await state(shop)).toEqual(REFUNDED);
    // Nobody at the restaurant cancelled, so the shift's operator is recorded.
    expect(
      await testApp.env.DB.prepare(
        "SELECT recorded_by AS recordedBy FROM cash_movements WHERE type = 'refund'",
      ).first(),
    ).toEqual({ recordedBy: shop.ownerId });
  });

  it("takes the cash back out when staff cancel a platform order", async () => {
    const shop = await setup();
    await testApp.testDb.drizzle
      .update(orders)
      .set({ orderSource: "uber_eats" })
      .where(eq(orders.id, shop.orderId));
    await cancel(shop);

    expect(await state(shop)).toEqual(REFUNDED);
  });

  it("leaves the drawer alone when a platform order was never paid here", async () => {
    const shop = await setup({ paid: false });
    await testApp.testDb.drizzle
      .update(orders)
      .set({ orderSource: "uber_eats" })
      .where(eq(orders.id, shop.orderId));
    await cancel(shop);

    expect(await state(shop)).toMatchObject({
      status: "cancelled",
      refundRows: 0,
      drawerCents: null,
      shiftRefunds: null,
    });
  });

  it.each([
    ["online", { source: "market_checkout", marketCheckoutId: "checkout-1" }],
    [
      "stall",
      { source: "pos_market_checkout", marketCheckoutId: "checkout-1" },
    ],
  ])(
    "refuses an order paid through a market checkout (%s)",
    async (_name, metadata) => {
      const shop = await setup();
      await testApp.testDb.drizzle
        .update(paymentTransactions)
        .set({ metadata });

      await expect(cancel(shop)).rejects.toMatchObject({
        code: "MARKET_PAID_ORDER_REFUND_FIRST",
        status: 409,
      });
      expect(await state(shop)).toEqual(PAID);
    },
  );

  it("restores the stock of the cancelled order only", async () => {
    const shop = await setup();
    await cancel(shop);
    await expect(cancel(shop)).rejects.toMatchObject({
      code: "ORDER_NOT_CANCELLABLE",
    });
    const [item] = await testApp.testDb.drizzle
      .select({ stock: menuItems.inventoryCount })
      .from(menuItems)
      .where(eq(menuItems.id, shop.itemId));
    expect(item).toEqual({ stock: 10 });
  });
});
