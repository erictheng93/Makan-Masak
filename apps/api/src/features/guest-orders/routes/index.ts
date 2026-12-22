/**
 * Guest Orders Routes
 * Public endpoints for unauthenticated QR code ordering.
 * Guest access uses KV tokens; valid customer tokens optionally associate an
 * order with its customer without changing anonymous ordering.
 */

import { requireWaitingPreorderAccess } from "../../../shared/services/waiting-ticket-access";
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import {
  createDatabase,
  orders,
  restaurants,
  tables,
  seats,
} from "@makanmasak/database";
import type { Env } from "../../../types/env";
import {
  guestTokenAuth,
  generateGuestToken,
  guestActiveOrderSlotKeys,
  GUEST_ACTIVE_ORDER_LIMIT,
  resolveGuestLockIdentity,
} from "../../../middleware/guestAuth";
import { optionalCanonicalCustomerAuthMiddleware } from "../../../middleware/auth";
import {
  createGuestOrderSchema,
  addGuestOrderItemsSchema,
} from "../schemas/validation";
import { OrdersService } from "../../orders/services/OrdersService";
import {
  assertShopModeEnabled,
  assertShopQrCurrent,
} from "../../orders/services/shop-mode-gate";
import {
  resolveCouponCustomerIdentity,
  resolveGuestCouponIdentity,
} from "../services/guest-coupon-identity";
import { assertDineInQr } from "../../qr-codes/services/assert-dine-in-qr";
import { enforceGuestOrderThrottle } from "../services/guest-order-throttle";
import {
  ApiError,
  notFound,
  forbidden,
  badRequest,
  conflict,
} from "../../../shared/utils/api-error";
import { enforceQuota } from "../../../middleware/quotaGate";
import { ephemeralStore } from "../../../shared/utils/ephemeral-store";
import { meterEmit } from "../../../shared/utils/meter";
import { validateBody } from "../../../shared/middleware";
import { deferAfterResponse } from "../../../shared/utils/defer-after-response";
import { assertOrderCouponsAllowed } from "../../coupons/services/coupons-module";
import {
  findReplayedOrder,
  orderReplayContext,
  orderReplayRecord,
  type OrderReplayRecord,
} from "../../orders/services/order-replay";
import { toDinerOrder } from "../../orders/services/diner-order";
import type { Order } from "@makanmasak/shared-types";

const app = new Hono<{ Bindings: Env }>();

function replayBody({
  order,
  record,
}: {
  order: Order;
  record: OrderReplayRecord;
}) {
  return {
    success: true,
    data: {
      order: toDinerOrder(order),
      guestToken: record.guestToken,
      tokenExpiresAt: record.tokenExpiresAt,
      replayed: true,
    },
  };
}

