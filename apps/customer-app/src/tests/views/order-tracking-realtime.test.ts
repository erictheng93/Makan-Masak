import { mount } from "@vue/test-utils";
import { nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearCustomerAccessToken,
  setCustomerAccessToken,
} from "@/services/customerAccessToken";
import OrderTrackingView from "@/views/OrderTrackingView.vue";
import TimelineItem from "@/components/TimelineItem.vue";
import { orderApi } from "@/services/orderApi";
import { RealtimeEventType } from "@makanmasak/shared-types";

const websocketOptions = vi.hoisted(() => ({
  current: null as null | {
    getUrl: () => Promise<string>;
    onMessage: (message: unknown) => void;
    connectionStatus?: { value: string };
  },
}));

const routerPush = vi.hoisted(() => vi.fn());
const orderQueryData = ref<Record<string, unknown> | null>(null);
const queryClient = vi.hoisted(() => ({
  setQueryData: vi.fn(),
  getQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
}));
const toast = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
// A plain `{ value }` stands in for the mutation's isPending ref.
const cancelPending = vi.hoisted(() => ({ value: false }));
const mutationOptions = vi.hoisted(() => ({
  current: null as null | { mutationFn: () => Promise<unknown> },
}));

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: routerPush }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => toast,
}));

vi.mock("@tanstack/vue-query", () => ({
  useQueryClient: () => queryClient,
  useQuery: () => ({
    data: orderQueryData,
    isLoading: ref(false),
    error: ref(null),
    refetch: vi.fn(),
  }),
  useMutation: (options: { mutationFn: () => Promise<unknown> }) => {
    mutationOptions.current = options;
    return { mutate: vi.fn(), isPending: cancelPending };
  },
}));

vi.mock("@/composables/useWebSocket", () => ({
  useWebSocket: (options: {
    getUrl: () => Promise<string>;
    onMessage: (message: unknown) => void;
  }) => {
    const connectionStatus = ref("disconnected");
    websocketOptions.current = { ...options, connectionStatus };
    return {
      connectionStatus,
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
  },
}));

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string) => key,
  }),
}));

vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: (value: number) => String(value) }),
}));

vi.mock("@/services/orderApi", () => ({
  orderApi: {
    getGuestRealtimeToken: vi.fn(),
    getGuestOrder: vi.fn(),
    getOrder: vi.fn(),
    cancelOrder: vi.fn(),
    cancelGuestOrder: vi.fn(),
    getCustomerRealtimeToken: vi.fn(),
  },
}));

function mountView(props: Record<string, unknown> = {}) {
  return mount(OrderTrackingView, {
    props: {
      restaurantId: "restaurant-1",
      tableId: 7,
      orderId: "1001",
      ...props,
    },
    shallow: true,
    // The bar holds the back button.
    global: { stubs: { AppBar: false } },
  });
}

