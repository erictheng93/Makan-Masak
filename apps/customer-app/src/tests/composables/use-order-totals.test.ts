import { describe, expect, it } from "vitest";
import { useOrderTotals } from "@/composables/useOrderTotals";

const taipei = {
  currency: "TWD",
  taxRate: 0.025,
  serviceChargeRate: 0.125,
  deliveryFee: 30,
};

const amounts = (input: Parameters<typeof useOrderTotals>[0]) => {
  const totals = useOrderTotals(input);
  return Object.fromEntries(
    Object.entries(totals).map(([name, amount]) => [name, amount.value]),
  );
};

/** The figures `computeOrderTotals` on the server gives for the same order. */
describe("what an order will cost", () => {
  it("adds the shop's tax, service charge and delivery fee", () => {
    expect(
      amounts({
        settings: { ...taipei, serviceChargeOnDelivery: true },
        subtotal: 100,
        fulfillment: "delivery",
      }),
    ).toMatchObject({ tax: 3, serviceCharge: 13, deliveryFee: 30, total: 146 });
  });

  it("asks for the delivery fee only when the food is delivered", () => {
    expect(amounts({ settings: taipei, subtotal: 100 })).toMatchObject({
      deliveryFee: 0,
      total: 116,
    });
  });

  it("adds the service charge to takeaway only when the shop chose to", () => {
    const settings = { ...taipei, serviceChargeOnTakeaway: true };
    const charge = (fulfillment: string, shop: object = settings) =>
      amounts({ settings: shop, subtotal: 100, fulfillment }).serviceCharge;
    expect(charge("takeaway")).toBe(13);
    expect(charge("delivery")).toBe(0);
    expect(charge("dine_in")).toBe(13);
    expect(charge("takeaway", taipei)).toBe(0);
  });

  it("rounds to the shop's own currency", () => {
    const penang = { ...taipei, currency: "MYR", taxRate: 0 };
    expect(
      amounts({ settings: penang, subtotal: 23.5, discount: 2.35 }),
    ).toMatchObject({ serviceCharge: 2.64, discount: 2.35, total: 23.79 });
  });

  it("charges tax and service on what is left after the discount", () => {
    const settings = { currency: "TWD", taxRate: 0.05, serviceChargeRate: 0.1 };
    expect(amounts({ settings, subtotal: 1000, discount: 200 })).toMatchObject({
      tax: 40,
      serviceCharge: 80,
      total: 920,
    });
    expect(amounts({ settings, subtotal: 1000, discount: 1000 })).toMatchObject(
      { tax: 0, serviceCharge: 0, total: 0 },
    );
  });

  it("says how much is missing from the minimum, after the discount", () => {
    const settings = { minOrderAmount: 300 };
    expect(amounts({ settings, subtotal: 320, discount: 50 }).shortfall).toBe(
      30,
    );
    expect(amounts({ settings, subtotal: 320 }).shortfall).toBe(0);
  });

  it("charges nothing extra while the shop is still loading", () => {
    expect(
      amounts({ settings: undefined, subtotal: 100, fulfillment: "delivery" }),
    ).toEqual({
      tax: 0,
      serviceCharge: 0,
      discount: 0,
      deliveryFee: 0,
      total: 100,
      minimum: 0,
      shortfall: 0,
    });
  });
});
