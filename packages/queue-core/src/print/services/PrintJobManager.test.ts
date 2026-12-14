import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrintJobError } from "../errors/PrintErrors";
import { PrintJobManager } from "./PrintJobManager";

const request: Parameters<PrintJobManager["createJob"]>[0] = {
  type: "receipt",
  country: "TW",
  deviceId: "counter",
  data: {
    order: {
      id: "order",
      createdAt: new Date(),
      items: [],
      subtotal: 0,
      tax: 0,
      total: 0,
    },
  },
  content: {
    header: {
      restaurantInfo: { name: "Cafe", address: "", phone: "" },
      transactionInfo: {
        orderId: "order",
        receiptNumber: "receipt",
        cashier: "staff",
        timestamp: new Date(),
      },
    },
    items: [],
    summary: { subtotal: 0, tax: [], total: 0, payment: [] },
    footer: { thankYouMessage: "Thanks" },
  },
};

describe("PrintJobManager capacity", () => {
  let manager: PrintJobManager;

  beforeEach(() => {
    vi.useFakeTimers();
    manager = new PrintJobManager({
      maxQueueSize: 2,
      maxConcurrentJobs: 1,
      maxRetries: 1,
      retryDelay: 1000,
      jobTimeout: 5000,
    });
    manager.setJobExecutor(() => Promise.resolve());
  });

  afterEach(async () => {
    await manager.shutdown();
    vi.useRealTimers();
  });

  async function runJobs(count: number) {
    for (let i = 0; i < count; i++) {
      await manager.createJob(request);
      await vi.advanceTimersByTimeAsync(1000);
    }
  }

  it("reuses capacity after more jobs finish than the queue can hold", async () => {
    await manager.initialize();
    await runJobs(3);
    expect(manager.getQueueStatistics().completed).toBe(3);
    await expect(manager.createJob(request)).resolves.toMatchObject({
      status: "pending",
    });
  });

  it("rejects a third pending job until one is cancelled", async () => {
    const first = await manager.createJob(request);
    await manager.createJob(request);
    await expect(manager.createJob(request)).rejects.toThrow(PrintJobError);
    await manager.cancelJob(first.id);
    await manager.createJob(request);
    expect(manager.getQueueStatistics().pending).toBe(2);
  });

  it("counts printing and paused jobs even after they leave pending", async () => {
    let finish!: () => void;
    manager.setJobExecutor(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await manager.initialize();
    await manager.createJob(request);
    await manager.createJob(request);
    await vi.advanceTimersByTimeAsync(1000);
    try {
      expect(manager.getQueueStatistics().processing).toBe(1);
      await expect(manager.createJob(request)).rejects.toThrow(PrintJobError);
      await manager.pauseDeviceJobs(request.deviceId);
      expect(manager.getQueueStatistics().paused).toBe(1);
      await expect(manager.createJob(request)).rejects.toThrow(PrintJobError);
    } finally {
      finish();
      await vi.advanceTimersByTimeAsync(0);
    }
  });

  it("keeps the newest 200 completed jobs alongside active jobs", async () => {
    await manager.initialize();
    const first = await manager.createJob(request);
    await vi.advanceTimersByTimeAsync(1000);
    await runJobs(200);
    await manager.createJob(request);
    expect(manager.getJob(first.id)).toBeNull();
    expect(manager.getQueueStatistics()).toMatchObject({
      total: 201,
      completed: 200,
      pending: 1,
    });
  });

  it("also limits failed history without evicting an older active job", async () => {
    manager.setJobExecutor(async () => {
      throw new Error("Printer offline");
    });
    await manager.initialize();
    await manager.pauseDeviceJobs("other");
    const blocked = await manager.createJob({ ...request, deviceId: "other" });
    await runJobs(201);
    await manager.createJob(request);
    expect(manager.getJob(blocked.id)?.status).toBe("pending");
    expect(manager.getQueueStatistics()).toMatchObject({
      total: 202,
      failed: 200,
      pending: 2,
    });
  });
});
