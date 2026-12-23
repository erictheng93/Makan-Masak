import {
  createDatabase,
  orderStatusAuditEntry,
  RealtimeBroadcastService,
  recordAudit,
} from "@makanmasak/database";
import type { DurableObjectNamespace } from "@cloudflare/workers-types";
import type {
  OrderStatus,
  OrderStatusUpdateEvent,
} from "@makanmasak/shared-types";
import { RealtimeEventType as EventType } from "@makanmasak/shared-types";
import { USER_ROLES } from "../../../shared/constants";
import {
  ephemeralStore,
  type EphemeralStore,
} from "../../../shared/utils/ephemeral-store";

interface FinalizationEnv {
  DB: D1Database;
  REALTIME_SESSION?: DurableObjectNamespace;
}

export interface OrderStatusBroadcastSnapshot {
  id: string;
  restaurantId: string | number;
  orderNumber?: string | null;
  tableId?: number | null;
  seatId?: number | null;
}

export interface FinalizeOrderStatusSideEffectsOptions {
  env: FinalizationEnv;
  order: OrderStatusBroadcastSnapshot;
  previousStatus: OrderStatus;
  newStatus: OrderStatus;
  updatedBy?: string;
  updatedByRole?: string;
  notes?: string;
  estimatedReadyTime?: Date;
}

const GUEST_ACTIVE_RELEASE_STATUSES = new Set<OrderStatus>([
  "delivered",
  "paid",
  "cancelled",
  "refunded",
]);

const ROLE_NAMES: Record<number, string> = {
  [USER_ROLES.ADMIN]: "admin",
  [USER_ROLES.OWNER]: "owner",
  [USER_ROLES.CHEF]: "chef",
  [USER_ROLES.SERVICE]: "service",
  [USER_ROLES.CASHIER]: "cashier",
  [USER_ROLES.CUSTOMER]: "customer",
};

/** The actor's role as status events and audit rows spell it. */
export function actorRoleName(role: number | undefined): string {
  return (role !== undefined && ROLE_NAMES[role]) || "unknown";
}

export async function clearGuestActiveOrderLock(
  store: Pick<EphemeralStore, "get" | "delete">,
  orderId: string,
): Promise<void> {
  try {
    const lookupKey = `guest_active_lookup:${orderId}`;
    const activeOrderKey = await store.get(lookupKey);
    if (typeof activeOrderKey !== "string" || !activeOrderKey) {
      return;
    }

    await Promise.allSettled([
      store.delete(activeOrderKey, orderId),
      store.delete(lookupKey),
    ]);
  } catch {
    // Guest active locks are a recovery aid; status transitions must not fail
    // after the database update because lock cleanup was unavailable.
  }
}

export async function finalizeOrderStatusSideEffects({
  env,
  order,
  previousStatus,
  newStatus,
  updatedBy,
  updatedByRole = "system",
  notes,
  estimatedReadyTime,
}: FinalizeOrderStatusSideEffectsOptions): Promise<void> {
  const sideEffects: Array<Promise<unknown>> = [
    broadcastOrderStatusUpdate({
      env,
      order,
      previousStatus,
      newStatus,
      updatedBy,
      updatedByRole,
      notes,
      estimatedReadyTime,
    }),
  ];

  if (previousStatus !== newStatus) {
    sideEffects.push(
      recordAudit(createDatabase(env.DB), [
        orderStatusAuditEntry({
          orderId: order.id,
          restaurantId: String(order.restaurantId),
          from: previousStatus,
          to: newStatus,
          userId: updatedBy,
          metadata: { role: updatedByRole, ...(notes ? { notes } : {}) },
        }),
      ]),
    );
  }

  if (GUEST_ACTIVE_RELEASE_STATUSES.has(newStatus)) {
    sideEffects.push(clearGuestActiveOrderLock(ephemeralStore(env), order.id));
  }

  await Promise.all(sideEffects);
}

async function broadcastOrderStatusUpdate({
  env,
  order,
  previousStatus,
  newStatus,
  updatedBy,
  updatedByRole,
  notes,
  estimatedReadyTime,
}: FinalizeOrderStatusSideEffectsOptions): Promise<void> {
  const realtimeBroadcastService = new RealtimeBroadcastService(env);
  const realtimeEvent: OrderStatusUpdateEvent = {
    type: EventType.ORDER_STATUS_UPDATE,
    eventId: realtimeBroadcastService.generateEventId(),
    timestamp: Date.now(),
    restaurantId: String(order.restaurantId),
    data: {
      orderId: order.id,
      tableId: order.tableId?.toString(),
      seatId: order.seatId?.toString(),
      orderNumber: order.orderNumber || `#${order.id}`,
      status: newStatus,
      previousStatus,
      estimatedTime: estimatedReadyTime
        ? Math.floor(
            (new Date(estimatedReadyTime).getTime() - Date.now()) / 60000,
          )
        : undefined,
      message: notes,
      updatedBy: updatedBy
        ? {
            userId: updatedBy,
            userName: "System",
            role: updatedByRole ?? "system",
          }
        : undefined,
    },
  };

  await realtimeBroadcastService.broadcastOrderStatusUpdate(realtimeEvent);
}
