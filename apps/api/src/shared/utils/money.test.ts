import { describe, expect, it } from "vitest";
import {
  fromCents,
  isCentAlignedAmount,
  percentageFromBps,
  toCents,
  toRequiredCents,
} from "./money";

describe("isCentAlignedAmount", () => {
  it("accepts amounts with at most two decimal places", () => {
    for (const amount of [0, 0.01, 0.1, 1, 99.99, 1234.56, 100000.01]) {
      expect(isCentAlignedAmount(amount)).toBe(true);
    }
  });

  it("rejects sub-cent amounts", () => {
    for (const amount of [0.001, 1.005, 12.3456, 99.999]) {
      expect(isCentAlignedAmount(amount)).toBe(false);
    }
  });

  it("rejects non-finite amounts", () => {
    for (const amount of [NaN, Infinity, -Infinity]) {
      expect(isCentAlignedAmount(amount)).toBe(false);
    }
  });

  it("accepts large two-decimal amounts past the 2^17 float boundary", () => {
    // Regression: a fixed 1e-9 tolerance false-rejects from 131072.14 upward,
    // where one ulp of `amount * 100` already exceeds 1e-9. These are ordinary
    // TWD totals for catering orders and market checkouts, and the guard
    // returned a hard 400 with no way around it.
    for (const amount of [
      131072.13, 131072.14, 131072.15, 131072.64, 262144.07, 524288.29,
      1000000.99, 99999999.99,
    ]) {
      expect(isCentAlignedAmount(amount)).toBe(true);
    }
  });

  it("still rejects sub-cent amounts at large magnitudes", () => {
    for (const amount of [131072.145, 262144.001, 1000000.555]) {
      expect(isCentAlignedAmount(amount)).toBe(false);
    }
  });

  it("treats negative amounts symmetrically", () => {
    expect(isCentAlignedAmount(-131072.14)).toBe(true);
    expect(isCentAlignedAmount(-0.005)).toBe(false);
  });
});

describe("cents conversion", () => {
  it("rounds major units to integer cents instead of truncating float error", () => {
    // 0.29 * 100 is 28.999999999999996 in IEEE-754.
    expect(toCents(0.29)).toBe(29);
    expect(toCents(155)).toBe(15500);
    expect(toCents(-12.5)).toBe(-1250);
    expect(fromCents(15500)).toBe(155);
  });

  it("passes null through toCents but requires a value in toRequiredCents", () => {
    expect(toCents(null)).toBeNull();
    expect(toCents(undefined)).toBeNull();
    expect(() => toRequiredCents(null as unknown as number)).toThrow(
      "Money amount is required",
    );
  });

  it("refuses non-finite amounts rather than storing NaN cents", () => {
    expect(() => toCents(NaN)).toThrow("Money amount must be finite");
    expect(() => toRequiredCents(Infinity)).toThrow(
      "Money amount must be finite",
    );
  });

  it("converts basis points to a percentage, falling back only when unset", () => {
    expect(percentageFromBps(1250)).toBe(12.5);
    expect(percentageFromBps(0, 10)).toBe(0);
    expect(percentageFromBps(null, 10)).toBe(10);
    expect(percentageFromBps(undefined)).toBeNull();
  });
});
