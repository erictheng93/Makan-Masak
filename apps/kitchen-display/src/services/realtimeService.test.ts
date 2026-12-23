import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
const getToken = vi.hoisted(() => vi.fn());

vi.mock("@/services/authApi", () => ({
  apiClient: {
    tokens: { getToken },
    instance: { post },
  },
}));

import { KitchenRealtimeService } from "./realtimeService";

class MockWebSocket {
  static OPEN = 1;

  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  close = vi.fn();
  send = vi.fn();

  constructor(public readonly url: string) {
    MockWebSocket.instances.push(this);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  drop() {
    this.readyState = 3;
    this.onclose?.({ code: 1006, reason: "" } as CloseEvent);
  }

  static instances: MockWebSocket[] = [];
}

describe("KitchenRealtimeService reconnect", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    vi.stubGlobal("WebSocket", MockWebSocket);
    post.mockReset();
    getToken.mockReturnValue("session-token");
    post.mockResolvedValue({
      data: { data: { token: "ws-token", wsUrl: "ws://localhost/kitchen/r1" } },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("ignores a late token after disconnect, even when reopening the same shop", async () => {
    const service = new KitchenRealtimeService();
    const pending = service.connect("r1");
    service.disconnect();
    await service.connect("r1");
    await pending;
    expect(MockWebSocket.instances).toHaveLength(1);
    service.disconnect();
  });

  it("keeps the replacement socket alive when the old socket closes late", async () => {
    const service = new KitchenRealtimeService();
    await service.connect("r1");
    const first = MockWebSocket.instances[0];
    first.open();
    await service.connect("r2");
    expect(first.close).toHaveBeenCalledOnce();
    const second = MockWebSocket.instances[1];
    second.open();
    first.drop();
    expect(service.status.value).toBe("connected");
    vi.advanceTimersByTime(30_000);
    expect(second.send).toHaveBeenCalledWith("ping");
    service.disconnect();
  });

  it("keeps retrying with a capped delay", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const service = new KitchenRealtimeService();

    await service.connect("r1");
    for (let round = 0; round < 8; round++) {
      MockWebSocket.instances.at(-1)!.drop();
      await vi.runOnlyPendingTimersAsync();
    }

    expect(post).toHaveBeenCalledTimes(9);
    expect(setTimeoutSpy.mock.calls.map(([, ms]) => ms).slice(-3)).toEqual([
      15_000, 15_000, 15_000,
    ]);
    service.disconnect();
  });

  it.each(["online", "visibilitychange"])(
    "reconnects at once on %s, but not after disconnect",
    async (name) => {
      const target = name === "online" ? window : document;
      const service = new KitchenRealtimeService();
      await service.connect("r1");
      MockWebSocket.instances[0].drop();

      target.dispatchEvent(new Event(name));
      await vi.advanceTimersByTimeAsync(0);
      expect(MockWebSocket.instances).toHaveLength(2);

      service.disconnect();
      target.dispatchEvent(new Event(name));
      await vi.runOnlyPendingTimersAsync();
      expect(MockWebSocket.instances).toHaveLength(2);
    },
  );

  it.each([
    ["a 403", () => post.mockRejectedValue({ response: { status: 403 } })],
    ["a signed-out session", () => getToken.mockReturnValue(null)],
  ])("stops retrying after %s", async (_name, reject) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    reject();
    const service = new KitchenRealtimeService();

    await service.connect("r1");
    const attempts = post.mock.calls.length;
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(120_000);

    expect(post).toHaveBeenCalledTimes(attempts);
    expect(service.status.value).toBe("error");
  });

  it("starts the backoff over once a connection has stayed up", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const service = new KitchenRealtimeService();

    await service.connect("r1");
    for (let round = 0; round < 3; round++) {
      const ws = MockWebSocket.instances.at(-1)!;
      ws.open();
      vi.advanceTimersByTime(30_000);
      setTimeoutSpy.mockClear();
      ws.drop();
      expect(setTimeoutSpy.mock.calls.at(-1)?.[1]).toBe(1_500);
      await vi.runOnlyPendingTimersAsync();
    }
    service.disconnect();
  });

  it("backs off exponentially with jitter", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const service = new KitchenRealtimeService();

    await service.connect("r1");
    for (let round = 0; round < 3; round++) {
      MockWebSocket.instances.at(-1)!.drop();
      await vi.runOnlyPendingTimersAsync();
    }

    // random() = 0 is the low edge of the jitter: half of each 3s/6s/12s step.
    const delays = setTimeoutSpy.mock.calls.map(([, ms]) => ms);
    expect(delays).toEqual([1_500, 3_000, 6_000]);
    service.disconnect();
  });

  it("closes a socket that stops answering heartbeats", async () => {
    const service = new KitchenRealtimeService();
    await service.connect("r1");
    const ws = MockWebSocket.instances.at(-1)!;
    ws.open();

    vi.advanceTimersByTime(30_000);
    expect(ws.send).toHaveBeenCalledWith("ping");
    ws.onmessage?.({ data: "pong" } as MessageEvent);
    vi.advanceTimersByTime(10_000);
    expect(ws.close).not.toHaveBeenCalled();

    // Next ping goes unanswered.
    vi.advanceTimersByTime(30_000);
    expect(ws.close).toHaveBeenCalledWith(4000, expect.any(String));

    service.disconnect();
  });
});
