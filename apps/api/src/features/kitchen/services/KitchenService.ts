/**
 * Kitchen Service
 * Business logic for kitchen operations.
 *
 * NOTE: This service previously tracked SSE connections and broadcast events
 * via request-local state. That code was dead: each request handler created a
 * fresh KitchenService instance, so the Map was never shared across requests
 * and cross-request broadcasts could never reach any listener. Real-time
 * kitchen updates flow through RealtimeBroadcastService → REALTIME_SESSION
 * Durable Object → WebSocket clients (apps/kitchen-display uses
 * useRealtimeKitchen.ts for this). The /kitchen/:id/events SSE endpoint now
 * just provides a "connected" status indicator and periodic heartbeats.
 */

import type { Env } from "../../../types/env";
import { dishChoiceNames } from "@makanmasak/utils";
import { ConsoleLogger } from "../../../core/monitoring";
import type {
  IKitchenService,
  KitchenOrder,
  KitchenOrdersResponse,
  OrderItemStatusUpdate,
} from "../types";
import { OrdersService } from "../../orders/services/OrdersService";
import type { CallerContext } from "../../orders/types";
import { conflict, forbidden } from "../../../shared/utils/api-error";
import {
  and,
  createDatabase,
  eq,
  inArray,
  orderItems,
  orders,
  RealtimeBroadcastService,
  sql,
} from "@makanmasak/database";
import {
  RealtimeEventType,
  type KitchenItemStatusEvent,
  type KitchenQueueUpdateEvent,
  type OrderItemStatusUpdateEvent,
} from "@makanmasak/shared-types";

type KitchenOrderItemStatus = OrderItemStatusUpdate["status"];

type KitchenScopedItemRow = {
  order_id: string;
  order_number: string | null;
  order_created_at: string | number | null;
  table_id: number | null;
  table_number: string | null;
  item_id: number;
  menu_item_id: number;
  menu_item_name: string | null;
  previous_status: KitchenOrderItemStatus;
};

// Staff read the number on the table, not its row id (A1 is id 2 in prod).
function tableLabel(
  number: string | null | undefined,
  tableId: number | null | undefined,
): string {
  if (number) return `Table ${number}`;
  return tableId ? `Table ${tableId}` : "No Table";
}

const EARLIER_ITEM_STATUSES: Record<KitchenOrderItemStatus, string[]> = {
  pending: [],
  preparing: ["pending"],
  ready: ["pending", "preparing"],
  completed: ["pending", "preparing", "ready"],
};

export class KitchenService implements IKitchenService {
  private logger: ConsoleLogger;
  private env: Env;
  private ordersService: OrdersService;
  private realtimeBroadcastService: RealtimeBroadcastService;

  constructor(env: Env) {
    this.env = env;
    this.logger = new ConsoleLogger("KitchenService");
    this.ordersService = new OrdersService(env);
    this.realtimeBroadcastService = new RealtimeBroadcastService(env);
  }

