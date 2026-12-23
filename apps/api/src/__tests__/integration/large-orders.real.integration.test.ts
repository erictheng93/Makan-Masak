/**
 * D1 binds at most 100 parameters per statement, so an order of 15 lines used
 * to fail. Real app and real D1, with forty distinct dishes.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  eq,
  groupCartItems,
  groupOrders,
  ingredientDefinitions,
  menuItemIngredients,
  menuItems,
  orderItems,
  orders,
  shopSubscriptions,
  tables,
} from "@makanmasak/database";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import { readData } from "../helpers/read-json";
import { GroupOrdersService } from "../../features/group-orders/services/GroupOrdersService";

const API = "https://test/api/v1";
const DISHES = 40;
// The most POST /guest-orders accepts, and already past the old limit.
const GUEST_MAX_LINES = 20;
const PRICE_CENTS = 12000;
const CSRF = "c".repeat(64);

describe("Large orders (real D1)", () => {
  let testApp: RealIntegrationTestApp;
  let seed: ReturnType<typeof buildSeedHelpers>;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  }, 60_000);

  beforeEach(async () => {
    await testApp.testDb.truncateAll();
  });

  afterAll(async () => {
    await testApp?.dispose();
  });

  it("creates a 40-line table order, adds 40 lines and cancels it", async () => {
    const shop = await seedShop();
    const db = testApp.testDb.drizzle;
    const [table] = await db
      .insert(tables)
      .values({ restaurantId: shop.restaurantId, number: "L1", qrCode: "L1" })
      .returning({ id: tables.id });

    const created = await request("POST", "/orders", shop.ownerToken, {
      restaurantId: shop.restaurantId,
      tableId: table.id,
      orderType: "table",
      items: lines(shop.dishIds),
    });
    expect(created.status).toBe(201);
    const order = await readData<{ id: string; items: unknown[] }>(created);
    expect(order.items).toHaveLength(DISHES);
    await expectState(shop, order.id, { lineCount: 40, sold: 1 });

    const added = await request(
      "POST",
      `/orders/${order.id}/items`,
      shop.ownerToken,
      { items: lines(shop.dishIds) },
    );
    expect(added.status).toBe(200);
    await expectState(shop, order.id, { lineCount: 80, sold: 2 });

    const cancelled = await request(
      "DELETE",
      `/orders/${order.id}`,
      shop.ownerToken,
    );
    expect(cancelled.status).toBe(200);
    expect(await stocks(shop)).toEqual(Array(DISHES).fill(100));
    expect(await riceStock(shop)).toBe(1000);
  });

  it("creates the largest guest order the schema accepts", async () => {
    const shop = await seedShop();

    const res = await request("POST", "/guest-orders", undefined, {
      restaurantId: shop.restaurantId,
      guestName: "Guest",
      orderType: "shop",
      items: lines(shop.dishIds.slice(0, GUEST_MAX_LINES)),
      deliveryInfo: { type: "takeaway" },
    });

    expect(res.status).toBe(201);
    const { order } = await readData<{
      order: { id: string; items: unknown[] };
    }>(res);
    expect(order.items).toHaveLength(GUEST_MAX_LINES);
    expect(await totalOf(order.id)).toBe(GUEST_MAX_LINES * PRICE_CENTS);
  });

  it("submits a 40-line group order", async () => {
    const shop = await seedShop();
    const service = new GroupOrdersService(
      testApp.env.DB,
      testApp.env.CACHE_KV,
    );
    const group = await service.createGroupOrder(
      { restaurantId: shop.restaurantId, hostName: "Alex" } as never,
      null,
    );
    if (!group.data) throw new Error(group.error);
    const { groupOrderId } = group.data;
    for (const menuItemId of shop.dishIds) {
      const added = await service.addCartItem(groupOrderId, {
        memberId: group.data.host.id,
        menuItemId,
        quantity: 1,
      });
      expect(added.success).toBe(true);
    }

    const result = await service.finalizeGroupOrder(groupOrderId);

    expect(result).toMatchObject({ success: true });
    await expectState(shop, result.data!.masterOrderId, {
      lineCount: 40,
      sold: 1,
    });
  }, 60_000);

  it("lists a shop's hundred group orders", async () => {
    const shop = await seedShop();
    const db = testApp.testDb.drizzle;
    const service = new GroupOrdersService(
      testApp.env.DB,
      testApp.env.CACHE_KV,
    );
    const group = await service.createGroupOrder(
      { restaurantId: shop.restaurantId, hostName: "Alex" } as never,
      null,
    );
    if (!group.data) throw new Error(group.error);
    const [template] = await db
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.id, group.data.groupOrderId));
    for (let index = 1; index < 100; index++) {
      await db.insert(groupOrders).values({
        ...template,
        id: crypto.randomUUID(),
        shareCode: `L${index}`,
        recoveryCode: crypto.randomUUID(),
      });
    }
    await db.delete(groupCartItems);

    await expect(
      service.listGroupOrders(shop.restaurantId),
    ).resolves.toHaveLength(100);
  }, 60_000);

  async function seedShop() {
    const restaurant = await seed.restaurant({
      enableShopMode: true,
      settings: { allowGuestOrders: true, taxRate: 0, serviceChargeRate: 0 },
    });
    const restaurantId = String(restaurant.id);
    const db = testApp.testDb.drizzle;
    await db.insert(shopSubscriptions).values({
      restaurantId,
      planTier: "trial",
      isActive: true,
      trialEndsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const [rice] = await db
      .insert(ingredientDefinitions)
      .values({
        restaurantId,
        name: "Rice",
        unit: "kg",
        currentStock: 1000,
        isActive: true,
      } as never)
      .returning({ id: ingredientDefinitions.id });
    const dishIds: number[] = [];
    for (let index = 0; index < DISHES; index++) {
      const dish = await seed.menuItem(restaurant.id, { inventoryCount: 100 });
      await db.insert(menuItemIngredients).values({
        menuItemId: dish.id,
        ingredientId: rice.id,
        quantityPerServing: 1,
        unit: "kg",
        isOptional: false,
      } as never);
      dishIds.push(dish.id);
    }
    const owner = await seed.user({ username: "large-owner", role: 1 });
    const ownerToken = await testApp.authHelper.ownerToken(
      owner.id,
      restaurantId,
    );
    return { restaurantId, dishIds, riceId: rice.id as number, ownerToken };
  }

  type Shop = Awaited<ReturnType<typeof seedShop>>;

  function lines(dishIds: number[]) {
    return dishIds.map((menuItemId) => ({ menuItemId, quantity: 1 }));
  }

  function request(
    method: string,
    path: string,
    token?: string,
    body?: unknown,
  ) {
    return testApp.app.fetch(
      new Request(`${API}${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          host: "test",
          origin: "https://test",
          "x-csrf-token": CSRF,
          cookie: `csrf_token=${CSRF}`,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  async function stocks(shop: Shop) {
    const rows = await testApp.testDb.drizzle
      .select({ stock: menuItems.inventoryCount })
      .from(menuItems)
      .where(eq(menuItems.restaurantId, shop.restaurantId));
    return rows.map((row) => row.stock);
  }

  async function riceStock(shop: Shop) {
    const [row] = await testApp.testDb.drizzle
      .select({ stock: ingredientDefinitions.currentStock })
      .from(ingredientDefinitions)
      .where(eq(ingredientDefinitions.id, shop.riceId));
    return row.stock;
  }

  async function totalOf(orderId: string) {
    const [row] = await testApp.testDb.drizzle
      .select({ total: orders.totalAmountCents })
      .from(orders)
      .where(eq(orders.id, orderId));
    return row.total;
  }

  /** Line count, total and stock after every dish was ordered `sold` times. */
  async function expectState(
    shop: Shop,
    orderId: string,
    expected: { lineCount: number; sold: number },
  ) {
    const rows = await testApp.testDb.drizzle
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId));
    expect(rows).toHaveLength(expected.lineCount);
    expect(await totalOf(orderId)).toBe(expected.lineCount * PRICE_CENTS);
    expect(await stocks(shop)).toEqual(Array(DISHES).fill(100 - expected.sold));
    expect(await riceStock(shop)).toBe(1000 - expected.lineCount);
  }
});
