import { describe, expect, it } from "vitest";
import { sanitizeApiErrorDetails } from "./api-error";

describe("sanitizeApiErrorDetails", () => {
  it("redacts sensitive detail fields before API serialization", () => {
    expect(
      sanitizeApiErrorDetails({
        field: "email",
        token: "secret-token",
        nested: {
          apiKey: "secret-key",
          value: "kept",
        },
      }),
    ).toEqual({
      field: "email",
      token: "[REDACTED]",
      nested: {
        apiKey: "[REDACTED]",
        value: "kept",
      },
    });
  });

  it("keeps meterKey so a 429 names the quota that was hit", () => {
    expect(
      sanitizeApiErrorDetails({
        meterKey: "orders.created",
        dedupKey: "x",
      }),
    ).toEqual({ meterKey: "orders.created", dedupKey: "[REDACTED]" });
  });

  it("survives circular references, deep nesting and oversized arrays", () => {
    const circular: Record<string, unknown> = { id: 1 };
    circular.self = circular;
    expect(sanitizeApiErrorDetails(circular)).toEqual({
      id: 1,
      self: "[Circular]",
    });

    const deep = { a: { b: { c: { d: { e: { f: "too deep" } } } } } };
    expect(JSON.stringify(sanitizeApiErrorDetails(deep))).toContain(
      "[MaxDepth]",
    );

    const many = Array.from({ length: 80 }, (_, i) => i);
    expect(sanitizeApiErrorDetails(many)).toHaveLength(50);
  });

  it("serialises errors by name only so messages and stacks never leak", () => {
    const sanitized = sanitizeApiErrorDetails({
      cause: new Error("secret connection string"),
    });

    expect(sanitized).toEqual({ cause: { name: "Error" } });
  });
});
