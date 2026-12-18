import { it, expect, vi } from "vitest";
import { RequestDeduplicator } from "./request-deduplication";

it("expires entries without a permanent timer or deleting a replacement", async () => {
  vi.useFakeTimers();
  try {
    const cache = new RequestDeduplicator({ cacheDuration: 100 });
    expect(vi.getTimerCount()).toBe(0);
    await cache.dedupe("item", async () => 1);
    vi.advanceTimersByTime(50);
    cache.clear();
    await cache.dedupe("item", async () => 2);
    vi.advanceTimersByTime(50);
    expect(await cache.dedupe("item", async () => 3)).toBe(2);
    vi.advanceTimersByTime(50);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
