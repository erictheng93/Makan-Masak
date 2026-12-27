import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const loggerFns = vi.hoisted(() => ({
  info: vi.fn(),
  debug: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock("../../core/monitoring", () => ({
  ConsoleLogger: vi.fn(function ConsoleLogger() {
    return loggerFns;
  }),
}));

vi.mock("./routes", () => {
  const routes = new Hono();
  routes.get("/probe", (c) => c.json({ success: true, feature: "menu" }));
  return { default: routes };
});

describe("menu feature module", () => {
  // On a cold transform cache the first import of ./index pulls in
  // @makanmasak/database and @makanmasak/shared-types and can take well over
  // the 10s test timeout (#211). Pay it here under the hook's own budget; the
  // in-body import then returns the cached module.
  beforeAll(async () => {
    await import("./index");
  }, 60_000);

  // The body installs fake timers and a Date.now spy and only undoes them on
  // the happy path; a failing assertion must not leak a frozen clock.
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("initializes metadata, health, diagnostics, routes, and cleanup exports", async () => {
    // Import before installing fake timers: under fake timers a slow load
    // would stall unrecoverably. The clock only needs to be frozen for the
    // assertions below, not for module loading.
    const menuFeature = await import("./index");

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-08T08:30:00.000Z"));

    const module = new menuFeature.MenuModule();
    expect(module.name).toBe("menu");
    expect(module.version).toBe("1.0.0");
    expect(loggerFns.info).toHaveBeenCalledWith("menu module initialized", {
      version: "1.0.0",
    });

    const probeResponse = await module.routes.request("/probe");
    await expect(probeResponse.json()).resolves.toEqual({
      success: true,
      feature: "menu",
    });
    const missingResponse = await module.routes.request("/missing");
    expect(missingResponse.status).toBe(404);
    expect(module.getHealthStatus()).toMatchObject({
      name: "menu",
      version: "1.0.0",
      status: "healthy",
      timestamp: "2026-06-08T08:30:00.000Z",
      features: {
        menuManagement: true,
        analytics: true,
        performanceMonitoring: true,
      },
      supportedFeatures: {
        menuItems: { creation: true, seoOptimization: true },
        caching: { menuCaching: true, searchCaching: false },
      },
      dependencies: {
        monitoring: "ConsoleLogger",
      },
    });
    expect(module.getStatistics()).toMatchObject({
      name: "menu",
      version: "1.0.0",
    });
    expect(module.getConfiguration()).toMatchObject({
      name: "menu",
      settings: {
        caching: { menuTtl: 1800, popularTtl: 600 },
        limits: { maxBulkOperations: 100 },
      },
    });
    await module.cleanup();
    expect(loggerFns.info).toHaveBeenCalledWith("menu module cleaning up");

    const first = menuFeature.createMenuModule();
    const second = menuFeature.createMenuModule();
    expect(second).toBe(first);
    expect(menuFeature.default.routes).toBe(first.routes);
    expect(menuFeature.default.getHealthStatus()).toMatchObject({
      name: "menu",
    });
    expect(menuFeature.default.getStatistics()).toMatchObject({
      name: "menu",
    });
    expect(menuFeature.default.getConfiguration()).toMatchObject({
      name: "menu",
    });
    await menuFeature.default.cleanup();

    vi.useRealTimers();
  }, 30000);
});
