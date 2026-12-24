import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "../../../middleware/auth";

const auth = vi.hoisted(() => ({
  user: {
    id: "user-7",
    username: "owner",
    role: 1,
    restaurantId: "rest-1",
  } as AuthUser,
}));

vi.mock("../../../middleware/auth", () => ({
  authMiddleware: vi.fn(async (c, next) => {
    c.set("user", auth.user);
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

vi.mock("../../../middleware/moduleGate", () => ({
  moduleGate: vi.fn(
    () => async (_c: unknown, next: () => Promise<void>) => next(),
  ),
}));

// What gets recorded is covered against real D1 in
// __tests__/integration/audit-coverage.real.integration.test.ts.
vi.mock("../../../shared/utils/audited-change", () => ({
  auditedEvent: vi.fn(),
  auditedRowChange: (_c: unknown, _spec: unknown, run: () => unknown) => run(),
}));
vi.mock("@makanmasak/database", () => ({
  AUDIT_ACTIONS: {},
  tables: {},
  USER_ROLES: {
    ADMIN: 0,
    OWNER: 1,
    CHEF: 2,
    SERVICE: 3,
    CASHIER: 4,
  },
}));

const serviceFns = vi.hoisted(() => ({
  getRestaurantTables: vi.fn(),
  getTableById: vi.fn(),
  validateTableAccess: vi.fn(),
  validateRestaurantAccess: vi.fn(),
  createTable: vi.fn(),
  updateTable: vi.fn(),
  deleteTable: vi.fn(),
  occupyTable: vi.fn(),
  releaseTable: vi.fn(),
  markTableCleaned: vi.fn(),
  broadcastStatusUpdate: vi.fn(),
  regenerateQRCode: vi.fn(),
  prepareQRCodeRotation: vi.fn(),
  activateQRCodeRotation: vi.fn(),
  discardQRCodeRotation: vi.fn(),
  generateBulkQRCodes: vi.fn(),
  getAvailableTables: vi.fn(),
  getTableStats: vi.fn(),
  getTableByQRCode: vi.fn(),
  getPublicTableInfo: vi.fn(),
  resolveOrderIdentity: vi.fn(),
}));

vi.mock("../services/TablesService", () => ({
  TablesService: class {
    getRestaurantTables = serviceFns.getRestaurantTables;
    getTableById = serviceFns.getTableById;
    validateTableAccess = serviceFns.validateTableAccess;
    validateRestaurantAccess = serviceFns.validateRestaurantAccess;
    createTable = serviceFns.createTable;
    updateTable = serviceFns.updateTable;
    deleteTable = serviceFns.deleteTable;
    occupyTable = serviceFns.occupyTable;
    releaseTable = serviceFns.releaseTable;
    markTableCleaned = serviceFns.markTableCleaned;
    broadcastStatusUpdate = serviceFns.broadcastStatusUpdate;
    regenerateQRCode = serviceFns.regenerateQRCode;
    prepareQRCodeRotation = serviceFns.prepareQRCodeRotation;
    activateQRCodeRotation = serviceFns.activateQRCodeRotation;
    discardQRCodeRotation = serviceFns.discardQRCodeRotation;
    generateBulkQRCodes = serviceFns.generateBulkQRCodes;
    getAvailableTables = serviceFns.getAvailableTables;
    getTableStats = serviceFns.getTableStats;
    getTableByQRCode = serviceFns.getTableByQRCode;
    getPublicTableInfo = serviceFns.getPublicTableInfo;
  },
}));

vi.mock("../../../shared/services/order-identity", () => ({
  resolveOrderIdentity: vi.fn((...args: unknown[]) =>
    serviceFns.resolveOrderIdentity(...args),
  ),
}));

import routes from "./index";
import { ApiError } from "../../../shared/utils/api-error";

routes.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(
      { success: false, error: { code: err.code, message: err.message } },
      err.status as 400 | 401 | 403 | 404 | 409,
    );
  }

  return c.json({ success: false, error: { message: String(err) } }, 500);
});

function request(path: string, method = "GET", body?: unknown) {
  return routes.request(
    path,
    {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers:
        body === undefined ? undefined : { "Content-Type": "application/json" },
    },
    { DB: {}, CACHE_KV: {} } as never,
  );
}

const table = {
  id: 11,
  restaurantId: "rest-1",
  number: "A1",
  name: "Window",
  capacity: 4,
  isOccupied: false,
};

function createBody(overrides: Record<string, unknown> = {}) {
  return {
    restaurantId: "rest-1",
    number: "A1",
    name: "Window",
    capacity: 4,
    location: "Main room",
    floor: 1,
    section: "A",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = {
    id: "user-7",
    username: "owner",
    role: 1,
    restaurantId: "rest-1",
  };

  serviceFns.getRestaurantTables.mockResolvedValue({
    tables: [table],
    pagination: { page: 2, limit: 5, total: 1 },
  });
  serviceFns.getTableById.mockResolvedValue(table);
  // The same rule TablesService.validateTableAccess / validateRestaurantAccess
  // apply, so the routes' tenant checks are exercised with the arguments they
  // really pass rather than answered "yes" whatever those arguments are.
  serviceFns.validateTableAccess.mockImplementation(
    (row: { restaurantId: string }, userRestaurantId: string, isAdmin) =>
      isAdmin || row.restaurantId === userRestaurantId,
  );
  serviceFns.validateRestaurantAccess.mockImplementation(
    (restaurantId: string | undefined, userRestaurantId: string, isAdmin) =>
      isAdmin || (!!restaurantId && restaurantId === userRestaurantId),
  );
  serviceFns.createTable.mockResolvedValue(table);
  serviceFns.updateTable.mockResolvedValue({ ...table, name: "Updated" });
  serviceFns.deleteTable.mockResolvedValue(true);
  serviceFns.occupyTable.mockResolvedValue(true);
  serviceFns.releaseTable.mockResolvedValue(true);
  serviceFns.markTableCleaned.mockResolvedValue(true);
  serviceFns.regenerateQRCode.mockResolvedValue({
    success: true,
    qrCode: "qr-new",
  });
  serviceFns.prepareQRCodeRotation.mockResolvedValue({
    success: true,
    qrCode: "qr-next",
  });
  serviceFns.activateQRCodeRotation.mockResolvedValue({
    success: true,
    qrCode: "qr-next",
  });
  serviceFns.discardQRCodeRotation.mockResolvedValue({ success: true });
  serviceFns.generateBulkQRCodes.mockResolvedValue({
    success: true,
    qrCodes: [{ tableId: 11, qrCode: "qr-11" }],
  });
  serviceFns.getAvailableTables.mockResolvedValue([table]);
  serviceFns.getTableStats.mockResolvedValue({ totalTables: 1 });
  serviceFns.getTableByQRCode.mockResolvedValue(table);
  serviceFns.getPublicTableInfo.mockReturnValue({
    id: 11,
    number: "A1",
    capacity: 4,
  });
  serviceFns.resolveOrderIdentity.mockResolvedValue({
    id: 42,
    publicId: "018f0000-0000-7000-8000-000000000042",
    orderNumber: "ORD-42",
    restaurantId: "rest-1",
  });
});

describe("tables routes", () => {
  it("lists tables with admin filters and owner restaurant scoping", async () => {
    auth.user = { id: "user-1", username: "admin", role: 0 };

    let response = await request(
      "/?restaurantId=rest-2&floor=2&isOccupied=false&page=2&limit=5",
    );

    expect(response.status).toBe(200);
    expect(serviceFns.getRestaurantTables).toHaveBeenCalledWith("rest-2", {
      floor: 2,
      isOccupied: false,
      page: 2,
      limit: 5,
    });

    auth.user = {
      id: "user-7",
      username: "owner",
      role: 1,
      restaurantId: "rest-1",
    };
    response = await request("/?restaurantId=rest-2&section=A");

    expect(response.status).toBe(200);
    expect(serviceFns.getRestaurantTables).toHaveBeenLastCalledWith("rest-1", {
      section: "A",
      page: 1,
      limit: 20,
    });

    auth.user = { id: "user-8", username: "owner", role: 1 };
    response = await request("/");
    expect(response.status).toBe(400);
  });

  it("gets table details and rejects missing or unauthorized tables", async () => {
    let response = await request("/11");

    expect(response.status).toBe(200);
    expect(serviceFns.getTableById).toHaveBeenCalledWith(11);

    serviceFns.getTableById.mockResolvedValueOnce(null);
    response = await request("/11");
    expect(response.status).toBe(404);

    serviceFns.validateTableAccess.mockReturnValueOnce(false);
    response = await request("/11");
    expect(response.status).toBe(403);
  });

  it("creates, updates, and deletes tables after access checks", async () => {
    let response = await request("/", "POST", createBody());

    expect(response.status).toBe(201);
    expect(serviceFns.createTable).toHaveBeenCalledWith({
      ...createBody(),
      isReservable: true,
    });

    response = await request("/11", "PUT", { name: "Updated" });
    expect(response.status).toBe(200);
    expect(serviceFns.updateTable).toHaveBeenCalledWith(11, {
      name: "Updated",
    });

    response = await request("/11", "DELETE");
    expect(response.status).toBe(200);
    expect(serviceFns.deleteTable).toHaveBeenCalledWith(11);

    serviceFns.getTableById.mockResolvedValueOnce({
      ...table,
      isOccupied: true,
    });
    response = await request("/11", "DELETE");
    expect(response.status).toBe(400);
    expect(serviceFns.deleteTable).toHaveBeenCalledTimes(1);

    serviceFns.getTableById.mockResolvedValueOnce({
      ...table,
      currentOrderId: "order-1",
    });
    response = await request("/11", "DELETE");
    expect(response.status).toBe(400);
    expect(serviceFns.deleteTable).toHaveBeenCalledTimes(1);

    serviceFns.validateRestaurantAccess.mockReturnValueOnce(false);
    response = await request(
      "/",
      "POST",
      createBody({ restaurantId: "other" }),
    );
    expect(response.status).toBe(403);

    serviceFns.deleteTable.mockResolvedValueOnce(false);
    response = await request("/11", "DELETE");
    expect(response.status).toBe(400);
  });

  it("passes validated seat mode configuration to table creation", async () => {
    const response = await request(
      "/",
      "POST",
      createBody({
        qrMode: "seat",
        seatCount: 4,
        seatNumberingStyle: "alphabetic",
      }),
    );

    expect(response.status).toBe(201);
    expect(serviceFns.createTable).toHaveBeenCalledWith(
      expect.objectContaining({
        qrMode: "seat",
        seatCount: 4,
        seatNumberingStyle: "alphabetic",
      }),
    );
  });

  it("creates table mode tables when the admin UI sends zero seat count", async () => {
    const body = createBody({
      qrMode: "table",
      seatCount: 0,
      seatNumberingStyle: "numeric",
    });

    const response = await request("/", "POST", body);

    expect(response.status).toBe(201);
    expect(serviceFns.createTable).toHaveBeenCalledWith({
      ...body,
      isReservable: true,
    });
  });

  it("rejects zero seat count in seat mode", async () => {
    const response = await request(
      "/",
      "POST",
      createBody({
        qrMode: "seat",
        seatCount: 0,
        seatNumberingStyle: "numeric",
      }),
    );

    expect(response.status).toBe(400);
    expect(serviceFns.createTable).not.toHaveBeenCalled();
  });

  it("rejects inconsistent table and seat capacities", async () => {
    const response = await request(
      "/",
      "POST",
      createBody({
        capacity: 4,
        qrMode: "seat",
        seatCount: 5,
        seatNumberingStyle: "numeric",
      }),
    );

    expect(response.status).toBe(400);
    expect(serviceFns.createTable).not.toHaveBeenCalled();
  });

  it("occupies, releases, and cleans tables with state validation", async () => {
    let response = await request("/11/occupy", "POST", {
      orderId: 42,
      occupiedBy: "Amy",
      estimatedMinutes: 45,
    });

    expect(response.status).toBe(200);
    expect(serviceFns.occupyTable).toHaveBeenCalledWith(11, 42, "Amy", 45);
    expect(serviceFns.broadcastStatusUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 11 }),
      "occupied",
    );
    expect(serviceFns.resolveOrderIdentity).toHaveBeenCalledWith(
      expect.any(Object),
      42,
      { restaurantId: "rest-1" },
    );

    serviceFns.getTableById.mockResolvedValueOnce({
      ...table,
      isOccupied: true,
    });
    serviceFns.occupyTable.mockResolvedValueOnce(false);
    response = await request("/11/occupy", "POST", { orderId: 42 });
    expect(response.status).toBe(400);
    expect(serviceFns.occupyTable).toHaveBeenLastCalledWith(
      11,
      42,
      undefined,
      undefined,
    );

    response = await request("/11/release", "POST");
    expect(response.status).toBe(200);
    expect(serviceFns.releaseTable).toHaveBeenCalledWith(11);
    expect(serviceFns.broadcastStatusUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 11 }),
      "available",
    );

    response = await request("/11/clean", "POST", { notes: "ready" });
    expect(response.status).toBe(200);
    expect(serviceFns.markTableCleaned).toHaveBeenCalledWith(11, "ready");

    serviceFns.broadcastStatusUpdate.mockClear();
    serviceFns.releaseTable.mockResolvedValueOnce(false);
    response = await request("/11/release", "POST");
    expect(response.status).toBe(400);
    expect(serviceFns.broadcastStatusUpdate).not.toHaveBeenCalled();
  });

  it("occupies tables with public order ids", async () => {
    const response = await request("/11/occupy", "POST", {
      orderId: "018f0000-0000-7000-8000-000000000042",
      occupiedBy: "Amy",
    });

    expect(response.status).toBe(200);
    expect(serviceFns.resolveOrderIdentity).toHaveBeenCalledWith(
      expect.any(Object),
      "018f0000-0000-7000-8000-000000000042",
      { restaurantId: "rest-1" },
    );
    expect(serviceFns.occupyTable).toHaveBeenCalledWith(
      11,
      42,
      "Amy",
      undefined,
    );
  });

  it("occupies tables manually without an order id", async () => {
    const response = await request("/11/occupy", "POST", {
      occupiedBy: "manual",
    });

    expect(response.status).toBe(200);
    // No order to resolve — the lookup must be skipped entirely, not called with a placeholder
    expect(serviceFns.resolveOrderIdentity).not.toHaveBeenCalled();
    expect(serviceFns.occupyTable).toHaveBeenCalledWith(
      11,
      null,
      "manual",
      undefined,
    );
  });

  it("rejects a zero order id instead of treating it as absent", async () => {
    const response = await request("/11/occupy", "POST", { orderId: 0 });

    expect(response.status).toBe(400);
    expect(serviceFns.occupyTable).not.toHaveBeenCalled();
  });

  it("regenerates single and bulk QR codes", async () => {
    let response = await request("/11/regenerate-qr", "POST", {
      customData: { campaign: "summer" },
    });

    expect(response.status).toBe(200);
    expect(serviceFns.regenerateQRCode).toHaveBeenCalledWith(11, {
      campaign: "summer",
    });

    serviceFns.regenerateQRCode.mockResolvedValueOnce({
      success: false,
      error: "qr failed",
    });
    response = await request("/11/regenerate-qr", "POST", {});
    expect(response.status).toBe(400);

    response = await request("/bulk-qr", "POST", {
      restaurantId: "rest-1",
      tableIds: [11],
      options: { size: "large", format: "svg", includeTableInfo: true },
    });

    expect(response.status).toBe(200);
    expect(serviceFns.generateBulkQRCodes).toHaveBeenCalledWith(
      "rest-1",
      [11],
      { size: "large", format: "svg", includeTableInfo: true },
    );

    serviceFns.generateBulkQRCodes.mockResolvedValueOnce({
      success: false,
      error: "bulk failed",
    });
    response = await request("/bulk-qr", "POST", {
      restaurantId: "rest-1",
      tableIds: [11],
    });
    expect(response.status).toBe(400);
  });

  it("returns available tables and table stats from static routes", async () => {
    let response = await request("/available?restaurantId=rest-1&capacity=4");

    expect(response.status).toBe(200);
    expect(serviceFns.getAvailableTables).toHaveBeenCalledWith("rest-1", 4);

    response = await request("/stats?restaurantId=rest-1");

    expect(response.status).toBe(200);
    expect(serviceFns.getTableStats).toHaveBeenCalledWith("rest-1");

    serviceFns.validateRestaurantAccess.mockReturnValueOnce(false);
    response = await request("/available?restaurantId=other");
    expect(response.status).toBe(403);
  });

  it.each([
    ["GET", "/11", undefined],
    ["PUT", "/11", { name: "Mine now" }],
    ["DELETE", "/11", undefined],
    ["POST", "/11/occupy", { occupiedBy: "Amy" }],
    ["POST", "/11/release", {}],
    ["POST", "/11/clean", {}],
    ["POST", "/11/regenerate-qr", {}],
    ["POST", "/11/qr/prepare", undefined],
    ["POST", "/11/qr/activate", undefined],
    ["POST", "/11/qr/discard", undefined],
  ] as const)(
    "refuses an owner touching another restaurant's table: %s %s",
    async (method, path, body) => {
      serviceFns.getTableById.mockResolvedValue({
        ...table,
        restaurantId: "rest-2",
      });

      const response = await request(path, method, body);

      expect(response.status).toBe(403);
      expect(serviceFns.validateTableAccess).toHaveBeenCalledWith(
        expect.objectContaining({ restaurantId: "rest-2" }),
        "rest-1",
        false,
      );
      for (const write of [
        serviceFns.updateTable,
        serviceFns.deleteTable,
        serviceFns.occupyTable,
        serviceFns.releaseTable,
        serviceFns.markTableCleaned,
        serviceFns.regenerateQRCode,
        serviceFns.prepareQRCodeRotation,
        serviceFns.activateQRCodeRotation,
        serviceFns.discardQRCodeRotation,
        serviceFns.broadcastStatusUpdate,
      ]) {
        expect(write).not.toHaveBeenCalled();
      }
    },
  );

  it("refuses an owner bulk-generating QR codes for another restaurant", async () => {
    const response = await request("/bulk-qr", "POST", {
      restaurantId: "rest-2",
      tableIds: [11],
    });

    expect(response.status).toBe(403);
    expect(serviceFns.generateBulkQRCodes).not.toHaveBeenCalled();
  });

  it("lets a platform admin read another restaurant's table", async () => {
    auth.user = { id: "user-1", username: "admin", role: 0 };
    serviceFns.getTableById.mockResolvedValue({
      ...table,
      restaurantId: "rest-2",
    });

    const response = await request("/11");

    expect(response.status).toBe(200);
    expect(serviceFns.validateTableAccess).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "rest-2" }),
      "",
      true,
    );
  });

  it("prepares, activates and discards a table QR rotation", async () => {
    let response = await request("/11/qr/prepare", "POST");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: { qrCode: "qr-next" },
    });
    expect(serviceFns.prepareQRCodeRotation).toHaveBeenCalledWith(11);

    response = await request("/11/qr/activate", "POST");
    expect(response.status).toBe(200);
    expect(serviceFns.activateQRCodeRotation).toHaveBeenCalledWith(11);

    response = await request("/11/qr/discard", "POST");
    expect(response.status).toBe(200);
    expect(serviceFns.discardQRCodeRotation).toHaveBeenCalledWith(11);

    serviceFns.activateQRCodeRotation.mockResolvedValueOnce({
      success: false,
      error: "nothing prepared",
    });
    response = await request("/11/qr/activate", "POST");
    expect(response.status).toBe(400);
  });

  it.each([2, 3, 4, 5])(
    "rejects role %i from table setup, QR and stats routes",
    async (role) => {
      auth.user = { ...auth.user, role };

      const responses = await Promise.all([
        request("/", "POST", createBody()),
        request("/5", "PUT", { tableNumber: "B2" }),
        request("/5", "DELETE"),
        request("/5/regenerate-qr", "POST"),
        request("/stats"),
        request("/5/qr/prepare", "POST"),
        request("/5/qr/activate", "POST"),
        request("/5/qr/discard", "POST"),
        request("/bulk-qr", "POST", { restaurantId: "rest-1", tableIds: [5] }),
      ]);

      expect(responses.map((r) => r.status)).toEqual([
        403, 403, 403, 403, 403, 403, 403, 403, 403,
      ]);
      expect(serviceFns.prepareQRCodeRotation).not.toHaveBeenCalled();
      expect(serviceFns.activateQRCodeRotation).not.toHaveBeenCalled();
      expect(serviceFns.discardQRCodeRotation).not.toHaveBeenCalled();
      expect(serviceFns.generateBulkQRCodes).not.toHaveBeenCalled();
      expect(serviceFns.createTable).not.toHaveBeenCalled();
      expect(serviceFns.updateTable).not.toHaveBeenCalled();
      expect(serviceFns.deleteTable).not.toHaveBeenCalled();
      expect(serviceFns.regenerateQRCode).not.toHaveBeenCalled();
      expect(serviceFns.getTableStats).not.toHaveBeenCalled();
    },
  );

  it.each([2, 5])("rejects role %i from seating guests", async (role) => {
    auth.user = { ...auth.user, role };

    const responses = await Promise.all([
      request("/5/occupy", "POST", {}),
      request("/5/release", "POST", {}),
      request("/5/clean", "POST", {}),
      request("/available"),
    ]);

    expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403]);
    expect(serviceFns.occupyTable).not.toHaveBeenCalled();
    expect(serviceFns.releaseTable).not.toHaveBeenCalled();
    expect(serviceFns.markTableCleaned).not.toHaveBeenCalled();
    expect(serviceFns.getAvailableTables).not.toHaveBeenCalled();
  });

  it("keeps a cashier from marking a table cleaned", async () => {
    auth.user = { ...auth.user, role: 4 };

    const response = await request("/5/clean", "POST", {});

    expect(response.status).toBe(403);
    expect(serviceFns.markTableCleaned).not.toHaveBeenCalled();
  });

  it("rejects a customer token from staff table reads", async () => {
    auth.user = { ...auth.user, role: 5 };

    const responses = await Promise.all([request("/"), request("/5")]);

    expect(responses.map((r) => r.status)).toEqual([403, 403]);
    expect(serviceFns.getRestaurantTables).not.toHaveBeenCalled();
    expect(serviceFns.getTableById).not.toHaveBeenCalled();
  });

  it("returns public table information by QR code", async () => {
    let response = await request("/qr/qr%2011");

    expect(response.status).toBe(200);
    expect(serviceFns.getTableByQRCode).toHaveBeenCalledWith("qr 11");
    expect(serviceFns.getPublicTableInfo).toHaveBeenCalledWith(table);

    serviceFns.getTableByQRCode.mockResolvedValueOnce(null);
    response = await request("/qr/missing");
    expect(response.status).toBe(404);
  });
});
