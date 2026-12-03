import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    reportService: {
      generateShiftReport: vi.fn(),
      getDailyReport: vi.fn(),
      getRegisterUsageStats: vi.fn(),
    },
    reportServiceCtor: vi.fn(),
    tenantAccess: {
      requireRegister: vi.fn(),
      requireShift: vi.fn(),
    },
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

vi.mock("../services/ReportService", () => ({
  ReportService: vi.fn(function ReportService(...args: unknown[]) {
    mocks.reportServiceCtor(...args);
    return mocks.reportService;
  }),
}));

vi.mock("../services/PosTenantAccessService", () => ({
  PosTenantAccessService: vi.fn(function PosTenantAccessService() {
    return mocks.tenantAccess;
  }),
}));

import routes from "./reports";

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

function request(path: string) {
  return routes.request(path, undefined, { DB: { binding: "db" } } as never);
}

async function json(response: Response) {
  return (await response.json()) as {
    success: boolean;
    data?: Record<string, unknown>;
    error?: { code?: string; message?: string; details?: unknown };
  };
}

const dailyReport = {
  date: "2026-06-07",
  summary: {
    totalOrders: 5,
    totalSales: 1200,
    totalTax: 60,
    totalDiscounts: 20,
    totalRefunds: 1,
    totalRefundAmount: 100,
    netSales: 1140,
  },
};

