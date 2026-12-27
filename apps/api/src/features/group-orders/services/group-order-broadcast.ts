import { RealtimeBroadcastService } from "@makanmasak/database";
import { isValidRealtimeEvent } from "@makanmasak/shared-types";
import type { GroupOrderEvent } from "@makanmasak/shared-types";
import type { Env } from "../../../types/env";
import { OrdersService } from "../../orders/services/OrdersService";

type GroupOrderRealtimePayload = Record<string, unknown> & {
  groupOrderId?: string;
  restaurantId?: string;
};

export async function broadcastGroupOrderEvent(
  env: Env,
  eventType: GroupOrderEvent["type"],
  payload: GroupOrderRealtimePayload,
): Promise<void> {
  const groupOrderId = requireNonEmptyString(
    payload.groupOrderId,
    "groupOrderId",
  );
  const restaurantId = requireNonEmptyString(
    payload.restaurantId,
    "restaurantId",
  );

  const broadcaster = new RealtimeBroadcastService(env);
  const event: GroupOrderEvent = {
    type: eventType,
    eventId: broadcaster.generateEventId(),
    timestamp: Date.now(),
    restaurantId,
    data: { ...payload, groupOrderId, restaurantId },
  };

  if (!isValidRealtimeEvent(event)) {
    throw new Error(`Invalid realtime event produced for ${eventType}`);
  }

  // Clients join a group order through the `customer:{groupOrderId}` room
  // (see apps/customer-app useGroupOrder). Broadcasting to a `group_order`
  // room nobody connects to dropped every event (bug-inventory #2).
  try {
    await broadcaster.broadcastEvent("customer", groupOrderId, event);
  } catch (broadcastError) {
    console.warn(`Failed to broadcast ${eventType}:`, broadcastError);
  }
}

export function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Cannot broadcast group order event without ${field}`);
  }
  return value;
}

/**
 * Hands a group's stored order to the shop as any other new order. The order
 * exists whatever happens here, so a failure must not fail the group: staff
 * can still find and confirm it.
 */
export const receiveGroupOrder =
  (env: Env, defer?: (work: Promise<unknown>) => void) =>
  async (orderId: string): Promise<void> => {
    try {
      const orders = new OrdersService(env);
      const order = await orders.getOrder(orderId);
      if (order) await orders.receiveNewOrder(order, { defer });
    } catch (error) {
      console.error("groupOrder.receive.failed", { orderId, error });
    }
  };
