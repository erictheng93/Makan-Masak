import type { AuditLog } from "@/services/auditLogService";

export interface AuditChangeLine {
  field: string;
  /** Absent when the record did not exist on that side. */
  before?: unknown;
  after?: unknown;
}

/** Columns that only make sense to the database. */
const INTERNAL_FIELDS = new Set([
  "id",
  "imageId",
  "imageVariants",
  "deletedAt",
  "shopQrVersion",
  "qrCodeVersion",
  "pendingQrCodeVersion",
  "tableId",
  "employeeId",
]);

/** What the API stores in place of a secret, a wage or contact details. */
export const AUDIT_HIDDEN = "***";

const isKeyField = (field: string) =>
  field.endsWith("Cents") ||
  [
    "discountPercentageBps",
    "merchantId",
    "role",
    "startTime",
    "endTime",
    "timeSlot",
  ].includes(field);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What to show under one entry: the fields that moved, with both values. */
export function auditChangeLines(log: AuditLog): AuditChangeLine[] {
  const { before, after, metadata } = log.changes ?? {};

  if (before && after) {
    // A soft delete also flips flags like isAvailable; "deleted" says it all.
    if (log.action.endsWith("_delete")) return [];
    return Object.keys(after).flatMap((field) => {
      if (INTERNAL_FIELDS.has(field)) return [];
      const from = before[field];
      const to = after[field];
      if (field !== "settings" || !isObject(to)) {
        return [{ field, before: from, after: to }];
      }
      // One JSON column holds every setting; list the ones that differ.
      const old = isObject(from) ? from : {};
      return [...new Set([...Object.keys(old), ...Object.keys(to)])]
        .filter((key) => JSON.stringify(old[key]) !== JSON.stringify(to[key]))
        .map((key) => ({
          field: key,
          before: old[key] ?? null,
          after: to[key] ?? null,
        }));
    });
  }

  // A created or removed record is stored whole; its price is what an owner
  // would need to check or to enter again.
  const side = before ? "before" : "after";
  const row = before ?? after;
  if (row) {
    return Object.keys(row)
      .filter((field) => isKeyField(field) && row[field] !== null)
      .map((field) => ({ field, [side]: row[field] }));
  }

  if (typeof metadata?.count === "number") {
    return [{ field: "count", after: metadata.count }];
  }
  if (log.resource !== "orders" || !metadata) return [];
  const lines: AuditChangeLine[] = [];
  if (metadata.quantityBefore !== undefined) {
    lines.push({
      field: "quantity",
      before: metadata.quantityBefore,
      after: metadata.quantityAfter,
    });
  }
  // Order events record totals in major units; every other amount is cents.
  const toCents = (value: unknown) =>
    typeof value === "number" ? Math.round(value * 100) : undefined;
  const total = toCents(metadata.totalAfter ?? metadata.total);
  if (total !== undefined) {
    lines.push({
      field: "totalCents",
      ...(metadata.totalBefore === undefined
        ? {}
        : { before: toCents(metadata.totalBefore) }),
      after: total,
    });
  }
  return lines;
}
