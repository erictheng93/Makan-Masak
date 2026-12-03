import { describe, expect, it } from "vitest";
import { ErrorSanitizer } from "./errorSanitizer";

describe("ErrorSanitizer.sanitizeMessage", () => {
  it("never passes a failed SQL statement or its bound values to the client", () => {
    const message =
      'Failed query: delete from "cash_registers" where "cash_registers"."id" = ?\nparams: 01a0f3e8-1e3f-72f7-91d0-f32e1a7623dd';

    const sanitized = ErrorSanitizer.sanitizeMessage(message);

    expect(sanitized).toBe("Database operation failed");
    expect(sanitized).not.toContain("cash_registers");
    expect(sanitized).not.toContain("01a0f3e8");
  });

  it("keeps an ordinary message intact", () => {
    expect(ErrorSanitizer.sanitizeMessage("Coupon not found")).toBe(
      "Coupon not found",
    );
  });

  it("hides which constraint a write tripped", () => {
    expect(
      ErrorSanitizer.sanitizeMessage(
        "UNIQUE constraint failed: users.restaurant_id, users.username",
      ),
    ).toBe("Database constraint validation failed");
  });

  it("redacts credentials, emails and internal hosts inside a kept message", () => {
    const sanitized = ErrorSanitizer.sanitizeMessage(
      "Upstream rejected Bearer abcdefghijklmnopqrstuvwxyz0123 for owner@shop.test via https://api-staging.workers.dev",
    );

    expect(sanitized).toContain("Upstream rejected");
    expect(sanitized).not.toContain("abcdefghijklmnopqrstuvwxyz0123");
    expect(sanitized).not.toContain("owner@shop.test");
    expect(sanitized).not.toContain("workers.dev");
    expect(sanitized.match(/\[REDACTED\]/g)).toHaveLength(3);
  });

  it("caps long messages at 200 characters", () => {
    const sanitized = ErrorSanitizer.sanitizeMessage("x".repeat(500));

    expect(sanitized).toHaveLength(200);
    expect(sanitized.endsWith("...")).toBe(true);
  });
});
