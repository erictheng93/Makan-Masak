import type { MenuItem } from "@makanmasak/shared-types";

/**
 * A null count means stock is not tracked; a tracked 0 is sold out, because the
 * order path claims stock and would refuse it (#166).
 */
export function isDishSoldOut(item: MenuItem): boolean {
  return (
    !item.isAvailable ||
    (item.inventoryCount != null && item.inventoryCount <= 0)
  );
}

/** Whether the diner has something to choose before the dish can be added. */
export function hasDishOptions({ options }: MenuItem): boolean {
  return Boolean(
    options?.sizes?.length ||
    options?.customizations?.length ||
    options?.addOns?.length,
  );
}
