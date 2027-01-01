/**
 * A paid market checkout must leave every *child order* paid, on real D1.
 *
 * The customer pays one aggregate amount, but each vendor owns its own `orders`
 * row, and that row is what the kitchen display and the vendor's admin
 * dashboard read. Until this suite existed, only the POS path wrote it: an
 * online checkout settled for the full amount while both vendors still saw
 * `payment_status = 'pending'`.
 *
 * The reference for "paid" is the POS path
 * (`features/pos/services/MarketCheckoutPOSPaymentService.ts`): a
 * `payment_transactions` row per vendor plus `orders.payment_status`,
 * `payment_method`, `payment_transaction_id` and `paid_at_ms` — and *not*
 * `orders.status`, which stays the vendor's to advance.
 *
 * Provider adapter and webhook shapes are faked exactly as in
 * `market-checkout-provider-money.real.integration.test.ts`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { asc, eq, inArray } from "drizzle-orm";
import {
  coupons,
  marketCheckoutPayments,
  marketCheckoutSessions,
  markets,
  paymentAuditLog,
  restaurantAlerts,
  orders,
  paymentTransactions,
  restaurantMarketMemberships,
} from "@makanmasak/database";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers, type SeedHelpers } from "./helpers/seed-helper";
import { readData } from "../helpers/read-json";
import { MarketCheckoutPOSPaymentService } from "../../features/pos/services/MarketCheckoutPOSPaymentService";
import type { PublicMarketCheckoutSession } from "../../features/market-checkouts/routes";

const ADAPTER = "https://fake-adapter.test";
const WEBHOOK_SECRET = "fake-provider-webhook-secret";
const PRICES: [number, number] = [17900, 5200];
const TOTAL_CENTS = PRICES[0] + PRICES[1];

const CUSTOMER_HEADERS = {
  host: "test",
  origin: "https://test",
  "content-type": "application/json",
};
const CSRF_HEADERS = {
  host: "test",
  origin: "https://test",
  cookie: `csrf_token=${"a".repeat(64)}`,
  "x-csrf-token": "a".repeat(64),
};

interface AdapterState {
  requests: Array<{ url: string; body: Record<string, unknown> }>;
  /** Runs while a provider call is in flight. */
  whileCharging?: () => Promise<void>;
  createResponse?: (body: Record<string, unknown>) => Record<string, unknown>;
  statusResponse?: (body: Record<string, unknown>) => Record<string, unknown>;
  refundResponse?: (body: Record<string, unknown>) => Record<string, unknown>;
}

