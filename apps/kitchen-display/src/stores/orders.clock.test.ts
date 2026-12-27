import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { useOrdersStore } from "./orders";
import type { KitchenOrder } from "@/types";

const START = new Date("2026-06-07T12:00:00.000Z");

const buildOrder = (
  id: number,
  status: KitchenOrder["status"],
  minutesAgo: number,
  itemStatus: KitchenOrder["items"][number]["status"] = "pending",
): KitchenOrder => ({
  id,
  orderNumber: `A${id}`,
  status,
  items: [
    { id, name: "Dish", quantity: 1, status: itemStatus, priority: "normal" },
  ],
  createdAt: new Date(START.getTime() - minutesAgo * 60_000).toISOString(),
  totalItems: 1,
  priority: "normal",
  elapsedTime: 0,
});

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  setActivePinia(createPinia());
});

afterEach(() => {
  setHidden(false);
  vi.useRealTimers();
});

describe("orders store clock", () => {
  it("ages cards, flags urgent ones and never a ready one", async () => {
    const store = useOrdersStore();
    store.orders = [buildOrder(1, "confirmed", 14), buildOrder(2, "ready", 60)];
    await nextTick();

    expect(store.orders[0]).toMatchObject({
      elapsedTime: 14,
      priority: "high",
    });
    expect(store.orders[1].priority).toBe("normal");
    expect(store.stats.urgentOrders).toBe(0);

    await vi.advanceTimersByTimeAsync(60_000);

    expect(store.orders[0]).toMatchObject({
      elapsedTime: 15,
      priority: "urgent",
    });
    expect(store.stats.urgentOrders).toBe(1);
  });

  it("stops while the page is hidden and catches up when shown", async () => {
    const store = useOrdersStore();
    store.orders = [buildOrder(1, "confirmed", 0)];
    await nextTick();

    setHidden(true);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(store.orders[0].elapsedTime).toBe(0);

    setHidden(false);
    await nextTick();
    expect(store.orders[0].elapsedTime).toBe(5);
  });
});

describe("order status events without items", () => {
  const event = (status: string) => ({
    type: "ORDER_STATUS_UPDATE" as const,
    timestamp: START.toISOString(),
    restaurantId: "r1",
    data: { orderId: 1, status },
  });

  it.each([
    ["preparing", "pending", true],
    ["preparing", "preparing", false],
    ["ready", "preparing", true],
    ["ready", "ready", false],
  ] as const)(
    "moving to %s with a %s item asks for a refetch: %s",
    (status, itemStatus, expected) => {
      const store = useOrdersStore();
      store.orders = [buildOrder(1, "confirmed", 1, itemStatus)];

      expect(store.handleSSEEvent(event(status))).toBe(expected);
    },
  );
});
