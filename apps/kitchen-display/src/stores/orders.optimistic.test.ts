import {
  createPinia,
  disposePinia,
  getActivePinia,
  setActivePinia,
} from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kitchenApi } from "@/services/kitchenApi";
import { offlineService } from "@/services/offlineService";
import { useOrdersStore } from "./orders";
import type { KitchenOrder, OrderStatus } from "@/types";

vi.mock("@/services/kitchenApi", () => ({
  kitchenApi: {
    getOrders: vi.fn(),
    startCooking: vi.fn(),
    markItemReady: vi.fn(),
  },
}));

vi.mock("@/services/offlineService", async () => {
  const { ref } = await import("vue");
  const pendingActions = ref<unknown[]>([]);
  return {
    offlineService: {
      isOnline: ref(true),
      pendingActions,
      queueAction: vi.fn(
        (type, orderId, payload, itemId) =>
          (pendingActions.value = [
            ...pendingActions.value,
            { type, orderId, payload, itemId, timestamp: Date.now() },
          ]),
      ),
      cacheOrders: vi.fn(),
      getCachedOrders: vi.fn(() => []),
      setActiveRestaurant: vi.fn(),
    },
  };
});

const order = (): KitchenOrder => ({
  id: 1001,
  orderNumber: "A001",
  status: "confirmed",
  items: [501, 502].map((id) => ({
    id,
    name: "Dish",
    quantity: 1,
    status: "pending" as const,
    priority: "normal" as const,
  })),
  createdAt: new Date().toISOString(),
  totalItems: 2,
  priority: "normal",
  elapsedTime: 0,
});

const board = () =>
  ({
    success: true,
    data: { pending: [order()], preparing: [], ready: [], stats: {} },
  }) as never;

const reply = (orderStatus: OrderStatus) =>
  ({ success: true, data: { orderStatus } }) as never;

const deferred = () => {
  let resolve!: (value: never) => void;
  const promise = new Promise<never>((r) => (resolve = r));
  return { promise, resolve };
};

