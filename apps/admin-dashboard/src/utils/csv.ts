const QUOTE_REQUIRED = /[",\n\r]/;
const FORMULA_LEAD = /^[=+\-@\t\r\n]/;
const PLAIN_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * For Papa.unparse's `escapeFormulae`: the same rule as `escapeCsvValue`, so a
 * negative coordinate stays a number. Papa's own `true` would prefix it.
 */
export const FORMULA_ESCAPE =
  /^(?![+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$)[=+\-@\t\r\n]/;

/** Undo the formula guard when one of our own exports is imported again. */
export function unescapeCsvValue(value: string): string {
  return value.startsWith("'") && FORMULA_LEAD.test(value.slice(1))
    ? value.slice(1)
    : value;
}

export function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) return "";

  const text = value instanceof Date ? value.toISOString() : String(value);
  const neutralized =
    FORMULA_LEAD.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text;

  return QUOTE_REQUIRED.test(neutralized)
    ? `"${neutralized.replaceAll('"', '""')}"`
    : neutralized;
}

export function toCsv(rows: ReadonlyArray<readonly unknown[]>): string {
  return rows.map((row) => row.map(escapeCsvValue).join(",")).join("\n");
}
