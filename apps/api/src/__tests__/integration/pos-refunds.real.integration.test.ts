import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  vi,
} from "vitest";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import { RefundService } from "../../features/pos/services/RefundService";
import { refundPaymentTransaction } from "../../features/payments/services/refundPayment";

/**
 * Refund ceilings and atomicity on real D1: the guards live in SQL inside
 * db.batch, which a mocked db cannot show.
 */
describe("POS and payment refunds — real D1", () => {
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

  async function setup() {
    const restaurant = await seed.restaurant({
      settings: { currency: "TWD" },
    });
    const restaurantId = String(restaurant.id);
    const owner = await seed.user({
      username: `owner-${Date.now()}`,
      role: 1,
      restaurantId,
    });
    const order = await seed.order(restaurantId, {
      paymentStatus: "completed",
      paymentMethod: "cash",
      paymentTransactionId: "txn-1",
    });
    const orderId = String(order.id);
    const now = Date.now();
    await run(
      `INSERT INTO cash_registers (id, name, restaurant_id, created_at_ms, updated_at_ms)
       VALUES ('reg-1', 'Front', ?, ?, ?)`,
      restaurantId,
      now,
      now,
    );
    await run(
      `INSERT INTO cash_shifts (id, register_id, operator_id, started_at_ms, status)
       VALUES ('shift-1', 'reg-1', ?, ?, 'active')`,
      owner.id,
      now,
    );
    return { restaurantId, ownerId: owner.id, orderId };
  }
  type Shop = Awaited<ReturnType<typeof setup>>;

  function posRefund(
    shop: Shop,
    refundAmount: number,
    options: { requireApproval?: boolean } = {},
  ) {
    return new RefundService(testApp.env.DB).processRefund(
      {
        originalOrderId: shop.orderId,
        refundType: "partial",
        refundAmount,
        refundMethod: "cash",
        reasonCode: "customer_request",
      },
      "reg-1",
      shop.ownerId,
      "shift-1",
      options,
    );
  }

  function paymentRefund(shop: Shop, amount: number) {
    return refundPaymentTransaction(
      testApp.env,
      { transactionId: "txn-1", amount },
      {
        user: {
          id: shop.ownerId,
          username: "owner",
          role: 1,
          restaurantId: shop.restaurantId,
        },
      },
    );
  }

  async function state(shop: Shop) {
    const row = await testApp.env.DB.prepare(
      `SELECT o.refund_amount_cents AS refunded,
              o.payment_status AS paymentStatus,
              (SELECT COUNT(*) FROM refunds) AS posRefunds,
              (SELECT COUNT(*) FROM refunds WHERE status = 'processing') AS processing,
              (SELECT COUNT(*) FROM cash_movements) AS movements,
              (SELECT COUNT(*) FROM refund_transactions) AS paymentRefunds,
              (SELECT total_refunds_cents FROM cash_shifts WHERE id = 'shift-1') AS shiftRefunds
         FROM orders o WHERE o.id = ?`,
    )
      .bind(shop.orderId)
      .first();
    return row;
  }

  it("does not refund at the till what /payments/refund already returned", async () => {
    const shop = await setup();
    await paymentRefund(shop, 100);

    await expect(posRefund(shop, 30)).resolves.toMatchObject({
      success: false,
      error: "退款金額超過可退款額度",
    });
    await expect(posRefund(shop, 20)).resolves.toMatchObject({ success: true });
    await expect(posRefund(shop, 1)).resolves.toMatchObject({
      success: false,
      error: "訂單已全額退款",
      code: "ORDER_ALREADY_REFUNDED",
    });
    expect(await state(shop)).toMatchObject({
      refunded: 12000,
      paymentStatus: "refunded",
      posRefunds: 1,
      movements: 1,
      shiftRefunds: 2000,
    });

    // Only the refund that closed the order moved its status.
    const { results: audits } = await testApp.env.DB.prepare(
      `SELECT user_id AS userId, json_extract(changes, '$.after.status') AS status
         FROM audit_logs WHERE resource = 'orders' AND resource_id = ?`,
    )
      .bind(shop.orderId)
      .all();
    expect(audits).toEqual([{ userId: shop.ownerId, status: "refunded" }]);
  });

  it.each([[false], [true]])(
    "lets only one of two concurrent refunds through (requireApproval=%s)",
    async (requireApproval) => {
      const shop = await setup();

      const results = await Promise.all([
        posRefund(shop, 100, { requireApproval }),
        posRefund(shop, 100, { requireApproval }),
      ]);

      expect(results.filter((r) => r.success)).toHaveLength(1);
      expect(await state(shop)).toMatchObject({
        posRefunds: 1,
        movements: requireApproval ? 0 : 1,
      });
    },
  );

  it("rejects an off-step TWD partial refund", async () => {
    const shop = await setup();
    await expect(posRefund(shop, 10.5)).resolves.toMatchObject({
      success: false,
    });
    expect(await state(shop)).toMatchObject({ posRefunds: 0 });
  });

  it("applies an approval once, even when replayed", async () => {
    const shop = await setup();
    const pending = await posRefund(shop, 100, { requireApproval: true });
    const refundId = pending.data!.refundId;
    const service = new RefundService(testApp.env.DB);

    const results = await Promise.all([
      service.approveRefund(refundId, shop.ownerId),
      service.approveRefund(refundId, shop.ownerId),
    ]);
    await expect(
      service.approveRefund(refundId, shop.ownerId),
    ).resolves.toEqual({ success: true });

    expect(results).toEqual([{ success: true }, { success: true }]);
    expect(await state(shop)).toMatchObject({
      refunded: 10000,
      paymentStatus: "partial_refunded",
      processing: 0,
      movements: 1,
      shiftRefunds: 10000,
    });
  });

  it("refuses to approve once /payments/refund used up the ceiling", async () => {
    const shop = await setup();
    const pending = await posRefund(shop, 100, { requireApproval: true });
    await paymentRefund(shop, 50);

    await expect(
      new RefundService(testApp.env.DB).approveRefund(
        pending.data!.refundId,
        shop.ownerId,
      ),
    ).resolves.toEqual({ success: false, error: "退款金額超過可退款額度" });
    expect(await state(shop)).toMatchObject({
      refunded: 5000,
      processing: 1,
      movements: 0,
      shiftRefunds: null,
    });
  });

  it("commits nothing and reports failure when a completion write fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const shop = await setup();
    const pending = await posRefund(shop, 100, { requireApproval: true });
    await run(
      `CREATE TRIGGER fail_movement BEFORE INSERT ON cash_movements
       BEGIN SELECT RAISE(ABORT, 'injected'); END`,
    );
    const alertSink = vi.fn();
    const service = new RefundService(testApp.env.DB, { alertSink });

    try {
      await expect(
        service.approveRefund(pending.data!.refundId, shop.ownerId),
      ).resolves.toMatchObject({ success: false });
      await expect(posRefund(shop, 10)).resolves.toMatchObject({
        success: false,
      });
    } finally {
      await run("DROP TRIGGER fail_movement");
      consoleError.mockRestore();
    }

    expect(alertSink).toHaveBeenCalledOnce();
    expect(await state(shop)).toMatchObject({
      refunded: null,
      paymentStatus: "completed",
      posRefunds: 1,
      processing: 1,
      shiftRefunds: null,
    });
  });

  it("leaves the order untouched when the payment refund ledger write fails", async () => {
    const shop = await setup();
    await run(
      `CREATE TRIGGER fail_refund_txn BEFORE INSERT ON refund_transactions
       BEGIN SELECT RAISE(ABORT, 'injected'); END`,
    );
    try {
      await expect(paymentRefund(shop, 100)).rejects.toThrow();
    } finally {
      await run("DROP TRIGGER fail_refund_txn");
    }
    expect(await state(shop)).toMatchObject({
      refunded: null,
      paymentStatus: "completed",
      paymentRefunds: 0,
    });

    await expect(paymentRefund(shop, 100)).resolves.toMatchObject({
      paymentStatus: "partial_refunded",
    });
  });

  it("answers 409 to the loser of two concurrent payment refunds", async () => {
    const shop = await setup();
    const results = await Promise.allSettled([
      paymentRefund(shop, 100),
      paymentRefund(shop, 100),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "REFUND_AMOUNT_EXCEEDS_PAYMENT", status: 409 },
    });
    expect(await state(shop)).toMatchObject({
      refunded: 10000,
      paymentRefunds: 1,
    });
  });

  it("lists the shop's refunds waiting for approval until they are decided", async () => {
    const shop = await setup();
    const pending = await posRefund(shop, 100, { requireApproval: true });
    const service = new RefundService(testApp.env.DB);

    await expect(service.getPendingRefunds(shop.restaurantId)).resolves.toEqual(
      [
        expect.objectContaining({
          id: pending.data!.refundId,
          orderNumber: expect.any(String),
          amount: 100,
          refundMethod: "cash",
          reasonCode: "customer_request",
          requestedBy: expect.any(String),
          requestedAt: expect.any(Date),
          shiftClosed: false,
          registerName: expect.any(String),
        }),
      ],
    );
    await expect(service.getPendingRefunds("other-shop")).resolves.toEqual([]);

    await service.approveRefund(pending.data!.refundId, shop.ownerId);
    await expect(service.getPendingRefunds(shop.restaurantId)).resolves.toEqual(
      [],
    );
  });

  it("pays an approval out of the register's open shift once the original closed", async () => {
    const shop = await setup();
    const pending = await posRefund(shop, 100, { requireApproval: true });
    const refundId = pending.data!.refundId;
    const service = new RefundService(testApp.env.DB);
    await run(`UPDATE cash_shifts SET status = 'closed' WHERE id = 'shift-1'`);

    await expect(
      service.approveRefund(refundId, shop.ownerId),
    ).resolves.toMatchObject({ success: false, code: "SHIFT_REQUIRED" });
    expect(await state(shop)).toMatchObject({ processing: 1, movements: 0 });

    await run(
      `INSERT INTO cash_shifts (id, register_id, operator_id, started_at_ms, status)
       VALUES ('shift-2', 'reg-1', ?, ?, 'active')`,
      shop.ownerId,
      Date.now(),
    );
    await expect(
      service.approveRefund(refundId, shop.ownerId),
    ).resolves.toEqual({ success: true });

    expect(await state(shop)).toMatchObject({
      refunded: 10000,
      processing: 0,
      shiftRefunds: null,
    });
    const movement = await testApp.env.DB.prepare(
      `SELECT m.shift_id AS shiftId, m.amount_cents AS cents,
              (SELECT total_refunds_cents FROM cash_shifts WHERE id = 'shift-2') AS shiftRefunds
         FROM cash_movements m`,
    ).all();
    expect(movement.results).toEqual([
      { shiftId: "shift-2", cents: -10000, shiftRefunds: 10000 },
    ]);
  });
});
