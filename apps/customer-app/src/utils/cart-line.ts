import type {
  MenuItem,
  SelectedCustomizations,
} from "@makanmasak/shared-types";

/** What one portion costs with its size, choices and add-ons. */
export function cartUnitPrice(
  item: MenuItem,
  chosen?: SelectedCustomizations,
): number {
  const extras = [
    chosen?.size?.priceAdjustment ?? 0,
    ...(chosen?.options ?? []).map((option) => option.priceAdjustment ?? 0),
    ...(chosen?.addOns ?? []).map(
      (addOn) => addOn.unitPrice * (addOn.quantity || 1),
    ),
  ];
  return Math.max(
    0,
    extras.reduce((price, extra) => price + extra, item.price),
  );
}

/** The same dish with the same choices and note shares one cart line. */
export function cartLineId(
  menuItemId: number,
  chosen?: SelectedCustomizations,
  notes?: string,
): string {
  const parts = [String(menuItemId)];
  const add = (label: string, ids: string[] = []) => {
    if (ids.length) parts.push(`${label}:${ids.sort().join(",")}`);
  };
  if (chosen?.size) add("size", [chosen.size.id]);
  add(
    "options",
    chosen?.options?.map(({ id, choiceId }) => `${id}/${choiceId}`),
  );
  add(
    "addons",
    chosen?.addOns?.map(({ id, quantity }) =>
      quantity > 1 ? `${id}*${quantity}` : id,
    ),
  );
  if (notes?.trim()) add("notes", [notes.trim()]);
  return parts.join("|");
}

/** The choices as one line of text: 大、小辣、加蛋 ×2 */
export function choicesText(chosen?: SelectedCustomizations | null): string {
  return [
    chosen?.size?.name,
    ...(chosen?.options ?? []).map((option) => option.choiceName),
    ...(chosen?.addOns ?? []).map(({ name, quantity }) =>
      quantity > 1 ? `${name} ×${quantity}` : name,
    ),
  ]
    .filter(Boolean)
    .join("、");
}
