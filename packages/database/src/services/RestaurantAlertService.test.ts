import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { D1Database } from "@cloudflare/workers-types";
import { eq } from "drizzle-orm";
import { restaurantAlerts, restaurants } from "../schema";
import {
  createTestDatabase,
  REAL_D1_SETUP_TIMEOUT_MS,
  type TestDatabase,
} from "../testing/create-test-database";
import { RestaurantAlertService } from "./RestaurantAlertService";

const EXISTING = {
  id: "0198c3a4-5b6c-7d8e-9f01-234567890abc",
  restaurantId: "restaurant-1",
  alertType: "inventory_depleted",
  status: "open",
};

/**
 * Minimal stand-in for the drizzle query builder: every chain step returns
 * itself, and the terminal `get`/`all`/`returning` resolve to what the test
 * queued. Enough to exercise raise()'s conflict branch without a live D1.
 */
function fakeDb({
  get,
  insert,
}: {
  get: () => Promise<unknown>;
  insert?: () => Promise<unknown[]>;
}) {
  const chain: Record<string, unknown> = {};
  for (const step of ["from", "where", "orderBy", "values", "set"]) {
    chain[step] = () => chain;
  }
  chain.get = get;
  chain.all = async () => [];
  chain.returning =
    insert ??
    (async () => {
      throw new Error("insert was not expected in this test");
    });
  return {
    select: () => chain,
    insert: () => chain,
    update: () => chain,
  };
}

function serviceWith(db: unknown): RestaurantAlertService {
  const service = new RestaurantAlertService({} as D1Database, {
    JWT_SECRET: "test",
  });
  // `db` is protected; the test replaces it rather than standing up real D1.
  (service as unknown as { db: unknown }).db = db;
  return service;
}

