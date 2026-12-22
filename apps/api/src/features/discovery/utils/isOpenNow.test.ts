import { describe, expect, it } from "vitest";
import { getOpeningHoursStatus, isOpenNow } from "./isOpenNow";

describe("isOpenNow", () => {
  it("switches weekday at local midnight for each restaurant", () => {
    const now = new Date("2026-08-09T16:30:00.000Z");
    const hours = { monday: { open: "00:00", close: "01:00", isOpen: true } };
    expect(isOpenNow(hours, "Asia/Taipei", now)).toBe(true);
    expect(isOpenNow(hours, "Asia/Jakarta", now)).toBe(false);
  });
  it("keeps missing hours distinct from an explicitly closed day", () => {
    expect(getOpeningHoursStatus(null)).toBe("unavailable");
    expect(getOpeningHoursStatus({})).toBe("unavailable");
    expect(
      getOpeningHoursStatus(
        { monday: { open: "09:00", close: "21:00", isOpen: false } },
        "Asia/Taipei",
        new Date("2026-08-10T04:00:00.000Z"),
      ),
    ).toBe("closed");
  });

  it("returns false during configured hours when the current day is closed", () => {
    const businessHours = {
      monday: { open: "09:00", close: "21:00", isOpen: false },
    };

    expect(
      isOpenNow(
        businessHours,
        "Asia/Taipei",
        new Date("2026-08-10T04:00:00.000Z"),
      ),
    ).toBe(false);
  });

  it("continues to support legacy market hours that use closed", () => {
    const businessHours = {
      monday: { open: "09:00", close: "21:00", closed: false },
    };

    expect(
      isOpenNow(
        businessHours,
        "Asia/Taipei",
        new Date("2026-08-10T04:00:00.000Z"),
      ),
    ).toBe(true);
  });

  // The timezone argument existed before #329 and no caller ever passed one,
  // so every shop's opening hours were read off Taipei's clock. A Jakarta
  // stall is an hour behind: at this instant it is 21:30 there and still
  // trading, while Taipei has already turned 22:30.
  it("reads the hours off the shop's own clock, not Taipei's", () => {
    const businessHours = {
      monday: { open: "09:00", close: "22:00", isOpen: true },
    };
    const instant = new Date("2026-08-10T14:30:00.000Z");

    expect(isOpenNow(businessHours, "Asia/Jakarta", instant)).toBe(true);
    expect(isOpenNow(businessHours, "Asia/Taipei", instant)).toBe(false);
    expect(isOpenNow(businessHours, "Asia/Tokyo", instant)).toBe(false);
  });

  // 2026-08-10 is a Monday; Taipei is UTC+8.
  const at = (taipei: string) => new Date(`2026-08-${taipei}:00+08:00`);
  const open = (hours: Parameters<typeof isOpenNow>[0], taipei: string) =>
    isOpenNow(hours, "Asia/Taipei", at(taipei));

  it("keeps an overnight window open past midnight", () => {
    const hours = { monday: { open: "17:00", close: "01:00", isOpen: true } };

    expect(open(hours, "10T16:59")).toBe(false);
    expect(open(hours, "10T17:00")).toBe(true);
    expect(open(hours, "10T23:59")).toBe(true);
    // Tuesday has no hours of its own; Monday's window is still running.
    expect(open(hours, "11T00:59")).toBe(true);
    expect(open(hours, "11T01:00")).toBe(false);
    // Monday's small hours belong to Sunday, which is not configured.
    expect(open(hours, "10T00:30")).toBe(false);
  });

  it("does not carry over from a closed day", () => {
    const hours = { monday: { open: "17:00", close: "01:00", isOpen: false } };

    expect(open(hours, "11T00:30")).toBe(false);
  });

  it("reads equal open and close as round the clock", () => {
    const hours = { monday: { open: "00:00", close: "00:00", isOpen: true } };

    expect(open(hours, "10T00:00")).toBe(true);
    expect(open(hours, "10T23:59")).toBe(true);
    expect(open(hours, "11T00:00")).toBe(false);
  });

  // Intl throws a RangeError on a name it does not know, and one hand-edited
  // row must not take a whole discovery listing down with it.
  it("falls back to the default zone instead of throwing on an unknown one", () => {
    const businessHours = {
      monday: { open: "09:00", close: "21:00", isOpen: true },
    };
    const instant = new Date("2026-08-10T04:00:00.000Z");

    expect(isOpenNow(businessHours, "Not/AZone", instant)).toBe(true);
    expect(isOpenNow(businessHours, null, instant)).toBe(true);
    expect(isOpenNow(businessHours, undefined, instant)).toBe(true);
  });
});
