import { describe, expect, it } from "vitest";
import { createMarketCheckoutSchema } from "./validation";

describe("createMarketCheckoutSchema", () => {
  const validPayload = {
    marketSlug: "fengjia",
    guestName: "Guest",
    phoneLastDigits: "123",
    vendors: [
      {
        restaurantId: "restaurant-1",
        items: [{ menuItemId: 1, quantity: 2 }],
      },
      {
        restaurantId: "restaurant-2",
        items: [{ menuItemId: 2, quantity: 1 }],
      },
    ],
  };

  it("accepts a multi-vendor market checkout payload", () => {
    const result = createMarketCheckoutSchema.safeParse(validPayload);

    expect(result.success).toBe(true);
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
    const vendors = [{ restaurantId: "r1", items }, validPayload.vendors[1]];
    expect(
      createMarketCheckoutSchema.safeParse({ ...validPayload, vendors })
        .success,
    ).toBe(true);
  });

  it("requires at least two vendors", () => {
    const result = createMarketCheckoutSchema.safeParse({
      ...validPayload,
      vendors: [validPayload.vendors[0]],
    });

    expect(result.success).toBe(false);
  });

  it("leaves phoneLastDigits unset when omitted instead of defaulting a shared credential", () => {
    const result = createMarketCheckoutSchema.parse(validPayload);
    const { phoneLastDigits: _omitted, ...withoutDigits } = validPayload;

    expect(
      createMarketCheckoutSchema.parse(withoutDigits).phoneLastDigits,
    ).toBeUndefined();
    expect(result.phoneLastDigits).toBe("123");
  });

  it.each([["12"], ["1234"], ["12a"]])(
    "rejects phoneLastDigits %s that is not exactly 3 digits",
    (phoneLastDigits) => {
      const result = createMarketCheckoutSchema.safeParse({
        ...validPayload,
        phoneLastDigits,
      });

      expect(result.success).toBe(false);
    },
  );

  it("sanitizes user-provided notes", () => {
    const result = createMarketCheckoutSchema.parse({
      ...validPayload,
      notes: '<script>alert("x")</script>',
    });

    expect(result.notes).toBe("scriptalert(x)/script");
  });
});
