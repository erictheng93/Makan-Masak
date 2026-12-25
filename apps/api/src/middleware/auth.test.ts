import { Hono } from "hono";
import type { ErrorHandler } from "hono";
import { sign } from "hono/jwt";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { sign as signJsonWebToken } from "jsonwebtoken";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../shared/utils/api-error";
import {
  authMiddleware,
  canonicalCustomerAuthMiddleware,
  customerAuthMiddleware,
  customerOrderAuthMiddleware,
  optionalAuth,
  optionalCanonicalCustomerAuthMiddleware,
  requireRole,
  requireRestaurantAccess,
  verifyJwtToken,
} from "./auth";
import type { AuthUser } from "./auth";

const JWT_SECRET = "test-jwt-secret-with-at-least-32-chars";

const apiErrorHandler: ErrorHandler = (error, c) => {
  if (error instanceof ApiError) {
    return c.json(
      { success: false, error: { code: error.code, message: error.message } },
      error.status as ContentfulStatusCode,
    );
  }
  throw error;
};

const staffUserId = "018f0000-0000-7000-8000-000000000777";

function createStaffDb(row: Record<string, unknown> | null) {
  return {
    prepare: vi.fn(() => ({
      bind: vi.fn(() => ({
        first: vi.fn(async () => row && { session_valid: 1, ...row }),
      })),
    })),
  };
}

function createCustomerDb(row: Record<string, unknown> | null) {
  const run = vi.fn(async () => ({ meta: { changes: 1 } }));
  return {
    run,
    prepare: vi.fn((sql: string) => ({
      bind: vi.fn(() => ({
        first: vi.fn(async () => (sql.includes("FROM customers") ? row : null)),
        run,
      })),
    })),
  };
}

async function staffToken(role: number) {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: staffUserId,
      username: `role-${role}`,
      role,
      restaurantId: "rest-1",
      tv: 1,
      iat: now,
      exp: now + 3600,
    },
    JWT_SECRET,
  );
}

async function adminTokenWithoutRestaurant() {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub: staffUserId,
      username: "admin",
      role: 0,
      restaurantId: null,
      tv: 1,
      iat: now,
      exp: now + 3600,
    },
    JWT_SECRET,
  );
}

async function customerToken(sub = "customer-1") {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      sub,
      type: "customer",
      iat: now,
      exp: now + 3600,
    },
    JWT_SECRET,
  );
}

async function customerBindingToken() {
  const now = Math.floor(Date.now() / 1000);
  return sign(
    {
      type: "customer_bind",
      provider: "line",
      providerUid: "line-user-1",
      iat: now,
      exp: now + 600,
    },
    JWT_SECRET,
  );
}

// Several tests spy on console.error; restore them even when an assertion
// fails before the inline mockRestore runs.
afterEach(() => {
  vi.restoreAllMocks();
});

function strictAtob(encoded: string): string {
  if (encoded.length % 4 !== 0) {
    throw new DOMException(
      "atob() called with invalid base64-encoded data",
      "InvalidCharacterError",
    );
  }

  return Buffer.from(encoded, "base64").toString("binary");
}

