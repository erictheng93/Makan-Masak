import { describe, expect, it } from "vitest";
import { updateCouponSchema } from "./validation";

describe("updateCouponSchema", () => {
  it("refuses to re-home a coupon into another restaurant", () => {
    const result = updateCouponSchema.safeParse({
      name: "Moved coupon",
      restaurantId: "restaurant-2",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ["restaurantId"] }),
      ]),
    );
  });

  it("refuses restaurantId even when it names the current restaurant", () => {
    // PUT /coupons/:id checks ownership against the pre-update row, so a
    // matching id would still be forwarded into the UPDATE. The field is
    // rejected outright rather than compared.
    const result = updateCouponSchema.safeParse({
      restaurantId: "restaurant-1",
    });

    expect(result.success).toBe(false);
  });

  it("accepts an update that leaves the owning restaurant alone", () => {
    const result = updateCouponSchema.safeParse({ name: "Renamed coupon" });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ name: "Renamed coupon" });
  });
});
