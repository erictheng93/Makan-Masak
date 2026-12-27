// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, nextTick, ref } from "vue";
import { useLiveOrderRefresh } from "./useLiveOrderRefresh";

const mocks = vi.hoisted(() => ({
  status: undefined as unknown as { value: string },
}));

vi.mock("@/services/websocketService", () => ({
  useWebSocketService: () => ({
    status: computed(() => mocks.status.value),
    isConnected: computed(() => mocks.status.value === "connected"),
    subscribe: () => "sub",
    unsubscribe: vi.fn(),
  }),
}));

describe("useLiveOrderRefresh first load", () => {
  const refresh = vi.fn();
  const first = vi.fn();
  let live: ReturnType<typeof useLiveOrderRefresh>;

  const open = (status: string) => {
    mocks.status = ref(status);
    return mount(
      defineComponent({
        setup() {
          live = useLiveOrderRefresh(refresh);
          live.load(first);
          return () => null;
        },
      }),
    );
  };
  const becomes = async (status: string) => {
    mocks.status.value = status;
    await nextTick();
    await vi.advanceTimersByTimeAsync(1_000);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("fetches once, after subscribing, when the socket is connecting", async () => {
    open("connecting");
    expect(first).not.toHaveBeenCalled();
    expect(live.waiting.value).toBe(true);

    await becomes("connected");

    expect(first).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
    expect(live.waiting.value).toBe(false);
  });

  it("refetches after a slow connect, so nothing falls in between", async () => {
    open("connecting");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(first).toHaveBeenCalledOnce();

    await becomes("connected");

    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each(["connected", "disconnected", "error"])(
    "fetches at once when the socket is %s",
    (status) => {
      open(status);
      expect(first).toHaveBeenCalledOnce();
    },
  );

  it("fetches as soon as the connection attempt fails", async () => {
    open("connecting");
    mocks.status.value = "error";
    await nextTick();
    expect(first).toHaveBeenCalledOnce();
  });

  it("fetches nothing once the view is gone", async () => {
    open("connecting").unmount();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(first).not.toHaveBeenCalled();
  });
});
