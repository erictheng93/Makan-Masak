import {
  and,
  between,
  eq,
  isNull,
  lt,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import {
  drizzle,
  shopSubscriptions,
  usageBucketStartFor,
  usageEvents,
  usageMeterBuckets,
  usageMeters,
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

// Both pending sources fold the same way; only the columns differ.
const buckets = {
  table: usageMeterBuckets,
  restaurantId: usageMeterBuckets.restaurantId,
  meterKey: usageMeterBuckets.meterKey,
  quantity: usageMeterBuckets.quantity,
  at: usageMeterBuckets.bucketStartAt,
  pending: usageMeterBuckets.foldedAt,
};
const events = {
  table: usageEvents,
  restaurantId: usageEvents.restaurantId,
  meterKey: usageEvents.meterKey,
  quantity: usageEvents.quantity,
  at: usageEvents.occurredAt,
  pending: usageEvents.aggregatedAt,
};
type PendingSource = typeof buckets | typeof events;

async function findPendingRanges(
  db: DrizzleDb,
  source: PendingSource,
  now: number,
): Promise<PendingRange[]> {
  // Group by month so sparse historical rows don't require probing empty months.
  const month = (at: SQLWrapper) =>
    sql`strftime('%Y-%m', ${at} / 1000, 'unixepoch')`;

  if (source === buckets) {
    // Closed buckets only: the open hour is still receiving increments.
    const closed = db
      .select({
        restaurantId: buckets.restaurantId,
        meterKey: buckets.meterKey,
        at: buckets.at,
      })
      .from(buckets.table)
      .where(
        and(
          isNull(buckets.pending),
          lt(buckets.at, new Date(usageBucketStartFor(now))),
        ),
      )
      .orderBy(buckets.at)
      .limit(CLOSED_BUCKET_LIMIT)
      .as("closed");
    return db
      .select({
        restaurantId: closed.restaurantId,
        meterKey: closed.meterKey,
        firstMs: sql<number>`MIN(${closed.at})`,
        lastMs: sql<number>`MAX(${closed.at})`,
      })
      .from(closed)
      .groupBy(closed.restaurantId, closed.meterKey, month(closed.at))
      .limit(CLOSED_BUCKET_LIMIT);
  }

  return db
    .select({
      restaurantId: source.restaurantId,
      meterKey: source.meterKey,
      firstMs: sql<number>`MIN(${source.at})`,
      lastMs: sql<number>`MAX(${source.at})`,
    })
    .from(source.table)
    .where(isNull(source.pending))
    .groupBy(source.restaurantId, source.meterKey, month(source.at))
    .limit(PENDING_EVENT_GROUP_LIMIT);
}

/** Discovery chooses ranges. Only the transaction reads the quantity to bill. */
async function foldRanges(
  db: DrizzleDb,
  source: PendingSource,
  cycleFor: ReturnType<typeof createCycleResolver>,
  now: number,
) {
  const ranges = await findPendingRanges(db, source, now);
  const restaurants = new Set<string>();
  let processed = 0;
  const nowAt = new Date(now);

  for (const { restaurantId, meterKey, firstMs, lastMs } of ranges) {
    // A trial can end partway through a month. Paid subscriptions attribute
    // even late-arriving usage to the current contractual billing cycle.
    for (let from = Number(firstMs); from <= Number(lastMs); ) {
      const cycle = await cycleFor(restaurantId, from);
      const to =
        cycle.kind === "billing"
          ? Number(lastMs)
          : Math.min(Number(lastMs), cycle.endAt - 1);
      const inRange = and(
        eq(source.restaurantId, restaurantId),
        eq(source.meterKey, meterKey),
        isNull(source.pending),
        between(source.at, new Date(from), new Date(to)),
      );
      // Sum and mark share one predicate inside one batch, so a row is either
      // billed and stamped together or neither.
      const [, marked] = await db.batch([
        db
          .insert(usageMeters)
          .select(
            db
              .select({
                id: sql<string>`${generateUUID()}`.as("id"),
                restaurantId: sql<string>`${restaurantId}`.as("restaurant_id"),
                meterKey: sql<MeterKey>`${meterKey}`.as("meter_key"),
                cycleStartAt: sql<Date>`${cycle.startAt}`.as("cycle_start_at"),
                cycleEndAt: sql<Date>`${cycle.endAt}`.as("cycle_end_at"),
                totalQuantity: sql<number>`SUM(${source.quantity})`.as(
                  "total_quantity",
                ),
                lastAggregatedAt: sql<Date>`${now}`.as("last_aggregated_at"),
                createdAt: sql<Date>`${now}`.as("created_at"),
                updatedAt: sql<Date>`${now}`.as("updated_at"),
              })
              .from(source.table)
              .where(inRange)
              .having(sql`COUNT(*) > 0`),
          )
          .onConflictDoUpdate({
            target: [
              usageMeters.restaurantId,
              usageMeters.meterKey,
              usageMeters.cycleStartAt,
            ],
            set: {
              totalQuantity: sql`${usageMeters.totalQuantity} + excluded.total_quantity`,
              lastAggregatedAt: nowAt,
              updatedAt: nowAt,
            },
          }),
        source === buckets
          ? db
              .update(usageMeterBuckets)
              .set({ foldedAt: nowAt, updatedAt: nowAt })
              .where(inRange)
          : db.update(usageEvents).set({ aggregatedAt: nowAt }).where(inRange),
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
  const db = drizzle(env.DB);
  const cycleFor = createCycleResolver(db);
  const bucketResult = await foldRanges(db, buckets, cycleFor, startedAt);
  const eventResult = await foldRanges(db, events, cycleFor, startedAt);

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