describe("authMiddleware", () => {
  it("rejects a terminated or previously rotated staff access token", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/protected", authMiddleware);
    app.get("/protected", (c) => c.json({ ok: true }));
    const db = createStaffDb({
      id: staffUserId,
      username: "role-1",
      role: 1,
      is_active: 1,
      token_version: 1,
      session_valid: 0,
    });
    const response = await app.fetch(
      new Request("https://api.test/protected", {
        headers: { Authorization: `Bearer ${await staffToken(1)}` },
      }),
      { JWT_SECRET, DB: db } as never,
    );
    expect(response.status).toBe(401);
  });
  it("accepts active staff tokens and attaches the user", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/protected", authMiddleware);
    app.get("/protected", (c) => c.json({ user: c.get("user") }));

    const response = await app.fetch(
      new Request("https://api.test/protected", {
        headers: { Authorization: `Bearer ${await staffToken(1)}` },
      }),
      {
        JWT_SECRET,
        DB: createStaffDb({
          id: staffUserId,
          username: "role-1",
          role: 1,
          restaurant_id: "rest-db",
          is_active: 1,
          token_version: 1,
        }),
      } as never,
    );

    await expect(response.json()).resolves.toMatchObject({
      user: {
        id: staffUserId,
        publicId: staffUserId,
        role: 1,
        restaurantId: "rest-db",
      },
    });
    expect(response.status).toBe(200);
  });

  it("accepts jsonwebtoken-signed login tokens when atob requires padded base64", async () => {
    const originalAtob = globalThis.atob;
    vi.stubGlobal("atob", strictAtob);
    try {
      const now = Math.floor(Date.now() / 1000);
      const token = signJsonWebToken(
        {
          sub: staffUserId,
          username: "role-1",
          role: 1,
          restaurantId: "rest-1",
          tv: 1,
          iat: now,
          exp: now + 3600,
        },
        JWT_SECRET,
        { algorithm: "HS256" },
      );

      const app = new Hono();
      app.onError(apiErrorHandler);
      app.use("/protected", authMiddleware);
      app.get("/protected", (c) => c.json({ user: c.get("user") }));

      const response = await app.fetch(
        new Request("https://api.test/protected", {
          headers: { Authorization: `Bearer ${token}` },
        }),
        {
          JWT_SECRET,
          DB: createStaffDb({
            id: staffUserId,
            username: "role-1",
            role: 1,
            restaurant_id: "rest-db",
            is_active: 1,
            token_version: 1,
          }),
        } as never,
      );

      await expect(response.json()).resolves.toMatchObject({
        user: {
          id: staffUserId,
          publicId: staffUserId,
          role: 1,
          restaurantId: "rest-db",
        },
      });
      expect(response.status).toBe(200);
    } finally {
      vi.stubGlobal("atob", originalAtob);
    }
  });

  it("accepts platform admin tokens without a restaurant", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/protected", authMiddleware);
    app.get("/protected", (c) => c.json({ user: c.get("user") }));

    const response = await app.fetch(
      new Request("https://api.test/protected", {
        headers: {
          Authorization: `Bearer ${await adminTokenWithoutRestaurant()}`,
        },
      }),
      {
        JWT_SECRET,
        DB: createStaffDb({
          id: staffUserId,
          username: "admin",
          role: 0,
          restaurant_id: null,
          is_active: 1,
          token_version: 1,
        }),
      } as never,
    );

    const body = await response.json<{ user: AuthUser | null }>();

    expect(body).toMatchObject({
      user: {
        id: staffUserId,
        publicId: staffUserId,
        role: 0,
      },
    });
    expect(body.user).not.toHaveProperty("restaurantId");
    expect(response.status).toBe(200);
  });

  it("rejects legacy role 5 customer tokens on staff routes", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/protected", authMiddleware);
    app.get("/protected", (c) => c.json({ ok: true }));

    const response = await app.fetch(
      new Request("https://api.test/protected", {
        headers: { Authorization: `Bearer ${await staffToken(5)}` },
      }),
      { JWT_SECRET, DB: createStaffDb(null) } as never,
    );

    await expect(response.json()).resolves.toMatchObject({
      error: { code: "TOKEN_INVALID" },
    });
    expect(response.status).toBe(401);
  });

  it("allows legacy role 5 tokens through customerAuthMiddleware", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/customer", customerAuthMiddleware);
    app.get("/customer", (c) => c.json({ user: c.get("user") }));

    const response = await app.fetch(
      new Request("https://api.test/customer", {
        headers: { Authorization: `Bearer ${await staffToken(5)}` },
      }),
      {
        JWT_SECRET,
        DB: createStaffDb({
          id: staffUserId,
          username: "role-5",
          role: 5,
          restaurant_id: null,
          is_active: 1,
          token_version: 1,
        }),
      } as never,
    );

    await expect(response.json()).resolves.toMatchObject({
      user: { id: staffUserId, publicId: staffUserId, role: 5 },
    });
    expect(response.status).toBe(200);
  });
});

