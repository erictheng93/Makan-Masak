import { verify } from "hono/jwt";
import { describe, expect, it, vi } from "vitest";
import {
  CUSTOMER_ACCESS_TOKEN_SECONDS,
  CUSTOMER_REFRESH_COOKIE,
  CUSTOMER_REFRESH_TOKEN_SECONDS,
  customerRefreshRecordKey,
  issueBindingToken,
  issueCustomerSession,
} from "./CustomerSessionService";

const JWT_SECRET = "test-jwt-secret-with-at-least-32-chars";

describe("issueBindingToken", () => {
  it("issues customer_bind tokens with a 600 second lifetime", async () => {
    const token = await issueBindingToken(
      { JWT_SECRET },
      { provider: "line", providerUid: "line-user-1" },
    );
    const payload = await verify(token, JWT_SECRET, "HS256");

    expect(payload).toMatchObject({
      type: "customer_bind",
      provider: "line",
      providerUid: "line-user-1",
    });
    expect(Number(payload.exp) - Number(payload.iat)).toBe(600);
  });
});

describe("issueCustomerSession", () => {
  it("stores refresh records under the customer-scoped prefix", async () => {
    const tokenKv = {
      put: vi.fn((_key: string, _value: string, _options: unknown) => {}),
    };
    const context = {
      env: {
        JWT_SECRET,
        TOKEN_BLACKLIST: tokenKv,
      },
      header: vi.fn((_name: string, _value: string, _options?: unknown) => {}),
    };

    const session = await issueCustomerSession(context as never, "customer-1");

    expect(tokenKv.put).toHaveBeenCalledWith(
      expect.stringMatching(/^customer_refresh:customer-1:/),
      "1",
      { expirationTtl: CUSTOMER_REFRESH_TOKEN_SECONDS },
    );

    // The access token is a short-lived "customer" token for this customer.
    const access = await verify(session.accessToken, JWT_SECRET, "HS256");
    expect(access).toMatchObject({ sub: "customer-1", type: "customer" });
    expect(Number(access.exp) - Number(access.iat)).toBe(
      CUSTOMER_ACCESS_TOKEN_SECONDS,
    );
    expect(session.expiresIn).toBe(CUSTOMER_ACCESS_TOKEN_SECONDS);

    // The refresh token travels only in an HttpOnly cookie, and its jti is the
    // one the KV record was written under, so revoking the record revokes it.
    expect(context.header).toHaveBeenCalledWith(
      "Set-Cookie",
      expect.stringContaining(`${CUSTOMER_REFRESH_COOKIE}=`),
      { append: true },
    );
    const cookie = String(context.header.mock.calls[0]?.[1]);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    const refreshToken = decodeURIComponent(
      cookie.split(";")[0]!.slice(`${CUSTOMER_REFRESH_COOKIE}=`.length),
    );
    const refresh = await verify(refreshToken, JWT_SECRET, "HS256");
    expect(refresh).toMatchObject({
      sub: "customer-1",
      type: "customer_refresh",
    });
    expect(tokenKv.put.mock.calls[0]?.[0]).toBe(
      customerRefreshRecordKey("customer-1", String(refresh.jti)),
    );
  });

  it("builds refresh record keys from customer id and jti", () => {
    expect(customerRefreshRecordKey("customer-1", "refresh-1")).toBe(
      "customer_refresh:customer-1:refresh-1",
    );
  });
});
