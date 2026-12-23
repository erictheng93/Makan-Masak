/**
 * A diner's own order: repeating a submission, and reading, cancelling and
 * following it when signed in. Real app, real D1, real customer tokens.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { verify } from "hono/jwt";
import { eq, orders, shopSubscriptions } from "@makanmasak/database";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import { readData, readEnvelope } from "../helpers/read-json";

const API = "https://test/api/v1";
const DEVICE = "device-aaaaaaaaaaaaaaaa";
const OTHER_DEVICE = "device-bbbbbbbbbbbbbbbb";

interface GuestCreated {
  order: { id: string; internalNotes?: string };
  guestToken: string;
  tokenExpiresAt: string;
  replayed?: boolean;
}

interface CustomerSession {
  accessToken: string;
  customer: { id: string };
}

interface Shop {
  restaurantId: string;
  menuItemId: number;
}

describe("Diner orders (real D1)", () => {
  let testApp: RealIntegrationTestApp;
  let seed: ReturnType<typeof buildSeedHelpers>;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  });

  beforeEach(async () => {
    await testApp.testDb.truncateAll();
  });

  afterAll(async () => {
    await testApp?.dispose();
  });

  describe("repeated guest submission", () => {
    it("returns the order already created, with its guest token", async () => {
      const shop = await seedShop();
      const first = await readData<GuestCreated>(await submit(shop));

      const res = await submit(shop);

      expect(res.status).toBe(200);
      const again = await readData<GuestCreated>(res);
      expect(again).toMatchObject({
        replayed: true,
        guestToken: first.guestToken,
        tokenExpiresAt: first.tokenExpiresAt,
        order: { id: first.order.id },
      });
      expect(await orderCount()).toBe(1);
      const readBack = await get(
        `/guest-orders/${again.order.id}`,
        again.guestToken,
      );
      expect(readBack.status).toBe(200);
    });

    it("tells a different device nothing about the order", async () => {
      const shop = await seedShop();
      const first = await readData<GuestCreated>(await submit(shop));

      const res = await submit(shop, {}, { "X-Guest-Device-Id": OTHER_DEVICE });

      expect(res.status).toBe(409);
      const text = await res.text();
      expect(text).toContain("CLIENT_MUTATION_DUPLICATE");
      expect(text).not.toContain(first.order.id);
      expect(text).not.toContain(first.guestToken);
    });

    it("rejects the same key with a different cart", async () => {
      const shop = await seedShop();
      await submit(shop);

      const res = await submit(shop, {
        items: [{ menuItemId: shop.menuItemId, quantity: 2 }],
      });

      expect(res.status).toBe(409);
      expect((await readEnvelope(res)).error?.code).toBe(
        "CLIENT_MUTATION_PAYLOAD_MISMATCH",
      );
      expect(await orderCount()).toBe(1);
    });

    it("returns the order to a signed-in customer through POST /orders", async () => {
      const shop = await seedShop();
      const session = await login("+886911000010");
      // POST /orders is module-gated; a shop with no plan is refused.
      await testApp.testDb.drizzle.insert(shopSubscriptions).values({
        restaurantId: shop.restaurantId,
        planTier: "trial",
        isActive: true,
        trialEndsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const place = () =>
        post(
          "/orders",
          {
            restaurantId: shop.restaurantId,
            orderType: "shop",
            items: [{ menuItemId: shop.menuItemId, quantity: 1 }],
            clientMutationId: "member-cart-1",
          },
          { authorization: `Bearer ${session.accessToken}` },
        );
      const first = await readData<{ id: string }>(await place());

      const res = await place();

      expect(res.status).toBe(200);
      expect(await readData(res)).toMatchObject({
        id: first.id,
        replayed: true,
      });
      expect(await orderCount()).toBe(1);
    });
  });

  describe("cancelling a paid order", () => {
    it("is refused to a guest with ORDER_PAID_CANCEL_REQUIRES_STAFF", async () => {
      const shop = await seedShop();
      const created = await readData<GuestCreated>(await submit(shop));
      await markPaid(created.order.id);

      const res = await post(
        `/guest-orders/${created.order.id}/cancel`,
        {},
        { authorization: `Bearer ${created.guestToken}` },
      );

      expect(res.status).toBe(409);
      expect((await readEnvelope(res)).error?.code).toBe(
        "ORDER_PAID_CANCEL_REQUIRES_STAFF",
      );
      expect((await orderRow(created.order.id)).status).toBe("pending");
    });

    it("is refused to a signed-in customer", async () => {
      const shop = await seedShop();
      const session = await login("+886911000011");
      const order = await seed.order(shop.restaurantId, {
        customerId: session.customer.id,
      });
      await markPaid(String(order.id));

      const res = await post(
        `/customers/me/orders/${order.id}/cancel`,
        {},
        { authorization: `Bearer ${session.accessToken}` },
      );

      expect(res.status).toBe(409);
      expect((await readEnvelope(res)).error?.code).toBe(
        "ORDER_PAID_CANCEL_REQUIRES_STAFF",
      );
    });
  });

  describe("signed-in customer's own order", () => {
    it("reads it without staff fields, and cancels it", async () => {
      const shop = await seedShop();
      const session = await login("+886911000012");
      const order = await seed.order(shop.restaurantId, {
        customerId: session.customer.id,
      });
      await testApp.testDb.drizzle
        .update(orders)
        .set({ internalNotes: "staff only" })
        .where(eq(orders.id, String(order.id)));

      const read = await get(
        `/customers/me/orders/${order.id}`,
        session.accessToken,
      );
      expect(read.status).toBe(200);
      const data = await readData<{ order: Record<string, unknown> }>(read);
      expect(data.order.id).toBe(order.id);
      expect(data.order).not.toHaveProperty("internalNotes");

      const cancel = await post(
        `/customers/me/orders/${order.id}/cancel`,
        {},
        { authorization: `Bearer ${session.accessToken}` },
      );
      expect(cancel.status).toBe(200);
      const cancelled = await readData<{ order: Record<string, unknown> }>(
        cancel,
      );
      expect(cancelled.order.status).toBe("cancelled");
      expect(cancelled.order).not.toHaveProperty("internalNotes");
    });

    it("cannot cancel it once the kitchen has started", async () => {
      const shop = await seedShop();
      const session = await login("+886911000019");
      const order = await seed.order(shop.restaurantId, {
        customerId: session.customer.id,
      });
      await testApp.testDb.drizzle
        .update(orders)
        .set({ status: "preparing" })
        .where(eq(orders.id, String(order.id)));

      const res = await post(
        `/customers/me/orders/${order.id}/cancel`,
        {},
        { authorization: `Bearer ${session.accessToken}` },
      );

      expect(res.status).toBe(409);
      expect((await readEnvelope(res)).error?.code).toBe(
        "ORDER_NOT_CANCELLABLE",
      );
      expect((await orderRow(String(order.id))).status).toBe("preparing");
    });

    it("answers 404 for someone else's order, on every route", async () => {
      const shop = await seedShop();
      const owner = await login("+886911000013");
      const stranger = await login("+886911000014");
      const order = await seed.order(shop.restaurantId, {
        customerId: owner.customer.id,
      });
      const auth = { authorization: `Bearer ${stranger.accessToken}` };

      const responses = [
        await get(`/customers/me/orders/${order.id}`, stranger.accessToken),
        await post(`/customers/me/orders/${order.id}/cancel`, {}, auth),
        await post(
          "/realtime/auth/customer-token",
          { orderId: order.id },
          auth,
        ),
      ];

      expect(responses.map((res) => res.status)).toEqual([404, 404, 404]);
      expect((await orderRow(String(order.id))).status).toBe("pending");
    });

    it("gets a realtime token limited to that order", async () => {
      const shop = await seedShop();
      const session = await login("+886911000015");
      const order = await seed.order(shop.restaurantId, {
        customerId: session.customer.id,
      });

      const res = await post(
        "/realtime/auth/customer-token",
        { orderId: order.id },
        { authorization: `Bearer ${session.accessToken}` },
      );

      expect(res.status).toBe(200);
      const { token } = await readData<{ token: string }>(res);
      expect(
        await verify(token, testApp.env.JWT_SECRET, "HS256"),
      ).toMatchObject({
        roomType: "customer",
        roomId: `order:${order.id}`,
        restaurantId: shop.restaurantId,
        orderId: order.id,
        scope: "guest-realtime",
      });
    });
  });

  async function seedShop(): Promise<Shop> {
    const restaurant = await seed.restaurant({ enableShopMode: true });
    const item = await seed.menuItem(restaurant.id);
    return { restaurantId: String(restaurant.id), menuItemId: item.id };
  }

  function post(
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) {
    return testApp.app.fetch(
      new Request(`${API}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
    );
  }

  function get(path: string, token: string) {
    return testApp.app.fetch(
      new Request(`${API}${path}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
  }

  function submit(
    shop: Shop,
    body: Record<string, unknown> = {},
    headers: Record<string, string> = {},
  ) {
    return post(
      "/guest-orders",
      {
        restaurantId: shop.restaurantId,
        guestName: "Guest",
        orderType: "shop",
        items: [{ menuItemId: shop.menuItemId, quantity: 1 }],
        deliveryInfo: { type: "takeaway" },
        clientMutationId: "cart-1",
        ...body,
      },
      { "X-Guest-Device-Id": DEVICE, ...headers },
    );
  }

  async function orderRow(id: string) {
    const [row] = await testApp.testDb.drizzle
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, id));
    return row!;
  }

  async function orderCount() {
    const rows = await testApp.testDb.drizzle
      .select({ id: orders.id })
      .from(orders);
    return rows.length;
  }

  function markPaid(id: string) {
    return testApp.testDb.drizzle
      .update(orders)
      .set({ paymentStatus: "completed" })
      .where(eq(orders.id, id));
  }

  async function login(phone: string): Promise<CustomerSession> {
    const headers = {
      // Spread the per-IP OTP counter, which truncateAll does not clear.
      "CF-Connecting-IP": `203.0.113.${phone.slice(-2)}`,
    };
    const challenge = await readData<{ devOtp?: string }>(
      await post("/customer/auth/request-otp", { phone }, headers),
    );
    return readData<CustomerSession>(
      await post("/customer/auth/verify-otp", {
        phone,
        otp: challenge.devOtp,
      }),
    );
  }
});
