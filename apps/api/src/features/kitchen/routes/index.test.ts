import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { verify } from "hono/jwt";
import routes from "./index";
import { handleAppError } from "../../../utils/app-error-handler";

const mocks = vi.hoisted(() => {
  // `restaurantId` is optional on the real principal — several cases below
  // reassign it to `undefined` to exercise the "no restaurant context" paths,
  // so the fixture has to be declared with that widened shape up front.
  const currentUser: {
    id: string;
    role: number;
    restaurantId: string | undefined;
  } = { id: "user-22", role: 2, restaurantId: "restaurant-1" };
  return {
    currentUser,
    validateChefAccess: vi.fn(),
    getKitchenOrders: vi.fn(),
    updateOrderItemStatus: vi.fn(),
    resolveOrderIdentity: vi.fn(),
  };
});

vi.mock("../../../middleware/auth", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../middleware/auth")>();
  return {
    authMiddleware: vi.fn(async (c, next) => {
      c.set("verifiedJwt", { token: "staff", payload: { tv: 3 } });
      c.set("user", { ...mocks.currentUser, username: "chef" });
      await next();
    }),
    sseAuthMiddleware: vi.fn(async (c, next) => {
      if (c.req.query("sseToken")) return actual.sseAuthMiddleware(c, next);
      c.set("user", mocks.currentUser);
      await next();
    }),
  };
});

const gateMocks = vi.hoisted(() => ({
  // The real `moduleGate(module, resolveGuestRestaurantId?)` takes the module
  // key as its first argument; the mock has to declare it too, otherwise the
  // recorded `mock.calls` entries are typed as empty tuples and
  // `moduleGateRegistrationKeys` below cannot read index 0.
  moduleGate: vi.fn(
    (_module: string, _resolveGuestRestaurantId?: unknown) =>
      async (_c: unknown, next: () => Promise<void>) => {
        await next();
      },
  ),
}));

vi.mock("../../../middleware/moduleGate", () => ({
  moduleGate: gateMocks.moduleGate,
}));

// moduleGate(...) is called once per route at registration (module import
// time), not per-request — capture the keys now, before the first
// vi.clearAllMocks() in beforeEach wipes the call history.
const moduleGateRegistrationKeys = gateMocks.moduleGate.mock.calls.map(
  (call) => call[0],
);

// validateChefAccess is the only role guard these routes have, so it runs the
// real KitchenService implementation (spied, so calls can be asserted); only
// the database-backed methods are stubbed.
const realChefAccess = vi.hoisted(() => ({
  check: undefined as
    | ((userId: string, role: number, restaurantId: string) => boolean)
    | undefined,
}));

vi.mock("../services/KitchenService", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../services/KitchenService")>();
  const silentLogger = { logger: { warn: () => undefined } };
  realChefAccess.check = (userId, role, restaurantId) =>
    actual.KitchenService.prototype.validateChefAccess.call(
      silentLogger as never,
      userId,
      role,
      restaurantId,
    );
  return {
    KitchenService: vi.fn(function KitchenService() {
      return {
        validateChefAccess: mocks.validateChefAccess,
        getKitchenOrders: mocks.getKitchenOrders,
        updateOrderItemStatus: mocks.updateOrderItemStatus,
      };
    }),
  };
});

vi.mock("../../../shared/services/order-identity", () => ({
  resolveOrderIdentity: vi.fn((...args: unknown[]) =>
    mocks.resolveOrderIdentity(...args),
  ),
}));

function createEnv() {
  const sessionRows = vi.fn(async () => [["session-1"]]);
  const bind = vi.fn(() => ({
    first: async () => ({
      ...mocks.currentUser,
      username: "chef",
      restaurant_id: mocks.currentUser.restaurantId,
      is_active: 1,
      token_version: 3,
    }),
    raw: sessionRows,
  }));
  const store = new Map<string, string>();
  return {
    JWT_SECRET: "test-jwt-secret-for-kitchen-routes-32",
    sessionRows,
    bind,
    DB: {
      binding: "db",
      prepare: () => ({
        bind,
      }),
    },
    CACHE_KV: {
      get: vi.fn(async (key: string, type?: string) => {
        const value = store.get(key) ?? null;
        return type === "json" && value ? JSON.parse(value) : value;
      }),
      put: vi.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
    },
  };
}

