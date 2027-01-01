import { and, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { cashShifts } from "@makanmasak/database";
import { conflict } from "../../../shared/utils/api-error";

/**
 * Batch statement that aborts the whole batch when the shift is no longer
 * active: the NOT NULL column rejects the write, so nothing is committed.
 */
export function prepareShiftStillActive(
  db: DrizzleD1Database,
  shiftId: string,
): BatchItem<"sqlite"> {
  return db
    .update(cashShifts)
    .set({ status: sql`NULL` })
    .where(
      and(eq(cashShifts.id, shiftId), sql`${cashShifts.status} <> 'active'`),
    );
}

/** Names the reason after such a batch was rolled back. */
export async function assertShiftActive(
  db: DrizzleD1Database,
  shiftId: string,
) {
  const [shift] = await db
    .select({ status: cashShifts.status })
    .from(cashShifts)
    .where(eq(cashShifts.id, shiftId))
    .limit(1);
  if (shift?.status !== "active") {
    throw conflict("班次不存在或已結束", "SHIFT_NOT_ACTIVE");
  }
}
