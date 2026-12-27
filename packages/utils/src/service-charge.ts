/**
 * Whether an order pays the shop's service charge. A shop can leave it off food
 * that leaves the shop; one that never chose charges it on every order.
 */
export function paysServiceCharge(
  settings: { serviceChargeOnTakeaway?: unknown } | null | undefined,
  fulfillment: string | null | undefined,
): boolean {
  return (
    settings?.serviceChargeOnTakeaway !== false ||
    !["takeaway", "pickup", "delivery"].includes(fulfillment ?? "")
  );
}
