import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../shared/utils/api-error";
import type { AuthUser } from "../../../middleware/auth";

const mocks = vi.hoisted(() => {
  const user: AuthUser = {
    id: "user-10",
    username: "owner",
    role: 1,
    restaurantId: "restaurant-1",
  };
  return {
    user,
    registerService: {
      createRegister: vi.fn(),
      getRegisterRestaurantId: vi.fn(),
      deleteRegister: vi.fn(),
      getRegisters: vi.fn(),
      getRegisterStatus: vi.fn(),
      hasActiveShift: vi.fn(),
      toggleRegisterStatus: vi.fn(),
      updateRegister: vi.fn(),
    },
    registerServiceCtor: vi.fn(),
  };
});

vi.mock("../../../middleware/auth", () => ({
  authMiddleware: vi.fn(async (c, next) => {
    c.set("user", mocks.user);
    await next();
  }),
  // Mirrors the real guard's role check so the route's role list is exercised.
  requireRole: vi.fn(
    (allowed: number[]) =>
      async (
        c: {
          get: (key: "user") => { role: number } | undefined;
          json: (body: unknown, status: number) => Response;
        },
        next: () => Promise<void>,
      ) => {
        const role = c.get("user")?.role;
        if (role === undefined || !allowed.includes(role)) {
          return c.json(
            { success: false, error: { code: "INSUFFICIENT_ROLE" } },
            403,
          );
        }
        await next();
      },
  ),
}));

vi.mock("../services/RegisterService", () => ({
  RegisterService: vi.fn(function RegisterService(...args: unknown[]) {
    mocks.registerServiceCtor(...args);
    return mocks.registerService;
  }),
}));

import routes from "./registers";

routes.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(
      {
        success: false,
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      },
      err.status as 400 | 401 | 403 | 404 | 409,
    );
  }

  return c.json({ success: false, error: { message: String(err) } }, 500);
});

function request(path: string, init: RequestInit = {}) {
  return routes.request(path, init, { DB: { binding: "db" } } as never);
}

async function json(response: Response) {
  return (await response.json()) as {
    success: boolean;
    data?: unknown;
    message?: string;
    error?: { code?: string; message?: string; details?: unknown };
  };
}

const registerId = "550e8400-e29b-41d4-a716-446655440001";
const register = {
  id: registerId,
  name: "Front POS",
  restaurantId: "restaurant-1",
  isActive: true,
};

