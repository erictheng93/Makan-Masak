import { eq } from "drizzle-orm";
import {
  drizzle,
  shopSubscriptions,
  usageBucketStartFor,
  type D1Database,
  type MeterKey,
} from "@makanmasak/database";
import { generateUUID } from "@makanmasak/utils";
import type { Env } from "../types/env";
import {
  calendarMonthCycle,
  resolveUsageCycle,
  type UsageCycle,
} from "../shared/utils/usage-cycle";

type DrizzleDb = ReturnType<typeof drizzle>;

interface SubscriptionCycleRow {
  planTier: string;
  trialEndsAt: Date | null;
  billingCycleStartAt: Date | null;
  billingCycleEndAt: Date | null;
  createdAt: Date;
}

const PENDING_EVENT_GROUP_LIMIT = 5000;
const CLOSED_BUCKET_LIMIT = 5000;

function cycleForSubscription(
  subscription: SubscriptionCycleRow | null,
  occurredAt: number,
): UsageCycle {
  if (!subscription) return calendarMonthCycle(occurredAt);
  return resolveUsageCycle(
    {
      planTier: subscription.planTier,
      trialEndsAtMs: subscription.trialEndsAt?.getTime() ?? null,
      billingCycleStartAtMs:
        subscription.billingCycleStartAt?.getTime() ?? null,
      billingCycleEndAtMs: subscription.billingCycleEndAt?.getTime() ?? null,
      createdAtMs: subscription.createdAt.getTime(),
    },
    occurredAt,
  );
}

/**
 * One subscription read per restaurant per run, not one per group: a
 * restaurant with five meters and twenty closed buckets would otherwise cost
 * twenty-five identical `shop_subscriptions` lookups.
 */
function createCycleResolver(db: DrizzleDb) {
  const cache = new Map<string, SubscriptionCycleRow | null>();

  return async function cycleFor(
    restaurantId: string,
    occurredAt: number,
  ): Promise<UsageCycle> {
    if (!cache.has(restaurantId)) {
      const [row] = await db
        .select({
          planTier: shopSubscriptions.planTier,
          trialEndsAt: shopSubscriptions.trialEndsAt,
          billingCycleStartAt: shopSubscriptions.billingCycleStartAt,
          billingCycleEndAt: shopSubscriptions.billingCycleEndAt,
          createdAt: shopSubscriptions.createdAt,
        })
        .from(shopSubscriptions)
        .where(eq(shopSubscriptions.restaurantId, restaurantId))
        .limit(1);
      cache.set(restaurantId, row ?? null);
    }

    return cycleForSubscription(cache.get(restaurantId) ?? null, occurredAt);
  };
}

interface PendingRange {
  restaurantId: string;
  meterKey: MeterKey;
  firstMs: number;
  lastMs: number;
}

const buckets = {
  table: "usage_meter_buckets",
  timestamp: "bucket_start_ms",
  pending: "folded_at_ms",
};
const events = {
  table: "usage_events",
  timestamp: "occurred_at_ms",
  pending: "aggregated_at_ms",
};

/** Discovery chooses ranges. Only the transaction reads the quantity to bill. */
async function foldRanges(
  db: D1Database,
  source: typeof buckets,
  cycleFor: ReturnType<typeof createCycleResolver>,
  now: number,
) {
  const { table, timestamp, pending } = source;
  const isBucket = source === buckets;
  const candidates = isBucket
    ? `(SELECT restaurant_id, meter_key, bucket_start_ms FROM usage_meter_buckets
        WHERE folded_at_ms IS NULL AND bucket_start_ms < ?
        ORDER BY bucket_start_ms LIMIT ?)`
    : "usage_events WHERE aggregated_at_ms IS NULL";
  // Group by month so sparse historical rows don't require probing empty months.
  const ranges = await db
    .prepare(
      `
    SELECT restaurant_id AS restaurantId, meter_key AS meterKey,
           MIN(${timestamp}) AS firstMs, MAX(${timestamp}) AS lastMs
    FROM ${candidates}
    GROUP BY restaurant_id, meter_key, strftime('%Y-%m', ${timestamp} / 1000, 'unixepoch')
    LIMIT ?`,
    )
    .bind(
      ...(isBucket
        ? [usageBucketStartFor(now), CLOSED_BUCKET_LIMIT, CLOSED_BUCKET_LIMIT]
        : [PENDING_EVENT_GROUP_LIMIT]),
    )
    .all<PendingRange>();
  const restaurants = new Set<string>();
  let processed = 0;
  const predicate = `restaurant_id = ? AND meter_key = ? AND ${pending} IS NULL
    AND ${timestamp} BETWEEN ? AND ?`;
  for (const { restaurantId, meterKey, firstMs, lastMs } of ranges.results) {
    // A trial can end partway through a month. Paid subscriptions attribute
    // even late-arriving usage to the current contractual billing cycle.
    for (let from = firstMs; from <= lastMs; ) {
      const cycle = await cycleFor(restaurantId, from);
      const to =
        cycle.kind === "billing" ? lastMs : Math.min(lastMs, cycle.endAt - 1);
      const bounds = [restaurantId, meterKey, from, to];
      const [, marked] = await db.batch([
        db
          .prepare(
            `INSERT INTO usage_meters
          (id, restaurant_id, meter_key, cycle_start_at_ms, cycle_end_at_ms,
           total_quantity, last_aggregated_at_ms, created_at_ms, updated_at_ms)
          SELECT ?, ?, ?, ?, ?, SUM(quantity), ?, ?, ? FROM ${table}
          WHERE ${predicate} HAVING COUNT(*) > 0
          ON CONFLICT(restaurant_id, meter_key, cycle_start_at_ms) DO UPDATE SET
            total_quantity = total_quantity + excluded.total_quantity,
            last_aggregated_at_ms = excluded.last_aggregated_at_ms,
            updated_at_ms = excluded.updated_at_ms`,
          )
          .bind(
            generateUUID(),
            restaurantId,
            meterKey,
            cycle.startAt,
            cycle.endAt,
            now,
            now,
            now,
            ...bounds,
          ),
        db
          .prepare(
            `UPDATE ${table} SET ${pending} = ?${isBucket ? ", updated_at_ms = ?" : ""}
          WHERE ${predicate}`,
          )
          .bind(now, ...(isBucket ? [now] : []), ...bounds),
      ]);
      processed += marked.meta.changes;
      if (marked.meta.changes) restaurants.add(restaurantId);
      from = to + 1;
    }
  }
  return { processed, restaurants };
}

export async function aggregateUsageMeters(env: Env) {
  const startedAt = Date.now();
  const cycleFor = createCycleResolver(drizzle(env.DB));
  const bucketResult = await foldRanges(env.DB, buckets, cycleFor, startedAt);
  const eventResult = await foldRanges(env.DB, events, cycleFor, startedAt);

  const restaurants = new Set([
    ...bucketResult.restaurants,
    ...eventResult.restaurants,
  ]);
  const durationMs = Date.now() - startedAt;

  console.log("usageAggregator.batch", {
    processed: eventResult.processed,
    foldedBuckets: bucketResult.processed,
    restaurants: restaurants.size,
    durationMs,
  });

  return {
    processed: eventResult.processed,
    foldedBuckets: bucketResult.processed,
    restaurants: restaurants.size,
    durationMs,
  };
}
