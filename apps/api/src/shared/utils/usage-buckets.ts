import { and, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import {
  drizzle,
  usageMeterBuckets,
  usageEvents,
  usageBucketStartFor,
  USAGE_BUCKET_MS,
  type D1Database,
  type MeterKey,
} from "@makanmasak/database";
import { generateUUID } from "@makanmasak/utils";

export { USAGE_BUCKET_MS, usageBucketStartFor };

export interface UsageBucketDelta {
  restaurantId: string;
  meterKey: MeterKey;
  quantity: number;
  /** Defaults to now; only the hour it falls in matters. */
  occurredAtMs?: number;
}

/**
 * Add `quantity` to the (restaurant, meter, hour) counter, creating it on the
 * first metered call of that hour.
 *
 * The guarded increment and its late-event fallback share a D1 transaction.
 * Ordinary increments update only unindexed columns and write one row.
 */
export async function recordUsageBucketDelta(
  db: D1Database,
  input: UsageBucketDelta,
): Promise<void> {
  const now = input.occurredAtMs ?? Date.now();
  const bucketStart = new Date(usageBucketStartFor(now));
  const updatedAt = new Date(now);

  const database = drizzle(db);
  const increment = database
    .insert(usageMeterBuckets)
    .values({
      restaurantId: input.restaurantId,
      meterKey: input.meterKey,
      bucketStartAt: bucketStart,
      quantity: input.quantity,
      createdAt: updatedAt,
      updatedAt,
    })
    .onConflictDoUpdate({
      target: [
        usageMeterBuckets.restaurantId,
        usageMeterBuckets.meterKey,
        usageMeterBuckets.bucketStartAt,
      ],
      set: {
        quantity: sql`${usageMeterBuckets.quantity} + excluded.quantity`,
        updatedAt,
      },
      setWhere: isNull(usageMeterBuckets.foldedAt),
    });

  // changes() reads the preceding upsert's row count in the same transaction.
  // Only a folded bucket skips the increment and needs a pending event.
  const lateEvent = database.insert(usageEvents).select(
    database
      .select({
        id: sql<string>`${generateUUID()}`.as(usageEvents.id.name),
        restaurantId: sql<string>`${input.restaurantId}`.as(
          usageEvents.restaurantId.name,
        ),
        meterKey: sql<MeterKey>`${input.meterKey}`.as(
          usageEvents.meterKey.name,
        ),
        quantity: sql<number>`${input.quantity}`.as(usageEvents.quantity.name),
        metadata: sql<null>`NULL`.as(usageEvents.metadata.name),
        aggregatedAt: sql<null>`NULL`.as(usageEvents.aggregatedAt.name),
        occurredAt: sql<Date>`${bucketStart.getTime()}`.as(
          usageEvents.occurredAt.name,
        ),
      })
      .from(sql`(SELECT 1)`)
      .where(sql`changes() = 0`),
  );
  await database.batch([increment, lateEvent]);
}

/**
 * Quantity per meter that is already counted in buckets but not yet folded
 * into `usage_meters`, for buckets starting inside [fromMs, toMs).
 *
 * Every reader of a current-cycle total has to add this to the
 * `usage_meters.total_quantity` for the cycle: a bucket only reaches
 * `usage_meters` after its hour closes and the aggregator runs, so without it
 * the current hour of traffic is invisible to the quota gate and to the
 * billing UI.
 */
export async function sumUnfoldedBucketQuantities(
  db: D1Database,
  restaurantId: string,
  range: { fromMs: number; toMs: number; meterKey?: MeterKey },
): Promise<Map<MeterKey, number>> {
  const rows = await drizzle(db)
    .select({
      meterKey: usageMeterBuckets.meterKey,
      total: sql<number>`COALESCE(SUM(${usageMeterBuckets.quantity}), 0)`,
    })
    .from(usageMeterBuckets)
    .where(
      and(
        eq(usageMeterBuckets.restaurantId, restaurantId),
        isNull(usageMeterBuckets.foldedAt),
        gte(usageMeterBuckets.bucketStartAt, new Date(range.fromMs)),
        lt(usageMeterBuckets.bucketStartAt, new Date(range.toMs)),
        ...(range.meterKey
          ? [eq(usageMeterBuckets.meterKey, range.meterKey)]
          : []),
      ),
    )
    .groupBy(usageMeterBuckets.meterKey);

  return new Map(rows.map((row) => [row.meterKey, Number(row.total)]));
}

/**
 * Drop folded buckets that started before `cutoffMs`.
 *
 * Unfolded buckets are never deleted regardless of age: their quantity has not
 * reached `usage_meters` yet, so deleting one would silently discard billable
 * usage rather than expire a record of it.
 */
export async function deleteFoldedBucketsBefore(
  db: D1Database,
  cutoffMs: number,
): Promise<number> {
  const result = await drizzle(db)
    .delete(usageMeterBuckets)
    .where(
      and(
        isNotNull(usageMeterBuckets.foldedAt),
        lt(usageMeterBuckets.bucketStartAt, new Date(cutoffMs)),
      ),
    );

  return result.meta?.changes ?? 0;
}
