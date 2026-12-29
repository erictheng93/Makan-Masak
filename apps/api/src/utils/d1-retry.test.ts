import { describe, expect, it, vi } from "vitest";
import { isRetryableD1Error, withD1Retry } from "./d1-retry";

const noSleep = vi.fn().mockResolvedValue(undefined);

function drizzleFailure(d1Message: string) {
  return new Error("Failed query: select ...", {
    cause: new Error(`D1_ERROR: ${d1Message}`),
  });
}

describe("isRetryableD1Error", () => {
  it("recognises a transient D1 error wrapped by Drizzle", () => {
    expect(isRetryableD1Error(drizzleFailure("Network connection lost."))).toBe(
      true,
    );
  });

  it("recognises the bare platform error that failed the 2026-12-28 tick", () => {
    expect(
      isRetryableD1Error(
        drizzleFailure("internal error; reference = e_fPYqxG_8ac70170d0ce40fd"),
      ),
    ).toBe(true);
  });

  it("does not treat a schema error as transient", () => {
    expect(isRetryableD1Error(drizzleFailure("no such column: x"))).toBe(false);
  });
});

describe("withD1Retry", () => {
  it("retries a transient failure and returns the eventual result", async () => {
    const operation = vi
      .fn()
      .mockRejectedValueOnce(drizzleFailure("Network connection lost."))
      .mockResolvedValueOnce(["row"]);

    await expect(withD1Retry(operation, { sleep: noSleep })).resolves.toEqual([
      "row",
    ]);
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("rethrows a non-transient failure without retrying", async () => {
    const error = drizzleFailure("no such column: x");
    const operation = vi.fn().mockRejectedValue(error);

    await expect(withD1Retry(operation, { sleep: noSleep })).rejects.toBe(
      error,
    );
    expect(operation).toHaveBeenCalledOnce();
  });

  it("by default can wait out a blip of a few seconds", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const sleep = vi.fn().mockResolvedValue(undefined);
    const operation = vi
      .fn()
      .mockRejectedValue(drizzleFailure("internal error; reference = x"));

    await expect(withD1Retry(operation, { sleep })).rejects.toThrow();
    vi.restoreAllMocks();

    const waitedMs = sleep.mock.calls.reduce((sum, [ms]) => sum + ms, 0);
    // The 2026-12-28 blip outlasted 850ms of queries.
    expect(waitedMs).toBeGreaterThan(2000);
  });

  it("gives up after the retry budget so a real outage still alerts", async () => {
    const operation = vi
      .fn()
      .mockRejectedValue(drizzleFailure("Network connection lost."));

    await expect(
      withD1Retry(operation, { retries: 2, sleep: noSleep }),
    ).rejects.toThrow("Failed query");
    expect(operation).toHaveBeenCalledTimes(3);
  });
});
