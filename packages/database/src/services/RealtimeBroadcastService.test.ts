import { describe, expect, it, vi } from "vitest";
import { RealtimeEventType } from "@makanmasak/shared-types";
import { RealtimeBroadcastService } from "./RealtimeBroadcastService";
import type {
  NewOrderEvent,
  OrderCancelledEvent,
  OrderStatusUpdateEvent,
} from "@makanmasak/shared-types";

function createRealtimeEnv() {
  const fetch = vi.fn().mockImplementation(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          success: true,
          eventId: "evt-market-1",
          recipientCount: 2,
        }),
      ),
    ),
  );
  const idFromName = vi.fn((name: string) => ({ name }));
  const get = vi.fn(() => ({ fetch }));

  return {
    env: {
      REALTIME_SESSION: {
        idFromName,
        get,
      },
    } as never,
    fetch,
    idFromName,
    get,
  };
}

function newOrderEvent(): NewOrderEvent {
  return {
    type: RealtimeEventType.NEW_ORDER,
    eventId: "evt-market-1",
    timestamp: 1780308000000,
    restaurantId: "restaurant-1",
    data: {
      orderId: 1001,
      orderNumber: "A001",
      items: [
        {
          orderItemId: 501,
          menuItemId: 101,
          menuItemName: "雞排",
          quantity: 2,
          price: 80,
        },
      ],
      totalAmount: 160,
      orderSource: "market_checkout",
      notes: "市場聯合結帳 checkout-1",
      customer: { name: "Guest" },
    },
  };
}

function orderStatusUpdateEvent(): OrderStatusUpdateEvent {
  return {
    type: RealtimeEventType.ORDER_STATUS_UPDATE,
    eventId: "evt-status-1",
    timestamp: 1780308000000,
    restaurantId: "restaurant-1",
    data: {
      orderId: 1001,
      orderNumber: "A001",
      status: "ready",
      updatedBy: {
        userId: "staff-1",
        userName: "Staff",
        role: "staff",
      },
    },
  };
}

function orderCancelledEvent(): OrderCancelledEvent {
  return {
    type: RealtimeEventType.ORDER_CANCELLED,
    eventId: "evt-cancel-1",
    timestamp: 1780308000000,
    restaurantId: "restaurant-1",
    data: {
      orderId: "order-1001",
      orderNumber: "A001",
      reason: "Cancelled by user",
      cancelledBy: { userId: "staff-1", userName: "System", role: "admin" },
    },
  };
}

