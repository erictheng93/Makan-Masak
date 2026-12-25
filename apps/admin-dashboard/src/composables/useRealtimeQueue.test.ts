// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, ref } from "vue";
import { useRealtimeQueue } from "./useRealtimeQueue";

const mocks = vi.hoisted(() => ({
  status: undefined as unknown as { value: string },
  subscribe: vi.fn(() => "sub"),
  unsubscribe: vi.fn(),
}));

vi.mock("@/services/realtimeService", () => ({
  useRealtime: () => ({
    connectionStatus: mocks.status,
    connect: vi.fn(async () => {}),
    subscribe: mocks.subscribe,
    unsubscribe: mocks.unsubscribe,
  }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    restaurantId: "restaurant-1",
    user: { restaurantId: null },
  }),
}));

describe("useRealtimeQueue", () => {
  let queue: ReturnType<typeof useRealtimeQueue>;
  const Host = defineComponent({
    setup() {
      queue = useRealtimeQueue();
      return () => null;
    },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mocks.status = ref("connected");
  });
  afterEach(() => vi.useRealTimers());

  it("follows the connection status without leaving a timer behind", async () => {
    const wrapper = mount(Host);
    await flushPromises();
    expect(queue.isConnected.value).toBe(true);
    mocks.status.value = "disconnected";
    expect(queue.isConnected.value).toBe(false);

    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(2);
  });

  it("does not subscribe when the view was left before it finished mounting", async () => {
    const wrapper = mount(Host);
    wrapper.unmount();
    await flushPromises();
    expect(mocks.subscribe).not.toHaveBeenCalled();
  });
});