// ─── POST / ─── Create guest order (optional customer auth, rate limited) ───
app.post(
  "/",
  optionalCanonicalCustomerAuthMiddleware,
  validateBody(createGuestOrderSchema),
  async (c) => {
    const data = c.get("validatedBody");
    const customer = c.get("customer");

    // Before any database work: the cheapest request to serve is the one a
    // flooder never gets to pay for.
    await enforceGuestOrderThrottle(c, data.restaurantId);

    // Before every other check: the order this repeats may itself have used up
    // the quota, the stock, the coupon or the last open-order slot.
    const requestLockIdentity = resolveGuestLockIdentity(c.req);
    const replay = await orderReplayContext(
      data,
      customer
        ? `customer:${customer.id}`
        : requestLockIdentity &&
            `${requestLockIdentity.kind}:${requestLockIdentity.value}`,
    );
    const ordersService = new OrdersService(c.env);
    const replayed = await findReplayedOrder(c.env, ordersService, replay);
    if (replayed) return c.json(replayBody(replayed), 200);

    await enforceQuota(c, "orders.created", {
      restaurantId: data.restaurantId,
    });

    const db = createDatabase(c.env.DB);

    // The reads below are independent of one another, so issue them together
    // (each is a ~100-200ms round trip) and then judge the results in the
    // original order, which keeps every error's precedence unchanged.
    const isDineIn = data.orderType === "table" || data.orderType === "seat";
    // Brand-new anonymous guests have no identity yet; using IP here
    // incorrectly makes a restaurant's shared WiFi/CGNAT address the lock.
    const activeSlotKeys = requestLockIdentity
      ? guestActiveOrderSlotKeys(data.restaurantId, requestLockIdentity)
      : [];
    // Never rejects: the failure is rethrown at its original position below.
    const qrFailure: Promise<unknown> = isDineIn
      ? Promise.resolve(
          assertDineInQr(c.env, {
            restaurantId: data.restaurantId,
            tableId: data.tableId!,
            seatId: data.orderType === "seat" ? data.seatId : undefined,
            qrCode: data.qrCode,
          }),
        ).then(
          () => undefined,
          (error: unknown) => error ?? new Error("QR verification failed"),
        )
      : Promise.resolve(undefined);

    const [restaurant, activeSlots, table, seat] = await Promise.all([
      db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, data.restaurantId))
        .get(),
      Promise.all(activeSlotKeys.map((key) => ephemeralStore(c.env).get(key))),
      isDineIn
        ? db.select().from(tables).where(eq(tables.id, data.tableId!)).get()
        : undefined,
      data.orderType === "seat"
        ? db.select().from(seats).where(eq(seats.id, data.seatId!)).get()
        : undefined,
    ]);

    // 1. Check restaurant and allowGuestOrders
    if (!restaurant) {
      throw notFound("Restaurant not found");
    }

    if (!restaurant.isActive || !restaurant.isAvailable) {
      throw badRequest("Restaurant is currently unavailable");
    }

    // Guest ordering is on unless the owner switched it off; an unset key
    // (every newly provisioned restaurant) means allowed.
    const settings = restaurant.settings as Record<string, unknown> | null;
    if (settings?.allowGuestOrders === false) {
      throw forbidden("Guest orders are not enabled for this restaurant");
    }

    // Shop orders ride the shop QR channel, which the owner can switch off.
    // Reuses the row already loaded above rather than re-reading it.
    if (data.orderType === "shop") {
      assertShopModeEnabled(restaurant.enableShopMode);
      assertShopQrCurrent(restaurant.shopQrCode, data.shopQrCode);
    }

    // 2. Open-order limit for this device (see activeSlotKeys above).
    if (activeSlotKeys.length > 0 && activeSlots.every(Boolean)) {
      if (data.clientMutationId) {
        const duplicateMutation = await db
          .select({ id: orders.id })
          .from(orders)
          .where(
            and(
              eq(orders.restaurantId, data.restaurantId),
              eq(orders.clientMutationId, data.clientMutationId),
            ),
          )
          .get();

        if (duplicateMutation) {
          throw conflict(
            "Client mutation has already been processed",
            "CLIENT_MUTATION_DUPLICATE",
          );
        }
      }

      throw new ApiError(
        "ACTIVE_GUEST_ORDER_EXISTS",
        `You already have ${GUEST_ACTIVE_ORDER_LIMIT} orders in progress at this restaurant. Ask a member of staff to add to them.`,
        429,
      );
    }

    // 3. Validate table/seat if needed
    if (isDineIn) {
      if (!table || String(table.restaurantId) !== data.restaurantId) {
        throw badRequest(
          "Table not found or does not belong to this restaurant",
        );
      }

      // A bare tableId proves nothing: require the signed QR (also rejects
      // inactive/deleted tables and seats and superseded stickers).
      const failure = await qrFailure;
      if (failure) throw failure;
    }

    if (data.orderType === "seat") {
      if (!seat || seat.tableId !== data.tableId) {
        throw badRequest("Seat not found or does not belong to this table");
      }
    }

    if (data.waitingListId) {
      await requireWaitingPreorderAccess(
        c,
        data.waitingListId,
        data.restaurantId,
      );
    }

    await assertOrderCouponsAllowed(
      c.env,
      data.restaurantId,
      data.couponCodes ?? (data.couponCode ? [data.couponCode] : []),
    );

    // 4. Create order via OrdersService
    const fulfillmentType =
      data.deliveryInfo?.type ??
      (data.orderType === "shop" ? "takeaway" : "dine_in");

    const guestToken = generateGuestToken();
    const tokenExpiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000);
    const slotKeys = requestLockIdentity
      ? activeSlotKeys
      : guestActiveOrderSlotKeys(data.restaurantId, {
          kind: "token",
          value: guestToken,
        });
    let order;
    try {
      order = await ordersService.createOrder(
        {
          restaurantId: data.restaurantId,
          customerId: customer?.id,
          // Only pass tableId for table/seat orders — shop orders don't need a table
          tableId: data.orderType === "shop" ? undefined : data.tableId,
          seatId: data.orderType === "seat" ? data.seatId : undefined,
          waitingListId: data.waitingListId,
          waitingListCustomerPhone: data.customerPhone,
          // `customerPhone` used to feed the waiting-list lookup and nothing
          // else, so a guest who filled in 聯絡電話 on the cart had it validated,
          // sent and then dropped: `customer_info` stored the name alone and the
          // shop had no way to call the diner back about their order.
          customerInfo: {
            name: data.guestName,
            ...(data.customerPhone ? { phone: data.customerPhone } : {}),
          },
          items: data.items.map((item) => ({
            menuItemId: item.menuItemId,
            quantity: item.quantity,
            customizations: item.customizations,
            notes: item.notes,
          })),
          notes: data.notes,
          couponCode: data.couponCode,
          couponCodes: data.couponCodes,
          couponGuestIdentity:
            data.couponCode || data.couponCodes?.length
              ? customer?.id
                ? await resolveCouponCustomerIdentity(customer.id)
                : await resolveGuestCouponIdentity(c.req)
              : undefined,
          clientMutationId: data.clientMutationId,
          orderType: data.orderType,
          deliveryInfo: {
            type: fulfillmentType,
            address: data.deliveryInfo?.address,
            phone: data.deliveryInfo?.phone,
            instructions: data.deliveryInfo?.instructions,
            deliveryFee: data.deliveryInfo?.deliveryFee,
          },
          guestAccess: { token: guestToken, tokenExpiresAt, slotKeys },
          replayRecord: replay
            ? orderReplayRecord(replay, {
                guestToken,
                tokenExpiresAt: tokenExpiresAt.toISOString(),
              })
            : undefined,
        },
        undefined,
        { defer: deferAfterResponse(c) },
      );
    } catch (error) {
      // A first attempt still in flight can commit between the lookup above
      // and this insert.
      const committed = await findReplayedOrder(c.env, ordersService, replay);
      if (committed) return c.json(replayBody(committed), 200);

      // The database service now rejects its own business rules as ApiErrors
      // (#352), so they arrive complete with code, status and details. Rewrap
      // one here and the details are lost and the status is decided twice.
      //
      // This replaces the `/^Menu item \d+ is not available$/` arm that used to
      // live here: `prepareOrderItems` was its only producer and it now throws
      // ApiError("MENU_ITEM_UNAVAILABLE", …, 409) itself — the same code and
      // status this arm was assigning, plus the menu item id in details.
      if (error instanceof ApiError) throw error;

      if (
        error instanceof Error &&
        error.message === "CLIENT_MUTATION_DUPLICATE"
      ) {
        throw conflict(
          "Client mutation has already been processed",
          "CLIENT_MUTATION_DUPLICATE",
        );
      }

      throw error;
    }

    await meterEmit(c, "orders.created", {
      restaurantId: data.restaurantId,
    });

    return c.json(
      {
        success: true,
        data: {
          order: toDinerOrder(order),
          guestToken,
          tokenExpiresAt: tokenExpiresAt.toISOString(),
        },
      },
      201,
    );
  },
);

