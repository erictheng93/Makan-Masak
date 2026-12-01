const MONTH_ALIASES: Record<string, string> = {
  JAN: "1",
  FEB: "2",
  MAR: "3",
  APR: "4",
  MAY: "5",
  JUN: "6",
  JUL: "7",
  AUG: "8",
  SEP: "9",
  OCT: "10",
  NOV: "11",
  DEC: "12",
};

const DAY_OF_WEEK_ALIASES: Record<string, string> = {
  SUN: "0",
  MON: "1",
  TUE: "2",
  WED: "3",
  THU: "4",
  FRI: "5",
  SAT: "6",
};

function normalizeCronPart(
  part: string,
  aliases: Record<string, string>,
  options: { normalizeSundaySeven?: boolean } = {},
): string {
  const normalized = part
    .toUpperCase()
    .split(",")
    .map((value) => aliases[value] ?? value);

  if (options.normalizeSundaySeven) {
    return normalized.map((value) => (value === "7" ? "0" : value)).join(",");
  }

  return normalized.join(",");
}

export function normalizeCronExpression(cron: string): string {
  const parts = cron.trim().replace(/\s+/g, " ").split(" ");
  if (parts.length !== 5) {
    return cron.trim();
  }

  return [
    parts[0],
    parts[1],
    parts[2],
    normalizeCronPart(parts[3], MONTH_ALIASES),
    normalizeCronPart(parts[4], DAY_OF_WEEK_ALIASES, {
      normalizeSundaySeven: true,
    }),
  ].join(" ");
}

export function cronMatches(actual: string, expected: string): boolean {
  return normalizeCronExpression(actual) === normalizeCronExpression(expected);
}

// Compile once per configuration so validation and UTC slot selection accept
// exactly the same five-field syntax.
export function parseBackupCron(expression: string): (date: Date) => boolean {
  const parts = expression.trim().toUpperCase().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error(
      "Cron expression must have exactly 5 parts (minute hour day month day-of-week)",
    );
  }

  function field(
    index: number,
    name: string,
    min: number,
    max: number,
    aliases: Record<string, string> = {},
  ) {
    const values = new Set<number>();
    const part = parts[index].replace(
      /\b[A-Z]+\b/g,
      (word) => aliases[word] ?? word,
    );
    const invalid = () =>
      new Error(`Invalid ${name} in cron expression (${min}-${max})`);
    for (const term of part.split(",")) {
      const match = /^(?:([0-9]+)(?:-([0-9]+))?|\*)(?:\/([0-9]+))?$/.exec(term);
      if (!match) throw invalid();
      const [, first, last, stride] = match;
      const start = first === undefined ? min : Number(first);
      const end =
        last === undefined && (stride || !first) ? max : Number(last ?? first);
      const step = Number(stride ?? 1);
      if (start < min || end > max || end < start || step < 1 || step > max)
        throw invalid();
      for (let value = start; value <= end; value += step) values.add(value);
    }
    return values;
  }

  const minutes = field(0, "minute", 0, 59);
  const hours = field(1, "hour", 0, 23);
  const days = field(2, "day", 1, 31);
  const months = field(3, "month", 1, 12, MONTH_ALIASES);
  const weekdays = field(4, "day of week", 0, 7, DAY_OF_WEEK_ALIASES);
  if (weekdays.has(7)) weekdays.add(0);
  return (date) => {
    const day = days.has(date.getUTCDate());
    const weekday = weekdays.has(date.getUTCDay());
    const calendarDay =
      parts[2].startsWith("*") || parts[4].startsWith("*")
        ? day && weekday
        : day || weekday;
    return (
      minutes.has(date.getUTCMinutes()) &&
      hours.has(date.getUTCHours()) &&
      months.has(date.getUTCMonth() + 1) &&
      calendarDay
    );
  };
}