describe("POS register routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user = {
      id: "user-10",
      username: "owner",
      role: 1,
      restaurantId: "restaurant-1",
    };
    mocks.registerService.getRegisterRestaurantId.mockResolvedValue(
      "restaurant-1",
    );
    mocks.registerService.createRegister.mockResolvedValue({
      success: true,
      data: register,
    });
    mocks.registerService.getRegisters.mockResolvedValue({
      success: true,
      data: [register],
    });
    mocks.registerService.getRegisterStatus.mockResolvedValue({
      success: true,
      data: { ...register, isShiftActive: false },
    });
    mocks.registerService.updateRegister.mockResolvedValue({
      success: true,
      data: { ...register, name: "Bar POS" },
    });
    mocks.registerService.toggleRegisterStatus.mockResolvedValue({
      success: true,
    });
    mocks.registerService.deleteRegister.mockResolvedValue({ success: true });
  });

  it.each([2, 3, 5])("rejects role %i from reading registers", async (role) => {
    mocks.user = { ...mocks.user, role };

    const responses = await Promise.all([
      request("/"),
      request(`/${registerId}/status`),
    ]);

    expect(responses.map((r) => r.status)).toEqual([403, 403]);
    expect(mocks.registerService.getRegisters).not.toHaveBeenCalled();
    expect(mocks.registerService.getRegisterStatus).not.toHaveBeenCalled();
  });

  it.each([2, 3, 4, 5])(
    "rejects role %i from creating or changing registers",
    async (role) => {
      mocks.user = { ...mocks.user, role };

      const responses = await Promise.all([
        request("/", {
          method: "POST",
          body: JSON.stringify({ name: "Till 2" }),
          headers: { "Content-Type": "application/json" },
        }),
        request(`/${registerId}`, {
          method: "PUT",
          body: JSON.stringify({ name: "Till 3" }),
          headers: { "Content-Type": "application/json" },
        }),
        request(`/${registerId}/activate`, { method: "POST" }),
        request(`/${registerId}/deactivate`, { method: "POST" }),
        request(`/${registerId}`, { method: "DELETE" }),
      ]);

      expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
      expect(mocks.registerService.createRegister).not.toHaveBeenCalled();
      expect(mocks.registerService.updateRegister).not.toHaveBeenCalled();
      expect(mocks.registerService.toggleRegisterStatus).not.toHaveBeenCalled();
      expect(mocks.registerService.deleteRegister).not.toHaveBeenCalled();
    },
  );

  it("creates registers for the owner restaurant", async () => {
    const payload = {
      name: "Front POS",
      location: "Front counter",
      restaurantId: "restaurant-1",
      hardwareConfig: { drawer: true },
    };

    const response = await request("/", {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json" },
    });
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.registerServiceCtor).toHaveBeenCalledWith({ binding: "db" });
    expect(mocks.registerService.createRegister).toHaveBeenCalledWith(
      payload,
      "user-10",
    );
    expect(body).toEqual({ success: true, data: register });
  });

  it("rejects owner create and list requests for another restaurant", async () => {
    let response = await request("/", {
      method: "POST",
      body: JSON.stringify({
        name: "Other POS",
        restaurantId: "restaurant-2",
      }),
      headers: { "Content-Type": "application/json" },
    });
    let body = await json(response);

    expect(response.status).toBe(403);
    expect(body.error?.code).toBe("FORBIDDEN");
    expect(mocks.registerService.createRegister).not.toHaveBeenCalled();

    response = await request("/?restaurantId=restaurant-2");
    body = await json(response);

    expect(response.status).toBe(403);
    expect(body.error?.code).toBe("FORBIDDEN");
    expect(mocks.registerService.getRegisters).not.toHaveBeenCalled();
  });

  it("lists registers with owner defaults and explicit admin restaurant scope", async () => {
    let response = await request("/");
    let body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.registerService.getRegisters).toHaveBeenCalledWith(
      "restaurant-1",
    );
    expect(body).toEqual({ success: true, data: [register] });

    mocks.user = {
      id: "user-1",
      username: "admin",
      role: 0,
      restaurantId: undefined,
    };
    response = await request("/?restaurantId=restaurant-2");
    body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.registerService.getRegisters).toHaveBeenLastCalledWith(
      "restaurant-2",
    );
    expect(body.success).toBe(true);
  });

  it("rejects admin list requests without a restaurant scope and service failures", async () => {
    mocks.user = {
      id: "user-1",
      username: "admin",
      role: 0,
      restaurantId: undefined,
    };
    let response = await request("/");
    let body = await json(response);

    expect(response.status).toBe(400);
    expect(body.error?.code).toBe("BAD_REQUEST");
    expect(mocks.registerService.getRegisters).not.toHaveBeenCalled();

    mocks.user.restaurantId = "restaurant-1";
    mocks.registerService.getRegisters.mockResolvedValueOnce({
      success: false,
      error: "register list unavailable",
    });
    response = await request("/");
    body = await json(response);

    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("register list unavailable");
  });

  it("returns register status and update responses", async () => {
    let response = await request(`/${registerId}/status`);
    let body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.registerService.getRegisterStatus).toHaveBeenCalledWith(
      registerId,
    );
    expect(body.data).toEqual({ ...register, isShiftActive: false });

    response = await request(`/${registerId}`, {
      method: "PUT",
      body: JSON.stringify({ name: "Bar POS" }),
      headers: { "Content-Type": "application/json" },
    });
    body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.registerService.updateRegister).toHaveBeenCalledWith(
      registerId,
      { name: "Bar POS" },
    );
    expect(body.data).toEqual({ ...register, name: "Bar POS" });
  });

  it("maps register status and update service failures to bad requests", async () => {
    mocks.registerService.getRegisterStatus.mockResolvedValueOnce({
      success: false,
      error: "status unavailable",
    });
    let response = await request(`/${registerId}/status`);
    let body = await json(response);

    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("status unavailable");

    mocks.registerService.updateRegister.mockResolvedValueOnce({
      success: false,
      error: "update unavailable",
    });
    response = await request(`/${registerId}`, {
      method: "PUT",
      body: JSON.stringify({ name: "Bar POS" }),
      headers: { "Content-Type": "application/json" },
    });
    body = await json(response);

    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("update unavailable");
  });

  it("activates, deactivates, and deletes registers", async () => {
    let response = await request(`/${registerId}/activate`, {
      method: "POST",
    });
    let body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.registerService.toggleRegisterStatus).toHaveBeenCalledWith(
      registerId,
      true,
    );
    expect(body.success).toBe(true);

    response = await request(`/${registerId}/deactivate`, { method: "POST" });
    body = await json(response);
    expect(response.status).toBe(200);
    expect(mocks.registerService.toggleRegisterStatus).toHaveBeenLastCalledWith(
      registerId,
      false,
    );
    expect(body.success).toBe(true);

    response = await request(`/${registerId}`, { method: "DELETE" });
    body = await json(response);
    expect(response.status).toBe(200);
    expect(mocks.registerService.deleteRegister).toHaveBeenCalledWith(
      registerId,
    );
    expect(body.success).toBe(true);
  });

  it("maps activate, deactivate, delete, and create service failures", async () => {
    mocks.registerService.createRegister.mockResolvedValueOnce({
      success: false,
      error: "create unavailable",
    });
    let response = await request("/", {
      method: "POST",
      body: JSON.stringify({ name: "Front POS", restaurantId: "restaurant-1" }),
      headers: { "Content-Type": "application/json" },
    });
    let body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("create unavailable");

    mocks.registerService.toggleRegisterStatus.mockResolvedValueOnce({
      success: false,
      error: "activate unavailable",
    });
    response = await request(`/${registerId}/activate`, { method: "POST" });
    body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("activate unavailable");

    mocks.registerService.toggleRegisterStatus.mockResolvedValueOnce({
      success: false,
      error: "deactivate unavailable",
    });
    response = await request(`/${registerId}/deactivate`, { method: "POST" });
    body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("deactivate unavailable");

    mocks.registerService.deleteRegister.mockResolvedValueOnce({
      success: false,
      error: "delete unavailable",
    });
    response = await request(`/${registerId}`, { method: "DELETE" });
    body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("delete unavailable");
  });
});

