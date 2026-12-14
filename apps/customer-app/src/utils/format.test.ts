import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import {
  formatDate,
  formatDateTime,
  formatTime,
  formatRelativeTime,
} from "./format";

vi.mock("@/i18n", () => ({ i18n: { global: { locale: { value: "en-US" } } } }));

describe("customer date formatting", () => {
  beforeEach(() => {
    vi.stubEnv("TZ", "Asia/Taipei");
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 2, 0, 5));
    i18n.global.locale.value = "en-US";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("uses the local calendar for milliseconds, ISO timestamps and Date objects", () => {
    const local = new Date(2026, 0, 2, 0, 5);
    expect(formatDateTime(local.getTime())).toBe("2026-01-02 00:05");
    expect(formatDate(local.toISOString())).toBe("2026-01-02");
    expect(formatTime(local)).toBe("00:05");
    expect(formatDateTime(local.getTime() - 6 * 60000)).toBe(
      "2026-01-01 23:59",
    );
    expect(formatDateTime("2026-01-01T16:05:00Z")).toBe("2026-01-02 00:05");
    expect(formatDate("2026-01-02")).toBe("2026-01-02");
  });

  it.each([null, undefined, "", "bad date", "2026-02-29", new Date(NaN)])(
    "renders missing or invalid input as empty (%s)",
    (input) => {
      expect(formatDateTime(input)).toBe("");
      expect(formatRelativeTime(input)).toBe("");
    },
  );

  it.each([
    [20, "in 20 seconds"],
    [86400, "tomorrow"],
    [60 * 86400, "in 2 months"],
    [365 * 86400, "next year"],
  ] as const)("chooses a unit for %i seconds", (seconds, expected) => {
    expect(formatRelativeTime(Date.now() + seconds * 1000)).toBe(expected);
  });

  it("uses the current UI language for past and future dates", () => {
    expect(formatRelativeTime(Date.now() - 120000)).toBe("2 minutes ago");
    expect(formatRelativeTime(Date.now() + 7200000)).toBe("in 2 hours");
    i18n.global.locale.value = "zh-TW";
    expect(formatRelativeTime(Date.now() - 120000)).toBe(
      new Intl.RelativeTimeFormat("zh-TW").format(-2, "minute"),
    );
  });
});