describe("POS report routes", () => {
  let dateNowSpy: ReturnType<typeof vi.spyOn> | undefined;

  afterEach(() => {
    dateNowSpy?.mockRestore();
    dateNowSpy = undefined;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(1710000000000);
    mocks.user = {
      id: "user-10",
      username: "owner",
      role: 1,
      restaurantId: "restaurant-1",
    };
    mocks.reportService.getDailyReport.mockResolvedValue({
      success: true,
      data: dailyReport,
    });
    mocks.reportService.getRegisterUsageStats.mockResolvedValue({
      success: true,
      data: { registers: [{ id: "register-1", totalSales: 900 }] },
    });
    mocks.reportService.generateShiftReport.mockResolvedValue({
      success: true,
      data: { shiftId: "550e8400-e29b-41d4-a716-446655440000" },
    });
    mocks.tenantAccess.requireShift.mockResolvedValue(undefined);
    mocks.tenantAccess.requireRegister.mockResolvedValue(undefined);
  });

  it.each([2, 3, 5])("rejects role %i from the daily report", async (role) => {
    mocks.user = { ...mocks.user, role };

    const response = await request("/daily");

    expect(response.status).toBe(403);
    expect(mocks.reportService.getDailyReport).not.toHaveBeenCalled();
  });

  it.each([2, 3, 4, 5])(
    "rejects role %i from register usage stats and exports",
    async (role) => {
      mocks.user = { ...mocks.user, role };

      const responses = await Promise.all([
        request("/register-usage"),
        request("/export?type=daily&startDate=2026-06-01"),
      ]);

      expect(responses.map((r) => r.status)).toEqual([403, 403]);
      expect(mocks.reportService.getRegisterUsageStats).not.toHaveBeenCalled();
      expect(mocks.reportService.getDailyReport).not.toHaveBeenCalled();
    },
  );

  it("lets the service choose the restaurant business day when date is omitted", async () => {
    const response = await request("/daily");
    expect(response.status).toBe(200);
    expect(mocks.reportService.getDailyReport).toHaveBeenCalledWith(
      "restaurant-1",
      undefined,
    );
  });

  it("returns daily reports for the owner restaurant or explicit admin restaurant", async () => {
    let response = await request("/daily?date=2026-06-07");
    let body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.reportServiceCtor).toHaveBeenCalledWith({ binding: "db" });
    expect(mocks.reportService.getDailyReport).toHaveBeenCalledWith(
      "restaurant-1",
      "2026-06-07",
    );
    expect(body).toEqual({ success: true, data: dailyReport });

    mocks.user = {
      id: "user-1",
      username: "admin",
      role: 0,
      restaurantId: undefined,
    };
    response = await request(
      "/daily?restaurantId=restaurant-2&date=2026-06-07",
    );
    body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.reportService.getDailyReport).toHaveBeenLastCalledWith(
      "restaurant-2",
      "2026-06-07",
    );
    expect(body.success).toBe(true);
  });

  it("rejects invalid daily report scope, missing restaurant, and service failures", async () => {
    let response = await request(
      "/daily?restaurantId=restaurant-2&date=2026-06-07",
    );
    let body = await json(response);

    expect(response.status).toBe(403);
    expect(body.error?.code).toBe("FORBIDDEN");
    expect(mocks.reportService.getDailyReport).not.toHaveBeenCalled();

    mocks.user = {
      id: "user-1",
      username: "admin",
      role: 0,
      restaurantId: undefined,
    };
    response = await request("/daily?date=2026-06-07");
    body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.code).toBe("BAD_REQUEST");

    mocks.user.restaurantId = "restaurant-1";
    mocks.reportService.getDailyReport.mockResolvedValueOnce({
      success: false,
      error: "daily unavailable",
    });
    response = await request("/daily?date=2026-06-07");
    body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("daily unavailable");
  });

  it("limits a cashier's daily report to their own restaurant", async () => {
    mocks.user = {
      id: "cashier-10",
      username: "cashier",
      role: 4,
      restaurantId: "restaurant-1",
    };

    const own = await request(
      "/daily?restaurantId=restaurant-1&date=2026-06-07",
    );
    expect(own.status).toBe(200);
    expect(mocks.reportService.getDailyReport).toHaveBeenCalledWith(
      "restaurant-1",
      "2026-06-07",
    );

    vi.mocked(mocks.reportService.getDailyReport).mockClear();
    const other = await request(
      "/daily?restaurantId=restaurant-2&date=2026-06-07",
    );
    expect(other.status).toBe(403);
    expect(mocks.reportService.getDailyReport).not.toHaveBeenCalled();

    const implicit = await request("/daily?date=2026-06-07");
    expect(implicit.status).toBe(200);
    expect(mocks.reportService.getDailyReport).toHaveBeenCalledWith(
      "restaurant-1",
      "2026-06-07",
    );
  });

  // registerId narrows the report to one till; the restaurant check above
  // does not prove that till is in the caller's restaurant.
  it("checks register ownership before a register-scoped daily report", async () => {
    const registerId = "550e8400-e29b-41d4-a716-446655440031";
    mocks.tenantAccess.requireRegister.mockRejectedValueOnce(
      new ApiError("FORBIDDEN", "只能存取自己餐廳的收銀機", 403),
    );

    let response = await request(
      `/daily?date=2026-06-07&registerId=${registerId}`,
    );

    expect(response.status).toBe(403);
    expect(mocks.tenantAccess.requireRegister).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "restaurant-1" }),
      registerId,
    );
    expect(mocks.reportService.getDailyReport).not.toHaveBeenCalled();

    response = await request(`/daily?date=2026-06-07&registerId=${registerId}`);

    expect(response.status).toBe(200);
    expect(mocks.reportService.getDailyReport).toHaveBeenCalledWith(
      "restaurant-1",
      "2026-06-07",
      registerId,
    );
  });

  it("rejects an explicit restaurant when a cashier has no restaurant", async () => {
    mocks.user = {
      id: "cashier-without-restaurant",
      username: "cashier",
      role: 4,
      restaurantId: undefined,
    };

    const response = await request(
      "/daily?restaurantId=undefined&date=2026-06-07",
    );

    expect(response.status).toBe(403);
    expect(mocks.reportService.getDailyReport).not.toHaveBeenCalled();
  });

  it("returns register usage stats with default and explicit periods", async () => {
    let response = await request("/register-usage");
    let body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.reportService.getRegisterUsageStats).toHaveBeenCalledWith(
      "restaurant-1",
      "day",
    );
    expect(body.data).toEqual({
      registers: [{ id: "register-1", totalSales: 900 }],
    });

    response = await request(
      "/register-usage?restaurantId=restaurant-1&period=month",
    );
    body = await json(response);
    expect(response.status).toBe(200);
    expect(mocks.reportService.getRegisterUsageStats).toHaveBeenLastCalledWith(
      "restaurant-1",
      "month",
    );
    expect(body.success).toBe(true);
  });

  it("rejects invalid register usage scope and service failures", async () => {
    let response = await request("/register-usage?restaurantId=restaurant-2");
    let body = await json(response);

    expect(response.status).toBe(403);
    expect(body.error?.code).toBe("FORBIDDEN");

    mocks.reportService.getRegisterUsageStats.mockResolvedValueOnce({
      success: false,
      error: "usage unavailable",
    });
    response = await request("/register-usage");
    body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("usage unavailable");
  });

  it("exports daily reports as JSON and CSV", async () => {
    let response = await request(
      "/export?type=daily&format=json&startDate=2026-06-07",
    );
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.reportService.getDailyReport).toHaveBeenCalledWith(
      "restaurant-1",
      "2026-06-07",
    );
    expect(body).toEqual({ success: true, data: dailyReport });

    response = await request(
      "/export?type=daily&format=csv&startDate=2026-06-07",
    );
    const csv = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/csv");
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="daily-report-1710000000000.csv"',
    );
    expect(csv).toContain("2026-06-07,5,1200,60,20,1,100,1140");
  });

  /**
   * 這個匯出分支只吃 shiftId，handler 上面算出來的 finalRestaurantId 在這裡
   * 完全沒被用到，所以餐廳範圍檢查對它無效。班次歸屬得靠 requireShift 另外查。
   * 舊版這裡是「隨便給一個 shiftId 也回 200」，等於把漏洞釘成綠燈。
   */
  it("refuses to export a shift report the caller's restaurant does not own", async () => {
    const shiftId = "550e8400-e29b-41d4-a716-446655440000";
    mocks.tenantAccess.requireShift.mockRejectedValueOnce(
      new ApiError("FORBIDDEN", "只能存取自己餐廳的班次", 403),
    );

    const response = await request(`/export?type=shift&shiftId=${shiftId}`);
    const body = await json(response);

    expect(response.status).toBe(403);
    expect(body.error?.code).toBe("FORBIDDEN");
    // 報表服務本身不做歸屬檢查，所以這裡必須是「根本沒被呼叫」，
    // 而不是「呼叫了但結果沒外流」。
    expect(mocks.reportService.generateShiftReport).not.toHaveBeenCalled();
  });

  it("exports a shift report only after the ownership guard passes", async () => {
    const shiftId = "550e8400-e29b-41d4-a716-446655440000";
    const response = await request(`/export?type=shift&shiftId=${shiftId}`);
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(mocks.tenantAccess.requireShift).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantId: "restaurant-1" }),
      shiftId,
    );
    expect(mocks.reportService.generateShiftReport).toHaveBeenCalledWith(
      shiftId,
    );
    expect(body.data).toEqual({ shiftId });
  });

  it("exports register usage reports, and returns PDF not implemented", async () => {
    let response = await request("/export?type=register-usage");
    let body = await json(response);
    expect(response.status).toBe(200);
    expect(mocks.reportService.getRegisterUsageStats).toHaveBeenCalledWith(
      "restaurant-1",
      "day",
    );
    expect(body.success).toBe(true);

    response = await request("/export?type=register-usage&format=pdf");
    body = await json(response);
    expect(response.status).toBe(501);
    expect(body.success).toBe(false);
  });

  it("validates export-specific required inputs and service errors", async () => {
    let response = await request("/export?type=daily");
    let body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.code).toBe("BAD_REQUEST");

    response = await request("/export?type=shift");
    body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.code).toBe("BAD_REQUEST");

    mocks.reportService.getDailyReport.mockResolvedValueOnce({
      success: false,
      error: "export failed",
    });
    response = await request(
      "/export?type=daily&format=json&startDate=2026-06-07",
    );
    body = await json(response);
    expect(response.status).toBe(400);
    expect(body.error?.message).toBe("export failed");
  });
});
