import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  categories,
  menuItemOptionChoiceOverrides,
  menuItemOptionGroups,
  menuItems,
  optionChoices,
  optionGroups,
  orderItems,
  restaurants,
  shopSubscriptions,
  users,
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
          "idempotency-key": crypto.randomUUID(),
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
      name: "Laksa",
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
          metadata: { name: "Laksa" },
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
    expect(
      rows.map(({ resourceId, changes }) => [
        resourceId,
        { before: changes?.before, after: changes?.after },
      ]),
    ).toEqual([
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

  describe("option deletions that reach into menu items", () => {
    const legacyOptions = { sizes: [{ id: "l", name: "L", price: 20 }] };
    let itemId: number;

    beforeEach(async () => {
      const item = await seed.menuItem(restaurantId, {
        name: "Laksa",
        options: legacyOptions as never,
      });
      itemId = item.id;
      await db().insert(optionGroups).values({
        id: "group-size",
        restaurantId,
        publicId: "size",
        kind: "size",
        name: "Size",
        type: "single",
      });
      await db().insert(optionChoices).values({
        id: "choice-large",
        groupId: "group-size",
        publicId: "large",
        name: "Large",
        priceAdjustmentCents: 2000,
      });
      await db()
        .insert(menuItemOptionGroups)
        .values({ menuItemId: itemId, groupId: "group-size" });
    });

    it("keeps the legacy options cleared by deleting an item's last group", async () => {
      const response = await send("DELETE", "/menu/option-groups/group-size");
      expect(response.status).toBe(200);

      expect(await trail("option_groups")).toHaveLength(1);
      expect(await trail("menu_items")).toEqual([
        expect.objectContaining({
          userId: ownerId,
          action: "menu_update",
          resourceId: String(itemId),
          changes: {
            before: { options: legacyOptions },
            after: { options: null },
            metadata: { name: "Laksa" },
          },
        }),
      ]);
    });

    it("records no item change while another group remains", async () => {
      await db().insert(optionGroups).values({
        id: "group-ice",
        restaurantId,
        publicId: "ice",
        kind: "choice",
        name: "Ice",
        type: "single",
      });
      await db()
        .insert(menuItemOptionGroups)
        .values({ menuItemId: itemId, groupId: "group-ice" });

      const response = await send("DELETE", "/menu/option-groups/group-size");
      expect(response.status).toBe(200);
      expect(await trail("menu_items")).toEqual([]);
    });

    it("keeps the per-item overrides removed along with a choice", async () => {
      await db().insert(menuItemOptionChoiceOverrides).values({
        menuItemId: itemId,
        choiceId: "choice-large",
        isHidden: true,
        priceAdjustmentCents: 3500,
      });

      const response = await send(
        "DELETE",
        "/menu/option-choices/choice-large",
      );
      expect(response.status).toBe(200);
      expect(await db().select().from(menuItemOptionChoiceOverrides)).toEqual(
        [],
      );

      const rows = await trail("option_choices");
      expect(rows).toHaveLength(1);
      expect(rows[0].changes?.before).toMatchObject({
        name: "Large",
        priceAdjustmentCents: 2000,
        itemOverrides: [
          { menuItemId: itemId, isHidden: true, priceAdjustmentCents: 3500 },
        ],
      });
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
        changes: {
          before: { name: category.name },
          after: { name: "Soups" },
          metadata: { name: "Soups" },
        },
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
          metadata: { name: "Audit Cafe" },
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

  it("accepts no audit rows from a client", async () => {
    const cashier = await seed.user({ role: 4, restaurantId });
    token = await testApp.authHelper.staffToken(cashier.id, 4, restaurantId);

    const response = await send("POST", "/audit/actions", {
      action_type: "menu_update",
      target_id: "1",
    });

    expect(response.status).toBe(404);
    expect(await db().select().from(auditLogs)).toEqual([]);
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

  it("records the status change of an order closed by a payment", async () => {
    const order = await seed.order(restaurantId, {
      status: "delivered",
      subtotalCents: 10000,
      totalAmountCents: 10000,
    });

    const response = await send("POST", "/payments", {
      orderId: order.id,
      paymentMode: "full",
      amount: 100,
      expectedTotal: 100,
      method: "cash",
      closeOrder: true,
    });
    expect(response.status).toBe(200);

    expect(await trail("orders")).toEqual([
      expect.objectContaining({
        userId: ownerId,
        resourceId: order.id,
        changes: {
          before: { status: "delivered" },
          after: { status: "paid" },
          metadata: { event: "ORDER_STATUS_CHANGED", role: "owner" },
        },
      }),
    ]);
  });

  it.each([
    { role: 1 as const, name: "owner" },
    { role: 4 as const, name: "cashier" },
  ])(
    "records the actor's own role on a status change: $name",
    async (actor) => {
      const user = await seed.user({ role: actor.role, restaurantId });
      token = await testApp.authHelper.staffToken(
        user.id,
        actor.role,
        restaurantId,
      );
      const order = await seed.order(restaurantId, { status: "pending" });

      const response = await send("PUT", `/orders/${order.id}/status`, {
        status: "confirmed",
      });
      expect(response.status).toBe(200);
      const [row] = await trail("orders");
      expect(row.changes?.metadata?.role).toBe(actor.name);
    },
  );

  // Service crew may work the kitchen board although they may not set these
  // order statuses directly, so the role must be recorded, not enforced.
  it.each([
    { role: 2 as const, name: "chef" },
    { role: 3 as const, name: "service" },
  ])(
    "records the actor's role when a kitchen item moves: $name",
    async (actor) => {
      const user = await seed.user({ role: actor.role, restaurantId });
      token = await testApp.authHelper.staffToken(
        user.id,
        actor.role,
        restaurantId,
      );
      const item = await seed.menuItem(restaurantId);
      const order = await seed.order(restaurantId, { status: "confirmed" });
      const [line] = await db()
        .insert(orderItems)
        .values({
          orderId: order.id,
          menuItemId: item.id,
          quantity: 1,
          unitPriceCents: 10000,
          totalPriceCents: 10000,
          status: "pending",
        })
        .returning();

      const response = await send(
        "PUT",
        `/kitchen/${restaurantId}/orders/${order.id}/items/${line.id}`,
        { status: "preparing" },
      );
      expect(response.status).toBe(200);
      const [row] = await trail("orders");
      expect(row).toMatchObject({
        userId: user.id,
        changes: {
          after: { status: "preparing" },
          metadata: { role: actor.name },
        },
      });
    },
  );

  describe("the shop's own view", () => {
    type View = {
      logs: Array<{
        resource: string;
        resourceLabel: string | null;
        actor: { name: string | null; role: number } | null;
        changes: Record<string, unknown>;
      }>;
      hasMore: boolean;
    };
    const view = async (query = "") => {
      const response = await send(
        "GET",
        `/audit-logs/restaurants/${restaurantId}${query}`,
      );
      expect(response.status).toBe(200);
      return ((await response.json()) as { data: View }).data;
    };

    it("names the order, the staff member and the actor, newest first", async () => {
      const order = await seed.order(restaurantId, {
        status: "pending",
        orderNumber: "A-0007",
      });
      await send("PUT", `/orders/${order.id}/status`, { status: "confirmed" });
      const admin = await seed.user({ role: 0 });
      await db()
        .insert(auditLogs)
        .values({
          userId: admin.id,
          restaurantId,
          action: "user_role_change",
          resource: "users",
          resourceId: ownerId,
          description: "role",
          changes: { before: { role: 2 }, after: { role: 1 } },
          createdAt: new Date(Date.now() + 1000),
        });
      const [owner] = await db()
        .select()
        .from(users)
        .where(eq(users.id, ownerId));
      const ownerName = owner.fullName ?? owner.username;

      const { logs } = await view();
      expect(logs).toEqual([
        expect.objectContaining({
          resource: "users",
          resourceLabel: ownerName,
          // Platform staff are not named to a shop.
          actor: { name: null, role: 0 },
        }),
        expect.objectContaining({
          resource: "orders",
          resourceLabel: "A-0007",
          actor: { name: ownerName, role: 1 },
        }),
      ]);
      expect(JSON.stringify(logs)).not.toContain(admin.id);
    });

    it("keeps out other shops, platform records and self-reported rows", async () => {
      const other = await seed.restaurant();
      const row = {
        userId: ownerId,
        restaurantId,
        action: "menu_update",
        resource: "menu_items",
        resourceId: "1",
        description: "x",
      };
      await db()
        .insert(auditLogs)
        .values([
          { ...row, changes: { metadata: { name: "kept" } } },
          { ...row, restaurantId: other.id },
          { ...row, resource: "shop_subscriptions" },
          { ...row, changes: { metadata: { offline: true } } },
        ]);

      const { logs } = await view();
      expect(logs.map((log) => log.changes)).toEqual([
        { metadata: { name: "kept" } },
      ]);
      const foreign = await send("GET", `/audit-logs/restaurants/${other.id}`);
      expect(foreign.status).toBe(403);
    });

    it("filters by category and day, and pages", async () => {
      const at = (day: number) => new Date(Date.UTC(2026, 0, day));
      const row = {
        restaurantId,
        action: "menu_update",
        resourceId: "1",
        description: "x",
      };
      await db()
        .insert(auditLogs)
        .values([
          { ...row, resource: "categories", createdAt: at(1) },
          { ...row, resource: "menu_items", createdAt: at(2) },
          { ...row, resource: "restaurants", createdAt: at(3) },
        ]);
      const names = async (query: string) => {
        const { logs, hasMore } = await view(query);
        return [logs.map((log) => log.resource), hasMore];
      };

      expect(await names("?category=menu")).toEqual([
        ["menu_items", "categories"],
        false,
      ]);
      expect(
        await names(`?from=${at(2).getTime()}&to=${at(2).getTime()}`),
      ).toEqual([["menu_items"], false]);
      expect(await names("?limit=2")).toEqual([
        ["restaurants", "menu_items"],
        true,
      ]);
      expect(await names("?limit=2&page=2")).toEqual([["categories"], false]);
    });
  });
});
