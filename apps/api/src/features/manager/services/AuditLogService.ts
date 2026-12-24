import { drizzle } from "drizzle-orm/d1";
import { eq, and, desc, gte, inArray, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { auditLogs, orders, users } from "@makanmasak/database";
import type { Env } from "../../../types/env";
import {
  SHOP_AUDIT_CATEGORIES,
  type AuditLogQuery,
  type ShopAuditLogQuery,
} from "../schemas/validation";

export interface AuditLogEntry {
  id: number;
  // Primary actor alias: tests match either actorId or userId.
  actorId: string | null;
  userId: string | null;
  // Delegated-user alias: tests match either onBehalfOfUserId or
  // delegatedUserId.
  onBehalfOfUserId: string | null;
  delegatedUserId: string | null;
  restaurantId: string | null;
  action: string;
  resource: string;
  resourceId: string | null;
  description: string;
  changes: unknown;
  success: boolean;
  createdAt: number | null;
}

export interface AuditLogListResult {
  logs: AuditLogEntry[];
  count: number;
}

/** One row as a shop sees it: no ids of platform staff, no IP or user agent. */
export interface ShopAuditLogEntry {
  id: number;
  action: string;
  resource: string;
  resourceId: string | null;
  /** Order number or staff name; menu rows carry theirs in changes.metadata. */
  resourceLabel: string | null;
  changes: unknown;
  createdAt: number;
  /** null: a guest, a delivery platform or the system. */
  actor: { name: string | null; role: number } | null;
}

const MAX_LIMIT = 100;

export class AuditLogService {
  private db;

  constructor(private readonly env: Env) {
    this.db = drizzle(env.DB);
  }

  async list(query: AuditLogQuery): Promise<AuditLogListResult> {
    const conditions = [];
    if (query.resourceId !== undefined) {
      conditions.push(eq(auditLogs.resourceId, query.resourceId));
    }
    if (query.resource !== undefined) {
      conditions.push(eq(auditLogs.resource, query.resource));
    }
    if (query.actorId !== undefined) {
      conditions.push(eq(auditLogs.userId, query.actorId));
    }
    if (query.onBehalfOfUserId !== undefined) {
      conditions.push(eq(auditLogs.onBehalfOfUserId, query.onBehalfOfUserId));
    }
    if (query.restaurantId !== undefined) {
      conditions.push(eq(auditLogs.restaurantId, query.restaurantId));
    }
    if (query.action !== undefined) {
      conditions.push(eq(auditLogs.action, query.action));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const effectiveLimit = Math.min(query.limit, MAX_LIMIT);

    const rows = await this.db
      .select()
      .from(auditLogs)
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt))
      .limit(effectiveLimit)
      .offset(query.offset);

    const logs: AuditLogEntry[] = rows.map((row) => {
      const createdAt =
        row.createdAt instanceof Date
          ? row.createdAt.getTime()
          : typeof row.createdAt === "number"
            ? row.createdAt
            : null;

      return {
        id: Number(row.id),
        actorId: row.userId ?? null,
        userId: row.userId ?? null,
        onBehalfOfUserId: row.onBehalfOfUserId ?? null,
        delegatedUserId: row.onBehalfOfUserId ?? null,
        restaurantId: row.restaurantId ?? null,
        action: row.action,
        resource: row.resource,
        resourceId: row.resourceId ?? null,
        description: row.description,
        changes: row.changes,
        success:
          typeof row.success === "boolean"
            ? row.success
            : Number(row.success) === 1,
        createdAt,
      };
    });

    return { logs, count: logs.length };
  }

  /**
   * One shop's own trail, newest first. Only the resources a shop manages are
   * listed, so plan reviews and other platform records stay out.
   *
   * `metadata.offline` marks unverified rows from POST /audit/actions, which
   * let any staff member write them. The route is gone; the filter stays
   * because rolling the API back brings it, and new such rows, with it.
   *
   * shortcut: sorting reads every row the shop has; add an index on
   * (restaurant_id, created_at_ms) once a shop passes ~100k rows.
   */
  async listForRestaurant(
    restaurantId: string,
    query: ShopAuditLogQuery,
  ): Promise<{ logs: ShopAuditLogEntry[]; page: number; hasMore: boolean }> {
    const resources = query.category
      ? SHOP_AUDIT_CATEGORIES[query.category]
      : // Sign-ins would bury the changes; they are listed only when asked for.
        Object.entries(SHOP_AUDIT_CATEGORIES)
          .filter(([category]) => category !== "logins")
          .flatMap(([, names]) => [...names]);
    const targetUsers = alias(users, "target_users");

    const rows = await this.db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        resource: auditLogs.resource,
        resourceId: auditLogs.resourceId,
        changes: auditLogs.changes,
        createdAt: auditLogs.createdAt,
        actorRole: users.role,
        actorName: sql<
          string | null
        >`COALESCE(${users.fullName}, ${users.username})`,
        orderNumber: orders.orderNumber,
        targetName: sql<
          string | null
        >`COALESCE(${targetUsers.fullName}, ${targetUsers.username})`,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .leftJoin(
        orders,
        and(
          eq(auditLogs.resource, "orders"),
          eq(orders.id, auditLogs.resourceId),
        ),
      )
      .leftJoin(
        targetUsers,
        or(
          and(
            inArray(auditLogs.resource, ["users", "logins"]),
            eq(targetUsers.id, auditLogs.resourceId),
          ),
          // Rosters and leave balances belong to an employee.
          and(
            inArray(auditLogs.resource, [
              "employee_schedules",
              "employee_leave_balances",
            ]),
            eq(
              targetUsers.id,
              sql`json_extract(${auditLogs.changes}, '$.metadata.employeeId')`,
            ),
          ),
        ),
      )
      .where(
        and(
          eq(auditLogs.restaurantId, restaurantId),
          inArray(auditLogs.resource, [...resources]),
          sql`COALESCE(json_extract(${auditLogs.changes}, '$.metadata.offline'), 0) = 0`,
          query.from === undefined
            ? undefined
            : gte(auditLogs.createdAt, new Date(query.from)),
          query.to === undefined
            ? undefined
            : lte(auditLogs.createdAt, new Date(query.to)),
        ),
      )
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(query.limit + 1)
      .offset((query.page - 1) * query.limit);

    return {
      logs: rows.slice(0, query.limit).map((row) => ({
        id: row.id,
        action: row.action,
        resource: row.resource,
        resourceId: row.resourceId,
        resourceLabel: row.orderNumber ?? row.targetName,
        changes: row.changes,
        createdAt: row.createdAt.getTime(),
        actor:
          row.actorRole === null
            ? null
            : {
                // Platform staff are named by role only.
                name: row.actorRole === 0 ? null : row.actorName,
                role: row.actorRole,
              },
      })),
      page: query.page,
      hasMore: rows.length > query.limit,
    };
  }
}
