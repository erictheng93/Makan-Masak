import { computed, ref, type ComputedRef } from "vue";

/**
 * Which built-but-unlaunched features the API currently has switched off.
 *
 * The API declares this in shared/feature-adoption.ts and serves it from
 * GET /info, so the UI can present an unlaunched feature as unavailable rather
 * than offering a control whose request the API refuses.
 *
 * Mirrors apps/admin-dashboard/src/composables/useFeatureAvailability.ts. The
 * two are kept separate rather than shared because these apps deploy
 * independently and have no common frontend package; if a third app needs it,
 * that is the point to extract one.
 */

/** Mirrors the keys of UNLAUNCHED_FEATURES in the API. */
const UNLAUNCHED_FEATURES = [
  "storedValueCredits",
  "tenantBackups",
  "marketCheckouts",
  "webPush",
  "customerWebPush",
] as const;
export type UnlaunchedFeature = (typeof UNLAUNCHED_FEATURES)[number];

interface DisabledFeatureEntry {
  feature: string;
  flag: string;
  prefix: string;
}

// A production build starts with every unlaunched feature hidden and lets /info
// reveal the launched ones, so no hand-kept list can drift from the API's flags.
const disabled = ref<ReadonlySet<string>>(
  new Set(import.meta.env.PROD ? UNLAUNCHED_FEATURES : []),
);
let inFlight: Promise<void> | null = null;

/**
 * `/info` sits at the app root, not under the versioned API base, so it cannot
 * go through the shared client. Derived from the configured base so a deploy
 * pointing at a different origin still resolves.
 */
function infoUrl(): string {
  const base = import.meta.env.VITE_API_BASE_URL || "/api/v1";
  return `${base.replace(/\/api\/v1\/?$/, "")}/info`;
}

async function load(): Promise<void> {
  try {
    const response = await fetch(infoUrl(), {
      headers: { accept: "application/json" },
    });
    if (!response.ok) throw new Error(`/info ${response.status}`);

    const body = (await response.json()) as {
      disabledFeatures?: DisabledFeatureEntry[];
    };
    disabled.value = new Set(
      (body.disabledFeatures ?? []).map((entry) => entry.feature),
    );
  } catch {
    // Keeps the starting set, and lets the next mount try again. That set is
    // empty in development, so a failure there shows everything; in a
    // production build every unlaunched feature stays hidden until /info
    // answers. Either way this is presentation only: the
    // API's own gate is what enforces availability.
    inFlight = null;
  }
}

/** Idempotent; concurrent callers share one request. */
export function loadFeatureAvailability(): Promise<void> {
  inFlight ??= load();
  return inFlight;
}

export function useFeatureAvailability(): {
  isDisabled: (feature: UnlaunchedFeature) => boolean;
  disabledFeatures: ComputedRef<ReadonlySet<string>>;
} {
  void loadFeatureAvailability();

  return {
    isDisabled: (feature: UnlaunchedFeature) => disabled.value.has(feature),
    disabledFeatures: computed(() => disabled.value),
  };
}

/** Test seam: resets the module-level cache between cases. */
export function __resetFeatureAvailability(): void {
  disabled.value = new Set();
  inFlight = null;
}
