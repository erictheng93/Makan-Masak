// @vitest-environment jsdom

import { config, flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { computed, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ServiceView from "./ServiceView.vue";
import { api } from "@/services/api";
import { useWebSocketService } from "@/services/websocketService";
import {
  RealtimeEventType,
  type OrderDeliveryClaimedEvent,
  type RealtimeEvent,
} from "@makanmasak/shared-types";

const authState = vi.hoisted(() => ({
  restaurantId: "restaurant-1",
  user: { id: 3, username: "service-crew", role: 3 },
}));

const toastError = vi.hoisted(() => vi.fn());
vi.mock("vue-toastification", () => ({
  useToast: () => ({ error: toastError, success: vi.fn() }),
}));

// The contact dialog teleports to <body>; keep it inside the wrapper.
config.global.stubs = { teleport: true };

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref("zh-TW") }),
}));

vi.mock("@/composables/useDateFormatter", () => ({
  useDateFormatter: () => ({
    // Mirrors Intl: an unparseable date formats as "Invalid Date".
    formatTime: (value: Date) =>
      Number.isNaN(new Date(value).getTime()) ? "Invalid Date" : "12:00",
    formatTimeWithSeconds: () => "12:00:00",
  }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => authState,
}));

vi.mock("@/services/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  unwrapApiData: (response: { data: { data: unknown } }) => response.data.data,
}));

const readyOrder = {
  id: "order-1",
  orderNumber: "ORD-1",
  orderType: "table",
  status: "ready",
  table: { number: "A1" },
  readyAt: Date.parse("2026-08-21T12:00:00.000Z"),
  updatedAt: Date.parse("2026-08-21T12:00:00.000Z"),
  customerInfo: { name: "Ada", phone: "0912345678" },
  items: [],
};
let deliveryClaimed = false;

