import { describe, expect, it } from "vitest";
import { paysServiceCharge } from "./service-charge";

const ways = ["dine_in", undefined, "takeaway", "pickup", "delivery"];
const paying = (settings: Parameters<typeof paysServiceCharge>[0]) =>
  ways.filter((fulfillment) => paysServiceCharge(settings, fulfillment));

describe("paysServiceCharge", () => {
  it("charges only dine-in for a shop that never chose", () => {
    expect(paying({})).toEqual(["dine_in", undefined]);
    expect(paying(null)).toEqual(["dine_in", undefined]);
  });

  it("lets the shop charge takeaway and delivery separately", () => {
    expect(paying({ serviceChargeOnTakeaway: true })).toEqual([
      "dine_in",
      undefined,
      "takeaway",
      "pickup",
    ]);
    expect(paying({ serviceChargeOnDelivery: true })).toEqual([
      "dine_in",
      undefined,
      "delivery",
    ]);
  });
});
