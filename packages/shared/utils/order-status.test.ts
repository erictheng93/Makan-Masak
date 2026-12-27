import { describe, expect, it } from "vitest";
import { orderStatusBadge } from "./order-status";

describe("orderStatusBadge", () => {
  it("shows the four stages of an order in four different colours", () => {
    const stages = ["pending", "preparing", "ready", "cancelled"];
    expect(new Set(stages.map(orderStatusBadge)).size).toBe(4);
  });

  it.each([
    ["confirmed", "preparing"],
    ["delivered", "ready"],
    ["paid", "ready"],
    ["refunded", "cancelled"],
  ])("gives %s the colour of %s", (status, sameAs) => {
    expect(orderStatusBadge(status)).toBe(orderStatusBadge(sameAs));
  });

  it("falls back to a plain badge for a status it does not know", () => {
    expect(orderStatusBadge("archived")).toBe(orderStatusBadge("another"));
    expect(orderStatusBadge("archived")).not.toBe(orderStatusBadge("ready"));
  });
});
