import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../utils/api-error";
import {
  resolveOrderIdentity,
  toOrderLookupInput,
  type OrderIdentityRow,
} from "./order-identity";

// Drizzle's D1 driver reads selected columns through raw(), as value arrays.
function createDb(rows: Array<OrderIdentityRow | null>) {
  const bind = vi.fn((..._bindings: unknown[]) => ({
    raw: vi.fn(async () => {
      const row = rows.shift();
      return row ? [[row.id, row.order_number, row.restaurant_id]] : [];
    }),
  }));
  const prepare = vi.fn((_sql: string) => ({ bind }));
  const db = { prepare } as unknown as D1Database;
  return Object.assign(db, { bind, prepare });
}

const ALIAS_PREDICATE =
  /"orders"\."id" = \? or "orders"\."order_number" = \? or "orders"\."client_mutation_id" = \?/;

describe("order identity resolver", () => {
  it("normalizes UUID and alias order identifiers as lookup keys", () => {
    expect(toOrderLookupInput("018f0000-0000-7000-8000-000000000042")).toEqual({
      lookupKey: "018f0000-0000-7000-8000-000000000042",
    });
    expect(toOrderLookupInput(" ORD-42 ")).toEqual({ lookupKey: "ORD-42" });
  });

  it.each(["", " "])(
    "rejects invalid identifier %j before querying",
    async (identifier) => {
      const db = createDb([]);
      await expect(
        resolveOrderIdentity(db, identifier, { restaurantId: "restaurant-1" }),
      ).rejects.toMatchObject({
        code: "ORDER_ID_INVALID",
        status: 400,
      });
      expect(db.prepare).not.toHaveBeenCalled();
    },
  );

  it("reads an order id by primary key, inside the given restaurant", async () => {
    const orderId = "018f0000-0000-7000-8000-000000000101";
    const db = createDb([
      { id: orderId, order_number: "ORD-101", restaurant_id: "restaurant-1" },
    ]);

    const row = await resolveOrderIdentity(db, orderId, {
      restaurantId: "restaurant-1",
    });

    expect(row).toEqual({
      id: orderId,
      publicId: orderId,
      orderNumber: "ORD-101",
      restaurantId: "restaurant-1",
    });
    expect(db.prepare).toHaveBeenCalledOnce();
    const [query] = db.prepare.mock.calls[0];
    // Tenant isolation: another shop's order must not match by id either.
    expect(query).toMatch(
      /where \("orders"\."id" = \? and "orders"\."restaurant_id" = \?\)/,
    );
    expect(query).not.toMatch(/order_number" = /);
    expect(db.bind).toHaveBeenCalledWith(orderId, "restaurant-1", 1);
  });

  it("falls back to the aliases for an id-shaped value that is no order id", async () => {
    // Client mutation ids are UUIDs too.
    const mutationId = "018f0000-0000-7000-8000-000000000202";
    const db = createDb([
      null,
      { id: "o-2", order_number: "ORD-2", restaurant_id: "restaurant-1" },
    ]);

    await expect(
      resolveOrderIdentity(db, mutationId, { restaurantId: "restaurant-1" }),
    ).resolves.toMatchObject({ id: "o-2" });

    expect(db.prepare).toHaveBeenCalledTimes(2);
    expect(db.prepare.mock.calls[1][0]).toMatch(ALIAS_PREDICATE);
    expect(db.bind).toHaveBeenLastCalledWith(
      mutationId,
      mutationId,
      mutationId,
      "restaurant-1",
      1,
    );
  });

  it("goes straight to the aliases for any other shape", async () => {
    const db = createDb([
      { id: "o-3", order_number: "ORD-3", restaurant_id: "restaurant-1" },
    ]);

    await resolveOrderIdentity(db, "ORD-3", { restaurantId: "restaurant-1" });

    expect(db.prepare).toHaveBeenCalledOnce();
    expect(db.prepare.mock.calls[0][0]).toMatch(ALIAS_PREDICATE);
    expect(db.prepare.mock.calls[0][0]).toContain(
      '"orders"."restaurant_id" = ?',
    );
  });

  it.each(["ORD-303", "303", "018f0000-0000-7000-8000-000000000303"])(
    "requires restaurant scope for %s by default and never queries",
    async (identifier) => {
      const db = createDb([]);
      await expect(resolveOrderIdentity(db, identifier)).rejects.toMatchObject({
        code: "RESTAURANT_ID_REQUIRED",
        status: 400,
      });
      expect(db.prepare).not.toHaveBeenCalled();
    },
  );

  it("queries without a restaurant filter only when aliases are explicitly unscoped", async () => {
    const db = createDb([
      { id: "o-1", order_number: "ORD-1", restaurant_id: "restaurant-9" },
    ]);

    await expect(
      resolveOrderIdentity(db, "ORD-1", { requireRestaurantForAliases: false }),
    ).resolves.toMatchObject({ id: "o-1", restaurantId: "restaurant-9" });
    expect(db.prepare.mock.calls[0][0]).not.toContain(
      '"orders"."restaurant_id" = ?',
    );
    expect(db.bind).toHaveBeenCalledWith("ORD-1", "ORD-1", "ORD-1", 1);
  });

  it("maps misses to ORDER_NOT_FOUND", async () => {
    await expect(
      resolveOrderIdentity(createDb([null]), "303", {
        restaurantId: "restaurant-1",
      }),
    ).rejects.toBeInstanceOf(ApiError);

    await expect(
      resolveOrderIdentity(createDb([null]), "303", {
        restaurantId: "restaurant-1",
      }),
    ).rejects.toMatchObject({
      code: "ORDER_NOT_FOUND",
      status: 404,
    });
  });
});
