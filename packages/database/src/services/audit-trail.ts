import type { BatchItem } from "drizzle-orm/batch";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import { auditLogs, AUDIT_ACTIONS } from "../schema/audit-logs";
import { orders, ORDER_STATUS } from "../schema";

export type AuditEntry = typeof auditLogs.$inferInsert;
export type AuditRow = Record<string, unknown> & {
  id: string | number;
  name?: string | null;
};

/** Columns that move without anyone editing the row. */
const UNTRACKED_COLUMNS = new Set([
  "updatedAt",
  "orderCount",
  "viewCount",
  "rating",
  "reviewCount",
  "totalOrders",
]);

/**
 * One entry per row that differs between two reads of the same rows. A row
 * present in both carries only its changed columns; one that was created or
 * hard-deleted carries the whole row on the side where it exists.
 *
 * Values are the stored columns: money is in cents, not major units.
 */
export function buildRowAuditEntries(
  before: AuditRow[],
  after: AuditRow[],
  base: Pick<AuditEntry, "userId" | "restaurantId" | "action" | "resource">,
): AuditEntry[] {
  const beforeById = new Map(before.map((row) => [row.id, row]));
  const afterById = new Map(after.map((row) => [row.id, row]));
  const entries: AuditEntry[] = [];

  for (const id of new Set([...beforeById.keys(), ...afterById.keys()])) {
    const previous = beforeById.get(id);
    const next = afterById.get(id);
    let changes: NonNullable<AuditEntry["changes"]>;

    if (previous && next) {
      const keys = Object.keys(next).filter(
        (key) =>
          !UNTRACKED_COLUMNS.has(key) &&
          JSON.stringify(previous[key] ?? null) !==
            JSON.stringify(next[key] ?? null),
      );
      if (keys.length === 0) continue;
      const pick = (row: AuditRow) =>
        Object.fromEntries(keys.map((key) => [key, row[key] ?? null]));
      changes = { before: pick(previous), after: pick(next) };
    } else {
      changes = previous ? { before: previous } : { after: next };
    }

    // An update carries only changed columns, so the name goes along separately.
    const name = (next ?? previous)?.name;
    if (name) changes.metadata = { name };
    entries.push({
      ...base,
      resourceId: String(id),
      description: `${base.action} on ${base.resource}#${id}${name ? ` "${name}"` : ""}`,
      changes,
      success: true,
    });
  }
  return entries;
}

export function orderStatusAuditEntry(input: {
  orderId: string;
  restaurantId: string;
  from: string;
  to: string;
  userId?: string | null;
  metadata?: Record<string, unknown>;
}): AuditEntry {
  const action =
    input.to === ORDER_STATUS.CONFIRMED
      ? AUDIT_ACTIONS.ORDER_CONFIRM
      : input.to === ORDER_STATUS.CANCELLED
        ? AUDIT_ACTIONS.ORDER_CANCEL
        : AUDIT_ACTIONS.ORDER_UPDATE;
  return {
    userId: input.userId ?? null,
    restaurantId: input.restaurantId,
    action,
    resource: "orders",
    resourceId: input.orderId,
    description: `Order status ${input.from} -> ${input.to}`,
    changes: {
      before: { status: input.from },
      after: { status: input.to },
      metadata: { event: "ORDER_STATUS_CHANGED", ...input.metadata },
    },
    success: true,
  };
}

/**
 * The status an order is about to leave, for writers that do not already hold
 * it. Never rejects: a refund must not fail because its audit read did.
 */
export async function readOrderStatusForAudit(
  db: Pick<DrizzleD1Database<Record<string, never>>, "select">,
  orderId: string,
): Promise<string | undefined> {
  try {
    const [order] = await db
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    return order?.status;
  } catch (error) {
    console.error("Failed to read order status for the audit log", {
      orderId,
      error,
    });
    return undefined;
  }
}

/**
 * Append audit rows. Never rejects: the change they describe has already
 * committed, and failing the request would invite a retry that applies it twice.
 */
export async function recordAudit(
  // Callers hold drizzle handles with and without the schema attached.
  db: Pick<DrizzleD1Database<Record<string, never>>, "insert" | "batch">,
  entries: AuditEntry[],
): Promise<void> {
  if (entries.length === 0) return;
  try {
    // One statement per row: a multi-row insert would pass D1's 100-bind cap.
    await db.batch(
      entries.map((entry) => db.insert(auditLogs).values(entry)) as unknown as [
        BatchItem<"sqlite">,
        ...BatchItem<"sqlite">[],
      ],
    );
  } catch (error) {
    console.error("Failed to write audit log", {
      entries: entries.map(({ action, resource, resourceId }) => ({
        action,
        resource,
        resourceId,
      })),
      error,
    });
  }
}
