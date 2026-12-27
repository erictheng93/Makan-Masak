import type { Order } from "@makanmasak/shared-types";

/** How the food reaches the diner; the last steps of an order are worded by it. */
export function orderFulfillment(
  order: Partial<Order> | null | undefined,
): "dineIn" | "takeaway" | "delivery" {
  const type: string | undefined =
    order?.fulfillmentType ?? order?.deliveryInfo?.type;
  if (type === "delivery") return "delivery";
  if (type === "takeaway" || type === "pickup") return "takeaway";
  if (type) return "dineIn";
  return order?.orderType === "shop" ? "takeaway" : "dineIn";
}
