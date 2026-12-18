import { expect, it, vi } from "vitest";

it("keeps cleaning visible tabs after beforeunload", async () => {
  vi.useFakeTimers();
  try {
    const { storage } = await import("./storage");
    const cleanup = vi.spyOn(storage, "cleanup");
    const hidden = vi.spyOn(document, "hidden", "get");
    window.dispatchEvent(new Event("beforeunload"));
    cleanup.mockClear();

    hidden.mockReturnValue(true);
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(cleanup).not.toHaveBeenCalled();

    hidden.mockReturnValue(false);
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(cleanup).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
