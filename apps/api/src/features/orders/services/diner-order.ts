import type { Order } from "@makanmasak/shared-types";

/**
 * The order as a diner may see it: without staff notes (cancellation reasons
 * included), the staff member delivering it, or the payment provider's id.
 */
export function toDinerOrder(order: Order): Order {
  const visible: Order = { ...order };
  delete visible.internalNotes;
  delete visible.deliveryAssignedTo;
  delete visible.paymentTransactionId;
  return visible;
}