describe("register tenant boundaries (#229)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user = {
      id: "user-10",
      username: "owner",
      role: 1,
      restaurantId: "restaurant-1",
    };
    mocks.registerService.getRegisters.mockResolvedValue({
      success: true,
      data: [register],
    });
  });

  // requireRole([0, 1]) proves the caller owns *a* restaurant, not that this
  // register belongs to it. RegisterService offers no second line of defence:
  // every one of these methods filters on the register id alone.
  it.each([
    ["GET", `/${registerId}/status`, "getRegisterStatus"],
    ["PUT", `/${registerId}`, "updateRegister"],
    ["POST", `/${registerId}/activate`, "toggleRegisterStatus"],
    ["POST", `/${registerId}/deactivate`, "toggleRegisterStatus"],
    ["DELETE", `/${registerId}`, "deleteRegister"],
  ])(
    "refuses %s %s when the register belongs to another restaurant",
    async (method, path, serviceMethod) => {
      mocks.registerService.getRegisterRestaurantId.mockResolvedValue(
        "restaurant-2",
      );

      const response = await request(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : JSON.stringify({ name: "Taken" }),
      });

      expect(response.status).toBe(403);
      // Asserting the status alone would pass an implementation that mutates
      // first and reports the error afterwards.
      expect(
        mocks.registerService[
          serviceMethod as keyof typeof mocks.registerService
        ],
      ).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["GET", `/${registerId}/status`],
    ["PUT", `/${registerId}`],
    ["DELETE", `/${registerId}`],
  ])(
    "answers 404 for %s %s on a register that does not exist",
    async (method, path) => {
      mocks.registerService.getRegisterRestaurantId.mockResolvedValue(null);

      const response = await request(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: method === "GET" ? undefined : JSON.stringify({ name: "Taken" }),
      });

      expect(response.status).toBe(404);
      expect((await json(response)).error?.code).toBe("REGISTER_NOT_FOUND");
    },
  );

  it("refuses to deactivate a register with an open shift", async () => {
    mocks.registerService.getRegisterRestaurantId.mockResolvedValue(
      "restaurant-1",
    );
    mocks.registerService.hasActiveShift.mockResolvedValueOnce(true);

    const response = await request(`/${registerId}/deactivate`, {
      method: "POST",
    });

    expect(response.status).toBe(409);
    expect((await json(response)).error?.code).toBe("REGISTER_HAS_OPEN_SHIFT");
    expect(mocks.registerService.toggleRegisterStatus).not.toHaveBeenCalled();
  });

  it("still lets an owner manage a register in their own restaurant", async () => {
    mocks.registerService.getRegisterRestaurantId.mockResolvedValue(
      "restaurant-1",
    );

    const response = await request(`/${registerId}/deactivate`, {
      method: "POST",
    });

    expect(response.status).toBe(200);
    expect(mocks.registerService.toggleRegisterStatus).toHaveBeenCalledWith(
      registerId,
      false,
    );
  });

  it("lets a platform admin manage any restaurant's register", async () => {
    mocks.user = { id: "user-1", username: "admin", role: 0 } as AuthUser;
    mocks.registerService.getRegisterRestaurantId.mockResolvedValue(
      "restaurant-2",
    );

    const response = await request(`/${registerId}/deactivate`, {
      method: "POST",
    });

    expect(response.status).toBe(200);
  });

  // The listing is what makes the register ids above reachable at all. It
  // previously checked only role 1, so a cashier could enumerate any
  // restaurant's registers by passing ?restaurantId=.
  it("refuses a cashier listing another restaurant's registers", async () => {
    mocks.user = {
      id: "user-40",
      username: "cashier",
      role: 4,
      restaurantId: "restaurant-1",
    };

    const response = await request("/?restaurantId=restaurant-2");

    expect(response.status).toBe(403);
    expect(mocks.registerService.getRegisters).not.toHaveBeenCalled();
  });

  it("scopes a cashier's own listing to their restaurant", async () => {
    mocks.user = {
      id: "user-40",
      username: "cashier",
      role: 4,
      restaurantId: "restaurant-1",
    };

    const response = await request("/?restaurantId=restaurant-1");

    expect(response.status).toBe(200);
    expect(mocks.registerService.getRegisters).toHaveBeenCalledWith(
      "restaurant-1",
    );
  });
});
