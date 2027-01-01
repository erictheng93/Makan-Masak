// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { reactive, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrdersView from "./OrdersView.vue";
import { api } from "@/services/api";
import type { Order } from "@/types";

const orderStore = vi.hoisted(() => ({
  orders: [] as Order[],
  error: null as string | null,
  fetchOrders: vi.fn().mockResolvedValue(undefined),
  refetchOrders: vi.fn().mockResolvedValue(undefined),
  updateOrderStatus: vi.fn().mockResolvedValue(true),
  cancelOrder: vi.fn().mockResolvedValue(true),
  pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
}));
const authStore = vi.hoisted(() => ({
  user: { role: 1 },
  restaurantId: "restaurant-1",
}));

// locale is not decoration here: the view formats timestamps through
// useDateFormatter, which reads locale.value to pick a date format. A mock
// returning only `t` makes that read throw.
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: { amount?: string; status?: string }) =>
      [key, params?.amount, params?.status].filter(Boolean).join(" "),
    locale: ref("zh-TW"),
  }),
}));

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

const toastError = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("vue-toastification", () => ({
  useToast: () => ({ error: toastError, success: toastSuccess }),
}));

vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({
    formatPrice: (value: number) => `$${value}`,
  }),
}));

const confirmModal = vi.hoisted(() => vi.fn());
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: confirmModal }),
}));

vi.mock("@/stores/order", () => ({
  useOrderStore: () => reactive(orderStore),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => reactive(authStore),
}));

vi.mock("@/services/api", () => ({
  api: {
    get: vi.fn().mockResolvedValue({ data: { data: {} } }),
    post: vi.fn(),
  },
}));

const makeOrder = (overrides: Partial<Order> = {}): Order => ({
  id: "019fc320-c159-700c-a66c-39c9b98ed964",
  restaurantId: "019f9373-397c-7202-99d6-24c61976f3ff",
  tableId: 2,
  table: { id: 2, number: "A1" },
  orderNumber: "019FA136-CFE3-709F-A2AB-F8A3EBCD31A1-MSBYTLO8-DCV5",
  orderType: "table",
  status: "pending",
  totalAmount: 12000,
  items: [],
  customerInfo: { name: "Test Customer" },
  createdAt: Date.parse("2026-08-03T10:00:00.000Z"),
  updatedAt: Date.parse("2026-08-03T10:00:00.000Z"),
  ...overrides,
});

