// @vitest-environment jsdom

import { flushPromises, shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";

// shallowMount's auto-stub renders every declared prop as an attribute of a
// <xxx-stub> element, and Vue sets `isConnected` on it as a DOM property --
// which Node defines as a read-only getter, hence a "Failed setting prop"
// warning per render. These stubs declare the prop without rendering it.
const stubWithIsConnected = (name: string) =>
  defineComponent({
    name,
    props: { isConnected: { type: Boolean, default: false } },
    render: () => h("div"),
  });
const stubs = {
  KitchenHeader: stubWithIsConnected("KitchenHeader"),
};

const mocks = vi.hoisted(() => ({
  fetchOrders: vi.fn(),
  info: vi.fn(),
  handleSSEEvent: vi.fn(),
  subscriptions: new Map<string, (event: unknown) => void>(),
  unsubscribe: vi.fn(),
  connect: vi.fn(),
  status: null as null | { value: string },
}));

vi.mock("pinia", async (importOriginal) => {
  const { toRefs } = await import("vue");
  return {
    ...(await importOriginal<typeof import("pinia")>()),
    storeToRefs: (store: object) => toRefs(store as Record<string, unknown>),
  };
});

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ error: vi.fn(), success: vi.fn(), info: mocks.info }),
}));
vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      `${key}:${params?.name ?? ""}`,
  }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    isAuthenticated: true,
    isChef: true,
    restaurantId: "r1",
    user: { name: "Chef" },
  }),
}));
vi.mock("@/stores/settings", () => ({
  // Auto-refresh off: the reconnect catch-up is the only thing that fetches.
  useSettingsStore: () => ({ autoRefresh: false, refreshInterval: 30 }),
}));
const filterState = vi.hoisted(() => ({ active: false, clear: vi.fn() }));
const ordersState = vi.hoisted(() => ({
  store: null as null | {
    orders: unknown[];
    loading: boolean;
    lastUpdated: Date | null;
  },
}));
vi.mock("@/stores/orders", async () => {
  const { reactive } = await import("vue");
  return {
    useOrdersStore: () => {
      ordersState.store ??= reactive({
        orders: [],
        stats: {},
        loading: false,
        lastUpdated: null,
        error: null,
        fetchOrders: mocks.fetchOrders,
        handleSSEEvent: mocks.handleSSEEvent,
      });
      return ordersState.store;
    },
  };
});
vi.mock("@/stores/orderManagement", () => ({
  useOrderManagementStore: () => ({
    filterOrders: (orders: unknown[]) => orders,
    sortOrders: (orders: unknown[]) => orders,
    hasActiveFilters: filterState.active,
    clearFilters: filterState.clear,
  }),
}));
vi.mock("@/composables/useAudioNotifications", () => ({
  useAudioNotifications: () => ({ handleSSEEvent: vi.fn() }),
}));
vi.mock("@/services/realtimeService", async () => {
  const { ref, computed } = await import("vue");
  const status = ref("disconnected");
  mocks.status = status;
  return {
    useKitchenRealtimeService: () => ({
      status,
      isConnected: computed(() => status.value === "connected"),
      subscribe: vi.fn(
        (types: string[], callback: (event: unknown) => void) => {
          const id = types.join(",");
          mocks.subscriptions.set(id, callback);
          return id;
        },
      ),
      unsubscribe: mocks.unsubscribe,
      connect: mocks.connect,
      disconnect: vi.fn(),
    }),
  };
});

import EnhancedKitchenDashboard from "./EnhancedKitchenDashboard.vue";
import KanbanBoard from "@/components/orders/KanbanBoard.vue";
import OrderDetailsModal from "@/components/orders/OrderDetailsModal.vue";

