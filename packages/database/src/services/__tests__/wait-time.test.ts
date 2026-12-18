import { describe, expect, it } from "vitest";
import { calculateWaitTime } from "../wait-time";

const table = {
  capacity: 4,
  isActive: true,
  isOccupied: false,
  estimatedFreeAt: null,
};
const noon = new Date("2026-08-01T04:00:00Z");

describe("wait time formula", () => {
  it("uses the compatible free table only for the first party", () => {
    expect(
      calculateWaitTime(2, 0, [table], 45, noon, 480).estimatedWaitMinutes,
    ).toBe(5);
    expect(
      calculateWaitTime(2, 0, [{ ...table, isOccupied: true }], 45, noon, 480)
        .estimatedWaitMinutes,
    ).toBe(10);
    expect(
      calculateWaitTime(2, 1, [table, { ...table, capacity: 8 }], 45, noon, 480)
        .estimatedWaitMinutes,
    ).toBe(45);
  });

  it.each([
    [12, 50],
    [15, 45],
    [19, 60],
  ])("applies the multiplier at hour %i", (hour, expected) => {
    expect(
      calculateWaitTime(
        2,
        1,
        [table],
        50,
        new Date(Date.UTC(2026, 7, 1, hour - 7)),
        420,
      ).estimatedWaitMinutes,
    ).toBe(expected);
  });

  it("deducts five minutes when an occupied table will free up soon", () => {
    const occupied = {
      ...table,
      isOccupied: true,
      estimatedFreeAt: new Date(noon.getTime() + 60000),
    };
    expect(
      calculateWaitTime(2, 1, [occupied], 45, noon, 480).estimatedWaitMinutes,
    ).toBe(40);
  });
});