// ─── GET /:id ─── View guest order (guest token required) ───
app.get("/:id", guestTokenAuth, async (c) => {
  const orderId = c.req.param("id");
  if (!orderId) throw badRequest("Missing order id");

  const ordersService = new OrdersService(c.env);
  const order = await ordersService.getOrder(orderId);

  if (!order) {
    throw notFound("Order not found");
  }

  return c.json({ success: true, data: { order: toDinerOrder(order) } });
});

// ─── POST /:id/items ─── Add items to guest order (guest token required) ───
app.post(
  "/:id/items",
  guestTokenAuth,
  validateBody(addGuestOrderItemsSchema),
  async (c) => {
    const orderId = c.req.param("id");
    if (!orderId) throw badRequest("Missing order id");
    const data = c.get("validatedBody");

    const ordersService = new OrdersService(c.env);
    const order = await ordersService.getOrder(orderId);

    if (!order) {
      throw notFound("Order not found");
    }

    // Only allow adding items to pending or confirmed orders
    const status = String(order.status).toLowerCase();
    if (status !== "pending" && status !== "confirmed") {
      throw badRequest(`Cannot add items to an order with status: ${status}`);
    }

    // Enforce guest item limit (20 total)
    const existingItemCount = order.items?.length ?? 0;
    if (existingItemCount + data.items.length > 20) {
      throw badRequest("Guest orders cannot exceed 20 items total");
    }

    const updatedOrder = await ordersService.addItemsToOrder(
      orderId,
      data.items,
    );

    return c.json({
      success: true,
      data: { order: updatedOrder && toDinerOrder(updatedOrder) },
      message: "Items added successfully",
    });
  },
);