describe("EnhancedKitchenDashboard realtime catch-up", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ordersState.store = null;
    mocks.subscriptions.clear();
    mocks.status!.value = "disconnected";
    mocks.connect.mockImplementation(async () => {
      mocks.status!.value = "connected";
    });
  });

  it("does not subscribe or connect after unmount during initial order loading", async () => {
    let finish!: () => void;
    mocks.fetchOrders.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const wrapper = shallowMount(EnhancedKitchenDashboard, {
      props: { restaurantId: "r1" },
      global: { stubs },
    });
    wrapper.unmount();
    finish();
    await flushPromises();
    expect(mocks.subscriptions.size).toBe(0);
    expect(mocks.connect).not.toHaveBeenCalled();
  });

  it("shows menu supply notifications without invoking the order reducer", async () => {
    const wrapper = shallowMount(EnhancedKitchenDashboard, {
      props: { restaurantId: "r1" },
      global: { stubs },
    });
    await flushPromises();
    const callback = mocks.subscriptions.get("menu_availability_update");
    expect(callback).toBeTypeOf("function");
    callback?.({
      type: "menu_availability_update",
      restaurantId: "other",
      data: { menuItemName: "Laksa", isAvailable: false },
    });
    expect(mocks.info).not.toHaveBeenCalled();
    callback?.({
      type: "menu_availability_update",
      restaurantId: "r1",
      data: { menuItemName: "Laksa", isAvailable: false },
    });
    expect(mocks.info).toHaveBeenCalledWith("realtime.menuUnavailable:Laksa");
    callback?.({
      type: "menu_availability_update",
      restaurantId: "r1",
      data: { menuItemName: "Laksa", isAvailable: true, inventoryCount: 0 },
    });
    expect(mocks.info).toHaveBeenLastCalledWith(
      "realtime.menuUnavailable:Laksa",
    );
    expect(mocks.handleSSEEvent).not.toHaveBeenCalled();
    wrapper.unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledWith("menu_availability_update");
  });

  it("refetches orders when the socket reconnects, not on the first connect", async () => {
    const wrapper = shallowMount(EnhancedKitchenDashboard, {
      props: { restaurantId: "r1" },
      global: { stubs },
    });
    await flushPromises();

    // Initial load only; the first "connected" must not fetch a second time.
    expect(mocks.connect).toHaveBeenCalledWith("r1");
    expect(mocks.fetchOrders).toHaveBeenCalledOnce();

    mocks.status!.value = "reconnecting";
    await flushPromises();
    mocks.status!.value = "connected";
    await flushPromises();

    expect(mocks.fetchOrders).toHaveBeenCalledTimes(2);
    expect(mocks.fetchOrders).toHaveBeenLastCalledWith("r1");
    wrapper.unmount();
  });

  // Seen on production: an idle kitchen screen (no orders) flashed a
  // full-screen white loading overlay on every 30s auto-refresh.
  it("keeps the board steady during a background refresh with no orders", async () => {
    const wrapper = shallowMount(EnhancedKitchenDashboard, {
      global: { stubs },
    });
    await flushPromises();
    const store = ordersState.store!;

    // First load: nothing has arrived yet, so the overlay is right.
    store.loading = true;
    await flushPromises();
    expect(wrapper.text()).toContain("kitchen.loadingOrders");

    store.loading = false;
    store.lastUpdated = new Date();
    await flushPromises();
    const idle = wrapper.text();
    expect(idle).not.toContain("kitchen.loadingOrders");

    // Background refresh: nothing on screen may change.
    store.loading = true;
    await flushPromises();
    expect(wrapper.text()).toBe(idle);
    wrapper.unmount();
  });

  it("keeps the open details dialog on the order's current state", async () => {
    const wrapper = shallowMount(EnhancedKitchenDashboard, {
      props: { restaurantId: "r1" },
      global: { stubs },
    });
    await flushPromises();
    const order = { id: "o1", status: "confirmed", items: [] };
    ordersState.store!.orders = [order];
    await flushPromises();
    wrapper.findComponent(KanbanBoard).vm.$emit("view-details", order);
    await flushPromises();

    // The store replaces the object on every update.
    ordersState.store!.orders = [{ ...order, status: "preparing" }];
    await flushPromises();
    expect(
      wrapper.findComponent(OrderDetailsModal).props("order"),
    ).toMatchObject({ status: "preparing" });

    // Cancelled or served: it has left the board, so the dialog goes too.
    ordersState.store!.orders = [];
    await flushPromises();
    expect(wrapper.findComponent(OrderDetailsModal).exists()).toBe(false);
  });

  it("says on the board that a filter is hiding orders, and lifts it", async () => {
    filterState.active = true;
    const wrapper = shallowMount(EnhancedKitchenDashboard, {
      props: { restaurantId: "r1" },
      global: { stubs },
    });
    await flushPromises();

    await wrapper.get('[data-testid="board-clear-filters"]').trigger("click");

    expect(filterState.clear).toHaveBeenCalledOnce();
    filterState.active = false;
  });
});
