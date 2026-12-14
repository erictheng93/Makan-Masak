import { describe, expect, it } from "vitest";
import { calculateWaitTime } from "../wait-time";

const table = {
  capacity: 4,
  isActive: true,
  isOccupied: false,
  estimatedFreeAt: null,
};
const noon = new Date(2026, 7, 1, 12);

describe("wait time formula", () => {
  it("uses the compatible free table only for the first party", () => {
    expect(
      calculateWaitTime(2, 0, [table], 45, noon).estimatedWaitMinutes,
    ).toBe(5);
    expect(
      calculateWaitTime(2, 0, [{ ...table, isOccupied: true }], 45, noon)
        .estimatedWaitMinutes,
    ).toBe(10);
    expect(
      calculateWaitTime(2, 1, [table, { ...table, capacity: 8 }], 45, noon)
        .estimatedWaitMinutes,
    ).toBe(45);
  });

  it.each([
    [12, 50],
    [15, 45],
    [19, 60],
  ])("applies the multiplier at hour %i", (hour, expected) => {
    expect(
      calculateWaitTime(2, 1, [table], 50, new Date(2026, 7, 1, hour))
        .estimatedWaitMinutes,
    ).toBe(expected);
  });

  it("deducts five minutes when an occupied table will free up soon", () => {
    const occupied = {
      ...table,
      isOccupied: true,
      estimatedFreeAt: new Date(noon.getTime() + 60000),
    };
    expect(
      calculateWaitTime(2, 1, [occupied], 45, noon).estimatedWaitMinutes,
    ).toBe(40);
  });
});
