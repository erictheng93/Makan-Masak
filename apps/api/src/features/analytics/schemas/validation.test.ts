import { describe, expect, it } from "vitest";
import {
  analyticsQuerySchema,
  exportQuerySchema,
  financialReportQuerySchema,
  revenueQuerySchema,
} from "./validation";

describe("analytics validation schemas", () => {
  it("normalizes restaurant_id aliases and applies query defaults", () => {
    const parsed = analyticsQuerySchema.parse({
      restaurant_id: " restaurant-1 ",
    });

    expect(parsed).toEqual({
      restaurantId: "restaurant-1",
      groupBy: "day",
      limit: 30,
    });
  });

  it("transforms the revenue comparison flag", () => {
    expect(
      revenueQuerySchema.parse({ includeComparison: "true" }).includeComparison,
    ).toBe(true);
  });

  it("leaves the revenue limit to the service and keeps report ranges", () => {
    expect(revenueQuerySchema.parse({}).limit).toBeUndefined();
    expect(exportQuerySchema.parse({}).limit).toBeUndefined();

    const range = {
      dateFrom: "2026-01-01T00:00:00.000Z",
      dateTo: "2026-02-01T00:00:00.000Z",
      groupBy: "week",
    };
    expect(financialReportQuerySchema.parse(range)).toMatchObject(range);
  });

  it("validates export and financial report query enums", () => {
    expect(
      exportQuerySchema.parse({ type: "revenue", format: "csv" }),
    ).toMatchObject({
      type: "revenue",
      format: "csv",
    });

    expect(() =>
      financialReportQuerySchema.parse({
        period: "monthly",
        year: "26",
      }),
    ).toThrow();
  });
});
