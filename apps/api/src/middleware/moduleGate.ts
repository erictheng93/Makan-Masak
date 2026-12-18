/**
 * Module Gate Middleware
 *
 * Enforces per-restaurant module access based on their subscription.
 * - Admin (role 0) bypasses the gate unconditionally.
 * - Results are cached in KV for an hour (CACHE_TTL_SECONDS) to avoid DB round-trips.
 * - The cache is invalidated on every subscription write (admin, owner plan change, cron).
 *
 * Usage:
 *   router.get('/kitchen', authMiddleware, moduleGate('kitchen_display'), handler)
 */

import { Context, Next } from "hono";
import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import type { Env } from "../types/env";
import { forbidden } from "../shared/utils/api-error";
import {
  shopSubscriptions,
  restaurants,
  PLAN_DEFAULT_MODULES,
  type ModuleKey,
  type ModuleMap,
  type PlanTier,
} from "@makanmasak/database";
import {
  normalizeCountryCode,
  type SupportedCountryCode,
} from "@makanmasak/shared-types";
import {
  requirePolicy,
  resolveRegionPolicies,
} from "../shared/policy/regionPolicies";

// KV cache TTL: 1 hour. Every code path that changes is_active, plan_tier or
// module_overrides calls invalidateSubscriptionCacheForEnv, so the TTL only
// bounds changes made behind the code's back: after editing shop_subscriptions
// by hand (the manual kill switch), delete the `subscription:{restaurantId}`
// key too. It was 5 minutes, which cost a KV write per restaurant per 5
// minutes of traffic against a 1,000-a-day Free-plan budget.
export const CACHE_TTL_SECONDS = 3600;

export interface CachedSubscription {
  isActive: boolean;
  planTier: PlanTier;
  moduleOverrides: ModuleMap;
  trialEndsAt: number | null;
  /** Older KV entries omit this field and are treated as country unknown. */
  countryCode?: SupportedCountryCode | null;
}

/** Single definition of the KV cache key shape shared by every reader/writer. */
export function subscriptionCacheKey(restaurantId: string): string {
  return `subscription:${restaurantId}`;
}

/** Returns the effective access state for a single module given the subscription. */
function resolveModule(sub: CachedSubscription, module: ModuleKey): boolean {
  if (!sub.isActive) return false;

  // An expired trial is nag-only (WinRAR-style): access is unchanged, the
  // clients show a reminder from trialEndsAt. Do not gate on it here.

  // Override takes priority over plan default
  const override = sub.moduleOverrides[module];
  if (override !== undefined) return override;

  // Fall back to plan default
  return PLAN_DEFAULT_MODULES[sub.planTier][module] ?? false;
}

/**
 * Fetch subscription from KV cache, falling back to DB.
 * Writes through to KV on a cache miss.
 */
export async function loadCachedSubscription(
  env: Pick<Env, "DB" | "CACHE_KV">,
  restaurantId: string,
  context?: Context,
): Promise<CachedSubscription | null> {
  const cacheKey = subscriptionCacheKey(restaurantId);

  const cached = await env.CACHE_KV.get<CachedSubscription>(cacheKey, "json");
  if (cached) return cached;

  const db = drizzle(env.DB);
  const [row] = await db
    .select({
      countryCode: restaurants.countryCode,
      isActive: shopSubscriptions.isActive,
      planTier: shopSubscriptions.planTier,
      moduleOverrides: shopSubscriptions.moduleOverrides,
      trialEndsAt: shopSubscriptions.trialEndsAt,
    })
    .from(shopSubscriptions)
    .leftJoin(restaurants, eq(shopSubscriptions.restaurantId, restaurants.id))
    .where(eq(shopSubscriptions.restaurantId, restaurantId))
    .limit(1);

  if (!row) return null;

  const sub: CachedSubscription = {
    isActive: row.isActive,
    planTier: row.planTier as PlanTier,
    moduleOverrides: (row.moduleOverrides ?? {}) as ModuleMap,
    trialEndsAt: row.trialEndsAt ? row.trialEndsAt.getTime() : null,
    countryCode: normalizeCountryCode(row.countryCode),
  };

  const write = env.CACHE_KV.put(cacheKey, JSON.stringify(sub), {
    expirationTtl: CACHE_TTL_SECONDS,
  });

  let ctx;
  try {
    ctx = context?.executionCtx;
  } catch {
    /* Hono without a Worker context */
  }
  if (ctx)
    ctx.waitUntil(
      write.catch((error) =>
        console.error("Subscription cache write failed", error),
      ),
    );
  else await write;
  return sub;
}