describe("orders store optimistic item taps", () => {
  let store: ReturnType<typeof useOrdersStore>;
  const item = (index = 0) => store.orders[0].items[index];

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    offlineService.isOnline.value = true;
    offlineService.pendingActions.value = [];
    for (const method of ["error", "log"] as const)
      vi.spyOn(console, method).mockImplementation(() => {});
    vi.mocked(kitchenApi.getOrders).mockImplementation(async () => board());
    store = useOrdersStore();
    store.orders = [order()];
  });
  afterEach(() => {
    // Each store watches the queue; stop it before the next test.
    disposePinia(getActivePinia()!);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("moves the item before the reply, not the card, and ignores a double tap", async () => {
    const put = deferred();
    vi.mocked(kitchenApi.startCooking).mockReturnValue(put.promise);

    const first = store.startCooking("r1", 1001, 501);
    expect(item().status).toBe("preparing");
    expect(store.orders[0].status).toBe("confirmed");
    await expect(store.markReady("r1", 1001, 501)).resolves.toBe(false);
    expect(kitchenApi.markItemReady).not.toHaveBeenCalled();

    await store.fetchOrders("r1");
    expect(item().status).toBe("preparing");

    put.resolve(reply("preparing"));
    await first;
    expect(store.orders[0].status).toBe("preparing");
  });

  it("sends 'done' after the 'start' still in flight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = deferred();
    vi.mocked(kitchenApi.startCooking).mockReturnValue(start.promise);
    vi.mocked(kitchenApi.markItemReady).mockResolvedValue(reply("preparing"));

    const first = store.startCooking("r1", 1001, 501);
    vi.setSystemTime(Date.now() + 500);
    const second = store.markReady("r1", 1001, 501);
    expect(item().status).toBe("ready");
    await expect(store.markReady("r1", 1001, 501)).resolves.toBe(false);
    expect(kitchenApi.markItemReady).not.toHaveBeenCalled();

    start.resolve(reply("preparing"));
    await Promise.all([first, second]);
    expect(kitchenApi.markItemReady).toHaveBeenCalledExactlyOnceWith(
      "r1",
      1001,
      501,
    );
    expect(item().status).toBe("ready");
    expect(store.orders[0].status).toBe("preparing");
  });

  it("does not finish an item on a double tap after a fast reply", async () => {
    vi.mocked(kitchenApi.startCooking).mockResolvedValue(reply("preparing"));

    await store.startCooking("r1", 1001, 501);
    await expect(store.markReady("r1", 1001, 501)).resolves.toBe(false);
    expect(item().status).toBe("preparing");
    expect(kitchenApi.markItemReady).not.toHaveBeenCalled();
  });

  it("still sends 'done' when the 'start' before it failed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let fail!: (error: Error) => void;
    vi.mocked(kitchenApi.startCooking).mockReturnValue(
      new Promise((_resolve, reject) => (fail = reject)),
    );
    vi.mocked(kitchenApi.markItemReady).mockResolvedValue(reply("ready"));

    const first = store.startCooking("r1", 1001, 501);
    vi.setSystemTime(Date.now() + 500);
    const second = store.markReady("r1", 1001, 501);
    fail(new Error("lost"));

    await expect(first).rejects.toThrow("lost");
    await second;
    expect(item().status).toBe("ready");
  });

  it("restores the item when the request fails", async () => {
    vi.mocked(kitchenApi.startCooking).mockResolvedValue({
      success: false,
      error: "nope",
    } as never);

    await expect(store.startCooking("r1", 1001, 501)).rejects.toThrow("nope");

    expect(item().status).toBe("pending");
    expect(item().startedAt).toBeUndefined();
  });

  it("asks the server again after a failed tap", async () => {
    await store.fetchOrders("r1");
    vi.mocked(kitchenApi.getOrders).mockClear();
    vi.mocked(kitchenApi.startCooking).mockRejectedValue(new Error("lost"));

    await expect(store.startCooking("r1", 1001, 501)).rejects.toThrow("lost");
    expect(kitchenApi.getOrders).toHaveBeenCalledOnce();
  });

  it("is not undone by a list sent before the reply and returned after it", async () => {
    const get = deferred();
    vi.mocked(kitchenApi.getOrders).mockReturnValueOnce(get.promise);
    vi.mocked(kitchenApi.startCooking).mockResolvedValue(reply("preparing"));

    const fetching = store.fetchOrders("r1");
    await store.startCooking("r1", 1001, 501);
    get.resolve(board());
    await fetching;

    expect(item().status).toBe("preparing");
    expect(store.orders[0].status).toBe("preparing");

    // A list sent after the reply is the truth again.
    await store.fetchOrders("r1");
    expect(item().status).toBe("pending");
  });

  it("does not move the card back on a late 'preparing' reply", async () => {
    const early = deferred();
    vi.mocked(kitchenApi.markItemReady)
      .mockReturnValueOnce(early.promise)
      .mockResolvedValueOnce(reply("ready"));

    const first = store.markReady("r1", 1001, 501);
    await store.markReady("r1", 1001, 502);
    early.resolve(reply("preparing"));
    await first;

    expect(store.orders[0].status).toBe("ready");
  });

  it("keeps queued taps over cached data, then fetches once the queue drains", async () => {
    await store.fetchOrders("r1");
    offlineService.isOnline.value = false;
    await store.startCooking("r1", 1001, 501);
    vi.mocked(offlineService.getCachedOrders).mockReturnValue([order()]);
    vi.mocked(kitchenApi.getOrders).mockRejectedValueOnce(new Error("offline"));

    await store.fetchOrders("r1");
    expect(item().status).toBe("preparing");
    expect(store.orders[0].status).toBe("confirmed");

    vi.mocked(kitchenApi.getOrders).mockClear();
    offlineService.isOnline.value = true;
    offlineService.pendingActions.value = [];
    await vi.waitFor(() => expect(item().status).toBe("pending"));
    expect(kitchenApi.getOrders).toHaveBeenCalledOnce();
  });
});
