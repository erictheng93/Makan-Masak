import type { BatchItem } from "drizzle-orm/batch";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import { auditLogs, AUDIT_ACTIONS } from "../schema/audit-logs";
import { orders, ORDER_STATUS } from "../schema";

export type AuditEntry = typeof auditLogs.$inferInsert;
export type AuditRow = Record<string, unknown> & {
  id: string | number;
  name?: string | null;
  restaurantId?: string | null;
};

/** Columns that move without anyone editing the row. */
const UNTRACKED_COLUMNS = new Set([
  "updatedAt",
  "orderCount",
  "viewCount",
  "rating",
  "reviewCount",
  "totalOrders",
  "usedCount",
  "reservedCount",
  "currentReservations",
  "currentCapacity",
  "currentBookings",
  "createdBy",
  "updatedBy",
]);

/** Stands in for a value that must not be copied into the audit log. */
export const AUDIT_HIDDEN = "***";

const hidden = () => AUDIT_HIDDEN;
const lastFour = (value: unknown) => {
  const text = String(value);
  return text.length > 4 ? `${AUDIT_HIDDEN}${text.slice(-4)}` : AUDIT_HIDDEN;
};

/**
 * Tables holding secrets or personal data record only the columns listed here:
 * `true` keeps the value, a function replaces it. A column added later stays
 * out until someone lists it. Other tables are recorded in full.
 */
const AUDITED_COLUMNS: Record<
  string,
  Record<string, true | ((value: unknown) => string)>
> = {
  users: {
    username: true,
    fullName: true,
    role: true,
    adminTier: true,
    isActive: true,
    isVerified: true,
    deletedAt: true,
    email: hidden,
    phone: hidden,
    address: hidden,
    dateOfBirth: hidden,
    profileImageUrl: hidden,
    hourlyRateCents: hidden,
    passwordHash: hidden,
  },
  shop_payment_credentials: {
    provider: true,
    status: true,
    environment: true,
    displayName: true,
    merchantId: lastFour,
    secretPayloadEncrypted: hidden,
    config: hidden,
  },
  platform_integrations: {
    platform: true,
    enabled: true,
    storeId: true,
    credentials: hidden,
    // Can hold the webhook secret.
    config: hidden,
  },
  tables: {
    number: true,
    name: true,
    capacity: true,
    location: true,
    floor: true,
    section: true,
    qrMode: true,
    qrCode: hidden,
    qrCodeVersion: true,
    pendingQrCodeVersion: true,
    seatCount: true,
    isActive: true,
    isReservable: true,
    features: true,
    maintenanceNotes: true,
    deletedAt: true,
  },
  seats: {
    tableId: true,
    seatNumber: true,
    seatName: true,
    position: true,
    qrCode: hidden,
    qrCodeVersion: true,
    pendingQrCodeVersion: true,
    isActive: true,
    deletedAt: true,
  },
  cash_registers: {
    name: true,
    location: true,
    isActive: true,
    hardwareConfig: hidden,
    peripherals: hidden,
    settings: hidden,
  },
  shift_templates: {
    name: true,
    description: true,
    shiftType: true,
    startTime: true,
    endTime: true,
    breakDurationMinutes: true,
    applicableDays: true,
    minEmployees: true,
    maxEmployees: true,
    hourlyRateCents: hidden,
    isActive: true,
    deletedAt: true,
  },
  employee_schedules: {
    employeeId: true,
    workDate: true,
    startTime: true,
    endTime: true,
    breakDurationMinutes: true,
    clockInTime: true,
    clockOutTime: true,
    status: true,
    hourlyRateCents: hidden,
    notes: hidden,
    managerNotes: hidden,
    deletedAt: true,
  },
};

/** Rename columns whose stored form is not what the reader should see. */
const RECORDED_AS: Record<string, string> = {
  passwordHash: "password",
  secretPayloadEncrypted: "secret",
  credentials: "secret",
};

/** What a reader knows a row by; the first one set wins. */
const LABEL_COLUMNS = [
  "number",
  "name",
  "provider",
  "platform",
  "seatNumber",
  "workDate",
  "date",
];

function recordedColumns(
  resource: string,
  row: AuditRow,
  keys: string[],
  whole = false,
): Record<string, unknown> {
  const allowed = Object.hasOwn(AUDITED_COLUMNS, resource)
    ? AUDITED_COLUMNS[resource]
    : null;
  return Object.fromEntries(
    keys.flatMap((key) => {
      const value = row[key] ?? null;
      if (!allowed) return [[key, value]];
      const rule = Object.hasOwn(allowed, key) ? allowed[key] : undefined;
      // "Changed" says nothing about a row that was just created or removed.
      if (!rule || (whole && rule === hidden)) return [];
      return [
        [
          RECORDED_AS[key] ?? key,
          rule === true || value === null ? value : rule(value),
        ],
      ];
    }),
  );
}

/**
 * One entry per row that differs between two reads of the same rows. A row
 * present in both carries only its changed columns; one that was created or
 * hard-deleted carries the whole row on the side where it exists. Without
 * `base.restaurantId` an entry belongs to the row's own restaurant.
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
      const after = recordedColumns(base.resource, next, keys);
      if (Object.keys(after).length === 0) continue;
      changes = {
        before: recordedColumns(base.resource, previous, keys),
        after,
      };
    } else {
      const row = (previous ?? next)!;
      const whole = recordedColumns(base.resource, row, Object.keys(row), true);
      changes = previous ? { before: whole } : { after: whole };
    }

    // An update carries only changed columns, so the name goes along separately.
    const row = (next ?? previous)!;
    const name = LABEL_COLUMNS.map((column) => row[column]).find(Boolean);
    if (name) changes.metadata = { name };
    if (row.employeeId) {
      changes.metadata = { ...changes.metadata, employeeId: row.employeeId };
    }
    entries.push({
      ...base,
      restaurantId: base.restaurantId ?? row.restaurantId ?? null,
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
