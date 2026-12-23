import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  categories,
  menuItems,
  seats,
  shopSubscriptions,
  tables,
} from "@makanmasak/database";
import { asc, eq } from "drizzle-orm";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers, type SeedHelpers } from "./helpers/seed-helper";

describe("restoring deleted menu items and tables (real D1)", () => {
  let testApp: RealIntegrationTestApp;
  let seed: SeedHelpers;
  let restaurantId: string;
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
    ({ restaurantId, token } = await shop());
  });

  const db = () => testApp.testDb.drizzle;

  async function shop() {
    const { id } = await seed.restaurant();
    await db()
      .insert(shopSubscriptions)
      .values({ restaurantId: id, planTier: "trial" });
    const owner = await seed.user({ role: 1, restaurantId: id });
    return {
      restaurantId: id,
      token: await testApp.authHelper.ownerToken(owner.id, id),
    };
  }

  async function send(
    method: string,
    path: string,
    body?: unknown,
    as = token,
  ) {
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
          authorization: `Bearer ${as}`,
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
    const json = (await response.json()) as {
      data: never;
      error?: { code: string };
    };
    return { status: response.status, ...json };
  }

  const itemRow = async (id: number) =>
    (await db().select().from(menuItems).where(eq(menuItems.id, id)))[0];
  const tableRow = async (id: number) =>
    (await db().select().from(tables).where(eq(tables.id, id)))[0];

  async function createTable(number: string, extra = {}) {
    const created = await send("POST", "/tables", {
      restaurantId,
      number,
      capacity: 4,
      ...extra,
    });
    expect(created.status).toBe(201);
    return (created.data as { id: number }).id;
  }

  it("restores an item as unavailable, together with its deleted category", async () => {
    const { id } = await seed.menuItem(restaurantId, {
      name: "Laksa",
      priceCents: 12000,
    });
    const { categoryId } = await itemRow(id);
    expect((await send("DELETE", `/menu/items/${id}`)).status).toBe(200);
    expect(
      (await send("DELETE", `/menu/categories/${categoryId}`)).status,
    ).toBe(200);

    const list = await send("GET", `/menu/${restaurantId}/items/deleted`);
    expect(list.data).toEqual([
      expect.objectContaining({ id, name: "Laksa", priceCents: 12000 }),
    ]);

    expect((await send("POST", `/menu/items/${id}/restore`)).status).toBe(200);

    expect(await itemRow(id)).toMatchObject({
      deletedAt: null,
      isAvailable: false,
      priceCents: 12000,
    });
    const [category] = await db()
      .select()
      .from(categories)
      .where(eq(categories.id, categoryId));
    expect(category).toMatchObject({ deletedAt: null, isActive: true });
    expect(
      (await send("GET", `/menu/${restaurantId}/items/deleted`)).data,
    ).toEqual([]);

    const restores = await db()
      .select({ resource: auditLogs.resource })
      .from(auditLogs)
      .where(eq(auditLogs.action, "menu_restore"))
      .orderBy(asc(auditLogs.resource));
    expect(restores.map((row) => row.resource)).toEqual([
      "categories",
      "menu_items",
    ]);

    // Nothing left to restore.
    expect((await send("POST", `/menu/items/${id}/restore`)).status).toBe(404);
  });

  it("restores a table with its QR code and only the seats deleted with it", async () => {
    const id = await createTable("A1", { qrMode: "seat", seatCount: 3 });
    const { qrCode } = await tableRow(id);
    const [first] = await db()
      .select()
      .from(seats)
      .where(eq(seats.tableId, id))
      .orderBy(asc(seats.id));
    await db()
      .update(seats)
      .set({ deletedAt: new Date(1_700_000_000_000), isActive: false })
      .where(eq(seats.id, first.id));

    expect((await send("DELETE", `/tables/${id}`)).status).toBe(200);
    expect(
      (await send("GET", `/tables/deleted?restaurantId=${restaurantId}`)).data,
    ).toEqual([expect.objectContaining({ id, number: "A1", capacity: 4 })]);

    expect((await send("POST", `/tables/${id}/restore`)).status).toBe(200);

    expect(await tableRow(id)).toMatchObject({
      deletedAt: null,
      isActive: true,
      qrCode,
    });
    const after = await db()
      .select()
      .from(seats)
      .where(eq(seats.tableId, id))
      .orderBy(asc(seats.id));
    expect(
      after.map((seat) => [seat.deletedAt === null, seat.isActive]),
    ).toEqual([
      [false, false],
      [true, true],
      [true, true],
    ]);
  });

  it("refuses a table whose number is in use, leaving table and seats deleted", async () => {
    const id = await createTable("A1", { qrMode: "seat", seatCount: 2 });
    expect((await send("DELETE", `/tables/${id}`)).status).toBe(200);
    await createTable("A1");

    const response = await send("POST", `/tables/${id}/restore`);
    expect(response.status).toBe(409);
    expect(response.error?.code).toBe("TABLE_NUMBER_TAKEN");

    expect((await tableRow(id)).deletedAt).not.toBeNull();
    const left = await db().select().from(seats).where(eq(seats.tableId, id));
    expect(left.every((seat) => seat.deletedAt !== null)).toBe(true);
  });

  it("keeps other shops and non-owners out", async () => {
    const item = await seed.menuItem(restaurantId);
    const tableId = await createTable("A1");
    await send("DELETE", `/menu/items/${item.id}`);
    await send("DELETE", `/tables/${tableId}`);
    const other = await shop();
    const cashier = await seed.user({ role: 4, restaurantId });
    const cashierToken = await testApp.authHelper.staffToken(
      cashier.id,
      4,
      restaurantId,
    );

    for (const as of [other.token, cashierToken]) {
      for (const [method, path] of [
        ["GET", `/menu/${restaurantId}/items/deleted`],
        ["POST", `/menu/items/${item.id}/restore`],
        ["GET", `/tables/deleted?restaurantId=${restaurantId}`],
        ["POST", `/tables/${tableId}/restore`],
      ]) {
        const { status } = await send(method, path, undefined, as);
        expect([method, path, status]).toEqual([method, path, 403]);
      }
    }
    expect((await itemRow(item.id)).deletedAt).not.toBeNull();
    expect((await tableRow(tableId)).deletedAt).not.toBeNull();
  });
});
