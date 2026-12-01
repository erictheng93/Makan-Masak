import { computed, ref } from "vue";
import { hasCustomerAccessToken } from "@/services/customerAccessToken";
import type { CustomerFavorite } from "@/services/customerIdentityApi";

/**
 * Following markets and restaurants (#335), and favoriting dishes.
 *
 * `customer_favorites` is the table the marketing broadcast fan-out reads to
 * build its audience, so "follow" and "favorite" are the same row — there is no
 * second table and no second concept. Dish rows share the table but never reach
 * an audience: `BroadcastService` only selects `market` and `restaurant` rows.
 * Keep them out of the followed lists for the same reason — `favoriteDishes` is
 * their only reader.
 *
 * State is module-level on purpose. A discovery page mounts twenty
 * `FollowButton`s and a market page mounts one per vendor row; each of them
 * asking the server whether this diner follows it would turn one screen into
 * twenty round trips. They share one unfiltered GET instead.
 */
export type FollowTargetType = "market" | "restaurant" | "dish";

export interface FollowedTarget {
  targetType: FollowTargetType;
  targetId: string;
  /**
   * The `customer_favorites` row id, which is what DELETE addresses. `null`
   * while an optimistic follow is still in flight: the id only exists once the
   * POST answers.
   */
  favoriteId: number | null;
  createdAtMs: number;
  /** Name and shop of a favorited dish; absent until the list is (re)loaded. */
  dish?: CustomerFavorite["dish"];
}

const FOLLOW_TARGET_TYPES: readonly FollowTargetType[] = [
  "market",
  "restaurant",
  "dish",
];

function newSession() {
  return {
    entries: {} as Record<string, FollowedTarget>,
    loaded: false,
    loadFailed: false,
    request: null as Promise<void> | null,
    writes: new Map<
      string,
      { request: Promise<boolean>; entry: FollowedTarget | null }
    >(),
    changedDuringLoad: new Set<string>(),
  };
}

const session = ref(newSession());
type Session = ReturnType<typeof newSession>;

// Keep the API out of the anonymous card's initial module graph.
type IdentityApi =
  (typeof import("@/services/customerIdentityApi"))["customerIdentityApi"];
let identityApi: IdentityApi | undefined;
async function api() {
  return (identityApi ??= (await import("@/services/customerIdentityApi"))
    .customerIdentityApi);
}

const keyOf = (targetType: FollowTargetType, targetId: string): string =>
  `${targetType}:${targetId}`;

const isFollowTargetType = (value: string): value is FollowTargetType =>
  (FOLLOW_TARGET_TYPES as readonly string[]).includes(value);

/**
 * Whether a customer session is plausibly in hand, asked without reaching for
 * the pinia store: `FollowButton` renders inside cards that are mounted in
 * several places with no pinia installed, and `useAuthStore()` throws there.
 *
 * The access token alone is not enough. It is deliberately never persisted, so
 * for the first moment after a reload a signed-in diner has none — it is
 * restored from the HttpOnly refresh cookie asynchronously. The persisted user
 * record covers that window. A wrong "yes" costs one 401 the api client already
 * handles; a wrong "no" would send a signed-in diner to the login screen.
 */
export function hasCustomerSession(): boolean {
  if (hasCustomerAccessToken()) return true;
  try {
    return localStorage.getItem("customer_user") !== null;
  } catch {
    return false;
  }
}

async function load(state: Session): Promise<void> {
  try {
    const client = await api();
    if (state !== session.value) return;
    const rows = await client.listFavorites();
    const next: Record<string, FollowedTarget> = {};
    for (const row of rows ?? []) {
      if (!isFollowTargetType(row.targetType)) continue;
      next[keyOf(row.targetType, row.targetId)] = {
        targetType: row.targetType,
        targetId: row.targetId,
        favoriteId: row.id,
        createdAtMs: row.createdAtMs,
        dish: row.dish,
      };
    }
    // Merge the GET snapshot without overwriting writes completed during the request.
    for (const key of state.changedDuringLoad) {
      if (state.entries[key]) next[key] = state.entries[key];
      else delete next[key];
    }
    state.entries = next;
    state.loaded = true;
    state.loadFailed = false;
  } catch (error) {
    // Swallowed rather than rethrown: a follow button whose list failed to load
    // still works. It renders as "not following", and POST /favorites is
    // idempotent — it answers with the existing row, which repopulates the id
    // the unfollow needs.
    state.loadFailed = true;
    console.warn("Failed to load followed targets:", error);
  } finally {
    state.changedDuringLoad.clear();
    state.request = null;
  }
}

function ensureLoaded(): Promise<void> {
  const state = session.value;
  if (state.loaded) return Promise.resolve();
  return (state.request ??= load(state));
}

/** Pending requests retain only the session that started them. */
export function resetFollowing(): void {
  session.value = newSession();
}

const visibleEntries = computed(() => {
  const { entries, writes } = session.value;
  if (!writes.size) return entries;
  const visible = { ...entries };
  for (const [key, { entry }] of writes) {
    if (entry) visible[key] = entry;
    else delete visible[key];
  }
  return visible;
});

function sortedOfType(targetType: FollowTargetType): FollowedTarget[] {
  return Object.values(visibleEntries.value)
    .filter((entry) => entry.targetType === targetType)
    .sort((a, b) => b.createdAtMs - a.createdAtMs);
}

function isFollowing(type: FollowTargetType, id: string): boolean {
  const key = keyOf(type, id);
  const state = session.value;
  const pending = state.writes.get(key);
  return pending ? Boolean(pending.entry) : key in state.entries;
}

function toggle(
  targetType: FollowTargetType,
  targetId: string,
): Promise<boolean> {
  const state = session.value;
  const key = keyOf(targetType, targetId);
  const wanted = !isFollowing(targetType, targetId);
  const pending = state.writes.get(key);

  async function apply(): Promise<boolean> {
    // Each operation waits only for its predecessor on this target.
    if (pending) await pending.request.catch(() => {});
    const client = await api();
    if (state !== session.value) throw new Error("Customer session changed");
    const previous = state.entries[key];
    if (wanted && !previous) {
      const row = await client.addFavorite({ targetType, targetId });
      state.entries[key] = {
        targetType,
        targetId,
        favoriteId: row?.id ?? null,
        createdAtMs: row?.createdAtMs ?? Date.now(),
        dish: row?.dish,
      };
    } else if (!wanted && previous) {
      if (previous.favoriteId !== null)
        await client.removeFavorite(previous.favoriteId);
      delete state.entries[key];
    }
    if (state.request) state.changedDuringLoad.add(key);
    return wanted;
  }

  const request = apply().finally(() => {
    if (state.writes.get(key)?.request === request) state.writes.delete(key);
  });
  state.writes.set(key, {
    request,
    entry: wanted
      ? { targetType, targetId, favoriteId: null, createdAtMs: Date.now() }
      : null,
  });
  return request;
}

const following = {
  ensureLoaded,
  isLoaded: computed(() => session.value.loaded),
  isLoading: computed(() => Boolean(session.value.request)),
  loadFailed: computed(() => session.value.loadFailed),
  isFollowing,
  toggle,
  followedMarkets: computed(() => sortedOfType("market")),
  followedRestaurants: computed(() => sortedOfType("restaurant")),
  favoriteDishes: computed(() => sortedOfType("dish")),
};

export function useFollowing() {
  return following;
}

export default useFollowing;
