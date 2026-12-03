import { describe, expect, it } from "vitest";
import {
  alertRuleSchema,
  metricsQuerySchema,
  overviewQuerySchema,
  paginationSchema,
  performanceReportQuerySchema,
  testAlertSchema,
  updateAlertRuleSchema,
} from "./validation";

describe("monitoring validation schemas", () => {
  it("decodes escaped alert operators and conditions", () => {
    const parsed = alertRuleSchema.parse({
      name: "High latency",
      condition: "p95 &gt; 500 &amp;&amp; enabled &#x3D; true",
      metric: "request_latency_ms",
      operator: "&gt;=",
      threshold: 500,
      duration: 60,
      config: {
        type: "webhook",
        severity: "critical",
        enabled: true,
        webhookUrl: "https://alerts.example.test/hook",
      },
    });

    expect(parsed.operator).toBe(">=");
    expect(parsed.condition).toBe("p95 > 500 && enabled = true");
  });

  it("validates partial alert updates", () => {
    expect(updateAlertRuleSchema.parse({ operator: "&lt;" })).toEqual({
      operator: "<",
    });
    expect(() => updateAlertRuleSchema.parse({ operator: "!=" })).toThrow();
  });

  it("applies pagination and performance report defaults", () => {
    expect(paginationSchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(performanceReportQuerySchema.parse({ days: "14" })).toEqual({
      days: 14,
    });

    // Rejected rather than clamped. Pin the bound itself, not Zod's message
    // wording, so the shared boundedLimitQuery helper stays free to phrase the
    // error however it likes.
    expect(paginationSchema.parse({ limit: "100" })).toEqual({
      page: 1,
      limit: 100,
    });
    expect(() => paginationSchema.parse({ limit: "101" })).toThrow();
  });

  it("accepts an absent or explicit overview include, and nothing else", () => {
    // Absent stays absent so existing callers keep the payload they had.
    expect(overviewQuerySchema.parse({})).toEqual({});
    expect(overviewQuerySchema.parse({ include: "metrics" })).toEqual({
      include: "metrics",
    });

    expect(() =>
      overviewQuerySchema.parse({ include: "everything" }),
    ).toThrow();
  });

  it("defaults the metrics window and rejects unknown periods", () => {
    expect(metricsQuerySchema.parse({})).toEqual({
      period: "24h",
      granularity: "15m",
    });
    expect(() => metricsQuerySchema.parse({ period: "1y" })).toThrow();
  });

  // POST /alerts/test makes the platform call the supplied webhookUrl, so the
  // schema is the first gate on what that outbound request may target.
  it("limits test alerts to slack/webhook types and real URLs", () => {
    expect(
      testAlertSchema.parse({ type: "webhook", severity: "fatal" }),
    ).toEqual({ type: "webhook", severity: "fatal" });
    expect(() =>
      testAlertSchema.parse({ type: "email", severity: "info" }),
    ).toThrow();
    expect(() =>
      testAlertSchema.parse({
        type: "webhook",
        severity: "info",
        webhookUrl: "not-a-url",
      }),
    ).toThrow();
  });
});
