import { describe, expect, it, vi } from "vitest";
import { useRowWrites } from "./useRowWrites";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useRowWrites", () => {
  it("ignores a second tap on the same row but not on another", async () => {
    const { run, isPending } = useRowWrites<string>();
    const first = deferred<string>();
    const action = vi.fn(() => first.promise);

    const running = run("a", action);
    expect(isPending("a")).toBe(true);
    expect(isPending("b")).toBe(false);
    await expect(run("a", action)).resolves.toBeUndefined();
    await expect(run("b", async () => "b")).resolves.toBe("b");
    expect(action).toHaveBeenCalledOnce();

    first.resolve("done");
    await expect(running).resolves.toBe("done");
    expect(isPending("a")).toBe(false);
  });

  it("frees the row when the action fails", async () => {
    const { run, isPending } = useRowWrites<number>();
    await expect(
      run(1, () => Promise.reject(new Error("nope"))),
    ).rejects.toThrow("nope");
    expect(isPending(1)).toBe(false);
  });

  it("asks again when a write started while the list was loading", async () => {
    const { track, read } = useRowWrites();
    const stale = deferred<string>();
    const write = deferred<void>();
    const request = vi
      .fn<() => Promise<string>>()
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce("fresh");

    const reading = read(request);
    const writing = track(() => write.promise);
    stale.resolve("stale");
    await Promise.resolve();
    expect(request).toHaveBeenCalledOnce();

    write.resolve();
    await writing;
    await expect(reading).resolves.toBe("fresh");
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("waits for a write in flight, even one that fails, before reading", async () => {
    const { track, read } = useRowWrites();
    const write = deferred<void>();
    const request = vi.fn(async () => "fresh");

    const writing = track(() => write.promise).catch(() => "failed");
    const reading = read(request);
    expect(request).not.toHaveBeenCalled();

    write.reject(new Error("nope"));
    await expect(writing).resolves.toBe("failed");
    await expect(reading).resolves.toBe("fresh");
    expect(request).toHaveBeenCalledOnce();
  });

  it("also waits for a write that starts while it is waiting", async () => {
    const { track, read } = useRowWrites();
    const first = deferred<void>();
    const second = deferred<void>();
    const request = vi.fn(async () => "fresh");

    const writes = [track(() => first.promise)];
    const reading = read(request);
    writes.push(track(() => second.promise));
    first.resolve();
    await new Promise((resolve) => setTimeout(resolve));
    expect(request).not.toHaveBeenCalled();

    second.resolve();
    await Promise.all(writes);
    await expect(reading).resolves.toBe("fresh");
    expect(request).toHaveBeenCalledOnce();
  });

  it("stops re-asking under constant writes", async () => {
    const { track, read } = useRowWrites();
    const request = vi.fn(async () => {
      await track(async () => undefined);
      return "latest";
    });
    await expect(read(request)).resolves.toBe("latest");
    expect(request).toHaveBeenCalledTimes(3);
  });
});