describe("auth middlewares: infrastructure failures vs auth verdicts", () => {
  const busy = () => new Error("D1_ERROR: SQLITE_BUSY: database is locked");
  const activeStaff = {
    id: staffUserId,
    username: "role-1",
    role: 1,
    is_active: 1,
    token_version: 1,
  };

  function staffApp() {
    const handler = vi.fn();
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/protected", authMiddleware);
    app.get("/protected", (c) => {
      handler();
      return c.json({ ok: true });
    });
    return { app, handler };
  }

  function dbFailingOn(failOn: "sessions" | "users") {
    return {
      prepare: vi.fn((sql: string) => ({
        bind: vi.fn(() => ({
          first: vi.fn(async () => {
            if (sql.includes(`FROM ${failOn}`)) throw busy();
            return sql.includes("FROM sessions") ? { id: "s1" } : activeStaff;
          }),
        })),
      })),
    };
  }

  async function call(
    app: Hono,
    env: Record<string, unknown>,
    bearer: string,
    path = "/protected",
  ) {
    return app.fetch(
      new Request(`https://api.test${path}`, {
        headers: { Authorization: `Bearer ${bearer}` },
      }),
      env as never,
    );
  }

  it("returns 503 AUTH_BACKEND_UNAVAILABLE and does not call next when the session lookup throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, handler } = staffApp();
    const db = dbFailingOn("sessions");

    const response = await call(
      app,
      { JWT_SECRET, DB: db },
      await staffToken(1),
    );

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({
      success: false,
      error: {
        code: "AUTH_BACKEND_UNAVAILABLE",
        message: "Authentication service temporarily unavailable",
      },
    });
    expect(JSON.stringify(body)).not.toContain("SQLITE_BUSY");
    expect(handler).not.toHaveBeenCalled();
    expect(db.prepare).toHaveBeenCalledWith(
      expect.stringContaining("FROM sessions"),
    );
    expect(errorSpy).toHaveBeenCalledWith(
      "Auth backend failure:",
      expect.objectContaining({
        message: expect.stringContaining("SQLITE_BUSY"),
      }),
    );
    errorSpy.mockRestore();
  });

  it("returns 503 and does not call next when the user lookup throws in production", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, handler } = staffApp();
    const db = {
      prepare: vi.fn(() => ({
        bind: vi.fn(() => ({
          first: vi.fn(async () => {
            throw busy();
          }),
        })),
      })),
    };

    const response = await call(
      app,
      { JWT_SECRET, DB: db, NODE_ENV: "production" },
      await staffToken(1),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "AUTH_BACKEND_UNAVAILABLE" },
    });
    expect(handler).not.toHaveBeenCalled();
    expect(db.prepare).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("returns 503 and does not call next when the token blacklist KV throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { app, handler } = staffApp();
    const kvGet = vi.fn(async () => {
      throw new Error("KV GET failed: 503");
    });

    const response = await call(
      app,
      {
        JWT_SECRET,
        DB: createStaffDb(activeStaff),
        TOKEN_BLACKLIST: { get: kvGet },
      },
      await staffToken(1),
    );

    expect(response.status).toBe(503);
    expect(kvGet).toHaveBeenCalledOnce();
    expect(handler).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("does not turn a downstream handler failure into an auth error", async () => {
    const app = new Hono();
    app.use("/protected", authMiddleware);
    app.get("/protected", () => {
      throw new Error("handler exploded");
    });
    app.onError((error, c) => c.json({ message: error.message }, 500));

    const response = await call(
      app as Hono,
      { JWT_SECRET, DB: createStaffDb(activeStaff) },
      await staffToken(1),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      message: "handler exploded",
    });
  });

  it("keeps a tampered signature at 401 TOKEN_INVALID without touching the database", async () => {
    const { app, handler } = staffApp();
    const db = createStaffDb(activeStaff);
    const valid = await staffToken(1);

    const response = await call(
      app,
      { JWT_SECRET, DB: db },
      `${valid.slice(0, -4)}AAAA`,
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "TOKEN_INVALID" },
    });
    expect(db.prepare).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it("keeps a token signed with another secret at 401", async () => {
    const { app, handler } = staffApp();
    const now = Math.floor(Date.now() / 1000);
    const foreign = await sign(
      {
        sub: staffUserId,
        username: "role-1",
        role: 1,
        tv: 1,
        iat: now,
        exp: now + 3600,
      },
      "another-secret-with-at-least-32-chars!!",
    );

    const response = await call(
      app,
      { JWT_SECRET, DB: createStaffDb(activeStaff) },
      foreign,
    );

    expect(response.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("keeps a malformed token at 401", async () => {
    const { app, handler } = staffApp();
    const response = await call(
      app,
      { JWT_SECRET, DB: createStaffDb(activeStaff) },
      "not-a-jwt",
    );

    expect(response.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it("keeps an expired token at 401 TOKEN_EXPIRED", async () => {
    const { app, handler } = staffApp();
    const now = Math.floor(Date.now() / 1000);
    const expired = await sign(
      {
        sub: staffUserId,
        username: "role-1",
        role: 1,
        tv: 1,
        iat: now - 7200,
        exp: now - 3600,
      },
      JWT_SECRET,
    );

    const response = await call(
      app,
      { JWT_SECRET, DB: createStaffDb(activeStaff) },
      expired,
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "TOKEN_EXPIRED" },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  describe("blacklist lookup ordering", () => {
    // Workers KV rejects keys over 512 bytes, so a garbage token must be
    // rejected on its signature before it can be used as a KV key.
    const strictKv = (blacklisted = false) => ({
      get: vi.fn(async (key: string) => {
        if (new TextEncoder().encode(key).length > 512) {
          throw new Error("KV GET failed: 414 Key too long");
        }
        return blacklisted ? "1" : null;
      }),
    });

    it("answers an oversized garbage bearer token with 401 and never queries KV", async () => {
      const { app, handler } = staffApp();
      const kv = strictKv();
      const response = await call(
        app,
        { JWT_SECRET, DB: createStaffDb(activeStaff), TOKEN_BLACKLIST: kv },
        "x".repeat(2000),
      );

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "TOKEN_INVALID" },
      });
      expect(kv.get).not.toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
    });

    it("answers a token whose payload is not JSON with 401, not 503", async () => {
      // jsonwebtoken parses the payload before the signature and throws a
      // plain SyntaxError for this, which anyone can send.
      const { app, handler } = staffApp();
      const kv = strictKv();
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const bad = `${Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url")}.${Buffer.from("{oops").toString("base64url")}.sig`;
      const response = await call(
        app,
        { JWT_SECRET, DB: createStaffDb(activeStaff), TOKEN_BLACKLIST: kv },
        bad,
      );

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "TOKEN_INVALID" },
      });
      expect(kv.get).not.toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      errorSpy.mockRestore();
    });

    it("answers an oversized garbage token with 401 on the canonical customer path too", async () => {
      const handler = vi.fn();
      const app = new Hono();
      app.onError(apiErrorHandler);
      app.use("/me", canonicalCustomerAuthMiddleware);
      app.get("/me", (c) => {
        handler();
        return c.json({ ok: true });
      });
      const kv = strictKv();

      const response = await call(
        app,
        { JWT_SECRET, DB: createCustomerDb(null), TOKEN_BLACKLIST: kv },
        "x".repeat(2000),
        "/me",
      );

      expect(response.status).toBe(401);
      expect(kv.get).not.toHaveBeenCalled();
      expect(handler).not.toHaveBeenCalled();
    });

    it("keeps a validly signed blacklisted token at 401 TOKEN_BLACKLISTED", async () => {
      const { app, handler } = staffApp();
      const kv = strictKv(true);
      const bearer = await staffToken(1);

      const response = await call(
        app,
        { JWT_SECRET, DB: createStaffDb(activeStaff), TOKEN_BLACKLIST: kv },
        bearer,
      );

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "TOKEN_BLACKLISTED" },
      });
      expect(kv.get).toHaveBeenCalledWith(`token:${bearer}`);
      expect(handler).not.toHaveBeenCalled();
    });

    it("keeps an expired and blacklisted token at 401", async () => {
      const { app, handler } = staffApp();
      const kv = strictKv(true);
      const now = Math.floor(Date.now() / 1000);
      const expired = await sign(
        {
          sub: staffUserId,
          username: "role-1",
          role: 1,
          tv: 1,
          iat: now - 7200,
          exp: now - 3600,
        },
        JWT_SECRET,
      );

      const response = await call(
        app,
        { JWT_SECRET, DB: createStaffDb(activeStaff), TOKEN_BLACKLIST: kv },
        expired,
      );

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "TOKEN_BLACKLISTED" },
      });
      expect(handler).not.toHaveBeenCalled();
    });

    it("still reports TOKEN_EXPIRED for an expired token that is not blacklisted", async () => {
      const { app } = staffApp();
      const kv = strictKv(false);
      const now = Math.floor(Date.now() / 1000);
      const expired = await sign(
        {
          sub: staffUserId,
          username: "role-1",
          role: 1,
          tv: 1,
          iat: now - 7200,
          exp: now - 3600,
        },
        JWT_SECRET,
      );

      const response = await call(
        app,
        { JWT_SECRET, DB: createStaffDb(activeStaff), TOKEN_BLACKLIST: kv },
        expired,
      );

      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "TOKEN_EXPIRED" },
      });
      expect(kv.get).toHaveBeenCalledOnce();
    });
  });

  it("keeps a token-version mismatch at 401 TOKEN_INVALIDATED", async () => {
    const { app, handler } = staffApp();
    const response = await call(
      app,
      {
        JWT_SECRET,
        DB: createStaffDb({ ...activeStaff, token_version: 2 }),
      },
      await staffToken(1),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "TOKEN_INVALIDATED" },
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("canonicalCustomerAuthMiddleware returns 503 and does not call next when the customer lookup throws in production", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = vi.fn();
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/me", canonicalCustomerAuthMiddleware);
    app.get("/me", (c) => {
      handler();
      return c.json({ ok: true });
    });
    const db = {
      prepare: vi.fn(() => ({
        bind: vi.fn(() => ({
          first: vi.fn(async () => {
            throw busy();
          }),
        })),
      })),
    };

    const response = await call(
      app,
      { JWT_SECRET, DB: db, NODE_ENV: "production" },
      await customerToken(),
      "/me",
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "AUTH_BACKEND_UNAVAILABLE" },
    });
    expect(handler).not.toHaveBeenCalled();
    expect(db.prepare).toHaveBeenCalledOnce();
    errorSpy.mockRestore();
  });

  it("canonicalCustomerAuthMiddleware keeps a tampered token at 401", async () => {
    const handler = vi.fn();
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/me", canonicalCustomerAuthMiddleware);
    app.get("/me", (c) => {
      handler();
      return c.json({ ok: true });
    });
    const valid = await customerToken();

    const response = await call(
      app,
      { JWT_SECRET, DB: createCustomerDb(null) },
      `${valid.slice(0, -4)}AAAA`,
      "/me",
    );

    expect(response.status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("requireRestaurantAccess", () => {
  function appWithUser(user: AuthUser) {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/restaurants/:restaurantId/*", (c, next) => {
      c.set("user", user);
      return next();
    });
    app.use("/restaurants/:restaurantId/*", requireRestaurantAccess());
    app.get("/restaurants/:restaurantId/menu", (c) => c.json({ ok: true }));
    return app;
  }

  it("SaaS mode: allows an owner to access their own restaurant", async () => {
    const app = appWithUser({
      id: staffUserId,
      username: "owner",
      role: 1,
      restaurantId: "rest-1",
    });

    const response = await app.fetch(
      new Request("https://api.test/restaurants/rest-1/menu"),
      { DEPLOYMENT_MODE: "saas" } as never,
    );

    expect(response.status).toBe(200);
  });

  it("SaaS mode: denies an owner accessing a different restaurant", async () => {
    const app = appWithUser({
      id: staffUserId,
      username: "owner",
      role: 1,
      restaurantId: "rest-1",
    });

    const response = await app.fetch(
      new Request("https://api.test/restaurants/rest-2/menu"),
      { DEPLOYMENT_MODE: "saas" } as never,
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "FORBIDDEN" },
    });
  });

  it("SaaS mode: lets a platform admin bypass the restaurant check", async () => {
    const app = appWithUser({
      id: staffUserId,
      username: "admin",
      role: 0,
      restaurantId: undefined,
    });

    const response = await app.fetch(
      new Request("https://api.test/restaurants/rest-2/menu"),
      { DEPLOYMENT_MODE: "saas" } as never,
    );

    expect(response.status).toBe(200);
  });

  it("independent mode: allows access to the configured tenant only", async () => {
    const app = appWithUser({
      id: staffUserId,
      username: "owner",
      role: 1,
      restaurantId: "rest-1",
    });

    const response = await app.fetch(
      new Request("https://api.test/restaurants/tenant-a/menu"),
      { DEPLOYMENT_MODE: "independent", TENANT_ID: "tenant-a" } as never,
    );

    expect(response.status).toBe(200);
  });

  it("independent mode: denies any restaurantId other than the configured tenant, even for an admin", async () => {
    const app = appWithUser({
      id: staffUserId,
      username: "admin",
      role: 0,
      restaurantId: undefined,
    });

    const response = await app.fetch(
      new Request("https://api.test/restaurants/tenant-b/menu"),
      { DEPLOYMENT_MODE: "independent", TENANT_ID: "tenant-a" } as never,
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "FORBIDDEN" },
    });
  });

  it("independent mode: denies every request when TENANT_ID is not configured", async () => {
    const app = appWithUser({
      id: staffUserId,
      username: "owner",
      role: 1,
      restaurantId: "rest-1",
    });

    const response = await app.fetch(
      new Request("https://api.test/restaurants/rest-1/menu"),
      { DEPLOYMENT_MODE: "independent" } as never,
    );

    expect(response.status).toBe(403);
  });
});

describe("requireRole", () => {
  function appWithUser(user: AuthUser) {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/protected", (c, next) => {
      c.set("user", user);
      return next();
    });
    app.use("/protected", requireRole([0, 1, 2, 3, 4]));
    app.get("/protected", (c) => c.json({ ok: true }));
    return app;
  }

  it.each([1, 2, 3, 4])(
    "denies a tenant-scoped role without a restaurant assignment (role %i)",
    async (role) => {
      const app = appWithUser({
        id: staffUserId,
        username: "unassigned-staff",
        role,
        restaurantId: undefined,
      });

      const response = await app.fetch(
        new Request("https://api.test/protected"),
        {} as never,
      );

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "FORBIDDEN" },
      });
    },
  );

  it("denies a tenant-scoped role with a blank restaurant assignment", async () => {
    const app = appWithUser({
      id: staffUserId,
      username: "unassigned-owner",
      role: 1,
      restaurantId: "  ",
    });

    const response = await app.fetch(
      new Request("https://api.test/protected"),
      {} as never,
    );

    expect(response.status).toBe(403);
  });

  it.each([
    [5, "rest-1"],
    [3, "rest-1"],
  ])(
    "denies role %i outside the allowed list with INSUFFICIENT_ROLE",
    async (role, restaurantId) => {
      const handler = vi.fn();
      const app = new Hono();
      app.onError(apiErrorHandler);
      app.use("/owner-only", (c, next) => {
        c.set("user", { id: staffUserId, username: "x", role, restaurantId });
        return next();
      });
      app.use("/owner-only", requireRole([0, 1]));
      app.get("/owner-only", (c) => {
        handler();
        return c.json({ ok: true });
      });

      const response = await app.fetch(
        new Request("https://api.test/owner-only"),
        {} as never,
      );

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        error: { code: "INSUFFICIENT_ROLE" },
      });
      expect(handler).not.toHaveBeenCalled();
    },
  );

  it("answers 401 when no user was attached", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/protected", requireRole([0]));
    app.get("/protected", (c) => c.json({ ok: true }));

    const response = await app.fetch(
      new Request("https://api.test/protected"),
      {} as never,
    );

    expect(response.status).toBe(401);
  });

  it("allows a platform admin without a restaurant assignment", async () => {
    const app = appWithUser({
      id: staffUserId,
      username: "admin",
      role: 0,
      restaurantId: undefined,
    });

    const response = await app.fetch(
      new Request("https://api.test/protected"),
      {} as never,
    );

    expect(response.status).toBe(200);
  });
});

describe("verifyJwtToken", () => {
  it("rejects expired tokens by default", () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signJsonWebToken(
      {
        sub: staffUserId,
        username: "role-1",
        role: 1,
        iat: now - 7200,
        exp: now - 3600,
      },
      JWT_SECRET,
      { algorithm: "HS256" },
    );

    expect(() => verifyJwtToken(token, JWT_SECRET)).toThrow("jwt expired");
  });
});

describe("canonicalCustomerAuthMiddleware", () => {
  it("accepts canonical customer tokens and refreshes last_seen", async () => {
    const db = createCustomerDb({
      id: "customer-1",
      display_name: "Ada",
      primary_phone: "0912345678",
      primary_email: null,
      status: "active",
    });
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/me", canonicalCustomerAuthMiddleware);
    app.get("/me", (c) => c.json({ customer: c.get("customer") }));

    const response = await app.fetch(
      new Request("https://api.test/me", {
        headers: { Authorization: `Bearer ${await customerToken()}` },
      }),
      { JWT_SECRET, DB: db } as never,
    );

    await expect(response.json()).resolves.toMatchObject({
      customer: { id: "customer-1", displayName: "Ada" },
    });
    expect(db.run).toHaveBeenCalledOnce();
    expect(response.status).toBe(200);
  });

  it("rejects customer binding tokens", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/me", canonicalCustomerAuthMiddleware);
    app.get("/me", (c) => c.json({ customer: c.get("customer") }));

    const response = await app.fetch(
      new Request("https://api.test/me", {
        headers: { Authorization: `Bearer ${await customerBindingToken()}` },
      }),
      { JWT_SECRET, DB: createCustomerDb(null) } as never,
    );

    await expect(response.json()).resolves.toMatchObject({
      error: { code: "TOKEN_INVALID" },
    });
    expect(response.status).toBe(401);
  });
});

describe("customerOrderAuthMiddleware", () => {
  it("accepts canonical customer sessions on the member order path", async () => {
    const db = createCustomerDb({
      id: "customer-1",
      display_name: "Ada",
      primary_phone: "0912345678",
      primary_email: null,
      status: "active",
    });
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/orders", customerOrderAuthMiddleware);
    app.post("/orders", (c) =>
      c.json({ user: c.get("user"), customer: c.get("customer") }),
    );

    const response = await app.fetch(
      new Request("https://api.test/orders", {
        method: "POST",
        headers: { Authorization: `Bearer ${await customerToken()}` },
      }),
      { JWT_SECRET, DB: db } as never,
    );

    await expect(response.json()).resolves.toMatchObject({
      user: { id: "customer-1", role: 5 },
      customer: { id: "customer-1", displayName: "Ada" },
    });
    expect(response.status).toBe(200);
  });

  it("continues accepting legacy role-5 sessions on the member order path", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("/orders", customerOrderAuthMiddleware);
    app.post("/orders", (c) => c.json({ user: c.get("user") }));

    const response = await app.fetch(
      new Request("https://api.test/orders", {
        method: "POST",
        headers: { Authorization: `Bearer ${await staffToken(5)}` },
      }),
      {
        JWT_SECRET,
        DB: createStaffDb({
          id: staffUserId,
          username: "role-5",
          role: 5,
          restaurant_id: null,
          is_active: 1,
          token_version: 1,
        }),
      } as never,
    );

    await expect(response.json()).resolves.toMatchObject({
      user: { id: staffUserId, role: 5 },
    });
    expect(response.status).toBe(200);
  });
});

describe("optionalAuth", () => {
  function activeStaffRow(overrides: Record<string, unknown> = {}) {
    return {
      id: staffUserId,
      username: "role-1",
      role: 1,
      restaurant_id: "rest-db",
      is_active: 1,
      token_version: 1,
      ...overrides,
    };
  }

  function publicApp() {
    const app = new Hono();
    app.use("/public", optionalAuth);
    app.get("/public", (c) => c.json({ user: c.get("user") ?? null }));
    return app;
  }

  async function expiredStaffToken(role: number) {
    const now = Math.floor(Date.now() / 1000);
    return sign(
      {
        sub: staffUserId,
        username: `role-${role}`,
        role,
        restaurantId: "rest-1",
        tv: 1,
        iat: now - 7200,
        exp: now - 3600,
      },
      JWT_SECRET,
    );
  }

  async function fetchPublic(
    token: string,
    row: Record<string, unknown> | null,
  ) {
    const response = await publicApp().fetch(
      new Request("https://api.test/public", {
        headers: { Authorization: `Bearer ${token}` },
      }),
      { JWT_SECRET, DB: createStaffDb(row) } as never,
    );
    return {
      response,
      body: await response.json<{ user: AuthUser | null }>(),
    };
  }

  it("attaches the user for a valid active staff token", async () => {
    const { response, body } = await fetchPublic(
      await staffToken(1),
      activeStaffRow(),
    );

    expect(response.status).toBe(200);
    expect(body.user).toMatchObject({
      id: staffUserId,
      role: 1,
      restaurantId: "rest-db",
    });
  });

  it("stays anonymous for an expired staff token", async () => {
    const { response, body } = await fetchPublic(
      await expiredStaffToken(1),
      activeStaffRow(),
    );

    expect(response.status).toBe(200);
    expect(body.user).toBeNull();
  });

  it("stays anonymous when the staff account has been deactivated", async () => {
    const { response, body } = await fetchPublic(
      await staffToken(1),
      activeStaffRow({ is_active: 0 }),
    );

    expect(response.status).toBe(200);
    expect(body.user).toBeNull();
  });

  it("stays anonymous when the token version has been revoked", async () => {
    const { response, body } = await fetchPublic(
      await staffToken(1),
      activeStaffRow({ token_version: 2 }),
    );

    expect(response.status).toBe(200);
    expect(body.user).toBeNull();
  });

  it("stays anonymous when the staff principal no longer exists", async () => {
    const { response, body } = await fetchPublic(await staffToken(1), null);

    expect(response.status).toBe(200);
    expect(body.user).toBeNull();
  });

  it("stays anonymous when no Authorization header is present", async () => {
    const response = await publicApp().fetch(
      new Request("https://api.test/public"),
      { JWT_SECRET, DB: createStaffDb(activeStaffRow()) } as never,
    );

    await expect(response.json()).resolves.toEqual({ user: null });
    expect(response.status).toBe(200);
  });
});

describe("optionalCanonicalCustomerAuthMiddleware", () => {
  it("continues anonymously when the bearer token is not canonical customer JWT", async () => {
    const app = new Hono();
    app.use("/public", optionalCanonicalCustomerAuthMiddleware);
    app.get("/public", (c) =>
      c.json({ hasCustomer: Boolean(c.get("customer")) }),
    );

    const response = await app.fetch(
      new Request("https://api.test/public", {
        headers: { Authorization: `Bearer ${await staffToken(1)}` },
      }),
      { JWT_SECRET, DB: createCustomerDb(null) } as never,
    );

    await expect(response.json()).resolves.toEqual({ hasCustomer: false });
    expect(response.status).toBe(200);
  });
});

// A route behind a mount-wide middleware and its own authenticates twice.
describe("repeat authentication within one request", () => {
  const owner = {
    id: staffUserId,
    username: "role-1",
    role: 1,
    restaurant_id: "rest-1",
    is_active: 1,
    token_version: 1,
  };

  function setup(row: Record<string, unknown> | null = owner) {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("*", optionalAuth);
    app.get("/", authMiddleware, (c) => c.json({ user: c.get("user") }));
    const env = {
      JWT_SECRET,
      DB: createStaffDb(row),
      TOKEN_BLACKLIST: { get: vi.fn(async () => null as string | null) },
    };
    const request = async (token?: string) =>
      app.request(
        "/",
        token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
        env as never,
      );
    return { env, request };
  }

  it("reads the blacklist and the principal once per request", async () => {
    const { env, request } = setup();
    const token = await staffToken(1);

    expect((await request(token)).status).toBe(200);
    expect(env.TOKEN_BLACKLIST.get).toHaveBeenCalledOnce();
    expect(env.DB.prepare).toHaveBeenCalledOnce();

    // Nothing carries over to the next request: role and tier stay live.
    expect((await request(token)).status).toBe(200);
    expect(env.DB.prepare).toHaveBeenCalledTimes(2);
  });

  it("sees a revocation on the very next request", async () => {
    const { env, request } = setup();
    const token = await staffToken(1);
    expect((await request(token)).status).toBe(200);

    env.TOKEN_BLACKLIST.get.mockResolvedValue("blacklisted");

    expect((await request(token)).status).toBe(401);
  });

  it.each([
    ["no token", owner, undefined],
    ["an expired token", owner, "expired"],
    ["a revoked session", { ...owner, session_valid: 0 }, "valid"],
    ["a bumped token version", { ...owner, token_version: 2 }, "valid"],
    ["a changed role", { ...owner, role: 3 }, "valid"],
    ["another secret's token", owner, "forged"],
  ])("still rejects %s", async (_name, row, kind) => {
    const { request } = setup(row);
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      sub: staffUserId,
      username: "role-1",
      role: 1,
      tv: 1,
      iat: now - 7200,
      exp: kind === "expired" ? now - 3600 : now + 3600,
    };
    const token =
      kind &&
      (await sign(
        claims,
        kind === "forged" ? "another-secret-of-32-characters!!" : JWT_SECRET,
      ));

    expect((await request(token)).status).toBe(401);
  });

  it("verifies a different token on the same context from scratch", async () => {
    const vars = new Map<string, unknown>();
    const env = { JWT_SECRET, DB: createStaffDb(owner) };
    const contextWith = (token: string) =>
      ({
        env,
        req: {
          method: "GET",
          path: "/",
          header: () => `Bearer ${token}`,
        },
        get: (key: string) => vars.get(key),
        set: (key: string, value: unknown) => vars.set(key, value),
        header: vi.fn(),
      }) as never;
    const next = vi.fn(async () => {});

    await authMiddleware(contextWith(await staffToken(1)), next);
    // Same user, claims that no longer match the row.
    await expect(
      authMiddleware(contextWith(await staffToken(2)), next),
    ).rejects.toMatchObject({ code: "TOKEN_INVALID" });

    expect(env.DB.prepare).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledOnce();
  });

  it("re-applies each route's own role limit to the reused principal", async () => {
    const app = new Hono();
    app.onError(apiErrorHandler);
    app.use("*", optionalAuth); // accepts role 5
    app.get("/", authMiddleware, (c) => c.json({ ok: true })); // does not

    const response = await app.request(
      "/",
      { headers: { Authorization: `Bearer ${await staffToken(5)}` } },
      {
        JWT_SECRET,
        DB: createStaffDb({ ...owner, username: "role-5", role: 5 }),
      } as never,
    );

    expect(response.status).toBe(401);
  });
});
