import { describe, expect, it } from "vitest";
import { createGuestOrderSchema } from "./validation";

const baseGuestOrder = {
  restaurantId: "rest_123",
  guestName: "Guest",
  phoneLastDigits: "678",
  orderType: "shop",
  items: [{ menuItemId: 1, quantity: 1 }],
};

describe("guest order validation", () => {
  it("requires customerPhone when creating a waiting-list pre-order", () => {
    const result = createGuestOrderSchema.safeParse({
      ...baseGuestOrder,
      waitingListId: "wait_123",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["customerPhone"]);
  });

  it("accepts an add-on that costs nothing", () => {
    const items = [
      {
        menuItemId: 1,
        quantity: 1,
        customizations: {
          addOns: [
            {
              id: "soup",
              name: "附湯",
              unitPrice: 0,
              quantity: 1,
              totalPrice: 0,
            },
          ],
        },
      },
    ];
    expect(
      createGuestOrderSchema.safeParse({ ...baseGuestOrder, items }).success,
    ).toBe(true);
  });

  it("accepts waiting-list pre-orders with ticket phone verification", () => {
    const result = createGuestOrderSchema.safeParse({
      ...baseGuestOrder,
      waitingListId: "wait_123",
      customerPhone: "0912345678",
    });

    expect(result.success).toBe(true);
  });

  it.each([
    ["table order without tableId", { orderType: "table" }, "tableId"],
    ["seat order without seatId", { orderType: "seat", tableId: 3 }, "seatId"],
    [
      "both couponCode and couponCodes",
      { couponCode: "SAVE10", couponCodes: ["SAVE20"] },
      "couponCodes",
    ],
  ])("rejects a %s", (_case, overrides, field) => {
    const result = createGuestOrderSchema.safeParse({
      ...baseGuestOrder,
      ...overrides,
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0])).toContain(field);
  });

  it("strips HTML metacharacters from free-text notes", () => {
    const result = createGuestOrderSchema.safeParse({
      ...baseGuestOrder,
      notes: '<script>alert("x")</script>',
    });

    expect(result.success).toBe(true);
    expect(result.data?.notes).toBe("scriptalert(x)/script");
  });
});
