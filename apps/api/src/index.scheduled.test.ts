import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Env } from "./types/env";

const mocks = vi.hoisted(() => ({
  sweep: vi.fn(),
  overdue: vi.fn(),
  reconcile: vi.fn(),
  systemError: vi.fn(),
}));

vi.mock("./app-factory", () => ({ createApp: () => ({ fetch: vi.fn() }) }));
vi.mock("./scheduled/cleanup-tokens", () => ({
  cleanupExpiredTokens: vi.fn(),
  cleanupOldLogs: vi.fn(),
  cleanupOldLoginAudits: vi.fn(),
  cleanupExpiredIdempotencyKeys: vi.fn(),
  cleanupExpiredEphemeralKeys: vi.fn(),
}));
vi.mock("./workers/group-order-expiry", () => ({
  GROUP_ORDER_EXPIRY_CRON: "*/5 * * * *",
  sweepExpiringGroupOrders: mocks.sweep,
}));
vi.mock("./workers/overdue-order-alerts", () => ({
  raiseOverdueOrderAlerts: mocks.overdue,
}));
vi.mock("./workers/market-checkout-reconciliation", () => ({
  reconcilePendingMarketCheckoutPayments: mocks.reconcile,
}));
vi.mock("./workers/market-checkout-voucher-expiry", () => ({
  releaseStaleMarketCheckoutVoucherReservations: vi.fn(async () => ({})),
}));
vi.mock("./services/AlertService", () => ({
  AlertService: class {
    systemError = mocks.systemError;
  },
}));

describe("scheduled handler", () => {
  beforeAll(async () => {
    await import("./index");
  }, 120_000);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("runs the remaining jobs in a tick after one of them fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { default: worker } = await import("./index");
    mocks.reconcile.mockResolvedValue({});
    mocks.sweep.mockRejectedValue(new Error("Failed query: select ..."));
    mocks.overdue.mockResolvedValue({});

    await worker.scheduled(
      { cron: "*/5 * * * *" } as ScheduledEvent,
      {} as Env,
      {} as ExecutionContext,
    );

    // The jobs before and after the failing sweep both still ran.
    expect(mocks.reconcile).toHaveBeenCalledOnce();
    expect(mocks.sweep).toHaveBeenCalledOnce();
    expect(mocks.overdue).toHaveBeenCalledOnce();
    expect(mocks.systemError).toHaveBeenCalledOnce();
    expect(mocks.systemError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Failed query: select ..." }),
      "Cron Job Execution: group order expiry sweep",
    );
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("group order expiry sweep failed"),
      expect.any(Error),
    );
  });
});
