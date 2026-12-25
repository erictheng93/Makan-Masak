export type CouponStatus =
  | "inactive"
  | "expired"
  | "exhausted"
  | "scheduled"
  | "active";

export const getCouponStatus = (coupon: {
  isActive: boolean;
  validFrom: string;
  validTo: string;
  usageLimit?: number;
  usedCount: number;
}): CouponStatus => {
  if (!coupon.isActive) return "inactive";
  if (new Date() > new Date(coupon.validTo)) return "expired";
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit)
    return "exhausted";
  if (new Date() < new Date(coupon.validFrom)) return "scheduled";
  return "active";
};

const STATUS_BADGES: Record<CouponStatus, string> = {
  active: "badge badge-success",
  scheduled: "badge badge-info",
  exhausted: "badge badge-warning",
  expired: "badge",
  inactive: "badge",
};

export const couponStatusBadge = (status: CouponStatus) =>
  STATUS_BADGES[status];

/**
 * Paid uses. usedCount also includes slots held by unpaid checkouts
 * (reservedCount) — right for "is it exhausted", wrong for "how many used".
 */
export const paidUseCount = (coupon: {
  usedCount?: number | null;
  reservedCount?: number | null;
}): number =>
  Math.max(0, (coupon.usedCount ?? 0) - (coupon.reservedCount ?? 0));
