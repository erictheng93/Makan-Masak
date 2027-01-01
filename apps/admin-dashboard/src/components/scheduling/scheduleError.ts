import { isRecord } from "@makanmasak/shared/utils/unknown";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const REASONS = ["overlapping_shifts", "insufficient_rest", "leave_conflict"];

/** Message for a failed schedule write, naming why a shift was refused. */
export function scheduleErrorMessage(
  error: unknown,
  t: (key: string, params?: Record<string, string>) => string,
  fallbackKey: string,
): string {
  const response = isRecord(error) ? error.response : undefined;
  const body = isRecord(response) ? response.data : undefined;
  const envelope = isRecord(body) ? body.error : undefined;
  if (isRecord(envelope) && envelope.code === "SCHEDULE_CONFLICT") {
    const details = isRecord(envelope.details) ? envelope.details : {};
    const reasons = Array.isArray(details.reasons) ? details.reasons : [];
    return t("scheduling.scheduleConflict", {
      reasons: reasons
        .filter((r): r is string => REASONS.includes(r as string))
        .map((r) => t(`scheduling.conflictReason.${r}`))
        .join(" / "),
    });
  }
  return resolveUserFacingError(error, t, {
    fallbackKey,
    codeKeys: { SWAP_TARGET_INVALID: "swapRequests.invalidReplacement" },
  }).message;
}