  // Kitchen Operations
  async getKitchenOrders(
    restaurantId: string,
    userId?: string,
    limit = 100,
  ): Promise<KitchenOrdersResponse> {
    try {
      this.logger.info("Fetching kitchen orders", { restaurantId, userId });

      // Query actual orders from database
      const ordersService = this.ordersService;

      // Get orders that are relevant to kitchen (confirmed, preparing, ready).
      // OrderQueryFilters.status uses the DB string-union OrderStatus
      // (see apps/api/src/features/orders/types/index.ts), so we pass string
      // literals matching the orders.status text column. `as const` is needed
      // so TypeScript narrows the literal types instead of widening to string[].
      const [result, dailyStats] = await Promise.all([
        ordersService.getOrders({
          restaurantId,
          status: ["confirmed", "preparing", "ready"] as const,
          limit,
        }),
        ordersService.getDailyStats(restaurantId),
      ]);

      // Transform orders to KitchenOrder format
      const kitchenOrders: KitchenOrder[] = result.orders.map((order) => {
        const elapsedMinutes = Math.floor(
          (Date.now() - new Date(order.createdAt).getTime()) / 60000,
        );

        return {
          id: order.id,
          orderNumber: order.orderNumber,
          tableId: order.tableId || 0, // Default to 0 if no table
          tableName: tableLabel(order.table?.number, order.tableId),
          status: order.status,
          orderSource: order.orderSource,
          // Without this the board labels every order dine-in, takeaway included.
          deliveryInfo: order.deliveryInfo ?? undefined,
          items: (order.items || []).map((item) => {
            // item.status is already a string — pass through directly.
            const itemStatus =
              (item.status as unknown as
                | "pending"
                | "preparing"
                | "ready"
                | "completed") || "pending";

            return {
              id: item.id,
              name: item.menuItem?.name || "Unknown Item",
              quantity: item.quantity,
              status: itemStatus,
              notes: item.notes || "",
              customizations: dishChoiceNames(item.customizations),
              priority: "normal" as const,
              ...(item.menuItem?.preparationTime
                ? { estimatedTime: item.menuItem.preparationTime }
                : {}),
            };
          }),
          customerName: order.customerInfo?.name || "Guest",
          notes: order.notes,
          createdAt: order.createdAt,
          totalItems:
            order.items?.reduce((sum, item) => sum + item.quantity, 0) || 0,
          priority: "normal",
          elapsedTime: elapsedMinutes,
        };
      });

      const pending = kitchenOrders.filter((o) => o.status === "confirmed");
      const preparing = kitchenOrders.filter((o) => o.status === "preparing");
      const ready = kitchenOrders.filter((o) => o.status === "ready");

      // Calculate average waiting time from current pending orders
      let totalWaitingTime = 0;
      const pendingOrdersCount = pending.length + preparing.length;
      if (pendingOrdersCount > 0) {
        pending.forEach((o) => {
          totalWaitingTime += o.elapsedTime || 0;
        });
        preparing.forEach((o) => {
          totalWaitingTime += o.elapsedTime || 0;
        });
      }
      const averageWaitingTime =
        pendingOrdersCount > 0
          ? Math.round(totalWaitingTime / pendingOrdersCount)
          : 0;

      // Count urgent orders (orders waiting more than 30 minutes)
      const urgentThreshold = 30; // minutes
      const urgentOrders = kitchenOrders.filter(
        (o) => (o.elapsedTime || 0) > urgentThreshold,
      ).length;

      // Calculate efficiency: completedToday / (completedToday + pending + preparing)
      const totalOrders = dailyStats.totalOrders || 0;
      const completed = dailyStats.completedOrders || 0;
      const efficiency =
        totalOrders > 0 ? Math.round((completed / totalOrders) * 100) : 0;

      const stats = {
        pendingCount: pending.length,
        preparingCount: preparing.length,
        readyCount: ready.length,
        completedToday: completed,
        averageCookingTime: dailyStats.averagePreparationTime || 0, // From order stats
        averageWaitingTime,
        efficiency,
        urgentOrders,
      };

      return {
        pending,
        preparing,
        ready,
        stats,
      };
    } catch (error) {
      this.logger.error(
        "Failed to fetch kitchen orders",
        error instanceof Error ? error : undefined,
        { restaurantId },
      );
      throw error;
    }
  }

