import type { KitchenOrderItem, ItemStatus } from "@/types";

// With nothing left to move, resending one finished item makes the server
// re-check the parent order, so the button is never a no-op.
const idsToMove = (
  items: KitchenOrderItem[],
  from: ItemStatus[],
  resend: ItemStatus,
) => {
  const open = items.filter((item) => from.includes(item.status));
  const targets = open.length
    ? open
    : items.filter((item) => item.status === resend).slice(0, 1);
  return targets.map((item) => item.id);
};

export const itemIdsToStart = (items: KitchenOrderItem[]) =>
  idsToMove(items, ["pending"], "preparing");

export const itemIdsToFinish = (items: KitchenOrderItem[]) =>
  idsToMove(items, ["pending", "preparing"], "ready");
