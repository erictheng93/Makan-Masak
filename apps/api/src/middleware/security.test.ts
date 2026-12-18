import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  inputSanitizationMiddleware,
  securityHeadersMiddleware,
} from "./security";

describe("inputSanitizationMiddleware", () => {
  it("is a pass-through that never reads or rewrites the request body", async () => {
    const c = {
      req: {
        json: vi.fn(async () => ({ note: "<b>raw</b>" })),
        header: vi.fn(() => "application/json"),
      },
    };
    const next = vi.fn(async () => undefined);

    await inputSanitizationMiddleware(c as never, next);

    expect(next).toHaveBeenCalledOnce();
    expect(c.req.json).not.toHaveBeenCalled();
  });
});

describe("securityHeadersMiddleware", () => {
  it.each([401, 500] as const)("protects HTTP %i", async (status) => {
    const app = new Hono();
    app.use("*", securityHeadersMiddleware);
    app.get("/", (c) => c.text("error", status));
    const res = await app.request("/", {}, { NODE_ENV: "production" });
    expect(res.headers.get("Content-Security-Policy")).toContain(
      "script-src 'self' 'wasm-unsafe-eval'",
    );
    expect(res.headers.has("Strict-Transport-Security")).toBe(true);
  });
  it("does not disable same-origin camera access for customer QR scanning", async () => {
    const app = new Hono();
    app.use("*", securityHeadersMiddleware);
    app.get("/api/v1/menu/:restaurantId", (c) => c.json({ success: true }));

    const response = await app.fetch(
      new Request("https://api.test/api/v1/menu/restaurant-1"),
      {
        NODE_ENV: "production",
      },
    );

    const permissionsPolicy = response.headers.get("Permissions-Policy");

    expect(permissionsPolicy).toContain("camera=(self)");
    expect(permissionsPolicy).not.toContain("camera=()");
  });
});
