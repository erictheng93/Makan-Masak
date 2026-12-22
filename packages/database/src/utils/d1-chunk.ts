import { getTableColumns, type Table } from "drizzle-orm";

/** D1 rejects a statement that binds more parameters than this. */
export const D1_MAX_BOUND_PARAMS = 100;

/**
 * Split `items` so a statement built from one chunk stays within D1's limit.
 *
 * `perItem` is what one item binds: 1 for an `IN (...)` list, or the table
 * itself for a multi-row insert (its column count is the upper bound, since
 * Drizzle also binds client-side defaults). `reserved` is what the rest of the
 * statement binds.
 */
export function chunkForD1<T>(
  items: readonly T[],
  perItem: number | Table,
  reserved = 0,
): T[][] {
  const params =
    typeof perItem === "number"
      ? perItem
      : Object.keys(getTableColumns(perItem)).length;
  const size = Math.floor((D1_MAX_BOUND_PARAMS - reserved) / params);

  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}