function jsonRequest(path: string, method: string, body: unknown) {
  return new Request(`https://kitchen.test${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

// Mounted under the real app error handler, so a guard's 403 or a
// validation 400 is what the caller actually receives. A bare router answered
// 500 for every throw, which a crash would satisfy just as well.
const app = new Hono();
app.onError(handleAppError);
app.route("/", routes);

async function expectApiError(
  action: () => Response | Promise<Response>,
  status: number,
  code: string,
) {
  const response = await action();
  expect(response.status).toBe(status);
  await expect(response.json()).resolves.toMatchObject({
    success: false,
    error: { code },
  });
}

describe("kitchen routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-07T00:00:00.000Z"));
    mocks.currentUser = {
      id: "user-22",
      role: 2,
      restaurantId: "restaurant-1",
    };
    mocks.validateChefAccess.mockImplementation(
      (userId: string, role: number, restaurantId: string) =>
        realChefAccess.check!(userId, role, restaurantId),
    );
    mocks.getKitchenOrders.mockResolvedValue({
      pending: [{ id: 1, orderNumber: "A001" }],
      preparing: [],
      ready: [],
      stats: { pendingCount: 1 },
    });
    mocks.updateOrderItemStatus.mockResolvedValue({
      orderId: 44,
      itemId: 9,
      status: "ready",
      orderStatus: "ready",
      updatedAt: "2026-06-07T00:00:00.000Z",
    });
    mocks.resolveOrderIdentity.mockResolvedValue({
      id: 44,
      publicId: "018f0000-0000-7000-8000-000000000044",
      orderNumber: "ORD-44",
      restaurantId: "restaurant-1",
    });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.mocked(console.warn).mockRestore();
    vi.mocked(console.log).mockRestore();
    vi.mocked(console.error).mockRestore();
    vi.useRealTimers();
  });

  it("gets empty notification settings and persists user scoped settings", async () => {
    const env = createEnv();
    const emptyResponse = await app.fetch(
      new Request("https://kitchen.test/notification-settings"),
      env as never,
    );

    expect(emptyResponse.status).toBe(200);
    await expect(emptyResponse.json()).resolves.toEqual({
      success: true,
      data: {},
    });
    expect(env.CACHE_KV.get).toHaveBeenCalledWith(
      "kitchen:notification-settings:restaurant-1:user-22",
      "json",
    );

    const updateResponse = await app.fetch(
      jsonRequest("/notification-settings", "PUT", {
        sound: true,
        volume: 80,
      }),
      env as never,
    );

    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toMatchObject({
      success: true,
      data: {
        settings: { sound: true, volume: 80 },
        updatedAt: "2026-06-07T00:00:00.000Z",
      },
    });
    expect(env.CACHE_KV.put).toHaveBeenCalledWith(
      "kitchen:notification-settings:restaurant-1:user-22",
      JSON.stringify({
        userId: "user-22",
        restaurantId: "restaurant-1",
        settings: { sound: true, volume: 80 },
        updatedAt: "2026-06-07T00:00:00.000Z",
      }),
    );

    const storedResponse = await app.fetch(
      new Request("https://kitchen.test/notification-settings"),
      env as never,
    );
    await expect(storedResponse.json()).resolves.toEqual({
      success: true,
      data: { sound: true, volume: 80 },
    });

    // Notification-settings (GET then PUT) are the first two routes
    // registered in this file and must carry the same kitchen_display gate
    // as the other 6 kitchen routes (see module-gate.test.ts for the real,
    // unmocked-gate proof of denial/allow behavior). Checking by position
    // (not just "at least N total") ensures this fails if either specific
    // route's gate is ever dropped, since the other 6 routes already
    // contribute 6 more "kitchen_display" entries regardless.
    expect(moduleGateRegistrationKeys.slice(0, 2)).toEqual([
      "kitchen_display",
      "kitchen_display",
    ]);
  });

  it("uses a global notification settings key when the user has no restaurant", async () => {
    mocks.currentUser = { id: "user-22", role: 0, restaurantId: undefined };
    const env = createEnv();

    const response = await app.fetch(
      jsonRequest("/notification-settings", "PUT", { tickets: "muted" }),
      env as never,
    );

    expect(response.status).toBe(200);
    expect(env.CACHE_KV.put).toHaveBeenCalledWith(
      "kitchen:notification-settings:global:user-22",
      expect.stringContaining('"restaurantId":null'),
    );
  });

  it("lists kitchen orders after chef and restaurant access checks", async () => {
    const response = await app.fetch(
      new Request("https://kitchen.test/restaurant-1/orders"),
      createEnv() as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: {
        pending: [{ id: 1, orderNumber: "A001" }],
        stats: { pendingCount: 1 },
      },
      message: "Kitchen orders retrieved successfully",
    });
    expect(mocks.validateChefAccess).toHaveBeenCalledWith(
      "user-22",
      2,
      "restaurant-1",
    );
    expect(mocks.getKitchenOrders).toHaveBeenCalledWith(
      "restaurant-1",
      "user-22",
      100,
    );
  });

  it("passes an explicit kitchen order limit from the query string", async () => {
    const response = await app.fetch(
      new Request("https://kitchen.test/restaurant-1/orders?limit=250"),
      createEnv() as never,
    );

    expect(response.status).toBe(200);
    expect(mocks.getKitchenOrders).toHaveBeenCalledWith(
      "restaurant-1",
      "user-22",
      250,
    );
  });

  it("issues short-lived scoped tokens for kitchen SSE connections", async () => {
    const id = "01900000-0000-7000-8000-000000000022";
    mocks.currentUser.id = id;
    const env = createEnv();
    const response = await app.fetch(
      new Request("https://kitchen.test/restaurant-1/events/token", {
        method: "POST",
      }),
      env as never,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { sseToken: string; expiresIn: number };
    };

    expect(body.data.expiresIn).toBe(60);
    const payload = await verify(body.data.sseToken, env.JWT_SECRET, "HS256");
    expect(payload).toMatchObject({
      sub: id,
      role: 2,
      restaurantId: "restaurant-1",
      sid: "session-1",
      tv: 3,
      purpose: "kitchen_sse",
      aud: "kitchen_sse",
    });
    const issuedAt = payload.iat;
    expect(issuedAt).toEqual(expect.any(Number));
    expect(payload.exp).toBe((issuedAt ?? 0) + 60);
    expect(mocks.validateChefAccess).toHaveBeenCalledWith(
      id,
      2,
      "restaurant-1",
    );

    const url = `https://kitchen.test/restaurant-1/events?sseToken=${body.data.sseToken}`;
    const controller = new AbortController();
    const stream = await app.fetch(
      new Request(url, { signal: controller.signal }),
      env as never,
    );
    controller.abort();
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    expect(env.bind).toHaveBeenCalledWith(id, "staff", 1, Date.now(), 1);
    expect(env.bind).toHaveBeenCalledWith(id, "session-1", 1, Date.now(), 1);

    env.sessionRows.mockResolvedValue([]);
    await expectApiError(
      () => app.fetch(new Request(url), env as never),
      401,
      "TOKEN_INVALIDATED",
    );
  });

  it("updates an order item through the canonical route", async () => {
    const response = await app.fetch(
      jsonRequest("/restaurant-1/orders/44/items/9", "PUT", {
        status: "ready",
        notes: "plate now",
      }),
      createEnv() as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: {
        orderId: 44,
        orderPublicId: "018f0000-0000-7000-8000-000000000044",
        itemId: 9,
        status: "ready",
        orderStatus: "ready",
      },
      message: "Order item status updated successfully",
    });
    expect(mocks.updateOrderItemStatus).toHaveBeenCalledWith(
      "restaurant-1",
      44,
      9,
      { status: "ready", notes: "plate now" },
      "user-22",
      { defer: undefined, userRole: 2 },
    );
    expect(mocks.resolveOrderIdentity).toHaveBeenCalledWith(
      expect.objectContaining({ binding: "db" }),
      "44",
      { restaurantId: "restaurant-1" },
    );
  });

  it("updates an order item through the canonical route with a public order id", async () => {
    const response = await app.fetch(
      jsonRequest(
        "/restaurant-1/orders/018f0000-0000-7000-8000-000000000044/items/9",
        "PUT",
        {
          status: "ready",
        },
      ),
      createEnv() as never,
    );

    expect(response.status).toBe(200);
    expect(mocks.resolveOrderIdentity).toHaveBeenCalledWith(
      expect.objectContaining({ binding: "db" }),
      "018f0000-0000-7000-8000-000000000044",
      { restaurantId: "restaurant-1" },
    );
    expect(mocks.updateOrderItemStatus).toHaveBeenCalledWith(
      "restaurant-1",
      44,
      9,
      { status: "ready", notes: "" },
      "user-22",
      { defer: undefined, userRole: 2 },
    );
  });

  it("rejects invalid canonical item status bodies before service calls", async () => {
    await expectApiError(
      () =>
        app.fetch(
          jsonRequest("/restaurant-1/orders/44/items/9", "PUT", {
            status: "anything",
          }),
          createEnv() as never,
        ),
      400,
      "VALIDATION_ERROR",
    );

    expect(mocks.updateOrderItemStatus).not.toHaveBeenCalled();
  });

  it("maps legacy start and ready routes to status updates with notes", async () => {
    mocks.updateOrderItemStatus
      .mockResolvedValueOnce({
        orderId: 44,
        itemId: 9,
        status: "preparing",
        updatedAt: "2026-06-07T00:00:00.000Z",
      })
      .mockResolvedValueOnce({
        orderId: 44,
        itemId: 9,
        status: "ready",
        updatedAt: "2026-06-07T00:00:00.000Z",
      });

    const startResponse = await app.fetch(
      jsonRequest("/44/items/9/start", "POST", { data: { notes: "fire" } }),
      createEnv() as never,
    );
    const readyResponse = await app.fetch(
      jsonRequest("/44/items/9/ready", "POST", { notes: "window" }),
      createEnv() as never,
    );

    expect(startResponse.status).toBe(200);
    expect(readyResponse.status).toBe(200);
    expect(mocks.updateOrderItemStatus).toHaveBeenNthCalledWith(
      1,
      "restaurant-1",
      44,
      9,
      { status: "preparing", notes: "fire" },
      "user-22",
      { defer: undefined, userRole: 2 },
    );
    expect(mocks.updateOrderItemStatus).toHaveBeenNthCalledWith(
      2,
      "restaurant-1",
      44,
      9,
      { status: "ready", notes: "window" },
      "user-22",
      { defer: undefined, userRole: 2 },
    );
    expect(console.warn).toHaveBeenCalledWith(
      "[deprecated-route] kitchen legacy item status hit",
      expect.objectContaining({
        canonical:
          "PUT /api/v1/kitchen/:restaurantId/orders/:orderId/items/:itemId",
      }),
    );
  });

  it("rejects malformed legacy route parameters before service calls", async () => {
    await expectApiError(
      () =>
        app.fetch(
          jsonRequest("/44/items/bad/start", "POST", {}),
          createEnv() as never,
        ),
      400,
      "INVALID_PARAM",
    );

    expect(mocks.updateOrderItemStatus).not.toHaveBeenCalled();
  });

  it("rejects kitchen route access when chef role or restaurant checks fail", async () => {
    mocks.currentUser = {
      id: "user-22",
      role: 4,
      restaurantId: "restaurant-1",
    };
    await expectApiError(
      () =>
        app.fetch(
          new Request("https://kitchen.test/restaurant-1/orders"),
          createEnv() as never,
        ),
      403,
      "ACCESS_DENIED",
    );

    // A chef of restaurant-2 passes the role check but not the shop check.
    mocks.currentUser = {
      id: "user-22",
      role: 2,
      restaurantId: "restaurant-2",
    };
    await expectApiError(
      () =>
        app.fetch(
          jsonRequest("/restaurant-1/orders/44/items/9", "PUT", {
            status: "ready",
          }),
          createEnv() as never,
        ),
      403,
      "ACCESS_DENIED",
    );
    await expectApiError(
      () =>
        app.fetch(
          new Request("https://kitchen.test/restaurant-1/orders"),
          createEnv() as never,
        ),
      403,
      "ACCESS_DENIED",
    );
    expect(mocks.getKitchenOrders).not.toHaveBeenCalled();
    expect(mocks.updateOrderItemStatus).not.toHaveBeenCalled();
    expect(mocks.resolveOrderIdentity).not.toHaveBeenCalled();
  });

  it.each([4, 5])(
    "refuses role %i on every kitchen route before the service runs",
    async (role) => {
      mocks.currentUser = { id: "user-22", role, restaurantId: "restaurant-1" };
      const env = createEnv();

      const responses = await Promise.all([
        app.fetch(
          new Request("https://kitchen.test/restaurant-1/orders"),
          env as never,
        ),
        app.fetch(
          jsonRequest("/restaurant-1/orders/44/items/9", "PUT", {
            status: "ready",
          }),
          env as never,
        ),
        app.fetch(
          new Request("https://kitchen.test/restaurant-1/events/token", {
            method: "POST",
          }),
          env as never,
        ),
        app.fetch(
          new Request("https://kitchen.test/restaurant-1/events"),
          env as never,
        ),
        app.fetch(jsonRequest("/44/items/9/start", "POST", {}), env as never),
      ]);

      expect(responses.map((response) => response.status)).toEqual([
        403, 403, 403, 403, 403,
      ]);
      expect(mocks.validateChefAccess).toHaveBeenCalledWith(
        "user-22",
        role,
        "restaurant-1",
      );
      expect(mocks.getKitchenOrders).not.toHaveBeenCalled();
      expect(mocks.updateOrderItemStatus).not.toHaveBeenCalled();
      expect(mocks.resolveOrderIdentity).not.toHaveBeenCalled();
    },
  );

  it("refuses an SSE token for another restaurant even to a chef", async () => {
    mocks.currentUser = {
      id: "user-22",
      role: 2,
      restaurantId: "restaurant-2",
    };

    await expectApiError(
      () =>
        app.fetch(
          new Request("https://kitchen.test/restaurant-1/events/token", {
            method: "POST",
          }),
          createEnv() as never,
        ),
      403,
      "ACCESS_DENIED",
    );
  });

  it("rejects legacy updates when restaurant context or chef access is missing", async () => {
    mocks.currentUser = { id: "user-22", role: 2, restaurantId: undefined };
    await expectApiError(
      () =>
        app.fetch(
          jsonRequest("/44/items/9/start", "POST", {}),
          createEnv() as never,
        ),
      403,
      "RESTAURANT_ACCESS_DENIED",
    );

    mocks.currentUser = {
      id: "user-22",
      role: 4,
      restaurantId: "restaurant-1",
    };
    await expectApiError(
      () =>
        app.fetch(
          jsonRequest("/44/items/9/ready", "POST", {}),
          createEnv() as never,
        ),
      403,
      "CHEF_ACCESS_REQUIRED",
    );
    expect(mocks.updateOrderItemStatus).not.toHaveBeenCalled();
  });

  it("rejects SSE event access before opening a stream when checks fail", async () => {
    mocks.currentUser = {
      id: "user-22",
      role: 5,
      restaurantId: "restaurant-1",
    };
    await expectApiError(
      () =>
        app.fetch(
          new Request("https://kitchen.test/restaurant-1/events"),
          createEnv() as never,
        ),
      403,
      "CHEF_ACCESS_REQUIRED",
    );

    mocks.currentUser = {
      id: "user-22",
      role: 2,
      restaurantId: "restaurant-2",
    };
    await expectApiError(
      () =>
        app.fetch(
          new Request("https://kitchen.test/restaurant-1/events"),
          createEnv() as never,
        ),
      403,
      "RESTAURANT_ACCESS_DENIED",
    );
  });
});