  async updateOrderItemStatus(
    restaurantId: string,
    orderId: string,
    itemId: number,
    statusUpdate: OrderItemStatusUpdate,
    userId: string,
    options: {
      /** Hand best-effort realtime work to waitUntil so the response need not wait on it. */
      defer?: (work: Promise<unknown>) => void;
      /** Recorded on the parent order's status change. */
      userRole?: number;
    } = {},
  ): Promise<{
    orderId: string;
    itemId: number;
    status: string;
    orderStatus: string;
    updatedAt: string;
  }> {
    try {
      this.logger.info("Updating order item status", {
        restaurantId,
        orderId,
        itemId,
        status: statusUpdate.status,
        userId,
      });

      const scopedItem = await this.getScopedKitchenItem(
        restaurantId,
        orderId,
        itemId,
      );
      if (!scopedItem) {
        throw forbidden(
          "Order item is outside the kitchen scope",
          "KITCHEN_ITEM_SCOPE_DENIED",
        );
      }

      // The database item's CAS intentionally rejects a same-status write.
      // Treat that case as a replay instead: an offline client can lose the
      // successful response and resend exactly the same action. We still run
      // the parent-order reconciliation below, which also heals a request that
      // committed the item before a transient failure interrupted its parent
      // status update.
      const itemChanged = scopedItem.previous_status !== statusUpdate.status;
      if (itemChanged) {
        await this.advanceItemStatus(itemId, statusUpdate);
      }

      const orderStatus = await this.syncOrderStatusAfterItemUpdate(
        orderId,
        userId,
        options.userRole === undefined
          ? undefined
          : {
              userId,
              userRole: options.userRole,
              userRestaurantId: restaurantId,
            },
      );

      // A same-status replay has already emitted this event when it first
      // succeeded. Avoid a duplicate notification while still returning the
      // authoritative parent status to the replaying display.
      if (itemChanged) {
        // Both are best-effort (they log and swallow their own errors), so
        // nothing here can change what the response claims. They read no state
        // the caller is waiting on, hence parallel and, when the route gives
        // us waitUntil, after the response.
        const realtime = Promise.all([
          this.broadcastItemStatusUpdate(
            restaurantId,
            scopedItem,
            statusUpdate.status,
          ),
          this.broadcastQueueUpdate(restaurantId),
        ]);
        if (options.defer) options.defer(realtime);
        else await realtime;
      }

      return {
        orderId,
        itemId,
        status: statusUpdate.status,
        orderStatus,
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error(
        "Failed to update order item status",
        error instanceof Error ? error : undefined,
        {
          restaurantId,
          orderId,
          itemId,
        },
      );
      throw error;
    }
  }

  validateChefAccess(
    userId: string,
    userRole: number,
    restaurantId: string,
  ): boolean {
    // Kitchen access: Admin (0), Owner (1), Chef (2), Service Crew (3)
    const allowedRoles = [0, 1, 2, 3];
    if (!allowedRoles.includes(userRole)) {
      this.logger.warn("Access denied - insufficient kitchen permissions", {
        userId,
        userRole,
        restaurantId,
        allowedRoles,
      });
      return false;
    }

    return true;
  }

  /**
   * Items only move forward. The allowed current statuses sit in the WHERE so
   * a late offline replay cannot pull a ready dish back, even mid-race.
   */
  private async advanceItemStatus(
    itemId: number,
    { status, notes }: OrderItemStatusUpdate,
  ): Promise<void> {
    const now = new Date();
    const updated = await createDatabase(this.env.DB)
      .update(orderItems)
      .set({
        status,
        updatedAt: now,
        ...(notes ? { kitchenNotes: notes } : {}),
        ...(status === "ready" || status === "completed"
          ? { preparedAt: now }
          : {}),
      })
      .where(
        and(
          eq(orderItems.id, itemId),
          inArray(orderItems.status, EARLIER_ITEM_STATUSES[status]),
        ),
      )
      .returning({ id: orderItems.id });

    if (updated.length === 0) {
      throw conflict(
        "Order item has already moved on. Reload before retrying.",
        "ORDER_ITEM_STATUS_CONFLICT",
      );
    }
  }

  private async getScopedKitchenItem(
    restaurantId: string,
    orderId: string,
    itemId: number,
  ): Promise<KitchenScopedItemRow | null> {
    const row = await this.env.DB.prepare(
      `
        SELECT
          o.id AS order_id,
          o.order_number,
          o.created_at_ms AS order_created_at,
          o.table_id,
          t.number AS table_number,
          oi.id AS item_id,
          oi.menu_item_id,
          oi.status AS previous_status,
          COALESCE(mi.name, json_extract(oi.item_snapshot, '$.name')) AS menu_item_name
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        LEFT JOIN menu_items mi ON mi.id = oi.menu_item_id
        LEFT JOIN tables t ON t.id = o.table_id
        WHERE oi.id = ?
          AND o.id = ?
          AND o.restaurant_id = ?
          AND o.status IN ('confirmed', 'preparing', 'ready')
        LIMIT 1
      `,
    )
      .bind(itemId, orderId, restaurantId)
      .first<KitchenScopedItemRow>();

    return row ?? null;
  }

  /**
   * Keep the two state machines connected on the server. The kitchen client
   * can safely render `orderStatus` from this result instead of guessing from
   * the items it happened to receive.
   *
   * Status writes deliberately go through OrdersService.updateOrderStatus:
   * that is where version-CAS, timestamps and realtime
   * notifications are owned. A concurrent chef can win the CAS between our
   * fresh read and write; rereading once then makes that winner a successful,
   * idempotent outcome rather than reporting an error after this request has
   * already changed its item.
   */
  private async syncOrderStatusAfterItemUpdate(
    orderId: string,
    userId: string,
    caller?: CallerContext,
  ): Promise<string> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const order = await this.ordersService.getOrder(orderId);
      if (!order) {
        throw new Error("Order disappeared while updating a kitchen item");
      }

      const items = (order.items ?? []).filter(
        (item) => item.status !== "cancelled",
      );
      const shouldStartPreparing =
        order.status === "confirmed" &&
        items.some((item) => item.status === "preparing");
      const shouldMarkReady =
        order.status === "preparing" &&
        items.length > 0 &&
        items.every((item) => item.status === "ready");
      const nextStatus = shouldStartPreparing
        ? "preparing"
        : shouldMarkReady
          ? "ready"
          : undefined;

      if (!nextStatus) return order.status;

      try {
        const updatedOrder = await this.ordersService.updateOrderStatus(
          orderId,
          { status: nextStatus, keepItemStatuses: true },
          userId,
          // Not the caller's role: this argument enforces the direct status
          // permissions, which service crew working the board do not have.
          undefined,
          caller,
          order,
        );
        if (!updatedOrder) {
          throw new Error("Order disappeared while updating kitchen status");
        }
        return updatedOrder.status;
      } catch (error) {
        // A competing item update may already have advanced the parent. The
        // next fresh read verifies that state and makes this replay-safe.
        if (
          attempt === 0 &&
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ORDER_VERSION_CONFLICT"
        ) {
          continue;
        }
        throw error;
      }
    }

