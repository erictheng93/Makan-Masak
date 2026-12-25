// The shop's calendar and clock: a diner abroad books and waits in shop time.

function inZone(
  locale: string,
  options: Intl.DateTimeFormatOptions,
  timeZone?: string,
) {
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone });
  } catch {
    // A zone or locale this browser does not know: the phone's own is closest.
    return new Intl.DateTimeFormat(undefined, options);
  }
}

/** `YYYY-MM-DD`, the form date inputs and the API use. */
export function shopDay(timeZone?: string, now = Date.now()): string {
  const parts = inZone(
    "en-US",
    { year: "numeric", month: "2-digit", day: "2-digit" },
    timeZone,
  ).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function formatShopTime(
  instant: number,
  locale: string,
  timeZone?: string,
): string {
  return inZone(
    locale,
    { hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
    timeZone,
  ).format(instant);
}

/** A `YYYY-MM-DD` day as people say it, e.g. 12/28（週一）. */
export function formatShopDay(day: string, locale: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return inZone(
    locale,
    { month: "numeric", day: "numeric", weekday: "short" },
    "UTC",
  ).format(date);
}
