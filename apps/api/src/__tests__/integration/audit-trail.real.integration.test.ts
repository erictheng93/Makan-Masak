import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  categories,
  menuItems,
  optionChoices,
  restaurants,
  shopSubscriptions,
} from "@makanmasak/database";
import { asc, eq } from "drizzle-orm";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers, type SeedHelpers } from "./helpers/seed-helper";

/**
 * Real D1: the point is which columns the rows end up holding, and that the
 * old value is still there after the write that replaced it.
 */
describe("audit trail for orders, menu and restaurant settings (real D1)", () => {
  let testApp: RealIntegrationTestApp;
  let seed: SeedHelpers;
  let restaurantId: string;
  let ownerId: string;
  let token: string;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  }, 120_000);

  afterAll(async () => {
    await testApp?.dispose();
  });

  beforeEach(async () => {
    await testApp.testDb.truncateAll();
    restaurantId = (await seed.restaurant({ name: "Audit Cafe" })).id;
    await db()
      .insert(shopSubscriptions)
      .values({ restaurantId, planTier: "trial" });
    const owner = await seed.user({ role: 1, restaurantId });
    ownerId = owner.id;
    token = await testApp.authHelper.ownerToken(ownerId, restaurantId);
  });

  const db = () => testApp.testDb.drizzle;

  async function send(method: string, path: string, body?: unknown) {
    const csrf = "b".repeat(64);
    const deferred: Promise<unknown>[] = [];
    const response = await testApp.app.fetch(
      new Request(`http://test/api/v1${path}`, {
        method,
        headers: {
          host: "test",
          origin: "https://test",
          "content-type": "application/json",
          "x-csrf-token": csrf,
          cookie: `csrf_token=${csrf}`,
          authorization: `Bearer ${token}`,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      testApp.env,
      {
        waitUntil: (work: Promise<unknown>) => deferred.push(work),
        passThroughOnException: () => {},
      } as unknown as ExecutionContext,
    );
    await Promise.allSettled(deferred);
    return response;
  }

  const trail = (resource: string) =>
    db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.resource, resource))
      .orderBy(asc(auditLogs.id));

  it("keeps the old price, and only the columns that changed", async () => {
    const updatedAt = new Date();
    const item = await seed.menuItem(restaurantId, {
      priceCents: 12000,
      updatedAt,
    });

    const response = await send("PUT", `/menu/items/${item.id}`, {
      price: 150,
      updatedAt: updatedAt.toISOString(),
    });
    expect(response.status).toBe(200);

    expect(await trail("menu_items")).toEqual([
      expect.objectContaining({
        userId: ownerId,
        restaurantId,
        action: "menu_update",
        resourceId: String(item.id),
        changes: {
          before: { priceCents: 12000 },
          after: { priceCents: 15000 },
        },
      }),
    ]);
  });

  it("writes one row per changed item in a bulk price update", async () => {
    const first = await seed.menuItem(restaurantId, { priceCents: 10000 });
    const second = await seed.menuItem(restaurantId, { priceCents: 20000 });
    const same = await seed.menuItem(restaurantId, { priceCents: 30000 });

    const response = await send("PATCH", `/menu/${restaurantId}/items/prices`, {
      updates: [
        { id: first.id, price: 110 },
        { id: second.id, price: 220 },
        { id: same.id, price: 300 },
      ],
    });
    expect(response.status).toBe(200);

    const rows = await trail("menu_items");
    expect(rows.map((row) => [row.resourceId, row.changes])).toEqual([
      [
        String(first.id),
        { before: { priceCents: 10000 }, after: { priceCents: 11000 } },
      ],
      [
        String(second.id),
        { before: { priceCents: 20000 }, after: { priceCents: 22000 } },
      ],
    ]);
  });

  it("records nothing when the write is refused", async () => {
    const other = await seed.restaurant();
    const foreign = await seed.menuItem(other.id, { priceCents: 10000 });

    const response = await send("PATCH", `/menu/${restaurantId}/items/prices`, {
      updates: [{ id: foreign.id, price: 1 }],
    });
    expect(response.status).toBe(403);
    expect(await trail("menu_items")).toEqual([]);
  });

  it("records a dish's creation and its soft delete", async () => {
    const existing = await seed.menuItem(restaurantId);
    const [{ categoryId }] = await db()
      .select({ categoryId: menuItems.categoryId })
      .from(menuItems)
      .where(eq(menuItems.id, existing.id));

    const created = await send("POST", `/menu/${restaurantId}/items`, {
      name: "Laksa",
      categoryId,
      price: 90,
    });
    expect(created.status).toBe(201);
    const { data } = (await created.json()) as { data: { id: number } };
    expect((await send("DELETE", `/menu/items/${data.id}`)).status).toBe(200);

    const [create, remove] = await trail("menu_items");
    expect(create).toMatchObject({
      action: "menu_create",
      resourceId: String(data.id),
      changes: { after: { name: "Laksa", priceCents: 9000 } },
    });
    expect(remove).toMatchObject({
      action: "menu_delete",
      resourceId: String(data.id),
      changes: {
        before: { deletedAt: null, isAvailable: true },
        after: { deletedAt: expect.any(String), isAvailable: false },
      },
    });
  });

  it("keeps the whole row of a hard-deleted option choice", async () => {
    const group = await send("POST", `/menu/${restaurantId}/option-groups`, {
      publicId: "size",
      kind: "size",
      name: "Size",
      type: "single",
    });
    expect(group.status).toBe(201);
    const groupId = ((await group.json()) as { data: { id: string } }).data.id;
    const choice = await send(
      "POST",
      `/menu/option-groups/${groupId}/choices`,
      { publicId: "large", name: "Large", priceAdjustment: 20 },
    );
    expect(choice.status).toBe(201);
    const choiceId = ((await choice.json()) as { data: { id: string } }).data
      .id;

    const removed = await send("DELETE", `/menu/option-choices/${choiceId}`);
    expect(removed.status).toBe(200);
    expect(await db().select().from(optionChoices)).toEqual([]);

    const rows = await trail("option_choices");
    expect(rows.at(-1)).toMatchObject({
      action: "menu_delete",
      resourceId: choiceId,
      changes: { before: { name: "Large", priceAdjustmentCents: 2000 } },
    });
  });

  it("records a category rename and a restaurant settings change", async () => {
    await seed.menuItem(restaurantId);
    const [category] = await db().select().from(categories);
    expect(
      (await send("PUT", `/menu/categories/${category.id}`, { name: "Soups" }))
        .status,
    ).toBe(200);
    expect(await trail("categories")).toEqual([
      expect.objectContaining({
        action: "menu_update",
        changes: { before: { name: category.name }, after: { name: "Soups" } },
      }),
    ]);

    const response = await send("PUT", `/restaurants/${restaurantId}`, {
      phone: "0911222333",
      settings: { autoAcceptOrders: true },
    });
    expect(response.status).toBe(200);
    const [stored] = await db()
      .select({ settings: restaurants.settings })
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId));
    expect(await trail("restaurants")).toEqual([
      expect.objectContaining({
        userId: ownerId,
        action: "restaurant_update",
        resourceId: restaurantId,
        changes: {
          before: {
            phone: "0200000000",
            settings: {
              allowOnlineOrdering: true,
              allowGuestOrders: true,
              currency: "TWD",
            },
          },
          after: { phone: "0911222333", settings: stored.settings },
        },
      }),
    ]);
  });

  it("records contact channels and FAQs without calling a re-save a change", async () => {
    const profile = {
      messagingChannels: { line: "https://line.me/cafe" },
      faqs: [{ question: "Parking?", answer: "Yes" }],
    };
    const path = `/restaurants/${restaurantId}/contact-profile`;
    expect((await send("PUT", path, profile)).status).toBe(200);
    expect((await send("PUT", path, profile)).status).toBe(200);

    const rows = await trail("restaurants");
    expect(rows).toHaveLength(1);
    expect(rows[0].changes).toMatchObject({
      before: { messagingChannels: {}, faqs: [] },
      after: {
        messagingChannels: { line: "https://line.me/cafe" },
        faqs: [{ question: "Parking?", answer: "Yes" }],
      },
    });
  });

  it("records who moved an order between which statuses", async () => {
    const order = await seed.order(restaurantId, { status: "pending" });

    for (const status of ["confirmed", "preparing"]) {
      const response = await send("PUT", `/orders/${order.id}/status`, {
        status,
      });
      expect(response.status).toBe(200);
    }

    const rows = await trail("orders");
    expect(
      rows.map(({ userId, action, resourceId, changes }) => ({
        userId,
        action,
        resourceId,
        before: changes?.before,
        after: changes?.after,
      })),
    ).toEqual([
      {
        userId: ownerId,
        action: "order_confirm",
        resourceId: order.id,
        before: { status: "pending" },
        after: { status: "confirmed" },
      },
      {
        userId: ownerId,
        action: "order_update",
        resourceId: order.id,
        before: { status: "confirmed" },
        after: { status: "preparing" },
      },
    ]);
  });
});
