/** What the diner can order: switched on, and not counted down to zero. */
export const isOrderable = (item: {
  isAvailable: boolean;
  inventoryCount?: number | null;
}) =>
  item.isAvailable && (item.inventoryCount == null || item.inventoryCount > 0);
