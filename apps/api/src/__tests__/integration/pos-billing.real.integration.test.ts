/**
 * What the counter collects, hands back and prints, on real D1.
 *
 * Several cases run another writer between a payment's reads and its batch:
 * the reads only give friendly errors, the batch has to hold on its own.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  eq,
  cashMovements,
  cashShifts,
  orders,
  paymentTransactions,
  printAgents,
  refunds,
} from "@makanmasak/database";
import { OrderService } from "@makanmasak/database";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers, type SeedHelpers } from "./helpers/seed-helper";
import { PaymentService } from "../../features/payments/services/PaymentService";
import { ReceiptService } from "../../features/pos/services/ReceiptService";
import { RefundService } from "../../features/pos/services/RefundService";
import { ShiftService } from "../../features/pos/services/ShiftService";
import { hashPrintAgentKey } from "../../shared/utils/print-agent-key";
import { readData } from "../helpers/read-json";

const CSRF_HEADERS = {
  host: "test",
  origin: "https://test",
  cookie: `csrf_token=${"a".repeat(64)}`,
  "x-csrf-token": "a".repeat(64),
  "content-type": "application/json",
};

describe("counter billing - real integration", () => {
  let testApp: RealIntegrationTestApp;
  let seed: SeedHelpers;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  }, 300000);

  afterAll(async () => {
    if (testApp) await testApp.dispose();
  });

  beforeEach(async () => {
    await testApp.testDb.truncateAll();
  });

  async function openTill(settings: Record<string, unknown> = {}) {
    const restaurant = await seed.restaurant({
      settings: { currency: "TWD", ...settings },
    });
    const restaurantId = String(restaurant.id);
    const owner = await seed.user({ role: 1, restaurantId });
    const registerId = crypto.randomUUID();
    const now = Date.now();
    await testApp.env.DB.batch([
      testApp.env.DB.prepare(
        `INSERT INTO cash_registers (id, name, restaurant_id, created_at_ms, updated_at_ms)
         VALUES (?, 'Till', ?, ?, ?)`,
      ).bind(registerId, restaurantId, now, now),
      testApp.env.DB.prepare(
        `INSERT INTO shop_subscriptions
           (id, restaurant_id, plan_tier, module_overrides, is_active,
            trial_ends_at_ms, created_at_ms, updated_at_ms)
         VALUES (?, ?, 'trial', '{"pos":true}', 1, ?, ?, ?)`,
      ).bind(`sub-${restaurantId}`, restaurantId, now + 86_400_000, now, now),
    ]);
    const till = {
      restaurantId,
      ownerId: owner.id,
      registerId,
      shiftId: await openShift(registerId, owner.id),
    };
    return till;
  }
  type Till = Awaited<ReturnType<typeof openTill>>;

  async function openShift(registerId: string, operatorId: string) {
    const id = crypto.randomUUID();
    await testApp.env.DB.prepare(
      `INSERT INTO cash_shifts (id, register_id, operator_id, started_at_ms, status, start_amount_cents)
       VALUES (?, ?, ?, ?, 'active', 100000)`,
    )
      .bind(id, registerId, operatorId, Date.now())
      .run();
    return id;
  }

  const readyOrder = (till: Till, totalAmountCents: number) =>
    seed.order(till.restaurantId, {
      status: "ready",
      subtotalCents: totalAmountCents,
      totalAmountCents,
    });

  function pay(till: Till, orderId: string, amount: number, DB?: D1Database) {
    return new PaymentService({
      ...testApp.env,
      ...(DB ? { DB } : {}),
    }).processPayment(
      { orderId, paymentMode: "full", amount, method: "cash" },
      {
        actor: {
          kind: "staff",
          user: {
            id: till.ownerId,
            username: "owner",
            role: 1,
            restaurantId: till.restaurantId,
          },
        },
        idempotencyKey: crypto.randomUUID(),
        pos: {
          registerId: till.registerId,
          shiftId: till.shiftId,
          operatorId: till.ownerId,
        },
      },
    );
  }

  /** A database where `write` commits just before the first batch does. */
  function interrupted(write: () => Promise<unknown>) {
    let done = false;
    return new Proxy(testApp.env.DB, {
      get(db, key) {
        if (key === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            if (!done) {
              done = true;
              await write();
            }
            return db.batch(statements);
          };
        }
        const value = Reflect.get(db, key, db);
        return typeof value === "function" ? value.bind(db) : value;
      },
    });
  }

  const storedOrder = (id: string) =>
    testApp.testDb.drizzle.select().from(orders).where(eq(orders.id, id)).get();

  it("takes no payment into a shift that closed meanwhile", async () => {
    const till = await openTill();
    const order = await readyOrder(till, 30000);
    const DB = interrupted(() =>
      new ShiftService(testApp.env.DB).endShift(
        till.shiftId,
        { actualAmount: 1000 },
        till.ownerId,
      ),
    );

    await expect(pay(till, order.id, 300, DB)).rejects.toMatchObject({
      code: "SHIFT_NOT_ACTIVE",
      status: 409,
    });

    expect((await storedOrder(order.id))?.paymentStatus).toBe("pending");
    expect(
      await testApp.testDb.drizzle.select().from(paymentTransactions).all(),
    ).toHaveLength(0);
    expect(
      await testApp.testDb.drizzle
        .select()
        .from(cashMovements)
        .where(eq(cashMovements.type, "sale"))
        .all(),
    ).toHaveLength(0);
  });

  it("counts cash taken before the close in what the drawer should hold", async () => {
    const till = await openTill();
    const order = await readyOrder(till, 30000);
    await pay(till, order.id, 300);

    expect(
      await new ShiftService(testApp.env.DB).endShift(
        till.shiftId,
        { actualAmount: 1290 },
        till.ownerId,
      ),
    ).toMatchObject({
      data: { shift: { expectedAmount: 1300, differenceAmount: -10 } },
    });
    expect(
      await testApp.testDb.drizzle
        .select()
        .from(cashShifts)
        .where(eq(cashShifts.id, till.shiftId))
        .get(),
    ).toMatchObject({
      expectedAmountCents: 130000,
      differenceAmountCents: -1000,
    });
  });

  it("refuses the old amount when items were added meanwhile", async () => {
    const till = await openTill();
    const order = await readyOrder(till, 12000);
    const DB = interrupted(() =>
      testApp.testDb.drizzle
        .update(orders)
        .set({ subtotalCents: 24000, totalAmountCents: 24000 })
        .where(eq(orders.id, order.id)),
    );

    await expect(pay(till, order.id, 120, DB)).rejects.toMatchObject({
      code: "PAYMENT_AMOUNT_MISMATCH",
      status: 409,
    });
    expect((await storedOrder(order.id))?.paymentStatus).toBe("pending");
  });

  it("refunds once when the same request is sent twice", async () => {
    const till = await openTill();
    const order = await readyOrder(till, 100000);
    await pay(till, order.id, 1000);
    const token = await testApp.authHelper.ownerToken(
      till.ownerId,
      till.restaurantId,
    );
    const key = crypto.randomUUID();
    const send = () =>
      testApp.app.fetch(
        new Request("https://test/api/v1/pos/refunds/create", {
          method: "POST",
          headers: {
            ...CSRF_HEADERS,
            authorization: `Bearer ${token}`,
            "x-register-id": till.registerId,
            "x-shift-id": till.shiftId,
            "idempotency-key": key,
          },
          body: JSON.stringify({
            originalOrderId: order.id,
            refundType: "partial",
            refundAmount: 200,
            refundMethod: "cash",
            reasonCode: "customer_request",
          }),
        }),
      );

    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);

    expect((await storedOrder(order.id))?.refundAmountCents).toBe(20000);
  });

  it("takes a refund approved after its shift closed out of the open drawer", async () => {
    const till = await openTill();
    const order = await readyOrder(till, 100000);
    await pay(till, order.id, 1000);
    const refundService = new RefundService(testApp.env.DB);
    const shifts = new ShiftService(testApp.env.DB);
    await refundService.processRefund(
      {
        originalOrderId: order.id,
        refundType: "partial",
        refundAmount: 200,
        refundMethod: "cash",
        reasonCode: "customer_request",
      },
      till.registerId,
      till.ownerId,
      till.shiftId,
      { requireApproval: true },
    );
    const refund = (await testApp.testDb.drizzle.select().from(refunds).get())!;
    await shifts.endShift(till.shiftId, { actualAmount: 2000 }, till.ownerId);

    expect(
      await refundService.approveRefund(refund.id, till.ownerId),
    ).toMatchObject({ success: false, code: "SHIFT_REQUIRED" });

    await openShift(till.registerId, till.ownerId);
    expect(
      await refundService.approveRefund(refund.id, till.ownerId),
    ).toMatchObject({ success: true });
    expect(await shifts.getCurrentShift(till.registerId)).toMatchObject({
      data: { expectedAmount: 800 },
    });
  });

  it.each([
    {
      settings: { currency: "TWD", taxRate: 0.05, serviceChargeRate: 0.1 },
      priceCents: 10000,
      discountPercent: 20,
      country: "TW",
      // 100 - 20, then 5% and 10% of 80.
      lines: { subtotal: 100, discount: 20, tax: 4, serviceCharge: 8 },
      total: 92,
    },
    {
      settings: { currency: "MYR", taxRate: 0.06, serviceChargeRate: 0 },
      priceCents: 1033,
      discountPercent: 0,
      country: "MY",
      lines: { subtotal: 10.33, discount: 0, tax: 0.62, serviceCharge: 0 },
      total: 10.95,
    },
  ])(
    "prints a $settings.currency receipt whose lines add up to what was paid",
    async ({
      settings,
      priceCents,
      discountPercent,
      country,
      lines,
      total,
    }) => {
      const till = await openTill(settings);
      const item = await seed.menuItem(till.restaurantId, { priceCents });
      const orderService = new OrderService(testApp.env.DB, {
        JWT_SECRET: "test",
      });
      let order = await orderService.createOrder({
        restaurantId: till.restaurantId,
        orderType: "shop",
        items: [{ menuItemId: item.id, quantity: 1 }],
      });
      if (discountPercent) {
        order = await orderService.applyOrderDiscount(
          order.id,
          discountPercent,
        );
      }
      await pay(till, order.id, total);
      const key = "test-print-key";
      await testApp.testDb.drizzle.insert(printAgents).values({
        id: crypto.randomUUID(),
        restaurantId: till.restaurantId,
        registerId: till.registerId,
        label: "Till printer",
        keyHash: await hashPrintAgentKey(key),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      expect(
        await new ReceiptService(testApp.env.DB).printReceipt(
          { orderId: order.id },
          till.registerId,
          till.shiftId,
          "cashier",
        ),
      ).toMatchObject({ success: true });

      const response = await testApp.app.fetch(
        new Request("https://test/api/v1/print/jobs", {
          headers: { "X-Print-Agent-Key": key },
        }),
      );
      const job = await readData<{
        request: { country: string; data: { order: object } };
      }>(response);
      expect(job.request.country).toBe(country);
      expect(job.request.data.order).toMatchObject({ ...lines, total });
    },
  );
});
