import { and, eq, or, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { orders } from "@makanmasak/database";
import { isValidUUID } from "@makanmasak/utils";
import { ApiError } from "../utils/api-error";

export type OrderIdentifier = string | number;

export interface OrderIdentityRow {
  id: string;
  order_number: string;
  restaurant_id: string;
}

export interface OrderIdentity {
  id: string;
  publicId: string;
  orderNumber: string;
  restaurantId: string;
}

export interface OrderIdentityOptions {
  restaurantId?: string;
  requireRestaurantForAliases?: boolean;
}

export type OrderLookupInput = { lookupKey: string };

export function toOrderLookupInput(
  identifier: OrderIdentifier,
): OrderLookupInput {
  const lookupKey = String(identifier).trim();
  if (!lookupKey) {
    throw new ApiError(
      "ORDER_ID_INVALID",
      "Order id must be a non-empty UUID or order alias",
      400,
    );
  }

  return { lookupKey };
}

export async function resolveOrderIdentity(
  db: D1Database,
  identifier: OrderIdentifier,
  options: OrderIdentityOptions = {},
): Promise<OrderIdentity> {
  const requireRestaurantForAliases =
    options.requireRestaurantForAliases ?? true;
  const restaurantId = options.restaurantId?.trim();
  const lookup = toOrderLookupInput(identifier);

  if (requireRestaurantForAliases && !restaurantId) {
    throw new ApiError(
      "RESTAURANT_ID_REQUIRED",
      "restaurantId is required for order aliases",
      400,
    );
  }
  const key = lookup.lookupKey;
  const orderDb = drizzle(db);
  const find = async (match: SQL | undefined) => {
    const [found] = await orderDb
      .select({
        id: orders.id,
        order_number: orders.orderNumber,
        restaurant_id: orders.restaurantId,
      })
      .from(orders)
      .where(
        and(
          match,
          restaurantId ? eq(orders.restaurantId, restaurantId) : undefined,
        ),
      )
      .limit(1);
    return found;
  };

  // ORed with the aliases, an id lookup walks the restaurant's order history.
  const row =
    (isValidUUID(key) ? await find(eq(orders.id, key)) : undefined) ??
    (await find(
      or(
        eq(orders.id, key),
        eq(orders.orderNumber, key),
        eq(orders.clientMutationId, key),
      ),
    ));

  if (!row) {
    throw new ApiError("ORDER_NOT_FOUND", "Order not found", 404);
  }

  return {
    id: row.id,
    publicId: row.id,
    orderNumber: row.order_number,
    restaurantId: row.restaurant_id,
  };
}
