import { describe, expect, it } from "vitest";
import {
  activitiesQuerySchema,
  createGroupOrderSchema,
  splitBillSchema,
  statisticsQuerySchema,
  updateCartItemSchema,
} from "./validation";

const memberId = "018ffb9a-7b8a-7c3d-9f23-123456789abc";

describe("group order validation schemas", () => {
  it("sanitizes notes without applying service-owned defaults", () => {
    expect(
      createGroupOrderSchema.parse({
        restaurantId: 123,
        notes: '<script>alert("x")</script>',
      }),
    ).toMatchObject({
      restaurantId: "123",
      notes: "scriptalert(x)/script",
    });
  });

  it("requires at least one cart item update field", () => {
    expect(updateCartItemSchema.parse({ quantity: 2 })).toEqual({
      quantity: 2,
    });
    expect(() => updateCartItemSchema.parse({})).toThrow(
      "At least one field must be provided for update",
    );
  });

  it("requires custom split details for custom bills", () => {
    expect(
      splitBillSchema.parse({
        splitType: "custom",
        customAmounts: [{ memberId, amount: 50 }],
      }),
    ).toMatchObject({ splitType: "custom" });

    expect(() => splitBillSchema.parse({ splitType: "custom" })).toThrow(
      "Custom splits or custom amounts are required when split type is custom",
    );
  });

  /**
   * The split takes no rates at all: splitBill reads them from the
   * restaurant's settings, as an ordinary order does. An older client that
   * still sends them parses — zod strips the keys — but they cannot price
   * the bill.
   */
  it("strips caller-supplied rates", () => {
    const parsed = splitBillSchema.parse({
      splitType: "equal",
      serviceChargeRate: 10,
      taxRate: 0.05,
    });
    expect(parsed).toEqual({ splitType: "equal" });
  });

  it("normalizes activity and statistics queries", () => {
    expect(activitiesQuerySchema.parse({ limit: "10", offset: "5" })).toEqual({
      limit: 10,
      offset: 5,
    });
    expect(
      statisticsQuerySchema.parse({
        restaurantId: " ",
        startDate: "",
        endDate: "",
      }),
    ).toEqual({
      timeRange: "month",
      restaurantId: undefined,
      startDate: undefined,
      endDate: undefined,
    });
  });

  // Shared fees and the order total are integer cents; a fractional or
  // negative figure would reach the allocator as money the order never had.
  it.each([
    ["sharedServiceChargeCents", 12.5],
    ["sharedTaxCents", -100],
    ["orderTotalCents", 3900.5],
  ] as const)("rejects %s = %d", (field, value) => {
    expect(
      splitBillSchema.safeParse({ splitType: "equal", [field]: value }).success,
    ).toBe(false);
  });

  it("accepts whole-cent shared fees", () => {
    expect(
      splitBillSchema.parse({
        splitType: "equal",
        sharedServiceChargeCents: 600,
        sharedTaxCents: 0,
        orderTotalCents: 3900,
      }),
    ).toEqual({
      splitType: "equal",
      sharedServiceChargeCents: 600,
      sharedTaxCents: 0,
      orderTotalCents: 3900,
    });
  });

  it("requires a qrCode whenever a table group is created", () => {
    expect(() =>
      createGroupOrderSchema.parse({ restaurantId: "r-1", tableId: 7 }),
    ).toThrow("qrCode is required when tableId is provided");
    expect(
      createGroupOrderSchema.parse({
        restaurantId: "r-1",
        tableId: 7,
        qrCode: "signed",
      }),
    ).toMatchObject({ tableId: 7, qrCode: "signed" });
  });
});