describe("OrdersView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirmModal.mockResolvedValue(true);
    orderStore.orders = [];
    orderStore.error = null;
    orderStore.pagination = { page: 1, limit: 20, total: 0, totalPages: 1 };
    authStore.user.role = 1;
    authStore.restaurantId = "restaurant-1";
  });

  it("scopes platform-admin stats to the selected restaurant and ignores old responses after switching", async () => {
    authStore.user.role = 0;
    const state = reactive(authStore);
    let completeOld!: (value: unknown) => void;
    vi.mocked(api.get).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          completeOld = resolve;
        }) as never,
    );
    const wrapper = mount(OrdersView);
    await Promise.resolve();
    expect(api.get).toHaveBeenCalledWith("/orders/stats", {
      params: { restaurantId: "restaurant-1" },
    });
    vi.mocked(api.get).mockResolvedValueOnce({
      data: { data: { pendingOrders: 9 } },
    } as never);
    state.restaurantId = "restaurant-2";
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith("/orders/stats", {
      params: { restaurantId: "restaurant-2" },
    });
    expect(wrapper.get('[data-testid="admin-orders-stats"]').text()).toContain(
      "9",
    );
    completeOld({ data: { data: { pendingOrders: 7 } } });
    await flushPromises();
    expect(wrapper.get('[data-testid="admin-orders-stats"]').text()).toContain(
      "9",
    );
    expect(
      wrapper.get('[data-testid="admin-orders-stats"]').text(),
    ).not.toContain("7");
    wrapper.unmount();
  });

  it("shows dashes, not zeros, while nobody knows the totals", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    vi.mocked(api.get).mockRejectedValueOnce(new Error("offline"));
    const wrapper = mount(OrdersView);
    await flushPromises();
    expect(
      wrapper
        .get('[data-testid="admin-orders-stats"]')
        .findAll("dd")
        .map((dd) => dd.text()),
    ).toEqual(["–", "–", "–", "–"]);
    wrapper.unmount();
  });

  it("says the orders did not load, not that there are none", async () => {
    orderStore.error = "no connection";
    const wrapper = mount(OrdersView);
    const problem = wrapper.get('[role="alert"]').text();
    expect(problem).toContain("orderStore.fetchFailed");
    expect(problem).toContain("no connection");
    expect(wrapper.text()).not.toContain("orders.empty.title");

    orderStore.fetchOrders.mockClear();
    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    expect(orderStore.fetchOrders).toHaveBeenCalledOnce();
    expect(orderStore.fetchOrders).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1 }),
    );
  });

  it("renders API order numbers", () => {
    orderStore.orders = [makeOrder()];

    const wrapper = mount(OrdersView);

    expect(wrapper.text()).toContain(
      "019FA136-CFE3-709F-A2AB-F8A3EBCD31A1-MSBYTLO8-DCV5",
    );
  });

  it("renders API table numbers in the table-number cells", () => {
    const order = makeOrder();
    orderStore.orders = [order];

    const wrapper = mount(OrdersView);

    const tableCells = wrapper.findAll(
      `[data-testid="admin-order-table-${order.id}"]`,
    );

    expect(tableCells.length).toBeGreaterThan(0);
    expect(tableCells.every((cell) => cell.text() === "A1")).toBe(true);
  });

  it("searches by real order number", async () => {
    orderStore.orders = [makeOrder()];

    const wrapper = mount(OrdersView);

    await wrapper
      .get('[data-testid="admin-orders-search"]')
      .setValue("MSBYTLO8");

    expect(wrapper.text()).toContain(
      "019FA136-CFE3-709F-A2AB-F8A3EBCD31A1-MSBYTLO8-DCV5",
    );
  });

  it("requests server-side search and renders pagination", async () => {
    orderStore.pagination = { page: 1, limit: 20, total: 21, totalPages: 2 };
    const wrapper = mount(OrdersView);
    const search = wrapper.get('[data-testid="admin-orders-search"]');
    vi.useFakeTimers();
    try {
      await search.setValue("MSB");
      await search.setValue("MSBYTLO8");
      expect(orderStore.fetchOrders).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(300);
      expect(orderStore.fetchOrders).toHaveBeenCalledTimes(2);
      expect(api.get).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
    expect(orderStore.fetchOrders).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: "MSBYTLO8", page: 1, limit: 20 }),
    );
    await wrapper
      .get('[data-testid="admin-orders-next-page"]')
      .trigger("click");
    expect(orderStore.fetchOrders).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, limit: 20 }),
    );
  });

  it("shows the stat cards to the roles that may read them, and not a wall of zeros to the others", async () => {
    const asOwner = mount(OrdersView);
    await flushPromises();
    expect(asOwner.find('[data-testid="admin-orders-stats"]').exists()).toBe(
      true,
    );

    authStore.user.role = 4;
    try {
      const asCashier = mount(OrdersView);
      await flushPromises();
      expect(
        asCashier.find('[data-testid="admin-orders-stats"]').exists(),
      ).toBe(false);
    } finally {
      authStore.user.role = 1;
    }
  });

  it("starts the stats request without waiting for the order list", async () => {
    let releaseOrders!: () => void;
    orderStore.fetchOrders.mockImplementationOnce(
      () => new Promise<void>((resolve) => (releaseOrders = resolve)),
    );
    const wrapper = mount(OrdersView);
    await Promise.resolve();
    expect(orderStore.fetchOrders).toHaveBeenCalledOnce();
    expect(
      vi.mocked(api.get).mock.calls.filter(([url]) => url === "/orders/stats"),
    ).toHaveLength(1);
    releaseOrders();
    await flushPromises();
    wrapper.unmount();
  });

  it("sends the selected delivery type to the server", async () => {
    const wrapper = mount(OrdersView);

    await wrapper
      .get('[data-testid="admin-orders-type-filter"]')
      .setValue("delivery");

    expect(orderStore.fetchOrders).toHaveBeenLastCalledWith(
      expect.objectContaining({ fulfillmentType: "delivery", page: 1 }),
    );
  });

  it("refreshes the list and stat cards in the background, keeping the filters", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = mount(OrdersView);
      await flushPromises();
      expect(orderStore.refetchOrders).not.toHaveBeenCalled();
      const statsLoads = () =>
        vi.mocked(api.get).mock.calls.filter(([url]) => url === "/orders/stats")
          .length;
      const statsBefore = statsLoads();

      await vi.advanceTimersByTimeAsync(30_000);
      expect(orderStore.refetchOrders).toHaveBeenCalledOnce();
      expect(statsLoads()).toBe(statsBefore + 1);

      wrapper.unmount();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(orderStore.refetchOrders).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  // A cashier's refund needs an owner's approval, so it starts at the till.
  it.each([
    [1, true],
    [4, false],
  ])("offers role %i a refund on a paid order: %s", (role, offered) => {
    authStore.user.role = role;
    const order = makeOrder({
      status: "paid",
      paymentTransactionId: "txn-1",
    });
    orderStore.orders = [order];
    const wrapper = mount(OrdersView);

    expect(
      wrapper.find(`[data-testid="admin-order-refund-${order.id}"]`).exists(),
    ).toBe(offered);
  });

  it("uses the shared role permissions when rendering status actions", () => {
    const order = makeOrder({ status: "confirmed" });
    orderStore.orders = [order];

    const ownerView = mount(OrdersView);
    expect(
      ownerView.find(`[data-testid="admin-order-update-${order.id}"]`).exists(),
    ).toBe(true);
    ownerView.unmount();

    authStore.user.role = 3;
    const serviceCrewView = mount(OrdersView);
    expect(
      serviceCrewView
        .find(`[data-testid="admin-order-update-${order.id}"]`)
        .exists(),
    ).toBe(false);
  });

  it("does not offer a fulfilment update that marks a delivered order paid", () => {
    const order = makeOrder({ status: "delivered" });
    orderStore.orders = [order];

    const wrapper = mount(OrdersView);

    expect(
      wrapper.find(`[data-testid="admin-order-update-${order.id}"]`).exists(),
    ).toBe(false);
  });

  // The server's machine allows preparing -> cancelled and ready -> cancelled.
  // This screen used to offer the button only for pending and confirmed, so a
  // customer who left once the kitchen had started gave the owner no way out
  // except pushing the order to paid — recording revenue that never arrived,
  // in a state nothing can reverse (#310).
  it.each(["preparing", "ready"] as const)(
    "offers cancellation from %s, which the server accepts",
    (status) => {
      const order = makeOrder({ status });
      orderStore.orders = [order];
      const wrapper = mount(OrdersView);

      expect(
        wrapper.find(`[data-testid="admin-order-cancel-${order.id}"]`).exists(),
      ).toBe(true);
    },
  );

  it.each([
    ["pending", "cash", undefined, "orders.confirms.cancelOrder"],
    [
      "completed",
      "cash",
      undefined,
      "orders.confirms.cancelPaidOrderCash $120",
    ],
    ["completed", "card", undefined, "orders.confirms.cancelPaidOrder $120"],
    // A split payment reaches the client without a method.
    ["completed", undefined, undefined, "orders.confirms.cancelPaidOrder $120"],
    ["partial_refunded", "cash", 50, "orders.confirms.cancelPaidOrderCash $70"],
  ] as const)(
    "says how to return the money for payment %s by %s",
    async (paymentStatus, paymentMethod, refundAmount, message) => {
      const order = makeOrder({
        totalAmount: 120,
        paymentStatus,
        paymentMethod,
        refundAmount,
      });
      orderStore.orders = [order];
      const wrapper = mount(OrdersView);

      await wrapper
        .get(`[data-testid="admin-order-cancel-${order.id}"]`)
        .trigger("click");
      await flushPromises();

      expect(confirmModal).toHaveBeenCalledWith(
        expect.objectContaining({ message }),
      );
      expect(orderStore.cancelOrder).toHaveBeenCalledWith(order.id);
      expect(toastError).not.toHaveBeenCalled();
    },
  );

  it("shows why a cancellation was refused", async () => {
    const order = makeOrder({ paymentStatus: "completed" });
    orderStore.orders = [order];
    orderStore.error = "refund the market checkout first";
    orderStore.cancelOrder.mockResolvedValueOnce(false);
    const wrapper = mount(OrdersView);

    await wrapper
      .get(`[data-testid="admin-order-cancel-${order.id}"]`)
      .trigger("click");
    await flushPromises();

    expect(toastError).toHaveBeenCalledWith("refund the market checkout first");
  });

  it("does not offer cancellation to a role the server would 403", () => {
    // ROLE_STATUS_PERMISSIONS grants "cancelled" to admin and owner only, but
    // this route is also served to chef, service crew and cashier. The button
    // used to render for all of them with no role check at all.
    const order = makeOrder({ status: "preparing" });
    orderStore.orders = [order];

    for (const role of [2, 3, 4]) {
      authStore.user.role = role;
      const view = mount(OrdersView);
      expect(
        view.find(`[data-testid="admin-order-cancel-${order.id}"]`).exists(),
      ).toBe(false);
      view.unmount();
    }
  });

  it.each([
    ["pending", "confirmed"],
    ["confirmed", "preparing"],
    ["preparing", "ready"],
    ["ready", "delivered"],
  ] as const)(
    "names the next step of a %s order, takes it and says so",
    async (status, next) => {
      const order = makeOrder({ status });
      orderStore.orders = [order];
      const wrapper = mount(OrdersView);
      const button = wrapper.get(
        `[data-testid="admin-order-update-${order.id}"]`,
      );
      expect(button.text()).toBe(`orders.advance.${next}`);

      await button.trigger("click");
      await flushPromises();

      expect(orderStore.updateOrderStatus).toHaveBeenCalledWith(order.id, next);
      expect(toastSuccess).toHaveBeenCalledWith(
        `orders.advanced orders.status.${next}`,
      );
    },
  );

  it("does not claim success when the update was refused", async () => {
    const order = makeOrder();
    orderStore.orders = [order];
    orderStore.updateOrderStatus.mockResolvedValueOnce(false);
    const wrapper = mount(OrdersView);

    await wrapper
      .get(`[data-testid="admin-order-update-${order.id}"]`)
      .trigger("click");
    await flushPromises();

    expect(toastError).toHaveBeenCalledWith("orders.updateFailed");
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it("lets staff take the next step from the order details", async () => {
    const order = makeOrder();
    orderStore.orders = [order];
    const wrapper = mount(OrdersView, {
      global: { stubs: { teleport: true } },
    });
    await wrapper
      .get(`[data-testid="admin-order-view-${order.id}"]`)
      .trigger("click");
    const dialog = wrapper.get('[role="dialog"]');
    expect(dialog.text()).toContain("Test Customer");

    await dialog
      .get('[data-testid="admin-order-detail-update"]')
      .trigger("click");
    await flushPromises();

    expect(orderStore.updateOrderStatus).toHaveBeenCalledWith(
      order.id,
      "confirmed",
    );
  });

  it("offers a way back when the filters match nothing", async () => {
    const wrapper = mount(OrdersView);
    expect(
      wrapper.find('[data-testid="admin-orders-clear-filters"]').exists(),
    ).toBe(false);
    await wrapper
      .get('[data-testid="admin-orders-status-filter"]')
      .setValue("cancelled");
    orderStore.fetchOrders.mockClear();

    await wrapper
      .get('[data-testid="admin-orders-clear-filters"]')
      .trigger("click");

    expect(orderStore.fetchOrders).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, status: undefined }),
    );
  });

  it("sends one advance for a double tap", async () => {
    const order = makeOrder();
    orderStore.orders = [order];
    let finish!: (value: boolean) => void;
    orderStore.updateOrderStatus.mockReturnValueOnce(
      new Promise<boolean>((resolve) => (finish = resolve)),
    );
    const wrapper = mount(OrdersView);
    const button = wrapper.get(
      `[data-testid="admin-order-update-${order.id}"]`,
    );

    await button.trigger("click");
    await button.trigger("click");

    expect(orderStore.updateOrderStatus).toHaveBeenCalledOnce();
    expect(button.attributes("disabled")).toBeDefined();
    finish(true);
    await flushPromises();
    expect(button.attributes("disabled")).toBeUndefined();
  });

  it("keeps the open dialog on the refetched row, and open once it leaves", async () => {
    const order = makeOrder();
    orderStore.orders = [order];
    const wrapper = mount(OrdersView, {
      global: { stubs: { teleport: true } },
    });
    await wrapper
      .get(`[data-testid="admin-order-view-${order.id}"]`)
      .trigger("click");

    reactive(orderStore).orders = [makeOrder({ status: "confirmed" })];
    await flushPromises();
    expect(wrapper.get('[role="dialog"]').text()).toContain(
      "orders.status.confirmed",
    );

    reactive(orderStore).orders = [];
    await flushPromises();
    expect(wrapper.get('[role="dialog"]').text()).toContain(
      "orders.status.confirmed",
    );
  });

  it("cancels once, busy until the same page is read again", async () => {
    const order = makeOrder();
    orderStore.orders = [order];
    let finish!: (value: boolean) => void;
    orderStore.cancelOrder.mockReturnValueOnce(
      new Promise<boolean>((resolve) => (finish = resolve)),
    );
    const wrapper = mount(OrdersView);
    await flushPromises();
    orderStore.fetchOrders.mockClear();
    const button = wrapper.get(
      `[data-testid="admin-order-cancel-${order.id}"]`,
    );

    await button.trigger("click");
    await flushPromises();
    await button.trigger("click");

    expect(orderStore.cancelOrder).toHaveBeenCalledOnce();
    expect(button.text()).toBe("common.processing");
    finish(true);
    await flushPromises();
    expect(orderStore.refetchOrders).toHaveBeenCalledOnce();
    expect(orderStore.fetchOrders).not.toHaveBeenCalled();
  });

  it("marks a part refund and offers no full refund on it", () => {
    const order = makeOrder({
      status: "paid",
      paymentStatus: "partial_refunded",
      paymentTransactionId: "txn-1",
      refundAmount: 50,
    });
    orderStore.orders = [order];
    const wrapper = mount(OrdersView);

    expect(wrapper.text()).toContain("orders.partiallyRefunded");
    expect(
      wrapper.find(`[data-testid="admin-order-refund-${order.id}"]`).exists(),
    ).toBe(false);
    wrapper.unmount();
  });

  it("holds the old rows inert while a filter loads", async () => {
    orderStore.orders = [makeOrder()];
    const wrapper = mount(OrdersView);
    await flushPromises();
    let done!: () => void;
    orderStore.fetchOrders.mockImplementationOnce(
      () => new Promise<void>((resolve) => (done = resolve)),
    );

    await wrapper
      .get('[data-testid="admin-orders-status-filter"]')
      .setValue("ready");
    const list = () => wrapper.get('[data-testid="admin-orders-list"]');
    expect(list().attributes("aria-busy")).toBe("true");
    expect(list().attributes("inert")).toBeDefined();

    done();
    await flushPromises();
    expect(list().attributes("inert")).toBeUndefined();
    wrapper.unmount();
  });

  it("says a cancellation worked", async () => {
    const order = makeOrder();
    orderStore.orders = [order];
    const wrapper = mount(OrdersView);

    await wrapper
      .get(`[data-testid="admin-order-cancel-${order.id}"]`)
      .trigger("click");
    await flushPromises();

    expect(toastSuccess).toHaveBeenCalledWith("orders.cancelledNotice");
    wrapper.unmount();
  });
});