/** 國家層關閉的模組；國別不明時是空集合。資料無效或讀取失敗丟 503。 */
export async function regionDisabledModules(
  env: Pick<Env, "DB" | "CACHE_KV">,
  sub: CachedSubscription,
  context?: Context,
): Promise<ReadonlySet<ModuleKey>> {
  let waitUntil: ((promise: Promise<unknown>) => void) | undefined;
  try {
    const ctx = context?.executionCtx;
    if (ctx) waitUntil = (p) => ctx.waitUntil(p);
  } catch {
    /* Hono without a Worker context */
  }
  const effective = await resolveRegionPolicies(
    waitUntil ? { ...env, waitUntil } : env,
    {
      countryCode: sub.countryCode ?? null,
    },
  );
  requirePolicy(effective, "modules.disabled");
  return effective.modulesDisabled;
}

/**
 * Invalidate the subscription cache for a restaurant.
 *
 * This is the core entry point: it only needs the `CACHE_KV` binding, so it
 * works from any context that holds an `Env` — cron jobs, webhook handlers,
 * and plain services that only have `this.env`, none of which have a Hono
 * `Context` to call `invalidateSubscriptionCache(c, ...)` with.
 *
 * Call this after any write (admin, billing webhook, cron job, etc.) that
 * changes `shop_subscriptions.is_active`, `plan_tier`, or `module_overrides`.
 */
export async function invalidateSubscriptionCacheForEnv(
  env: Pick<Env, "CACHE_KV">,
  restaurantId: string,
): Promise<void> {
  await env.CACHE_KV.delete(subscriptionCacheKey(restaurantId));
}

/**
 * Context-taking convenience wrapper around {@link invalidateSubscriptionCacheForEnv}.
 * Call this after any admin update to subscription/modules made from a route handler.
 */
export async function invalidateSubscriptionCache(
  c: Context<{ Bindings: Env }>,
  restaurantId: string,
): Promise<void> {
  await invalidateSubscriptionCacheForEnv(c.env, restaurantId);
}

/**
 * Module gate middleware factory.
 *
 * @param module - The ModuleKey the route requires. An array means any-of:
 *   the request passes when at least one listed module is enabled (and not
 *   region-disabled). Used where one route serves several products.
 *
 * @example
 *   router.get('/display', authMiddleware, moduleGate('kitchen_display'), handler)
 */
export function moduleGate(
  module: ModuleKey | readonly ModuleKey[],
  resolveGuestRestaurantId?: (
    c: Context<{ Bindings: Env }>,
  ) => string | undefined | Promise<string | undefined>,
) {
  return async (c: Context<{ Bindings: Env }>, next: Next) => {
    const user = c.get("user");

    // Admins bypass all module gates
    if (user?.role === 0) {
      await next();
      return;
    }

    const restaurantId =
      user?.restaurantId == null
        ? await resolveGuestRestaurantId?.(c)
        : String(user.restaurantId);

    if (!restaurantId) {
      throw forbidden(
        "No restaurant associated with this account",
        "NO_RESTAURANT",
      );
    }

    const sub = await loadCachedSubscription(c.env, restaurantId, c);

    if (!sub) {
      // No subscription record means the restaurant hasn't been onboarded yet
      throw forbidden(
        "Subscription not found. Please contact support.",
        "SUBSCRIPTION_NOT_FOUND",
      );
    }

    const modules = Array.isArray(module) ? module : [module as ModuleKey];
    const enabled = modules.filter((m) => resolveModule(sub, m));
    if (enabled.length === 0) {
      throw forbidden(
        "This feature is not included in your current plan.",
        "MODULE_NOT_ENABLED",
      );
    }

    // 地區政策是上限：國家關掉的模組，方案與單店覆寫都開不起來。
    const regionOff = await regionDisabledModules(c.env, sub, c);
    if (enabled.every((m) => regionOff.has(m))) {
      throw forbidden(
        "This feature is not available in your region.",
        "MODULE_NOT_AVAILABLE_IN_REGION",
      );
    }

    await next();
  };
}
