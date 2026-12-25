import type { MarketListItem } from "@/services/marketsApi";

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

/** Today's hours of a market, and whether it is inside them now. */
export function marketToday(
  openingHours: MarketListItem["openingHours"],
  now = new Date(),
) {
  const hours = openingHours?.[WEEKDAYS[now.getDay()]];
  if (!hours) return null;
  if (hours.closed) return { hours, open: false };

  const minutes = (time: string) => {
    const [hour, minute] = time.split(":").map(Number);
    return hour * 60 + minute;
  };
  const current = now.getHours() * 60 + now.getMinutes();
  const from = minutes(hours.open);
  const to = minutes(hours.close);
  // A night market may close after midnight.
  return {
    hours,
    open:
      to < from
        ? current >= from || current <= to
        : current >= from && current <= to,
  };
}