describe("RestaurantAlertService.raise", () => {
  it("returns the open alert instead of inserting a duplicate", async () => {
    const insert = vi.fn();
    const service = serviceWith(fakeDb({ get: async () => EXISTING, insert }));

    const alert = await service.raise({
      restaurantId: "restaurant-1",
      alertType: "inventory_depleted",
      title: "Stock out",
      description: "Nasi lemak is out of stock.",
      dedupeKey: "inventory:nasi-lemak",
    });

    expect(alert).toEqual(EXISTING);
    expect(insert).not.toHaveBeenCalled();
  });

  it("falls back to the winner's row when a concurrent raise wins the index", async () => {
    // The pre-read misses, so both producers try to insert and one loses to the
    // partial unique index. Losing must not surface as an error to the caller.
    const get = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(EXISTING);
    const insert = vi.fn(async () => {
      throw new Error("D1_ERROR: UNIQUE constraint failed: restaurant_alerts");
    });

    const service = serviceWith(fakeDb({ get, insert }));

    await expect(
      service.raise({
        restaurantId: "restaurant-1",
        alertType: "inventory_depleted",
        title: "Stock out",
        description: "Nasi lemak is out of stock.",
        dedupeKey: "inventory:nasi-lemak",
      }),
    ).resolves.toEqual(EXISTING);

    expect(insert).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("rethrows an insert failure that is not a duplicate", async () => {
    const service = serviceWith(
      fakeDb({
        get: async () => null,
        insert: async () => {
          throw new Error("D1_ERROR: no such table: restaurant_alerts");
        },
      }),
    );

    await expect(
      service.raise({
        restaurantId: "restaurant-1",
        alertType: "inventory_depleted",
        title: "Stock out",
        description: "Nasi lemak is out of stock.",
        dedupeKey: "inventory:nasi-lemak",
      }),
    ).rejects.toThrow("no such table");
  });

  it("does not pre-read when the producer sets no dedupe key", async () => {
    const get = vi.fn(async () => null);
    const service = serviceWith(
      fakeDb({ get, insert: async () => [EXISTING] }),
    );

    await service.raise({
      restaurantId: "restaurant-1",
      alertType: "payment_failed",
      title: "Payment failed",
      description: "A card payment was declined.",
    });

    expect(get).not.toHaveBeenCalled();
  });
});

describe("RestaurantAlertService.raiseWithStatus", () => {
  const input = {
    restaurantId: "restaurant-1",
    alertType: "inventory_depleted",
    title: "Stock out",
    description: "Nasi lemak is out of stock.",
    dedupeKey: "inventory:nasi-lemak",
  };

  it("reports created when this call inserted the row", async () => {
    const service = serviceWith(
      fakeDb({ get: async () => null, insert: async () => [EXISTING] }),
    );

    await expect(service.raiseWithStatus(input)).resolves.toEqual({
      alert: EXISTING,
      created: true,
    });
  });

  it("reports not created for a deduped hit and for a lost race", async () => {
    const hit = serviceWith(fakeDb({ get: async () => EXISTING }));
    await expect(hit.raiseWithStatus(input)).resolves.toEqual({
      alert: EXISTING,
      created: false,
    });

    const get = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(EXISTING);
    const race = serviceWith(
      fakeDb({
        get,
        insert: async () => {
          throw new Error("UNIQUE constraint failed: restaurant_alerts");
        },
      }),
    );
    await expect(race.raiseWithStatus(input)).resolves.toEqual({
      alert: EXISTING,
      created: false,
    });
  });
});

/**
 * The class promises tenant scoping in the WHERE clause itself. The fake db
 * above cannot see a WHERE, so these run against real D1.
 */
describe("RestaurantAlertService tenant scoping (real D1)", () => {
  let testDb: TestDatabase;
  const SHOP_A = "alert-shop-a";
  const SHOP_B = "alert-shop-b";

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    for (const id of [SHOP_A, SHOP_B]) {
      await testDb.drizzle.insert(restaurants).values({
        id,
        name: id,
        type: "restaurant",
        category: "casual",
        address: "1 Alert Street",
        district: "Central",
        city: "Taipei",
        phone: "0200000000",
        settings: {},
        isAvailable: true,
        isActive: true,
      } as never);
    }
  });

  const service = () =>
    new RestaurantAlertService(testDb.bindings.DB, { JWT_SECRET: "test" });

  const raiseIn = (restaurantId: string) =>
    service().raiseWithStatus({
      restaurantId,
      alertType: "inventory_depleted",
      title: "Stock out",
      description: "Nasi lemak is out of stock.",
      dedupeKey: "inventory:nasi-lemak",
    });

  async function statusOf(id: string) {
    const [row] = await testDb.drizzle
      .select({ status: restaurantAlerts.status })
      .from(restaurantAlerts)
      .where(eq(restaurantAlerts.id, id));
    return row?.status;
  }

  it("does not let another restaurant read, resolve or escalate an alert", async () => {
    const { alert } = await raiseIn(SHOP_A);

    await expect(service().getById(alert.id, SHOP_B)).resolves.toBeNull();
    await expect(
      service().resolve(alert.id, SHOP_B, "user-b"),
    ).resolves.toBeNull();
    await expect(
      service().escalate(alert.id, SHOP_B, "user-b"),
    ).resolves.toBeNull();
    await expect(service().listOpen(SHOP_B)).resolves.toEqual([]);
    expect(await statusOf(alert.id)).toBe("open");

    await expect(
      service().resolve(alert.id, SHOP_A, "user-a"),
    ).resolves.toMatchObject({ status: "resolved", resolvedBy: "user-a" });
    // Only an open alert transitions; a second close is a miss.
    await expect(
      service().resolve(alert.id, SHOP_A, "user-a"),
    ).resolves.toBeNull();
  });

  it("scopes the dedupe key per restaurant and reopens once resolved", async () => {
    const first = await raiseIn(SHOP_A);
    const repeat = await raiseIn(SHOP_A);
    const otherShop = await raiseIn(SHOP_B);

    expect(first.created).toBe(true);
    expect(repeat).toMatchObject({
      created: false,
      alert: { id: first.alert.id },
    });
    expect(otherShop.created).toBe(true);
    expect(otherShop.alert.id).not.toBe(first.alert.id);

    await service().resolve(first.alert.id, SHOP_A, "user-a");
    const again = await raiseIn(SHOP_A);
    expect(again.created).toBe(true);
    expect(again.alert.id).not.toBe(first.alert.id);
  });
});