describe("market checkout child order settlement - real integration", () => {
  let testApp: RealIntegrationTestApp;
  let seed: SeedHelpers;
  let adapter: AdapterState;
  const originalFetch = globalThis.fetch;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  }, 300000);

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    if (testApp) await testApp.dispose();
  });

  beforeEach(async () => {
    await testApp.testDb.truncateAll();
    Object.assign(testApp.env, {
      MARKET_CHECKOUT_SPLIT_MODE: "provider_split",
      MARKET_CHECKOUT_PROVIDER_SPLIT_URL: `${ADAPTER}/payments`,
      MARKET_CHECKOUT_PROVIDER_STATUS_URL: `${ADAPTER}/status`,
      MARKET_CHECKOUT_PROVIDER_REFUND_URL: `${ADAPTER}/refunds`,
      MARKET_CHECKOUT_WEBHOOK_SECRET: WEBHOOK_SECRET,
    });
    adapter = { requests: [] };
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = input instanceof Request ? input.url : String(input);
      if (new URL(url).origin !== ADAPTER) return originalFetch(input, init);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<
        string,
        unknown
      >;
      adapter.requests.push({ url, body });
      if (url.endsWith("/payments")) await adapter.whileCharging?.();
      return Response.json(fakeAdapterAnswer(url, body));
    }) as typeof fetch;
  });

  function fakeAdapterAnswer(url: string, body: Record<string, unknown>) {
    if (url.endsWith("/payments")) {
      return (
        adapter.createResponse?.(body) ?? {
          provider: "stripe",
          providerTransactionId: `pi_${String(body.checkoutId)}`,
          status: "requires_action",
          authorizedAmountCents: 0,
          allocations: [],
          nextAction: {
            type: "redirect",
            redirectUrl: `https://fake-pay.test/confirm/${String(body.checkoutId)}`,
          },
        }
      );
    }
    if (url.endsWith("/status")) {
      return (
        adapter.statusResponse?.(body) ?? {
          provider: "stripe",
          providerTransactionId: body.providerTransactionId,
          status: "paid",
          amountReceivedCents: body.amountCents,
          currency: body.currency,
          eventId: `lookup-${String(body.paymentId)}`,
        }
      );
    }
    return (
      adapter.refundResponse?.(body) ?? {
        provider: "stripe",
        providerTransactionId: body.providerTransactionId,
        refundId: `re_${String(body.checkoutId)}`,
        status: "refunded",
        refundedAmountCents: body.amountCents,
        currency: body.currency,
      }
    );
  }

  async function createCheckout() {
    const now = new Date();
    const [market] = await testApp.testDb.drizzle
      .insert(markets)
      .values({
        id: `market-${crypto.randomUUID()}`,
        slug: `child-settle-${crypto.randomUUID()}`,
        name: "Child settlement market",
        type: "night_market",
        description: "child settlement fixture",
        city: "City",
        district: "District",
        address: "1 Market Street",
        latitude: 24.1,
        longitude: 120.6,
        openingHours: {},
        platformFeeRateBps: 350,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const settings = {
      allowOnlineOrdering: true,
      allowGuestOrders: true,
      currency: "TWD",
    };
    const vendorA = await seed.restaurant({ name: "Stall A", settings });
    const vendorB = await seed.restaurant({ name: "Stall B", settings });
    const [itemA, itemB] = await Promise.all([
      seed.menuItem(vendorA.id, {
        name: "Item A",
        priceCents: PRICES[0],
      }),
      seed.menuItem(vendorB.id, {
        name: "Item B",
        priceCents: PRICES[1],
      }),
    ]);
    await testApp.testDb.drizzle.insert(restaurantMarketMemberships).values([
      {
        restaurantId: String(vendorA.id),
        marketId: market.id,
        stallNumber: "A01",
        joinedAt: now,
        openedAt: new Date(),
      },
      {
        restaurantId: String(vendorB.id),
        marketId: market.id,
        stallNumber: "B01",
        joinedAt: now,
        openedAt: new Date(),
      },
    ]);

    const response = await testApp.app.fetch(
      new Request("https://test/api/v1/market-checkouts", {
        method: "POST",
        headers: CUSTOMER_HEADERS,
        body: JSON.stringify({
          marketSlug: market.slug,
          guestName: "Settlement Guest",
          phoneLastDigits: "123",
          vendors: [
            {
              restaurantId: String(vendorA.id),
              items: [{ menuItemId: itemA.id, quantity: 1 }],
            },
            {
              restaurantId: String(vendorB.id),
              items: [{ menuItemId: itemB.id, quantity: 1 }],
            },
          ],
        }),
      }),
    );
    expect(response.status).toBe(201);
    const created = await readData<{
      checkout: PublicMarketCheckoutSession;
      childOrders: Array<{ guestToken: string }>;
    }>(response);
    return {
      checkoutId: created.checkout.id,
      paymentId: `market_pay_${created.checkout.id}`,
      guestToken: created.childOrders[0]!.guestToken,
      vendorId: String(vendorA.id),
      orderIds: created.checkout.childOrders.map((child) =>
        String(child.orderId),
      ),
    };
  }

  async function pay(checkout: { checkoutId: string; guestToken: string }) {
    return testApp.app.fetch(
      new Request(
        `https://test/api/v1/market-checkouts/${checkout.checkoutId}/pay`,
        {
          method: "POST",
          headers: {
            ...CUSTOMER_HEADERS,
            "x-guest-token": checkout.guestToken,
            "idempotency-key": `pay-${checkout.checkoutId}`,
          },
          body: JSON.stringify({
            method: "market_online",
            country: "TW",
            currency: "TWD",
          }),
        },
      ),
    );
  }

  function paymentIntentSucceeded(
    checkout: { checkoutId: string; paymentId: string },
    eventId: string,
    amount = TOTAL_CENTS,
  ) {
    return {
      id: eventId,
      object: "event",
      type: "payment_intent.succeeded",
      data: {
        object: {
          id: `pi_${checkout.checkoutId}`,
          object: "payment_intent",
          amount,
          amount_received: amount,
          currency: "twd",
          status: "succeeded",
          metadata: {
            marketCheckoutId: checkout.checkoutId,
            marketCheckoutPaymentId: checkout.paymentId,
          },
        },
      },
    };
  }

  async function sendStripeWebhook(event: Record<string, unknown>) {
    const raw = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await hmacHex(WEBHOOK_SECRET, `${timestamp}.${raw}`);
    return testApp.app.fetch(
      new Request(
        "https://test/api/v1/market-checkouts/payment-webhooks/stripe",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "stripe-signature": `t=${timestamp},v1=${signature}`,
          },
          body: raw,
        },
      ),
    );
  }

  async function stripeWebhook(event: Record<string, unknown>) {
    const response = await sendStripeWebhook(event);
    expect(response.status).toBe(200);
    return readData<Record<string, unknown>>(response);
  }

  async function reconcile(checkout: { checkoutId: string; vendorId: string }) {
    const adminToken = await testApp.authHelper.adminToken(checkout.vendorId);
    const response = await testApp.app.fetch(
      new Request(
        `https://test/api/v1/market-checkouts/admin/${checkout.checkoutId}/reconcile`,
        {
          method: "POST",
          headers: { ...CSRF_HEADERS, authorization: `Bearer ${adminToken}` },
        },
      ),
    );
    expect(response.status).toBe(200);
    return readData<{ reconciliation: Record<string, unknown> }>(response);
  }

  async function refund(checkout: { checkoutId: string; vendorId: string }) {
    const adminToken = await testApp.authHelper.adminToken(checkout.vendorId);
    return testApp.app.fetch(
      new Request(
        `https://test/api/v1/market-checkouts/${checkout.checkoutId}/refund`,
        {
          method: "POST",
          headers: {
            ...CSRF_HEADERS,
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ reason: "child_settlement_round_trip" }),
        },
      ),
    );
  }

  async function childOrderRows(orderIds: string[]) {
    return testApp.testDb.drizzle
      .select({
        id: orders.id,
        status: orders.status,
        paymentStatus: orders.paymentStatus,
        paymentMethod: orders.paymentMethod,
        paymentTransactionId: orders.paymentTransactionId,
        paidAt: orders.paidAt,
        refundAmountCents: orders.refundAmountCents,
      })
      .from(orders)
      .where(inArray(orders.id, orderIds))
      .orderBy(asc(orders.id))
      .all();
  }

  async function childPaymentRows(checkoutId: string) {
    const rows = await testApp.testDb.drizzle
      .select({
        transactionId: paymentTransactions.transactionId,
        orderId: paymentTransactions.orderId,
        restaurantId: paymentTransactions.restaurantId,
        amountCents: paymentTransactions.amountCents,
        currency: paymentTransactions.currency,
        countryCode: paymentTransactions.countryCode,
        gateway: paymentTransactions.gateway,
        status: paymentTransactions.status,
        paymentMethod: paymentTransactions.paymentMethod,
        completedAt: paymentTransactions.completedAt,
      })
      .from(paymentTransactions)
      .orderBy(asc(paymentTransactions.transactionId))
      .all();
    return rows.filter((row) =>
      row.transactionId.startsWith(`mkt_${checkoutId}_`),
    );
  }

  it("a provider webhook marks both child orders paid, POS-shaped", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);

    // Before the webhook: the customer has not paid, so neither has a vendor.
    expect(await childOrderRows(checkout.orderIds)).toEqual([
      expect.objectContaining({ paymentStatus: "pending", paidAt: null }),
      expect.objectContaining({ paymentStatus: "pending", paidAt: null }),
    ]);

    const result = await stripeWebhook(
      paymentIntentSucceeded(checkout, "evt_paid_1"),
    );
    expect(result).toMatchObject({ reconciled: true, status: "paid" });

    const paymentRow = await testApp.testDb.drizzle
      .select()
      .from(marketCheckoutPayments)
      .where(eq(marketCheckoutPayments.checkoutId, checkout.checkoutId))
      .get();
    expect(paymentRow).toMatchObject({
      status: "paid",
      paidAmountCents: TOTAL_CENTS,
      currency: "TWD",
    });

    const childOrders = await childOrderRows(checkout.orderIds);
    expect(childOrders).toHaveLength(2);
    for (const child of childOrders) {
      expect(child).toMatchObject({
        paymentStatus: "completed",
        paymentMethod: "online",
        paymentTransactionId: `mkt_${checkout.checkoutId}_${child.id}`,
        // The vendor's workflow status is theirs; paying does not advance it.
        status: "pending",
      });
      expect(child.paidAt).toBeInstanceOf(Date);
    }

    const childPayments = await childPaymentRows(checkout.checkoutId);
    expect(childPayments).toHaveLength(2);
    expect(
      childPayments.map((row) => row.amountCents).sort((a, b) => a - b),
    ).toEqual([...PRICES].sort((a, b) => a - b));
    for (const row of childPayments) {
      expect(row).toMatchObject({
        status: "paid",
        currency: "TWD",
        countryCode: "TW",
        gateway: "stripe",
        paymentMethod: "online",
      });
      expect(row.completedAt).toBeInstanceOf(Date);
    }
    // Each vendor is paid for its own order, not the aggregate.
    expect(new Set(childPayments.map((row) => row.restaurantId)).size).toBe(2);
  }, 60000);

  it("redelivery and a later reconciliation neither double-write nor rewind a vendor", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_paid_1"));

    const [firstChild] = await childOrderRows(checkout.orderIds);
    const firstPaidAt = firstChild!.paidAt;

    // A vendor picks the order up before the provider redelivers.
    await testApp.testDb.drizzle
      .update(orders)
      .set({ status: "preparing" })
      .where(eq(orders.id, firstChild!.id))
      .run();

    // Redelivery under a fresh event id: the duplicate-event short circuit does
    // not apply, so this exercises the settlement's own idempotency.
    const redelivered = await stripeWebhook(
      paymentIntentSucceeded(checkout, "evt_paid_redelivered"),
    );
    expect(redelivered).toMatchObject({ reconciled: true, status: "paid" });

    // And a reconciliation run after the webhook already settled.
    expect(await reconcile(checkout)).toMatchObject({
      reconciliation: { status: "paid" },
    });

    expect(await childPaymentRows(checkout.checkoutId)).toHaveLength(2);
    const after = await childOrderRows(checkout.orderIds);
    expect(after).toHaveLength(2);
    expect(after.find((row) => row.id === firstChild!.id)).toMatchObject({
      status: "preparing",
      paymentStatus: "completed",
      paidAt: firstPaidAt,
    });
  }, 60000);

  it("a held webhook leaves the child orders pending and unpaid", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);

    const underpaid = await stripeWebhook(
      paymentIntentSucceeded(checkout, "evt_under_1", TOTAL_CENTS - 1),
    );
    expect(underpaid).toMatchObject({
      reconciled: false,
      reviewRequired: true,
      reviewReason: "AMOUNT_MISMATCH",
    });

    expect(await childPaymentRows(checkout.checkoutId)).toHaveLength(0);
    for (const child of await childOrderRows(checkout.orderIds)) {
      expect(child).toMatchObject({
        paymentStatus: "pending",
        paymentTransactionId: null,
        paidAt: null,
      });
    }
  }, 60000);

  it("a full refund carries down to the child orders", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_paid_1"));

    expect((await refund(checkout)).status).toBe(200);

    const childPayments = await childPaymentRows(checkout.checkoutId);
    expect(childPayments).toHaveLength(2);
    for (const row of childPayments) {
      expect(row.status).toBe("refunded");
    }
    // A full refund gives each vendor's order back exactly its own share, not
    // the aggregate and not the other stall's amount.
    const paidByOrder = new Map(
      childPayments.map((row) => [row.orderId, row.amountCents]),
    );
    const refundedChildren = await childOrderRows(checkout.orderIds);
    expect(refundedChildren).toHaveLength(2);
    for (const child of refundedChildren) {
      expect(child.paymentStatus).toBe("refunded");
      expect(child.refundAmountCents).toBe(paidByOrder.get(child.id));
    }
    expect(
      refundedChildren
        .map((child) => child.refundAmountCents)
        .sort((a, b) => (a ?? 0) - (b ?? 0)),
    ).toEqual([...PRICES].sort((a, b) => a - b));

    // A webhook that arrives after the refund must not resurrect the payment.
    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_paid_late"));
    for (const child of await childOrderRows(checkout.orderIds)) {
      expect(child.paymentStatus).toBe("refunded");
    }
  }, 60000);

  async function paymentStatuses(checkoutId: string) {
    const [payment, session] = await Promise.all([
      testApp.testDb.drizzle
        .select({
          status: marketCheckoutPayments.status,
          refunded: marketCheckoutPayments.refundedAmountCents,
        })
        .from(marketCheckoutPayments)
        .where(eq(marketCheckoutPayments.checkoutId, checkoutId))
        .get(),
      testApp.testDb.drizzle
        .select({ status: marketCheckoutSessions.paymentStatus })
        .from(marketCheckoutSessions)
        .where(eq(marketCheckoutSessions.id, checkoutId))
        .get(),
    ]);
    return {
      payment: payment?.status,
      session: session?.status,
      refunded: payment?.refunded,
    };
  }

  function webhookEvent(
    checkout: { checkoutId: string; paymentId: string },
    id: string,
    type: string,
    extra: Record<string, unknown> = {},
  ) {
    return {
      id,
      type: `market_checkout.payment_${type}`,
      currency: "TWD",
      metadata: {
        marketCheckoutId: checkout.checkoutId,
        marketCheckoutPaymentId: checkout.paymentId,
      },
      ...extra,
    };
  }

  it("applies a retried event whose first delivery failed, then deduplicates it", async () => {
    const checkout = await createCheckout();
    const event = paymentIntentSucceeded(checkout, "evt_early");

    // Delivered before the payment row exists.
    expect((await sendStripeWebhook(event)).status).toBe(404);

    expect((await pay(checkout)).status).toBe(202);
    expect(await stripeWebhook(event)).toMatchObject({
      duplicate: false,
      reconciled: true,
    });
    expect(await childPaymentRows(checkout.checkoutId)).toHaveLength(2);
    expect(await stripeWebhook(event)).toMatchObject({
      duplicate: true,
      reconciled: false,
    });
  }, 60000);

  it("finishes the child orders on retry when the first delivery died after the payment update", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    const event = paymentIntentSucceeded(checkout, "evt_midway");

    await testApp.env.DB.prepare(
      `CREATE TRIGGER fail_child BEFORE INSERT ON payment_transactions
       BEGIN SELECT RAISE(ABORT, 'boom'); END`,
    ).run();
    expect((await sendStripeWebhook(event)).status).toBeGreaterThanOrEqual(400);
    await testApp.env.DB.prepare("DROP TRIGGER fail_child").run();

    expect(await stripeWebhook(event)).toMatchObject({ reconciled: true });
    expect(await childPaymentRows(checkout.checkoutId)).toHaveLength(2);
  }, 60000);

  it("does not double-apply concurrent deliveries of one event", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    const event = paymentIntentSucceeded(checkout, "evt_twice");

    await Promise.all([stripeWebhook(event), stripeWebhook(event)]);

    expect(await childPaymentRows(checkout.checkoutId)).toHaveLength(2);
    expect(await paymentStatuses(checkout.checkoutId)).toMatchObject({
      payment: "paid",
      session: "paid",
    });
  }, 60000);

  it("only moves a payment forward, and a refunded checkout cannot be paid again", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    const partial = (id: string, cents: number) =>
      webhookEvent(checkout, id, "partial_refunded", {
        refunded_amount_cents: cents,
      });

    await stripeWebhook(webhookEvent(checkout, "evt_f", "failed"));
    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_p"));
    expect(
      await stripeWebhook(webhookEvent(checkout, "evt_late_f", "failed")),
    ).toMatchObject({ reconciled: false });
    expect(await paymentStatuses(checkout.checkoutId)).toMatchObject({
      payment: "paid",
      session: "paid",
    });

    await stripeWebhook(partial("evt_r1", 1000));
    await stripeWebhook(partial("evt_r2", 3000));
    expect(await paymentStatuses(checkout.checkoutId)).toMatchObject({
      payment: "partial_refunded",
      refunded: 3000,
    });
    expect(await stripeWebhook(partial("evt_r_old", 2000))).toMatchObject({
      reconciled: false,
    });
    const refusedPartial = await pay(checkout);
    expect(refusedPartial.status).toBe(409);

    await stripeWebhook(
      webhookEvent(checkout, "evt_full", "refunded", {
        refunded_amount_cents: TOTAL_CENTS,
      }),
    );
    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_p_late"));
    expect(await paymentStatuses(checkout.checkoutId)).toEqual({
      payment: "refunded",
      session: "refunded",
      refunded: TOTAL_CENTS,
    });
    for (const row of await childPaymentRows(checkout.checkoutId)) {
      expect(row.status).toBe("refunded");
    }

    // A stale KV copy must not let the checkout be charged again.
    const key = `market_checkout:${checkout.checkoutId}`;
    const cached = JSON.parse((await testApp.env.CACHE_KV.get(key))!);
    delete cached.payment;
    await testApp.env.CACHE_KV.put(key, JSON.stringify(cached));
    const requestsBefore = adapter.requests.length;
    const refused = await pay(checkout);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: { code: "MARKET_CHECKOUT_REFUNDED" },
    });
    expect(adapter.requests).toHaveLength(requestsBefore);
  }, 60000);

  it("refuses to charge a checkout with a cancelled child order", async () => {
    const checkout = await createCheckout();
    await testApp.testDb.drizzle
      .update(orders)
      .set({ status: "cancelled" })
      .where(eq(orders.id, checkout.orderIds[0]!))
      .run();
    const [cancelled] = await testApp.testDb.drizzle
      .select({ orderNumber: orders.orderNumber })
      .from(orders)
      .where(eq(orders.id, checkout.orderIds[0]!))
      .all();

    const response = await pay(checkout);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: {
        code: "MARKET_CHECKOUT_ORDER_CANCELLED",
        details: { orderNumbers: [cancelled!.orderNumber] },
      },
    });
    expect(adapter.requests).toHaveLength(0);
  }, 60000);

  it("records a cancelled vendor's share and alerts it, so it alone can be refunded", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    const cancelledId = checkout.orderIds[0]!;
    await testApp.testDb.drizzle
      .update(orders)
      .set({ status: "cancelled" })
      .where(eq(orders.id, cancelledId))
      .run();

    const event = paymentIntentSucceeded(checkout, "evt_cancelled_vendor");
    await stripeWebhook(event);
    await stripeWebhook(event);

    const rows = await childOrderRows(checkout.orderIds);
    expect(rows.find((row) => row.id === cancelledId)).toMatchObject({
      status: "cancelled",
      paymentStatus: "pending",
    });
    expect(rows.find((row) => row.id !== cancelledId)).toMatchObject({
      paymentStatus: "completed",
    });
    // The customer did pay for it, so the books must say so.
    const shares = await childPaymentRows(checkout.checkoutId);
    expect(
      shares.reduce((sum, share) => sum + (share.amountCents ?? 0), 0),
    ).toBe(TOTAL_CENTS);
    const cancelledShare = shares.find((row) => row.orderId === cancelledId)!;
    const alerts = await testApp.testDb.drizzle
      .select()
      .from(restaurantAlerts)
      .all();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      restaurantId: cancelledShare.restaurantId,
      alertType: "market_cancelled_order_paid",
      details: expect.objectContaining({
        amountCents: cancelledShare.amountCents,
      }),
    });

    // The provider gave back that share alone; an admin can put it there.
    await stripeWebhook(
      webhookEvent(checkout, "evt_cancelled_refund", "partial_refunded", {
        refunded_amount_cents: cancelledShare.amountCents,
      }),
    );
    const adminToken = await testApp.authHelper.adminToken();
    const assigned = await testApp.app.fetch(
      new Request(
        `https://test/api/v1/market-checkouts/${checkout.checkoutId}/refund-assignments`,
        {
          method: "POST",
          headers: {
            ...CSRF_HEADERS,
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            assignments: [
              { orderId: cancelledId, amountCents: cancelledShare.amountCents },
            ],
          }),
        },
      ),
    );
    expect(assigned.status).toBe(200);
    expect(
      (await childOrderRows(checkout.orderIds)).find(
        (row) => row.id !== cancelledId,
      ),
    ).toMatchObject({ paymentStatus: "completed" });
  }, 60000);

  it("refuses a voucher change from a stale session while an online payment is open", async () => {
    const checkout = await createCheckout();
    const key = `market_checkout:${checkout.checkoutId}`;
    const beforePaying = (await testApp.env.CACHE_KV.get(key))!;
    expect((await pay(checkout)).status).toBe(202);
    // KV is eventually consistent: this reader still sees no payment.
    await testApp.env.CACHE_KV.put(key, beforePaying);
    const [coupon] = await testApp.testDb.drizzle
      .insert(coupons)
      .values({
        code: "LATE10",
        name: "LATE10",
        restaurantId: null,
        discountType: "percentage",
        discountPercentageBps: 1000,
        minOrderAmountCents: 0,
        validFrom: new Date("2020-01-01T00:00:00.000Z"),
        validTo: new Date("2099-12-31T00:00:00.000Z"),
        isActive: true,
        isVisible: true,
        usedCount: 0,
      })
      .returning();

    const response = await testApp.app.fetch(
      new Request(
        `https://test/api/v1/market-checkouts/${checkout.checkoutId}/voucher`,
        {
          method: "POST",
          headers: {
            ...CUSTOMER_HEADERS,
            "x-guest-token": checkout.guestToken,
          },
          body: JSON.stringify({ code: "LATE10" }),
        },
      ),
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "MARKET_CHECKOUT_PAYMENT_PENDING" },
    });
    expect(await testApp.env.CACHE_KV.get(key)).toBe(beforePaying);
    expect(
      await testApp.testDb.drizzle
        .select({ reservedCount: coupons.reservedCount })
        .from(coupons)
        .where(eq(coupons.id, coupon!.id))
        .get(),
    ).toEqual({ reservedCount: 0 });
  }, 60000);

  it("collects nothing at the stall when its shift closes mid-payment", async () => {
    const checkout = await createCheckout();
    const operator = await seed.user({ role: 0 });
    const now = Date.now();
    await testApp.env.DB.batch([
      testApp.env.DB.prepare(
        `INSERT INTO cash_registers (id, name, restaurant_id, created_at_ms, updated_at_ms)
         VALUES ('reg-1', 'Stall', ?, ?, ?)`,
      ).bind(checkout.vendorId, now, now),
      testApp.env.DB.prepare(
        `INSERT INTO cash_shifts (id, register_id, operator_id, started_at_ms, status)
         VALUES ('shift-1', 'reg-1', ?, ?, 'active')`,
      ).bind(operator.id, now),
    ]);
    const DB = new Proxy(testApp.env.DB, {
      get(db, key) {
        if (key === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            await db.prepare("UPDATE cash_shifts SET status = 'closed'").run();
            return db.batch(statements);
          };
        }
        const value = Reflect.get(db, key, db);
        return typeof value === "function" ? value.bind(db) : value;
      },
    });

    await expect(
      new MarketCheckoutPOSPaymentService({ ...testApp.env, DB }).process({
        checkoutId: checkout.checkoutId,
        registerId: "reg-1",
        operatorId: operator.id,
        operatorRole: 0,
        paymentMethod: "cash",
      } as never),
    ).rejects.toMatchObject({ code: "SHIFT_NOT_ACTIVE" });

    expect(
      await testApp.testDb.drizzle.select().from(paymentTransactions).all(),
    ).toHaveLength(0);
    expect(
      (await childOrderRows(checkout.orderIds)).map((row) => row.paymentStatus),
    ).toEqual(["pending", "pending"]);
  }, 60000);

  it("collects nothing at the stall when a vendor cancels mid-payment", async () => {
    const checkout = await createCheckout();
    const vendorId = checkout.vendorId;
    const operator = await seed.user({ role: 0 });
    const now = Date.now();
    await testApp.env.DB.batch([
      testApp.env.DB.prepare(
        `INSERT INTO cash_registers (id, name, restaurant_id, created_at_ms, updated_at_ms)
         VALUES ('reg-1', 'Stall', ?, ?, ?)`,
      ).bind(vendorId, now, now),
      testApp.env.DB.prepare(
        `INSERT INTO cash_shifts (id, register_id, operator_id, started_at_ms, status)
         VALUES ('shift-1', 'reg-1', ?, ?, 'active')`,
      ).bind(operator.id, now),
    ]);
    let cancelled = false;
    // The cancellation commits after the payment's checks, before its batch.
    const DB = new Proxy(testApp.env.DB, {
      get(db, key) {
        if (key === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            cancelled = true;
            await testApp.testDb.drizzle
              .update(orders)
              .set({ status: "cancelled" })
              .where(eq(orders.id, checkout.orderIds[0]!));
            return db.batch(statements);
          };
        }
        const value = Reflect.get(db, key, db);
        return typeof value === "function" ? value.bind(db) : value;
      },
    });

    await expect(
      new MarketCheckoutPOSPaymentService({ ...testApp.env, DB }).process({
        checkoutId: checkout.checkoutId,
        registerId: "reg-1",
        operatorId: operator.id,
        operatorRole: 0,
        paymentMethod: "cash",
      } as never),
    ).rejects.toMatchObject({ code: "MARKET_CHECKOUT_ORDER_CANCELLED" });

    expect(cancelled).toBe(true);
    expect(
      await testApp.testDb.drizzle.select().from(paymentTransactions).all(),
    ).toHaveLength(0);
    expect(await childOrderRows(checkout.orderIds)).toEqual([
      expect.objectContaining({ paymentStatus: "pending" }),
      expect.objectContaining({ paymentStatus: "pending" }),
    ]);
  }, 60000);

  /** What the POS claim leaves behind, written as if it won a race. */
  async function stallCollects(checkout: {
    checkoutId: string;
    paymentId: string;
  }) {
    const session = await testApp.testDb.drizzle
      .update(marketCheckoutSessions)
      .set({
        paymentStatus: "paid",
        paymentSummary: {
          status: "paid",
          method: "pos_cash",
          totalAmountCents: TOTAL_CENTS,
          childPayments: [],
        },
      })
      .where(eq(marketCheckoutSessions.id, checkout.checkoutId))
      .returning()
      .get();
    const stall = {
      provider: "pos_cash",
      status: "paid",
      amountCents: TOTAL_CENTS,
      paidAmountCents: TOTAL_CENTS,
    } as const;
    await testApp.testDb.drizzle
      .insert(marketCheckoutPayments)
      .values({
        ...stall,
        paymentId: checkout.paymentId,
        checkoutId: checkout.checkoutId,
        marketId: session!.marketId,
        splitMode: "child_transactions",
        currency: "TWD",
        childPaymentIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: marketCheckoutPayments.paymentId,
        set: stall,
      });
  }

  async function expectStallKeptAndDoubleCollectionRecorded(checkout: {
    checkoutId: string;
    paymentId: string;
  }) {
    const payment = await testApp.testDb.drizzle
      .select()
      .from(marketCheckoutPayments)
      .where(eq(marketCheckoutPayments.checkoutId, checkout.checkoutId))
      .get();
    expect(payment).toMatchObject({ provider: "pos_cash", status: "paid" });
    expect(await paymentStatuses(checkout.checkoutId)).toMatchObject({
      session: "paid",
    });
    expect(await childPaymentRows(checkout.checkoutId)).toHaveLength(0);

    const audits = (
      await testApp.testDb.drizzle.select().from(paymentAuditLog).all()
    ).filter((row) => row.errorCode === "MARKET_CHECKOUT_DOUBLE_COLLECTION");
    expect(audits).toEqual([
      expect.objectContaining({
        paymentTransactionId: checkout.paymentId,
        amount: TOTAL_CENTS,
        rawPayload: expect.objectContaining({
          checkoutId: checkout.checkoutId,
          extraReference: `pi_${checkout.checkoutId}`,
        }),
      }),
    ]);
    const alerts = await testApp.testDb.drizzle
      .select()
      .from(restaurantAlerts)
      .all();
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatchObject({
      alertType: "market_double_collection",
      severity: "critical",
    });
  }

  it("keeps the stall payment when the online charge finishes after it", async () => {
    const checkout = await createCheckout();
    adapter.createResponse = (body) => ({
      provider: "stripe",
      providerTransactionId: `pi_${checkout.checkoutId}`,
      authorizedAmountCents: TOTAL_CENTS,
      currency: "TWD",
      allocations: (
        body.allocations as Array<{ orderId: string; amountCents: number }>
      ).map(({ orderId, amountCents }) => ({ orderId, amountCents })),
    });
    adapter.whileCharging = () => stallCollects(checkout);

    const response = await pay(checkout);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { payment: { method: "pos_cash" } },
    });
    // The provider's webhook for the same charge adds nothing.
    expect(
      await stripeWebhook(paymentIntentSucceeded(checkout, "evt_after")),
    ).toMatchObject({ reconciled: false });
    await expectStallKeptAndDoubleCollectionRecorded(checkout);
  }, 60000);

  it("records an online success on a checkout the stall already collected", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    await stallCollects(checkout);

    expect(
      await stripeWebhook(paymentIntentSucceeded(checkout, "evt_double")),
    ).toMatchObject({ reconciled: false });

    await expectStallKeptAndDoubleCollectionRecorded(checkout);
  }, 60000);

  it("does not record a failed charge over a stall payment", async () => {
    const checkout = await createCheckout();
    adapter.createResponse = () => ({ broken: true });
    adapter.whileCharging = () => stallCollects(checkout);

    expect((await pay(checkout)).status).toBe(200);

    expect(await paymentStatuses(checkout.checkoutId)).toMatchObject({
      payment: "paid",
      session: "paid",
    });
  }, 60000);

  /** A refund the vendor gives at its own counter. */
  async function vendorRefund(
    adminToken: string,
    transactionId: string,
    amount: number,
  ) {
    return testApp.app.fetch(
      new Request("https://test/api/v1/payments/refund", {
        method: "POST",
        headers: {
          ...CSRF_HEADERS,
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({ transactionId, amount, reason: "test" }),
      }),
    );
  }

  it("holds a partial market refund until an admin names the vendor", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_paid_1"));
    await stripeWebhook(
      webhookEvent(checkout, "evt_partial", "partial_refunded", {
        refunded_amount_cents: 2000,
      }),
    );
    const token = await testApp.authHelper.adminToken();
    const api = async (path: string, body?: unknown) => {
      const response = await testApp.app.fetch(
        new Request(`https://test/api/v1/market-checkouts${path}`, {
          method: body ? "POST" : "GET",
          headers: {
            ...CSRF_HEADERS,
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: body ? JSON.stringify(body) : undefined,
        }),
      );
      return { status: response.status, text: await response.text() };
    };
    const vendorNet = async () => {
      const { data } = JSON.parse((await api("/admin/vendors")).text);
      return new Map<string, number>(
        data.vendors.map(
          (vendor: { restaurantId: string; vendorNetAmountCents: number }) => [
            vendor.restaurantId,
            vendor.vendorNetAmountCents,
          ],
        ),
      );
    };

    // Nobody is charged, nobody can refund, and the platform sees it waiting.
    const [bearer, other] = await childPaymentRows(checkout.checkoutId);
    for (const child of await childOrderRows(checkout.orderIds)) {
      expect(child.paymentStatus).toBe("completed");
      expect(child.refundAmountCents ?? 0).toBe(0);
    }
    for (const row of [bearer!, other!]) {
      expect((await vendorRefund(token, row.transactionId, 10)).status).toBe(
        409,
      );
    }
    expect(
      JSON.parse((await api("/admin?operationAlert=refund_unassigned")).text)
        .data.checkouts,
    ).toHaveLength(1);
    expect((await api("/admin/accounting/export")).text).toContain(
      "refund not yet assigned to a vendor",
    );
    const before = await vendorNet();
    expect(before.get(bearer!.restaurantId)).toBeGreaterThan(0);

    const assigned = await api(`/${checkout.checkoutId}/refund-assignments`, {
      assignments: [{ orderId: bearer!.orderId, amountCents: 2000 }],
    });
    expect(assigned.status).toBe(200);
    expect(JSON.parse(assigned.text).data.checkout.payment).toMatchObject({
      unassignedRefundCents: 0,
    });

    const after = await vendorNet();
    expect(after.get(other!.restaurantId)).toBe(
      before.get(other!.restaurantId),
    );
    expect(after.get(bearer!.restaurantId)).toBeLessThan(
      before.get(bearer!.restaurantId)!,
    );
    const children = await childOrderRows(checkout.orderIds);
    expect(children.find((child) => child.id === other!.orderId)).toMatchObject(
      { paymentStatus: "completed" },
    );
    // Refunds work again, up to what each vendor really has left.
    expect(
      (
        await vendorRefund(
          token,
          bearer!.transactionId,
          bearer!.amountCents / 100,
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await vendorRefund(
          token,
          other!.transactionId,
          other!.amountCents / 100,
        )
      ).status,
    ).toBe(200);
  }, 60000);

  it("asks the provider only for what a vendor has not already refunded", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_paid_1"));
    const token = await testApp.authHelper.adminToken();
    const [first] = await childPaymentRows(checkout.checkoutId);
    expect((await vendorRefund(token, first!.transactionId, 20)).status).toBe(
      200,
    );

    expect((await refund(checkout)).status).toBe(200);

    expect(adapter.requests.at(-1)!.body).toMatchObject({
      amountCents: TOTAL_CENTS - 2000,
    });
    for (const child of await childOrderRows(checkout.orderIds)) {
      expect(child.paymentStatus).toBe("refunded");
    }
  }, 60000);

  /** One vendor takes payment for its own order at its counter. */
  const payAtCounter = (orderId: string) =>
    testApp.testDb.drizzle
      .update(orders)
      .set({
        paymentStatus: "completed",
        paymentMethod: "cash",
        paymentTransactionId: `pay_counter_${orderId}`,
      })
      .where(eq(orders.id, orderId))
      .run();

  it("refuses to charge a checkout with an order paid at its own counter", async () => {
    const checkout = await createCheckout();
    await payAtCounter(checkout.orderIds[0]!);

    const response = await pay(checkout);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "MARKET_CHECKOUT_ORDER_ALREADY_PAID" },
    });
    expect(adapter.requests).toHaveLength(0);
  }, 60000);

  it("keeps a counter payment made while the online charge was open, and alerts that vendor", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    const orderId = checkout.orderIds[0]!;
    await payAtCounter(orderId);

    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_paid_1"));

    const children = await childOrderRows(checkout.orderIds);
    expect(children.map((child) => child.paymentStatus)).toEqual([
      "completed",
      "completed",
    ]);
    expect(
      children.find((child) => child.id === orderId)!.paymentTransactionId,
    ).toBe(`pay_counter_${orderId}`);
    const alerts = await testApp.testDb.drizzle
      .select()
      .from(restaurantAlerts)
      .all();
    expect(alerts).toEqual([
      expect.objectContaining({ alertType: "market_double_collection" }),
    ]);
  }, 60000);

  it("does not let a status lookup move a paid payment back", async () => {
    const checkout = await createCheckout();
    expect((await pay(checkout)).status).toBe(202);
    await stripeWebhook(paymentIntentSucceeded(checkout, "evt_paid_1"));
    adapter.statusResponse = (body) => ({
      provider: "stripe",
      providerTransactionId: body.providerTransactionId,
      status: "failed",
      eventId: "lookup-stale",
    });

    expect(await reconcile(checkout)).toMatchObject({
      reconciliation: { status: "paid" },
    });
    expect(await paymentStatuses(checkout.checkoutId)).toMatchObject({
      payment: "paid",
      session: "paid",
    });
  }, 60000);
});

async function hmacHex(secret: string, value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
