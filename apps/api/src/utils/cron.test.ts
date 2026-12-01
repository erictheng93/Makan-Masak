import { describe, expect, it } from "vitest";
import { cronMatches, normalizeCronExpression, parseBackupCron } from "./cron";

describe("cronMatches", () => {
  it("treats numeric and named Sunday triggers as equivalent", () => {
    expect(cronMatches("0 3 * * 0", "0 3 * * SUN")).toBe(true);
    expect(cronMatches("0 3 * * 7", "0 3 * * SUN")).toBe(true);
  });

  it("normalizes month and day names without changing schedule timing", () => {
    expect(normalizeCronExpression("0 9 * JAN MON")).toBe("0 9 * 1 1");
  });

  it("does not rewrite numeric July in the month field", () => {
    expect(normalizeCronExpression("0 9 * 7 *")).toBe("0 9 * 7 *");
  });

  it("does not match different schedules", () => {
    expect(cronMatches("0 3 * * SUN", "0 2 * * SUN")).toBe(false);
  });
});

describe("backup cron calendar", () => {
  it("checks collisions in the configured UTC polling windows", () => {
    for (const cron of [
      "*/15 * * * *",
      "0 5,6 * * *",
      "0 0,23 28,29 FEB *",
      "0 0,23 31 DEC,JAN MON",
    ]) {
      expect(() => parseBackupCron(cron, 360)).toThrow(
        "six-hour polling window",
      );
      expect(() => parseBackupCron(cron, 1)).not.toThrow();
    }
    for (const cron of [
      "0 */6 * * *",
      "0 6,7 * * *",
      "0 0,23 * * MON",
      "0 0,23 1,15 * *",
    ]) {
      expect(() => parseBackupCron(cron, 360)).not.toThrow();
    }
  });

  it("matches UTC ranges, lists, steps, and either restricted day field", () => {
    const matches = parseBackupCron("10-30/10 3,9 1 JUN-AUG 7");
    expect(matches(new Date("2026-06-01T03:20:00Z"))).toBe(true);
    expect(matches(new Date("2026-06-14T09:30:00Z"))).toBe(true);
    expect(matches(new Date("2026-06-02T03:20:00Z"))).toBe(false);
    expect(matches(new Date("2026-06-14T09:25:00Z"))).toBe(false);
    expect(matches(new Date("2026-09-01T03:20:00Z"))).toBe(false);
  });
});
