/**
 * Whether an order pays the shop's service charge. Dine-in does; takeaway and
 * delivery each do only when the shop chose to charge them.
 */
export function paysServiceCharge(
  settings:
    | { serviceChargeOnTakeaway?: unknown; serviceChargeOnDelivery?: unknown }
    | null
    | undefined,
  fulfillment: string | null | undefined,
): boolean {
  if (fulfillment === "delivery") {
    return settings?.serviceChargeOnDelivery === true;
  }
  if (fulfillment === "takeaway" || fulfillment === "pickup") {
    return settings?.serviceChargeOnTakeaway === true;
  }
  return true;
}
