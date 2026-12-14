import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatDate, formatDateTime } from "./format";

describe("customer date formatting", () => {
  beforeEach(() => {
    vi.stubEnv("TZ", "Asia/Taipei");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the local calendar for milliseconds, ISO timestamps and Date objects", () => {
    const local = new Date(2026, 0, 2, 0, 5);
    expect(formatDateTime(local.getTime())).toBe("2026-01-02 00:05");
    expect(formatDate(local.toISOString())).toBe("2026-01-02");
    expect(formatDateTime(local, "HH:mm")).toBe("00:05");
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
      expect(formatDate(input)).toBe("");
    },
  );
});
