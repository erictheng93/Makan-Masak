const TONES: Record<string, string> = {
  pending: "badge-warning",
  confirmed: "badge-info",
  preparing: "badge-info",
  ready: "badge-success",
  delivered: "badge-success",
  served: "badge-success",
  completed: "badge-success",
  paid: "badge-success",
  cancelled: "badge-danger",
  refunded: "badge-danger",
};

/**
 * Classes for an order's status label, the same in every app: orange waits for
 * someone, blue is under way, green is done, red was called off.
 */
export const orderStatusBadge = (status: string) =>
  `badge ${TONES[status] ?? ""}`.trim();
