/** The table's own name ("A3"), or undefined when the order has no table. */
export const tableLabel = (name?: string) =>
  name && name !== "No Table"
    ? // Only before a separator, so "Tabletop" and "桌子" stay whole.
      name.replace(/^(Table|桌)[\s-]+/i, "")
    : undefined;