describe("RealtimeBroadcastService", () => {
  it("delivers staff menu availability to both admin and kitchen", async () => {
    const { env, idFromName } = createRealtimeEnv();
    await new RealtimeBroadcastService(env).broadcastMenuAvailabilityUpdate({
      type: RealtimeEventType.MENU_AVAILABILITY_UPDATE,
      eventId: "menu",
      timestamp: Date.now(),
      restaurantId: "restaurant-1",
      data: { menuItemId: 1, menuItemName: "Laksa", isAvailable: false },
    });
    expect(idFromName.mock.calls.map(([name]) => name)).toEqual([
      "admin:restaurant-1",
      "kitchen:restaurant-1",
    ]);
  });
  it("fans out new order events to kitchen and admin rooms", async () => {
    const { env, idFromName, fetch } = createRealtimeEnv();
    const service = new RealtimeBroadcastService(env);

    const result = await service.broadcastNewOrder(newOrderEvent());

    expect(result).toMatchObject({
      success: true,
      eventId: "evt-market-1",
      recipientCount: 4,
    });
    expect(idFromName).not.toHaveBeenCalledWith("restaurant:restaurant-1");
    expect(idFromName).toHaveBeenCalledWith("kitchen:restaurant-1");
    // The admin dashboard connects to `admin:{restaurantId}`; without this room
    // it never receives order events (bug-inventory #1).
    expect(idFromName).toHaveBeenCalledWith("admin:restaurant-1");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledWith(
      "https://realtime-internal/broadcast",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining('"orderSource":"market_checkout"'),
      }),
    );
  });

  // Service crew sit in the kitchen room, owners in the admin room.
  it("tells staff who took a dish, and the diner only that it left", async () => {
    const { env, idFromName, fetch } = createRealtimeEnv();
    await new RealtimeBroadcastService(env).broadcastDeliveryClaimed({
      type: RealtimeEventType.ORDER_DELIVERY_CLAIMED,
      eventId: "evt-claim-1",
      timestamp: 1780308000000,
      restaurantId: "restaurant-1",
      data: {
        orderId: "order-1001",
        deliveryAssignedTo: "crew-1",
        deliveryStartTime: 1780308000000,
      },
    });
    expect(idFromName.mock.calls.map(([name]) => name).sort()).toEqual([
      "admin:restaurant-1",
      "customer:order:order-1001",
      "kitchen:restaurant-1",
    ]);
    const bodies = (
      fetch.mock.calls as unknown as [string, { body: string }][]
    ).map(([, init]) => init.body);
    expect(bodies.filter((body) => body.includes("crew-1"))).toHaveLength(2);
    expect(bodies.find((body) => !body.includes("crew-1"))).toContain(
      '"data":{"orderId":"order-1001","deliveryStartTime":1780308000000}',
    );
  });

  it("fans out order status updates to the order-scoped customer room", async () => {
    const { env, idFromName, fetch } = createRealtimeEnv();
    const service = new RealtimeBroadcastService(env);

    const result = await service.broadcastOrderStatusUpdate(
      orderStatusUpdateEvent(),
    );

    expect(result).toMatchObject({
      success: true,
      eventId: "evt-market-1",
      recipientCount: 6,
    });
    expect(idFromName).toHaveBeenCalledWith("customer:order:1001");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  // The diner's tracking page is connected to `customer:order:{orderId}` and
  // nothing else. Cancellations went only to the staff rooms, so a page left
  // open kept offering "取消訂單" on an order staff had already cancelled until
  // the diner reloaded (found on production, 2026-09-17).
  it("fans out cancellations to the order-scoped customer room too", async () => {
    const { env, idFromName, fetch } = createRealtimeEnv();
    const service = new RealtimeBroadcastService(env);

    const result = await service.broadcastOrderCancelled(orderCancelledEvent());

    expect(result).toMatchObject({ success: true, recipientCount: 6 });
    expect(idFromName).toHaveBeenCalledWith("admin:restaurant-1");
    expect(idFromName).toHaveBeenCalledWith("kitchen:restaurant-1");
    expect(idFromName).toHaveBeenCalledWith("customer:order:order-1001");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  // Staff adding items, changing a quantity or applying a discount republish
  // the order as NEW_ORDER so the kitchen display upserts it. The diner's page
  // needs the same signal or it keeps showing the old lines and total.
  it("sends a modified order to the staff rooms and the order's customer room", async () => {
    const { env, idFromName, fetch } = createRealtimeEnv();
    const service = new RealtimeBroadcastService(env);

    const result = await service.broadcastOrderModified(newOrderEvent());

    expect(result).toMatchObject({ success: true, recipientCount: 6 });
    expect(idFromName).toHaveBeenCalledWith("kitchen:restaurant-1");
    expect(idFromName).toHaveBeenCalledWith("admin:restaurant-1");
    expect(idFromName).toHaveBeenCalledWith("customer:order:1001");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("returns the failing room's error instead of a summed success", async () => {
    const { env, fetch } = createRealtimeEnv();
    fetch
      .mockImplementationOnce(() =>
        Promise.resolve(
          new Response(JSON.stringify({ success: true, recipientCount: 2 })),
        ),
      )
      .mockImplementationOnce(() =>
        Promise.resolve(
          new Response(JSON.stringify({ success: false, error: "room full" })),
        ),
      );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const result = await new RealtimeBroadcastService(env).broadcastNewOrder(
        newOrderEvent(),
      );

      expect(result).toEqual({ success: false, error: "room full" });
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("turns a thrown Durable Object fetch into a failed result, not a rejection", async () => {
    const { env, fetch } = createRealtimeEnv();
    fetch.mockImplementation(() => Promise.reject(new Error("DO unreachable")));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const result = await new RealtimeBroadcastService(
        env,
      ).broadcastOrderCancelled(orderCancelledEvent());

      expect(result).toEqual({ success: false, error: "DO unreachable" });
      expect(fetch).toHaveBeenCalledTimes(3);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("keeps a first-time order out of the customer room", async () => {
    const { env, idFromName } = createRealtimeEnv();
    const service = new RealtimeBroadcastService(env);

    await service.broadcastNewOrder(newOrderEvent());

    expect(idFromName).not.toHaveBeenCalledWith("customer:order:1001");
  });
});