describe("ServiceView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    authState.restaurantId = "restaurant-1";
    authState.user = { id: 3, username: "service-crew", role: 3 };
    deliveryClaimed = false;
    // api.get takes `paramsOrConfig?: unknown`; optional-chaining it narrows to
    // `{}`, which has no `status`. Cast to the shape ServiceView actually sends.
    vi.mocked(api.get).mockImplementation(
      async (_url: string, paramsOrConfig?: unknown) => {
        const options = paramsOrConfig as
          | { status?: string; restaurantId?: string }
          | undefined;
        const orders =
          options?.status === "ready" && options.restaurantId === "restaurant-1"
            ? [
                {
                  ...readyOrder,
                  ...(deliveryClaimed
                    ? {
                        deliveryAssignedTo: "3",
                        deliveryStartTime: Date.parse(
                          "2026-08-21T12:01:00.000Z",
                        ),
                      }
                    : {}),
                },
              ]
            : [];
        return { data: { data: orders } } as never;
      },
    );
    vi.mocked(api.put).mockResolvedValue({ data: { data: {} } } as never);
    vi.mocked(api.post).mockImplementation(async () => {
      deliveryClaimed = true;
      return {
        data: {
          data: {
            ...readyOrder,
            deliveryAssignedTo: "3",
            deliveryStartTime: Date.parse("2026-08-21T12:01:00.000Z"),
          },
        },
      } as never;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
  });

  async function startDeliveryOn(wrapper: VueWrapper) {
    const startButton = wrapper
      .findAll("button")
      .find((button) => button.text() === "serviceView.startDelivery");
    expect(startButton).toBeDefined();
    await startButton!.trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("serviceView.confirmDelivery");
  }

  async function clickRefresh(wrapper: VueWrapper) {
    const refreshButton = wrapper
      .findAll("button")
      .find((button) => button.text() === "serviceView.refresh");
    expect(refreshButton).toBeDefined();
    await refreshButton!.trigger("click");
    await flushPromises();
  }

  it("uses only server-supported statuses for service delivery", async () => {
    const wrapper = mount(ServiceView);
    await flushPromises();

    expect(api.get).toHaveBeenCalledWith("/orders", {
      status: "ready",
      restaurantId: "restaurant-1",
    });

    const startButton = wrapper
      .findAll("button")
      .find((button) => button.text() === "serviceView.startDelivery");
    expect(startButton).toBeDefined();
    await startButton!.trigger("click");

    expect(api.post).toHaveBeenCalledWith("/orders/order-1/delivery-claim");
    await flushPromises();
    expect(wrapper.text()).toContain("serviceView.confirmDelivery");

    const confirmButton = wrapper
      .findAll("button")
      .find((button) => button.text() === "serviceView.confirmDelivery");
    expect(confirmButton).toBeDefined();
    await confirmButton!.trigger("click");

    expect(api.put).toHaveBeenCalledWith("/orders/order-1/status", {
      status: "delivered",
      notes: "Delivered by service crew",
    });

    wrapper.unmount();
  });

  it("does not present a report action that has no server delivery channel", async () => {
    const wrapper = mount(ServiceView);
    await flushPromises();

    expect(wrapper.text()).not.toContain("serviceView.reportIssue");
    expect(
      wrapper
        .findAll("button")
        .some((button) => button.text() === "serviceView.reportIssue"),
    ).toBe(false);

    wrapper.unmount();
  });

  // The list is rebuilt from the server on every refresh. Delivery phase lives
  // only on this device, so it has to be re-applied or the crew's in-progress
  // order silently reverts to「開始配送」and loses its start time.
  it("keeps the delivering phase across a refresh", async () => {
    const wrapper = mount(ServiceView);
    await flushPromises();

    await startDeliveryOn(wrapper);
    await clickRefresh(wrapper);

    expect(wrapper.text()).toContain("serviceView.confirmDelivery");
    expect(wrapper.text()).not.toContain("serviceView.startDelivery");
    expect(api.put).not.toHaveBeenCalled();

    wrapper.unmount();
  });

  it("waits for the server claim when a paginated response omits the order", async () => {
    const wrapper = mount(ServiceView);
    await flushPromises();
    await startDeliveryOn(wrapper);

    vi.mocked(api.get).mockImplementation(
      async (_url: string, paramsOrConfig?: unknown) => {
        const options = paramsOrConfig as { status?: string } | undefined;
        if (options?.status === "ready") {
          return {
            data: {
              data: [],
              pagination: { page: 1, limit: 20, total: 21, totalPages: 2 },
            },
          } as never;
        }
        return { data: { data: [] } } as never;
      },
    );
    await clickRefresh(wrapper);

    expect(wrapper.text()).not.toContain("serviceView.confirmDelivery");

    vi.mocked(api.get).mockImplementation(
      async (_url: string, paramsOrConfig?: unknown) => {
        const options = paramsOrConfig as { status?: string } | undefined;
        return {
          data: {
            data:
              options?.status === "ready"
                ? [
                    {
                      ...readyOrder,
                      deliveryAssignedTo: "3",
                      deliveryStartTime: Date.parse("2026-08-21T12:01:00.000Z"),
                    },
                  ]
                : [],
          },
        } as never;
      },
    );
    await clickRefresh(wrapper);

    expect(wrapper.text()).toContain("serviceView.confirmDelivery");
    expect(wrapper.text()).not.toContain("serviceView.startDelivery");
    wrapper.unmount();
  });

  it("restores the delivering phase after a reload", async () => {
    const first = mount(ServiceView);
    await flushPromises();
    await startDeliveryOn(first);
    first.unmount();

    const reloaded = mount(ServiceView);
    await flushPromises();

    expect(reloaded.text()).toContain("serviceView.confirmDelivery");
    expect(reloaded.text()).not.toContain("serviceView.startDelivery");

    reloaded.unmount();
  });

  it("drops the server claim once the server records the delivery", async () => {
    const wrapper = mount(ServiceView);
    await flushPromises();

    await startDeliveryOn(wrapper);
    vi.mocked(api.put).mockImplementation(async () => {
      deliveryClaimed = false;
      return { data: { data: {} } } as never;
    });
    const confirmButton = wrapper
      .findAll("button")
      .find((button) => button.text() === "serviceView.confirmDelivery");
    await confirmButton!.trigger("click");
    await flushPromises();

    // A later refresh must show the state returned by the server.
    await clickRefresh(wrapper);
    expect(wrapper.text()).toContain("serviceView.startDelivery");
    expect(wrapper.text()).not.toContain("serviceView.confirmDelivery");

    wrapper.unmount();
  });

  it("does not restore a delivery phase saved by a different crew member", async () => {
    const first = mount(ServiceView);
    await flushPromises();
    await startDeliveryOn(first);
    first.unmount();

    authState.user = { id: 4, username: "other-service-crew", role: 3 };
    const otherCrew = mount(ServiceView);
    await flushPromises();

    expect(otherCrew.text()).not.toContain("serviceView.startDelivery");
    expect(otherCrew.text()).not.toContain("serviceView.confirmDelivery");

    otherCrew.unmount();
  });

  it("does not restore a delivery phase saved for a different restaurant", async () => {
    const first = mount(ServiceView);
    await flushPromises();
    await startDeliveryOn(first);
    first.unmount();

    authState.restaurantId = "restaurant-2";
    const otherRestaurant = mount(ServiceView);
    await flushPromises();

    expect(otherRestaurant.text()).not.toContain("serviceView.startDelivery");
    expect(otherRestaurant.text()).not.toContain("serviceView.confirmDelivery");

    otherRestaurant.unmount();
  });

  it("says how long a dish has waited, and claims it only once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-21T12:07:00.000Z"));
    let claimed!: () => void;
    vi.mocked(api.post).mockImplementation(
      () =>
        new Promise((resolve) => {
          claimed = () => resolve({ data: { data: {} } } as never);
        }),
    );
    const wrapper = mount(ServiceView);
    await flushPromises();
    expect(wrapper.text()).toContain("serviceView.waitingMinutes");

    const start = () =>
      wrapper
        .findAll("button")
        .find((button) => button.text() === "serviceView.startDelivery")!;
    await start().trigger("click");
    await start().trigger("click");
    expect(api.post).toHaveBeenCalledOnce();
    claimed();
    await flushPromises();
    wrapper.unmount();
  });

  describe("when a colleague takes a dish on another device", () => {
    const socket = useWebSocketService();
    const claimedBy = (userId: string): OrderDeliveryClaimedEvent => ({
      type: RealtimeEventType.ORDER_DELIVERY_CLAIMED,
      eventId: "evt-claim-1",
      timestamp: Date.now(),
      restaurantId: "restaurant-1",
      data: {
        orderId: "order-1",
        deliveryAssignedTo: userId,
        deliveryStartTime: Date.parse("2026-08-21T12:01:00.000Z"),
      },
    });
    const receive = (event: RealtimeEvent) =>
      (
        socket as unknown as { handleMessage(event: RealtimeEvent): void }
      ).handleMessage(event);

    it("stops offering it at once, before any refetch", async () => {
      vi.useFakeTimers();
      const wrapper = mount(ServiceView);
      await flushPromises();
      expect(wrapper.text()).toContain("serviceView.startDelivery");
      const before = vi.mocked(api.get).mock.calls.length;

      receive(claimedBy("4"));
      await flushPromises();

      expect(api.get).toHaveBeenCalledTimes(before);
      expect(wrapper.text()).toContain("ORD-1");
      expect(wrapper.text()).toContain("serviceView.delivering");
      expect(wrapper.text()).not.toContain("serviceView.startDelivery");
      expect(wrapper.text()).not.toContain("serviceView.confirmDelivery");
      wrapper.unmount();
    });

    // The page's clock moves twice a minute, so a fresh claim lies ahead of it.
    it("counts a fresh delivery from 0 minutes, not from -1", async () => {
      vi.useFakeTimers();
      const wrapper = mount(ServiceView);
      await flushPromises();
      await vi.advanceTimersByTimeAsync(5_000);

      const event = claimedBy("4");
      event.data.deliveryStartTime = Date.now();
      receive(event);
      await flushPromises();

      expect(wrapper.text()).toContain(
        "serviceView.delivering 0 serviceView.minutes",
      );
      wrapper.unmount();
    });

    it("asks the server again, in case an older list was still on its way", async () => {
      vi.useFakeTimers();
      const wrapper = mount(ServiceView);
      await flushPromises();
      const before = vi.mocked(api.get).mock.calls.length;

      receive(claimedBy("4"));
      await vi.advanceTimersByTimeAsync(1_000);

      expect(vi.mocked(api.get).mock.calls.length).toBeGreaterThan(before);
      wrapper.unmount();
    });

    it("does not bring back a dish that was served in the meantime", async () => {
      vi.useFakeTimers();
      const wrapper = mount(ServiceView);
      await flushPromises();
      await startDeliveryOn(wrapper);
      await wrapper
        .findAll("button")
        .find((button) => button.text() === "serviceView.confirmDelivery")!
        .trigger("click");
      await flushPromises();

      receive(claimedBy("3"));
      await flushPromises();

      expect(wrapper.text()).not.toContain("serviceView.confirmDelivery");
      wrapper.unmount();
    });
  });

  it("tells the runner when a delivery could not be claimed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(api.post).mockRejectedValueOnce(new Error("taken"));
    const wrapper = mount(ServiceView);
    await flushPromises();
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "serviceView.startDelivery")!
      .trigger("click");
    await flushPromises();

    expect(toastError).toHaveBeenCalledWith("serviceView.actionFailed");
    wrapper.unmount();
  });

  it("says the orders could not be loaded instead of 'all delivered'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(api.get).mockRejectedValue(new Error("offline"));
    const wrapper = mount(ServiceView);
    await flushPromises();

    expect(wrapper.text()).toContain("serviceView.loadFailed");
    expect(wrapper.text()).not.toContain("serviceView.allDelivered");
    wrapper.unmount();
  });

  describe("found on production, 2026-09-22", () => {
    it("does not poll after unmount while the initial refresh is pending", async () => {
      vi.useFakeTimers();
      let finishInitialRequest!: (response: never) => void;
      vi.mocked(api.get).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishInitialRequest = resolve;
          }),
      );

      const wrapper = mount(ServiceView);
      expect(api.get).toHaveBeenCalledTimes(1);
      wrapper.unmount();
      finishInitialRequest({ data: { data: [] } } as never);
      await flushPromises();
      const callsAfterUnmount = vi.mocked(api.get).mock.calls.length;

      await vi.advanceTimersByTimeAsync(30_000);
      expect(api.get).toHaveBeenCalledTimes(callsAfterUnmount);
    });

    it("picks up newly ready orders without the crew pressing refresh", async () => {
      // Nothing on the service station listened for updates: an order the
      // kitchen finished stayed invisible until someone tapped Refresh.
      vi.useFakeTimers();
      const wrapper = mount(ServiceView);
      await flushPromises();
      const readyCalls = () =>
        vi
          .mocked(api.get)
          .mock.calls.filter(
            ([, options]) =>
              (options as { status?: string })?.status === "ready",
          ).length;
      const before = readyCalls();

      await vi.advanceTimersByTimeAsync(15_000);
      expect(readyCalls()).toBe(before + 1);

      wrapper.unmount();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(readyCalls()).toBe(before + 1);
    });

    // An event can get lost, and two runners must not go for the same dish.
    it("still refreshes every 15 seconds while the socket is up", async () => {
      const socket = useWebSocketService();
      const status = vi
        .spyOn(socket, "status", "get")
        .mockReturnValue(computed(() => "connected" as const));
      vi.useFakeTimers();
      const wrapper = mount(ServiceView);
      await flushPromises();
      const before = vi.mocked(api.get).mock.calls.length;

      await vi.advanceTimersByTimeAsync(15_000);
      expect(vi.mocked(api.get).mock.calls.length).toBeGreaterThan(before);
      wrapper.unmount();
      status.mockRestore();
    });

    it("shows the delivery time on today's timeline, not Invalid Date", async () => {
      vi.mocked(api.get).mockImplementation(
        async (_url: string, paramsOrConfig?: unknown) => {
          const options = paramsOrConfig as { status?: string } | undefined;
          const orders =
            options?.status === "delivered"
              ? [
                  {
                    ...readyOrder,
                    id: "order-9",
                    orderNumber: "ORD-9",
                    status: "delivered",
                    deliveredAt: Date.parse("2026-08-21T12:05:00.000Z"),
                  },
                ]
              : [];
          return { data: { data: orders } } as never;
        },
      );
      const wrapper = mount(ServiceView);
      await flushPromises();

      expect(wrapper.text()).toContain("ORD-9");
      expect(wrapper.text()).not.toContain("Invalid Date");
      wrapper.unmount();
    });

    it("does not show an on-time rate or rating that nothing measures", async () => {
      // Both were constants (92% and 4.8/5), shown as if they were today's.
      const wrapper = mount(ServiceView);
      await flushPromises();

      expect(wrapper.text()).not.toContain("serviceView.onTimeRate");
      expect(wrapper.text()).not.toContain("serviceView.customerRating");
      wrapper.unmount();
    });
  });

  it("clears a served dish at once, and brings it back if the server refuses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const wrapper = mount(ServiceView);
    await flushPromises();
    await startDeliveryOn(wrapper);
    let refuse!: (reason: Error) => void;
    vi.mocked(api.put).mockReturnValue(
      new Promise((_resolve, reject) => (refuse = reject)) as never,
    );
    const delivered = () => wrapper.findAll(".ui-stat-value")[2]!.text();

    await wrapper
      .findAll("button")
      .find((button) => button.text() === "serviceView.confirmDelivery")!
      .trigger("click");
    expect(wrapper.text()).not.toContain("serviceView.confirmDelivery");
    expect(delivered()).toBe("1");

    refuse(new Error("offline"));
    await flushPromises();
    expect(wrapper.text()).toContain("serviceView.confirmDelivery");
    expect(delivered()).toBe("0");
    expect(toastError).toHaveBeenCalledWith("serviceView.actionFailed");
    wrapper.unmount();
  });

  it("offers an owner no delivery buttons the API would refuse", async () => {
    authState.user = { id: 1, username: "owner", role: 1 };
    const wrapper = mount(ServiceView);
    await flushPromises();

    expect(wrapper.text()).toContain("ORD-1");
    expect(wrapper.text()).not.toContain("serviceView.startDelivery");
    expect(wrapper.find('[data-testid="delivery-role-hint"]').exists()).toBe(
      true,
    );
    wrapper.unmount();
  });
});