    // The loop either returns the fresh canonical status or rethrows. This is
    // defensive for future edits that alter the retry control flow.
    throw new Error("Unable to reconcile kitchen order status");
  }

  /**
   * Push the kitchen queue counts the dashboard panel renders. One grouped
   * read per item transition; best-effort, like the item broadcast.
   */
  private async broadcastQueueUpdate(restaurantId: string): Promise<void> {
    try {
      const rows = await createDatabase(this.env.DB)
        .select({
          status: orders.status,
          count: sql<number>`COUNT(*)`,
          oldestMs: sql<number>`MIN(${orders.createdAt})`,
          createdMsSum: sql<number>`SUM(${orders.createdAt})`,
        })
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            inArray(orders.status, ["confirmed", "preparing", "ready"]),
          ),
        )
        .groupBy(orders.status);

      const byStatus = new Map(rows.map((row) => [row.status, row]));
      const pending = byStatus.get("confirmed");
      const cooking = byStatus.get("preparing");
      const ready = byStatus.get("ready");

      const now = Date.now();
      const waiting = [pending, cooking].filter(
        (row): row is NonNullable<typeof row> => !!row,
      );
      const waitingCount = waiting.reduce((n, row) => n + row.count, 0);
      const waitingMsSum = waiting.reduce(
        (sum, row) => sum + (now * row.count - row.createdMsSum),
        0,
      );

      const event: KitchenQueueUpdateEvent = {
        type: RealtimeEventType.KITCHEN_QUEUE_UPDATE,
        eventId: this.realtimeBroadcastService.generateEventId(),
        timestamp: now,
        restaurantId,
        data: {
          pendingCount: pending?.count ?? 0,
          cookingCount: cooking?.count ?? 0,
          readyCount: ready?.count ?? 0,
          averageWaitTime:
            waitingCount > 0
              ? Math.round(waitingMsSum / waitingCount / 60000)
              : 0,
          ...(pending
            ? {
                oldestPendingMinutes: Math.floor(
                  (now - pending.oldestMs) / 60000,
                ),
              }
            : {}),
        },
      };

      await this.realtimeBroadcastService.broadcastEvent(
        "admin",
        restaurantId,
        event,
      );
    } catch (error) {
      this.logger.error(
        "Failed to broadcast kitchen queue update",
        error instanceof Error ? error : undefined,
        { restaurantId },
      );
    }
  }

  private async broadcastItemStatusUpdate(
    restaurantId: string,
    item: KitchenScopedItemRow,
    status: KitchenOrderItemStatus,
  ): Promise<void> {
    try {
      const updatedAt = Date.now();
      const menuItemName = item.menu_item_name || "Unknown Item";

      const orderItemEvent: OrderItemStatusUpdateEvent = {
        type: RealtimeEventType.ORDER_ITEM_STATUS_UPDATE,
        eventId: this.realtimeBroadcastService.generateEventId(),
        timestamp: updatedAt,
        restaurantId,
        data: {
          orderId: item.order_id,
          orderItemId: item.item_id,
          menuItemId: item.menu_item_id,
          menuItemName,
          status:
            status as unknown as OrderItemStatusUpdateEvent["data"]["status"],
          previousStatus:
            item.previous_status as unknown as OrderItemStatusUpdateEvent["data"]["previousStatus"],
          updatedAt,
        },
      };

      const kitchenEvent: KitchenItemStatusEvent = {
        type: RealtimeEventType.KITCHEN_ITEM_STATUS,
        eventId: this.realtimeBroadcastService.generateEventId(),
        timestamp: updatedAt,
        restaurantId,
        data: {
          orderId: item.order_id,
          orderItemId: item.item_id,
          menuItemName,
          status: this.toKitchenItemStatus(status),
          tableName: tableLabel(item.table_number, item.table_id),
          priority: this.getKitchenPriority(item.order_created_at),
          waitingTime: this.getWaitingMinutes(item.order_created_at),
        },
      };

      await Promise.all([
        this.realtimeBroadcastService.broadcastOrderItemStatusUpdate(
          orderItemEvent,
        ),
        this.realtimeBroadcastService.broadcastKitchenItemStatus(kitchenEvent),
      ]);
    } catch (error) {
      this.logger.error(
        "Failed to broadcast order item status update",
        error instanceof Error ? error : undefined,
        {
          restaurantId,
          orderId: item.order_id,
          itemId: item.item_id,
          status,
        },
      );
    }
  }

  private toKitchenItemStatus(
    status: KitchenOrderItemStatus,
  ): KitchenItemStatusEvent["data"]["status"] {
    if (status === "preparing") return "cooking";
    if (status === "completed") return "served";
    if (status === "ready") return "ready";
    return "pending";
  }

  private getWaitingMinutes(createdAt: string | number | null): number {
    if (createdAt == null) return 0;
    const createdAtMs =
      typeof createdAt === "number" ? createdAt : new Date(createdAt).getTime();
    if (!Number.isFinite(createdAtMs)) return 0;
    return Math.max(0, Math.floor((Date.now() - createdAtMs) / 60000));
  }

  private getKitchenPriority(
    createdAt: string | number | null,
  ): KitchenItemStatusEvent["data"]["priority"] {
    const waitingTime = this.getWaitingMinutes(createdAt);
    if (waitingTime >= 30) return "urgent";
    if (waitingTime >= 15) return "high";
    return "normal";
  }
}
