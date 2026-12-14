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

  it("counts printing and pending jobs while the device is paused", async () => {
    let finish!: () => void;
    manager.setJobExecutor(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await manager.initialize();
    const first = await manager.createJob(request);
    const second = await manager.createJob(request);
    await vi.advanceTimersByTimeAsync(1000);
    try {
      expect(manager.getQueueStatistics().processing).toBe(1);
      await expect(manager.createJob(request)).rejects.toThrow(PrintJobError);
      await manager.pauseDeviceJobs(request.deviceId);
      expect(first.status).toBe("printing");
      await expect(manager.createJob(request)).rejects.toThrow(PrintJobError);
    } finally {
      finish();
      await vi.advanceTimersByTimeAsync(0);
    }
    manager.setJobExecutor(async () => {});
    await vi.advanceTimersByTimeAsync(2000);
    expect(first.status).toBe("completed");
    expect(second.status).toBe("pending");
    await manager.createJob(request);
    await expect(manager.createJob(request)).rejects.toThrow(PrintJobError);
    await manager.resumeDeviceJobs(request.deviceId);
    await vi.advanceTimersByTimeAsync(1000);
    expect(second.status).toBe("completed");
  });

  it("allows one manual attempt per retry and respects capacity", async () => {
    const print = vi.fn().mockRejectedValue(new Error("offline"));
    manager.setJobExecutor(print);
    await manager.initialize();
    const job = await manager.createJob(request);
    expect(await manager.retryJob(job.id)).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(job.status).toBe("failed");
    expect(await manager.retryJob(job.id)).toBe(true);
    expect(job.status).toBe("pending");
    await vi.advanceTimersByTimeAsync(5000);
    expect(job.status).toBe("failed");
    expect(print).toHaveBeenCalledTimes(2);
    await manager.createJob(request);
    await manager.createJob(request);
    expect(await manager.retryJob(job.id)).toBe(false);
  });

  it("clears scheduled retries on shutdown", async () => {
    manager = new PrintJobManager({
      maxQueueSize: 2,
      maxConcurrentJobs: 1,
      maxRetries: 2,
      retryDelay: 5000,
      jobTimeout: 5000,
    });
    manager.setJobExecutor(vi.fn().mockRejectedValue(new Error("offline")));
    await manager.initialize();
    const job = await manager.createJob(request);
    await vi.advanceTimersByTimeAsync(1000);
    expect(vi.getTimerCount()).toBe(2);
    await manager.shutdown();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(6000);
    expect(job.status).not.toBe("pending");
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
