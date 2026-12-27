import { describe, expect, it } from "vitest";
import { formatShopDay, formatShopTime, shopDay } from "@/utils/shop-time";

// 17:30 UTC on 17 Sep is already 01:30 on 18 Sep in Taipei.
const instant = Date.parse("2026-09-17T17:30:00.000Z");

describe("shop time", () => {
  it("takes the calendar day and clock from the shop, not the phone", () => {
    expect(shopDay("Asia/Taipei", instant)).toBe("2026-09-18");
    expect(shopDay("America/New_York", instant)).toBe("2026-09-17");
    expect(formatShopTime(instant, "zh-TW", "Asia/Taipei")).toBe("01:30");
  });

  it("falls back to the phone's day for a zone it does not know", () => {
    expect(shopDay("Not/AZone", instant)).toBe(shopDay(undefined, instant));
  });

  it("writes a booked day with its weekday", () => {
    expect(formatShopDay("2026-12-28", "zh-TW")).toBe("12/28（週一）");
  });
});