// ─── POST /:id/cancel ─── Cancel guest order (guest token required) ───
app.post("/:id/cancel", guestTokenAuth, async (c) => {
  const orderId = c.req.param("id");
  if (!orderId) throw badRequest("Missing order id");

  const ordersService = new OrdersService(c.env);
  const order = await ordersService.getOrder(orderId);

  if (!order) {
    throw notFound("Order not found");
  }

  // Only allow cancelling pending or confirmed orders
  const status = String(order.status).toLowerCase();
  if (status !== "pending" && status !== "confirmed") {
    throw badRequest(`Cannot cancel an order with status: ${status}`);
  }

  const cancelledOrder = await ordersService.cancelOrder(
    orderId,
    "Cancelled by guest",
    undefined,
    undefined,
    undefined,
    { refusePaid: true },
  );

  // Clean up KV keys. The active-order lock is keyed by whatever identity the
  // device held when the order was created, so resolve it via the
  // `guest_active_lookup:{orderId}` reverse mapping written at creation (same
  // as the admin cancel path). Fall back to rebuilding the key from the
  // identity this request presents — usually the same one.
  const guestData = c.get("guestOrder");
  const requestLockIdentity = resolveGuestLockIdentity(c.req);
  const lookupKey = `guest_active_lookup:${orderId}`;
  const store = ephemeralStore(c.env);
  const mappedKey = await store.get(lookupKey);
  // Without a reverse mapping, only release slots still owned by this order.
  const activeOrderKeys = mappedKey
    ? [mappedKey]
    : requestLockIdentity
      ? guestActiveOrderSlotKeys(guestData.restaurantId, requestLockIdentity)
      : [];
  await Promise.allSettled([
    ...activeOrderKeys.map((key) => store.delete(key, orderId)),
    store.delete(lookupKey),
  ]);

  // The guest token is left in place. It is scoped to this order and expires
  // on its own, and the tracking page refetches with it straight after a
  // successful cancel; deleting it turned that refetch into an error. A staff
  // cancellation never deleted it either.

  return c.json({
    success: true,
    data: { order: cancelledOrder && toDinerOrder(cancelledOrder) },
    message: "Order cancelled successfully",
  });
});

export default app;
