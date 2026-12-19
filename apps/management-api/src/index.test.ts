import { expect, it, vi } from "vitest";
import worker from "./index";

it.each(["auth/exchange", "onboarding/applications", "licenses/verify"])(
  "protects %s before parsing a request",
  async (path) => {
    const limit = vi
      .fn()
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValue({ success: true });
    const request = () =>
      worker.fetch(
        new Request("https://manage.test/api/v1/" + path, {
          method: "POST",
          headers: { "CF-Connecting-IP": "192.0.2.1" },
        }),
        {
          NODE_ENV: "production",
          JWT_SECRET: "short",
          MANAGEMENT_RATE_LIMITER: { limit },
        } as never,
      );
    const response = await request();
    expect(response.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: "192.0.2.1" });
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect((await request()).status).toBe(503);
  },
);

it("does not put service-binding calls, which carry no client IP, in one shared bucket", async () => {
  const limit = vi.fn().mockResolvedValue({ success: false });
  const response = await worker.fetch(
    new Request("https://manage.test/api/v1/internal/tenants", {
      method: "POST",
    }),
    {
      NODE_ENV: "production",
      JWT_SECRET: "short",
      MANAGEMENT_RATE_LIMITER: { limit },
    } as never,
  );
  expect(limit).not.toHaveBeenCalled();
  // The production config check behind the limiter still applies.
  expect(response.status).toBe(503);
});