describe("OrderTrackingView guest realtime URL", () => {
  beforeEach(() => {
    websocketOptions.current = null;
    routerPush.mockReset();
    orderQueryData.value = null;
    queryClient.setQueryData.mockReset();
    queryClient.invalidateQueries.mockReset();
    queryClient.setQueryData.mockImplementation(
      (_key: unknown, updater: (current: unknown) => unknown) => {
        orderQueryData.value = updater(orderQueryData.value) as Record<
          string,
          unknown
        >;
      },
    );
    localStorage.clear();
    vi.mocked(orderApi.getGuestRealtimeToken).mockReset();
    localStorage.setItem("guest_auth_token", "guest-token");
    localStorage.setItem("makanmakan_table_qr:restaurant-1:7", "signed-qr");
  });

  it("shows persisted per-coupon discounts alongside the order total", () => {
    orderQueryData.value = {
      id: "1001",
      orderNumber: "ORDER-1",
      status: "pending",
      items: [],
      subtotal: 100,
      totalAmount: 67,
      discountAmount: 33,
      appliedCoupons: [
        { couponId: 1, code: "TEN", name: "Ten percent", discountAmount: 10 },
        {
          couponId: 2,
          code: "TWENTY",
          name: "Twenty percent",
          discountAmount: 18,
        },
        { couponId: 3, code: "FIVE", name: "Five off", discountAmount: 5 },
      ],
    };
    const wrapper = mountView();
    expect(wrapper.text()).toContain("Ten percent (TEN)");
    expect(wrapper.text()).toContain("Twenty percent (TWENTY)");
    expect(wrapper.text()).toContain("Five off (FIVE)");
    expect(wrapper.text()).toContain("-18");
    expect(wrapper.text()).not.toContain("cart.discount");
    expect(wrapper.text()).not.toContain("-33");
    expect(wrapper.get('[data-testid="order-total"]').text()).toBe("67");
    wrapper.unmount();
  });

  it.each([undefined, []])(
    "retains the aggregate discount for legacy orders (%s)",
    (appliedCoupons) => {
      orderQueryData.value = {
        id: "1001",
        orderNumber: "ORDER-1",
        status: "pending",
        items: [],
        subtotal: 100,
        totalAmount: 80,
        discountAmount: 20,
        appliedCoupons,
      };
      const wrapper = mountView();
      expect(wrapper.text()).toContain("cart.discount");
      expect(wrapper.text()).toContain("-20");
      wrapper.unmount();
    },
  );

  it("shows the delivery fee that the total includes, and no row without one", async () => {
    const order = {
      id: "1001",
      orderNumber: "ORDER-1",
      status: "pending",
      items: [],
      subtotal: 100,
      totalAmount: 130,
      deliveryInfo: { type: "delivery", deliveryFee: 30 },
    };
    orderQueryData.value = order;
    const wrapper = mountView();
    const fee = wrapper.find('[data-testid="order-delivery-fee"]');
    expect(fee.text()).toContain("shopCart.deliveryFee");
    expect(fee.text()).toContain("30");

    orderQueryData.value = {
      ...order,
      totalAmount: 100,
      deliveryInfo: { type: "takeaway", deliveryFee: 0 },
    };
    await nextTick();
    expect(wrapper.find('[data-testid="order-delivery-fee"]').exists()).toBe(
      false,
    );
  });

  it("uses the guest order token when a shop order has no signed table QR", async () => {
    vi.mocked(orderApi.getGuestRealtimeToken).mockResolvedValue({
      token: "realtime-token",
      expiresAt: "2099-01-01T00:00:00.000Z",
      wsUrl:
        "wss://realtime.example.test/customer/order:1001?token=realtime-token",
    });
    const wrapper = mountView({ tableId: 0, isShopOrder: true });

    await expect(websocketOptions.current?.getUrl()).resolves.toBe(
      "wss://realtime.example.test/customer/order:1001?token=realtime-token",
    );
    expect(orderApi.getGuestRealtimeToken).toHaveBeenCalledWith({
      restaurantId: "restaurant-1",
      orderId: "1001",
      guestToken: "guest-token",
    });
    wrapper.unmount();
  });

  // A group member joins by invite link, never scans the table QR, and holds
  // only the order-scoped guest token that /tracking-token handed out (#396).
  it("uses the guest order token when a table order has no signed table QR", async () => {
    localStorage.clear();
    localStorage.setItem("guest_auth_token:1001", "member-guest-token");
    vi.mocked(orderApi.getGuestRealtimeToken).mockResolvedValue({
      token: "realtime-token",
      expiresAt: "2099-01-01T00:00:00.000Z",
      wsUrl:
        "wss://realtime.example.test/customer/order:1001?token=realtime-token",
    });
    const wrapper = mountView();

    await expect(websocketOptions.current?.getUrl()).resolves.toBe(
      "wss://realtime.example.test/customer/order:1001?token=realtime-token",
    );
    expect(orderApi.getGuestRealtimeToken).toHaveBeenCalledOnce();
    expect(orderApi.getGuestRealtimeToken).toHaveBeenCalledWith({
      restaurantId: "restaurant-1",
      orderId: "1001",
      guestToken: "member-guest-token",
    });
    wrapper.unmount();
  });

  it("hides the table row and returns shop orders to the shop menu", async () => {
    orderQueryData.value = {
      id: "1001",
      orderNumber: "ORD-1001",
      createdAt: "2026-09-18T00:00:00.000Z",
      items: [],
      subtotal: 0,
      total: 0,
      status: "pending",
      table: null,
    };
    const wrapper = mountView({ tableId: 0, isShopOrder: true });

    expect(wrapper.text()).not.toContain("orderTracking.tableNumber");
    expect(wrapper.get('[data-testid="order-status-title"]').text()).toBe(
      "orderTracking.status.pending",
    );
    await wrapper.get('[data-testid="back-to-menu"]').trigger("click");
    expect(routerPush).toHaveBeenCalledWith(
      "/restaurant/restaurant-1/shop/menu",
    );
    await wrapper.get('[data-testid="continue-ordering"]').trigger("click");
    expect(routerPush).toHaveBeenCalledWith(
      "/restaurant/restaurant-1/shop/menu",
    );
    wrapper.unmount();
  });

  it("updates a shop order's visible status from its order-scoped websocket event", async () => {
    orderQueryData.value = {
      id: "1001",
      orderNumber: "ORD-1001",
      createdAt: "2026-09-18T00:00:00.000Z",
      items: [],
      subtotal: 0,
      total: 0,
      status: "pending",
      table: null,
    };
    const wrapper = mountView({ tableId: 0, isShopOrder: true });

    websocketOptions.current?.onMessage({
      type: "order_status_update",
      timestamp: "2026-09-18T00:01:00.000Z",
      data: { orderId: "1001", status: "preparing" },
    });
    await nextTick();

    expect(wrapper.text()).toContain("orderTracking.status.preparing");
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["order", "1001"],
    });
    wrapper.unmount();
  });

  it("uses and caches the order-scoped WebSocket URL returned by the API", async () => {
    vi.mocked(orderApi.getGuestRealtimeToken).mockResolvedValue({
      token: "realtime-token",
      expiresAt: "2099-01-01T00:00:00.000Z",
      wsUrl:
        "wss://realtime.example.test/customer/order:1001?token=realtime-token",
    });
    const wrapper = mountView();

    const url = await websocketOptions.current?.getUrl();

    expect(url).toBe(
      "wss://realtime.example.test/customer/order:1001?token=realtime-token",
    );
    expect(
      JSON.parse(
        localStorage.getItem(
          "makanmakan_guest_realtime_token:restaurant-1:7:1001",
        ) ?? "{}",
      ),
    ).toMatchObject({
      token: "realtime-token",
      wsUrl:
        "wss://realtime.example.test/customer/order:1001?token=realtime-token",
    });
    wrapper.unmount();
  });

  it("reuses the cached order-scoped WebSocket URL", async () => {
    localStorage.setItem(
      "makanmakan_guest_realtime_token:restaurant-1:7:1001",
      JSON.stringify({
        token: "realtime-token",
        expiresAt: "2099-01-01T00:00:00.000Z",
        wsUrl:
          "wss://realtime.example.test/customer/order:1001?token=realtime-token",
      }),
    );
    const wrapper = mountView();

    const url = await websocketOptions.current?.getUrl();

    expect(url).toBe(
      "wss://realtime.example.test/customer/order:1001?token=realtime-token",
    );
    expect(orderApi.getGuestRealtimeToken).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

describe("OrderTrackingView realtime events", () => {
  const event = (type: RealtimeEventType, data: Record<string, unknown>) => ({
    type,
    eventId: "evt-1",
    timestamp: 1789646758873,
    restaurantId: "restaurant-1",
    data: { orderNumber: "ZSNE-7M3M", ...data },
  });

  beforeEach(() => {
    websocketOptions.current = null;
    cancelPending.value = false;
    queryClient.setQueryData.mockReset();
    queryClient.getQueryData.mockReset();
    queryClient.invalidateQueries.mockReset();
    toast.info.mockReset();
  });

  // The page listens on this order's customer room. Staff cancelling used to
  // reach only the staff rooms, and this handler dropped anything that was not
  // a status update, so an open page kept offering "取消訂單" until reloaded
  // (production, 2026-09-17).
  // Found by the staging smoke check: the owner confirmed in the second
  // between the page's first read and its socket opening, and the diner sat on
  // 待確認 until they reloaded.
  it("re-reads the order every time the socket comes up", async () => {
    const wrapper = mountView();
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();

    websocketOptions.current!.connectionStatus!.value = "connected";
    await nextTick();
    expect(queryClient.invalidateQueries).toHaveBeenCalledOnce();
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["order", "1001"],
    });

    // A drop and a reconnect is the same gap again.
    websocketOptions.current!.connectionStatus!.value = "disconnected";
    await nextTick();
    websocketOptions.current!.connectionStatus!.value = "connected";
    await nextTick();
    expect(queryClient.invalidateQueries).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it("refetches and tells the diner when staff cancel the order", () => {
    queryClient.getQueryData.mockReturnValue({ id: "1001", status: "pending" });
    const wrapper = mountView();

    websocketOptions.current?.onMessage(
      event(RealtimeEventType.ORDER_CANCELLED, {
        orderId: "1001",
        reason: "Cancelled by user",
      }),
    );

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["order", "1001"],
    });
    expect(toast.info).toHaveBeenCalledWith("toast.orderCancelledByRestaurant");
    wrapper.unmount();
  });

  // The diner's own cancel button already confirms with toast.orderCancelled;
  // the server now echoes that cancellation to this page as well.
  it("does not announce a cancellation the diner is making themselves", () => {
    cancelPending.value = true;
    queryClient.getQueryData.mockReturnValue({ id: "1001", status: "pending" });
    const wrapper = mountView();

    websocketOptions.current?.onMessage(
      event(RealtimeEventType.ORDER_CANCELLED, { orderId: "1001" }),
    );

    expect(queryClient.invalidateQueries).toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("does not announce a cancellation the page already shows", () => {
    queryClient.getQueryData.mockReturnValue({
      id: "1001",
      status: "cancelled",
    });
    const wrapper = mountView();

    websocketOptions.current?.onMessage(
      event(RealtimeEventType.ORDER_CANCELLED, { orderId: "1001" }),
    );

    expect(toast.info).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  // Staff edits (items added, a quantity changed, a discount) are republished
  // as NEW_ORDER. On this page it can only mean the order changed.
  it("refetches when staff change the order's lines", () => {
    const wrapper = mountView();

    websocketOptions.current?.onMessage(
      event(RealtimeEventType.NEW_ORDER, {
        orderId: "1001",
        items: [],
        totalAmount: 120,
      }),
    );

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["order", "1001"],
    });
    expect(toast.info).toHaveBeenCalledWith("toast.orderUpdatedByRestaurant");
    wrapper.unmount();
  });

  it("refetches when a runner sets off with the order", () => {
    const wrapper = mountView();

    websocketOptions.current?.onMessage(
      event(RealtimeEventType.ORDER_DELIVERY_CLAIMED, { orderId: "1001" }),
    );

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["order", "1001"],
    });
    expect(toast.info).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("ignores events about another order", () => {
    const wrapper = mountView();

    for (const type of [
      RealtimeEventType.ORDER_CANCELLED,
      RealtimeEventType.NEW_ORDER,
      RealtimeEventType.ORDER_STATUS_UPDATE,
      RealtimeEventType.ORDER_DELIVERY_CLAIMED,
    ]) {
      websocketOptions.current?.onMessage(
        event(type, { orderId: "2002", status: "ready" }),
      );
    }

    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

describe("OrderTrackingView cancel button", () => {
  beforeEach(() => {
    vi.mocked(orderApi.cancelOrder).mockReset();
    vi.mocked(orderApi.cancelGuestOrder).mockReset();
    localStorage.setItem("guest_auth_token", "gt_guest-token");
  });

  // POST /orders/:id/cancel is staff-only, so a diner who ordered through a
  // table QR got 「你沒有執行此操作的權限」 (403). The page already reads a guest
  // order through /guest-orders; cancelling has to take the same route.
  it("cancels through the guest endpoint when the diner ordered as a guest", async () => {
    const wrapper = mountView();

    await mutationOptions.current?.mutationFn();

    expect(orderApi.cancelGuestOrder).toHaveBeenCalledWith("1001");
    expect(orderApi.cancelOrder).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

describe("OrderTrackingView for a signed-in diner", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(orderApi.cancelOrder).mockReset();
    vi.mocked(orderApi.cancelGuestOrder).mockReset();
    setCustomerAccessToken("customer-token");
  });
  afterEach(() => clearCustomerAccessToken());

  it("reads nothing as a guest, and connects with the customer's own token", async () => {
    // Another order's guest token must not turn this one into a guest read.
    localStorage.setItem("guest_auth_token", "gt_other-order");
    vi.mocked(orderApi.getCustomerRealtimeToken).mockResolvedValue({
      token: "customer-realtime",
      expiresAt: "2099-01-01T00:00:00.000Z",
      wsUrl: "wss://realtime.example.test/customer/order:1001?token=c",
    });
    const wrapper = mountView();

    await expect(websocketOptions.current?.getUrl()).resolves.toBe(
      "wss://realtime.example.test/customer/order:1001?token=c",
    );
    expect(orderApi.getCustomerRealtimeToken).toHaveBeenCalledWith("1001");
    await mutationOptions.current?.mutationFn();
    expect(orderApi.cancelOrder).toHaveBeenCalledWith("1001");
    expect(orderApi.cancelGuestOrder).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

describe("OrderTrackingView wording by how the food is handed over", () => {
  const order = (overrides: Record<string, unknown>) => ({
    id: "1001",
    orderNumber: "ORD-1001",
    createdAt: 1789646758873,
    items: [],
    subtotal: 0,
    totalAmount: 0,
    ...overrides,
  });
  const lastStep = (wrapper: ReturnType<typeof mountView>) =>
    wrapper.findAllComponents(TimelineItem).at(-1)?.props("title");

  beforeEach(() => {
    localStorage.clear();
    routerPush.mockReset();
  });

  it.each([
    ["dine_in", "ready", "orderTracking.statusDesc.ready"],
    ["takeaway", "ready", "orderTracking.takeaway.readyDesc"],
    ["dine_in", "delivered", "orderTracking.statusDesc.served"],
    ["takeaway", "delivered", "orderTracking.takeaway.servedDesc"],
    ["delivery", "delivered", "orderTracking.delivery.servedDesc"],
  ])("%s order that is %s says %s", (type, status, sentence) => {
    orderQueryData.value = order({ status, deliveryInfo: { type } });
    const wrapper = mountView();
    expect(wrapper.get("h2").text()).toBe(sentence);
    wrapper.unmount();
  });

  it("ends a shop takeaway with picking up, not with serving at a table", () => {
    orderQueryData.value = order({ status: "delivered", orderType: "shop" });
    const wrapper = mountView({ tableId: 0, isShopOrder: true });
    expect(lastStep(wrapper)).toBe("orderTracking.takeaway.servedStatus");
    expect(wrapper.get('[data-testid="order-status-title"]').text()).toBe(
      "orderTracking.takeaway.servedStatus",
    );
    wrapper.unmount();
  });

  // Diners quote it at the counter when they pay.
  it.each([
    ["dine_in", "preparing", "ORD-1001 · 示範小館"],
    // Already large on the page while the food is on its way out.
    ["takeaway", "ready", "示範小館"],
    ["takeaway", "delivered", "ORD-1001 · 示範小館"],
  ])("%s order that is %s has %s in the bar", (type, status, subtitle) => {
    orderQueryData.value = order({
      status,
      deliveryInfo: { type },
      restaurant: { name: "示範小館" },
    });
    const wrapper = mountView();
    expect(wrapper.get("nav p").text()).toBe(subtitle);
    wrapper.unmount();
  });

  it("marks the step the order is at as the current one", () => {
    orderQueryData.value = order({ status: "preparing" });
    const wrapper = mountView();
    const steps = wrapper.findAllComponents(TimelineItem);
    expect(steps.map((i) => i.props("status"))).toEqual([
      "completed",
      "completed",
      "completed",
      "pending",
      "pending",
    ]);
    expect(steps.map((i) => Boolean(i.props("current")))).toEqual([
      false,
      false,
      true,
      false,
      false,
    ]);
    wrapper.unmount();
  });

  it("promises no preparation time on a cancelled order", () => {
    orderQueryData.value = order({
      status: "cancelled",
      estimatedPrepTime: 15,
    });
    const wrapper = mountView();
    expect(wrapper.text()).not.toContain("orderTracking.estimatedMinutes");
    wrapper.unmount();
  });

  // /orders/:id carries no restaurant or table; back used to lead to
  // /restaurant/undefined/table/undefined.
  it("goes back to the history when opened from it", async () => {
    orderQueryData.value = order({
      status: "delivered",
      restaurantId: "restaurant-9",
    });
    const wrapper = mountView({
      restaurantId: undefined,
      tableId: undefined,
    });
    await wrapper.get('[data-testid="back-to-menu"]').trigger("click");
    expect(routerPush).toHaveBeenLastCalledWith("/orders");
    await wrapper.get('[data-testid="continue-ordering"]').trigger("click");
    expect(routerPush).toHaveBeenLastCalledWith(
      "/restaurant/restaurant-9/shop/order-type",
    );
    wrapper.unmount();
  });

  it("leaves a status change to the live region instead of a second announcement", () => {
    toast.info.mockReset();
    const wrapper = mountView();
    websocketOptions.current?.onMessage({
      type: "order_status_update",
      timestamp: 1789646758873,
      data: { orderId: "1001", status: "ready" },
    });
    expect(toast.info).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});
