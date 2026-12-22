import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Context, Next } from "hono";
import type { AuthUser } from "../../../middleware/auth";

const auth = vi.hoisted(() => ({ role: 0, restaurantId: "platform" }));

vi.mock("../../../middleware/auth", () => ({
  authMiddleware: vi.fn(async (c: Context, next: Next) => {
    c.set("user", {
      id: "user-1",
      username: "admin",
      role: auth.role,
      restaurantId: auth.restaurantId,
    } satisfies AuthUser);
    await next();
  }),
  // Mirrors the real guard's role check so the route's role list is exercised.
  requireRole: vi.fn((allowed: number[]) => async (c: Context, next: Next) => {
    const user = c.get("user") as AuthUser;
    if (!allowed.includes(user.role)) {
      return c.json(
        { success: false, error: { code: "INSUFFICIENT_ROLE" } },
        403,
      );
    }
    await next();
  }),
}));

const service = vi.hoisted(() => ({
  list: vi.fn(),
  listForRestaurant: vi.fn(),
}));

vi.mock("../services/AuditLogService", () => ({
  AuditLogService: class {
    list = service.list;
    listForRestaurant = service.listForRestaurant;
  },
}));

import app from "./audit-logs";
import { ApiError } from "../../../shared/utils/api-error";

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(
      { success: false, error: { code: err.code, message: err.message } },
      err.status as 400 | 401 | 403 | 404 | 409,
    );
  }
  return c.json({ success: false, error: { message: String(err) } }, 500);
});

const env = { DB: {} } as never;

function getAuditLogs(query = "") {
  return app.request(`/${query}`, { method: "GET" }, env);
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.role = 0;
  auth.restaurantId = "platform";
  service.listForRestaurant.mockResolvedValue({
    logs: [],
    page: 1,
    hasMore: false,
  });
  service.list.mockResolvedValue({
    logs: [{ id: 1, action: "update_menu_availability" }],
    count: 1,
  });
});

describe("manager audit log routes", () => {
  it("lists audit logs with parsed filters and defaults", async () => {
    const response = await getAuditLogs(
      "?resourceId=123&resource=menu_item&actorId=7&onBehalfOfUserId=9&restaurantId=rest-1&action=update_menu_availability",
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: {
        logs: [{ id: 1, action: "update_menu_availability" }],
        count: 1,
      },
    });
    expect(service.list).toHaveBeenCalledWith({
      resourceId: "123",
      resource: "menu_item",
      actorId: "7",
      onBehalfOfUserId: "9",
      restaurantId: "rest-1",
      action: "update_menu_availability",
      limit: 50,
      offset: 0,
    });
  });

  it.each([1, 2, 3, 4, 5])(
    "is admin-only: rejects role %i without reading logs",
    async (role) => {
      auth.role = role;
      const response = await getAuditLogs();

      expect(response.status).toBe(403);
      expect(service.list).not.toHaveBeenCalled();
    },
  );

  it("accepts non-numeric actor ids (user ids are text)", async () => {
    const response = await getAuditLogs("?actorId=owner");

    expect(response.status).toBe(200);
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "owner" }),
    );
  });
});

describe("one shop's audit trail", () => {
  it("serves an owner their own shop with parsed filters", async () => {
    auth.role = 1;
    auth.restaurantId = "rest-1";
    const response = await getAuditLogs(
      "restaurants/rest-1?category=menu&page=2&limit=10&from=1000&to=2000",
    );

    expect(response.status).toBe(200);
    expect(service.listForRestaurant).toHaveBeenCalledWith("rest-1", {
      category: "menu",
      page: 2,
      limit: 10,
      from: 1000,
      to: 2000,
    });
  });

  it("refuses an owner another shop's trail", async () => {
    auth.role = 1;
    auth.restaurantId = "rest-1";
    const response = await getAuditLogs("restaurants/rest-2");

    expect(response.status).toBe(403);
    expect(service.listForRestaurant).not.toHaveBeenCalled();
  });

  it.each([2, 3, 4, 5])(
    "refuses role %i even in its own shop",
    async (role) => {
      auth.role = role;
      auth.restaurantId = "rest-1";
      const response = await getAuditLogs("restaurants/rest-1");

      expect(response.status).toBe(403);
      expect(service.listForRestaurant).not.toHaveBeenCalled();
    },
  );

  it("lets an admin open any shop", async () => {
    const response = await getAuditLogs("restaurants/rest-2");

    expect(response.status).toBe(200);
    expect(service.listForRestaurant).toHaveBeenCalledWith(
      "rest-2",
      expect.objectContaining({ page: 1 }),
    );
  });
});
