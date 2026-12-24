import type { Context } from "hono";
import { getTableName, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { SQL } from "drizzle-orm";
import type { AnySQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import {
  buildRowAuditEntries,
  recordAudit,
  type AuditAction,
  type AuditRow,
  type AuditEntry,
} from "@makanmasak/database";
import { deferAfterResponse } from "./defer-after-response";

/**
 * Run a mutation and record what it changed, as stored rows before and after.
 *
 * Omit `before` for a create. `after` runs once the response is sent and gets
 * the mutation's result, so a create can read back the ids it was given.
 *
 * Auditing never fails the mutation. If the first read fails the change still
 * goes through, unaudited, and the failure is logged.
 *
 * shortcut: `after` is a separate read, so another write to the same row in
 * those milliseconds is credited to this actor too; move the reads into the
 * mutation's own D1 batch if exact attribution under contention matters.
 */
export async function auditedChange<T>(
  c: Context,
  spec: {
    action: AuditAction;
    resource: string;
    /** Omit to use each row's own `restaurantId`. */
    restaurantId?: string;
    before?: () => Promise<AuditRow[]>;
    after: (result: T) => Promise<AuditRow[]>;
  },
  mutate: () => Promise<T>,
): Promise<T> {
  const { action, resource, restaurantId } = spec;
  const logFailure = (error: unknown) => {
    console.error("Failed to snapshot rows for the audit log", {
      action,
      resource,
      restaurantId,
      error,
    });
    return null;
  };

  const before = spec.before
    ? await Promise.resolve().then(spec.before).catch(logFailure)
    : [];
  const result = await mutate();
  if (before === null) return result;

  const userId = c.get("user")?.id ?? null;
  const work = (async () => {
    const after = await spec.after(result);
    await recordAudit(
      drizzle(c.env.DB),
      buildRowAuditEntries(before, after, {
        userId,
        restaurantId,
        action,
        resource,
      }),
    );
  })().catch(logFailure);

  const defer = deferAfterResponse(c);
  if (defer) defer(work);
  else await work;
  return result;
}

type RowId = string | number;

/**
 * `auditedChange` for rows of one table, recorded under the table's name.
 * Pass `ids` for an update or delete, `createdIds` for a create, and `where`
 * when the ids are not known up front; it must match only the affected rows.
 */
export function auditedRowChange<T>(
  c: Context,
  spec: {
    action: AuditAction;
    table: SQLiteTable & { id: AnySQLiteColumn };
    restaurantId?: string;
  } & (
    | { ids: RowId[] }
    | { createdIds: (result: T) => RowId[] }
    | { where: SQL | undefined }
  ),
  mutate: () => Promise<T>,
): Promise<T> {
  const { action, table, restaurantId } = spec;
  // json_each binds the whole list as one parameter (D1 caps them at 100).
  const byIds = (ids: RowId[]) =>
    sql`${table.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`;
  const read = async (where: SQL | undefined) =>
    // An unfiltered read would record the whole table.
    where
      ? ((await drizzle(c.env.DB)
          .select()
          .from(table)
          .where(where)) as AuditRow[])
      : [];
  const known =
    "where" in spec ? spec.where : "ids" in spec ? byIds(spec.ids) : undefined;

  return auditedChange(
    c,
    {
      action,
      resource: getTableName(table),
      restaurantId,
      ...("createdIds" in spec
        ? { after: (result: T) => read(byIds(spec.createdIds(result))) }
        : { before: () => read(known), after: () => read(known) }),
    },
    mutate,
  );
}

/** Record something that has no row to compare, such as a batch or a logout. */
export async function auditedEvent(
  c: Context,
  event: {
    action: AuditAction;
    resource: string;
    restaurantId: string | null;
    resourceId?: string;
    metadata?: Record<string, unknown>;
    ipAddress?: string;
    userAgent?: string;
  },
): Promise<void> {
  const { metadata, ...columns } = event;
  const entry: AuditEntry = {
    ...columns,
    userId: c.get("user")?.id ?? null,
    description: `${event.action} on ${event.resource}`,
    changes: metadata ? { metadata } : null,
    success: true,
  };
  const work = Promise.resolve()
    .then(() => recordAudit(drizzle(c.env.DB), [entry]))
    .catch((error) => console.error("Failed to record audit event", error));
  const defer = deferAfterResponse(c);
  if (defer) defer(work);
  else await work;
}
