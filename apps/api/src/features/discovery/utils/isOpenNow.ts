import { businessTimezoneOffsetMinutes } from "@makanmasak/database";
import type { BusinessHours } from "../types";

/**
 * The public status deliberately distinguishes a shop that is configured as
 * closed from one that has not published its hours yet.  `isOpenNow` remains
 * fail-closed for operational decisions (for example, takeaway eligibility),
 * while discovery can be honest with diners instead of labelling new shops as
 * closed.
 */
export type OpeningHoursStatus = "open" | "closed" | "unavailable";

const weekdays = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];
// Supported business zones have fixed offsets (guarded by the database package).
export function localClock(timezone: string | null | undefined, now: Date) {
  const local = new Date(
    now.getTime() + businessTimezoneOffsetMinutes(timezone) * 60000,
  );
  return {
    day: weekdays[local.getUTCDay()],
    time: local.toISOString().slice(11, 16),
  };
}

export function getOpeningHoursStatus(
  businessHours: BusinessHours | null | undefined,
  timezone?: string | null,
  now?: Date,
): OpeningHoursStatus {
  if (!businessHours || Object.keys(businessHours).length === 0) {
    return "unavailable";
  }

  return isOpenNow(businessHours, timezone, now) ? "open" : "closed";
}

/**
 * Check if a restaurant is currently open.
 * Workers run in UTC, so we must convert to the restaurant's timezone.
 *
 * `timezone` is the shop's own `restaurants.timezone`. It used to default to
 * Asia/Taipei and no caller ever passed anything, so a Jakarta stall trading
 * until 22:00 read as closed from 21:00 local onwards (#329). It is resolved
 * using the same fixed offsets as the reporting queries.
 */
export function isOpenNow(
  businessHours: BusinessHours | null | undefined,
  timezone?: string | null,
  now?: Date,
): boolean {
  if (!businessHours) return false;
  const { day: dayKey, time: currentHHmm } = localClock(
    timezone,
    now ?? new Date(),
  );
  const todayHours = businessHours[dayKey];

  if (
    !todayHours ||
    ("isOpen" in todayHours && !todayHours.isOpen) ||
    ("closed" in todayHours && todayHours.closed)
  ) {
    return false;
  }

  return currentHHmm >= todayHours.open && currentHHmm < todayHours.close;
}
