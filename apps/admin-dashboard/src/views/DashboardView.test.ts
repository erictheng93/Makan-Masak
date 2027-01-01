// @vitest-environment jsdom

import { flushPromises, shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardView from "./DashboardView.vue";
import OrdersChart from "@/components/dashboard/OrdersChart.vue";
import RecentOrders from "@/components/dashboard/RecentOrders.vue";
import RevenueChart from "@/components/dashboard/RevenueChart.vue";
import TopMenuItems from "@/components/dashboard/TopMenuItems.vue";

const router = vi.hoisted(() => ({ push: vi.fn() }));
const dashboardStore = vi.hoisted(() => ({
  isLoading: false,
  error: null as string | null,
  failedCharts: { revenue: false, orders: false },
  lastUpdated: null,
  todayOrders: 2,
  todayRevenue: 500,
  averageOrderValue: 250,
  completionRate: 0,
  topMenuItems: [],
  revenueChart: [],
  ordersChart: [{ label: "2026-08-28", value: 2 }],
  recentOrders: [
    {
      id: "paid-order",
      orderNumber: "A-101",
      tableNumber: "A1",
      status: "paid",
      total: 300,
      createdAt: "2026-08-28T09:00:00.000Z",
    },
    {
      id: "cancelled-order",
      orderNumber: "A-100",
      tableNumber: "",
      status: "cancelled",
      total: 200,
      createdAt: "2026-08-28T08:00:00.000Z",
    },
  ],
  waitingOrders: 3 as number | null,
  fetchWaitingOrders: vi.fn(),
  fetchDashboardStats: vi.fn(),
  fetchRevenueAnalytics: vi.fn(),
  fetchOrderAnalytics: vi.fn(),
  formatCurrency: vi.fn((amount: number) => `$${amount}`),
  formatPercentage: vi.fn((value: number) => `${value}%`),
}));
const orderStore = vi.hoisted(() => ({
  orders: [],
  isLoading: false,
  fetchOrders: vi.fn(),
}));
const authState = vi.hoisted(() => ({
  user: { id: 10, role: 1 },
  restaurantId: null as string | null,
  hasRestaurantContext: false,
  canAccessAdminFeatures: false,
}));

vi.mock("vue-router", () => ({
  useRouter: () => router,
  RouterLink: { template: "<a><slot /></a>" },
}));
vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/composables/useDateFormatter", () => ({
  useDateFormatter: () => ({ formatRelativeTime: () => "now" }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => authState,
}));
vi.mock("@/stores/dashboard", () => ({
  useDashboardStore: () => dashboardStore,
}));
vi.mock("@/stores/order", () => ({
  useOrderStore: () => orderStore,
}));

describe("DashboardView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.restaurantId = null;
    authState.hasRestaurantContext = false;
  });

  it("renders undifferentiated order totals and dashboard recent orders", async () => {
    const wrapper = shallowMount(DashboardView, {
      global: {
        stubs: {
          LazyChart: { template: "<div><slot /></div>" },
          RouterLink: true,
        },
      },
    });
    await flushPromises();

    expect(wrapper.findComponent(OrdersChart).props("data")).toEqual([
      { label: "2026-08-28", total: 2, date: "2026-08-28" },
    ]);
    expect(wrapper.findComponent(RecentOrders).props("orders")).toEqual(
      dashboardStore.recentOrders,
    );
    expect(orderStore.fetchOrders).not.toHaveBeenCalled();
  });

  it("refreshes the charts as well as the stat cards on its timer, until left", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = shallowMount(DashboardView, {
        global: {
          stubs: {
            LazyChart: { template: "<div><slot /></div>" },
            RouterLink: true,
          },
        },
      });
      await flushPromises();
      expect(dashboardStore.fetchDashboardStats).toHaveBeenCalledOnce();
      expect(dashboardStore.fetchRevenueAnalytics).toHaveBeenCalledOnce();
      expect(dashboardStore.fetchOrderAnalytics).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(30_000);
      expect(dashboardStore.fetchDashboardStats).toHaveBeenCalledTimes(2);
      expect(dashboardStore.fetchRevenueAnalytics).toHaveBeenCalledTimes(2);
      expect(dashboardStore.fetchOrderAnalytics).toHaveBeenCalledTimes(2);

      wrapper.unmount();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(dashboardStore.fetchDashboardStats).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says which panel did not load instead of calling it empty", async () => {
    const before = { ...dashboardStore };
    Object.assign(dashboardStore, {
      error: "offline",
      failedCharts: { revenue: true, orders: false },
      recentOrders: [],
    });
    const wrapper = shallowMount(DashboardView, {
      global: { renderStubDefaultSlot: true },
    });
    await flushPromises();

    expect(wrapper.findComponent(RevenueChart).exists()).toBe(false);
    expect(wrapper.findComponent(OrdersChart).exists()).toBe(true);
    expect(wrapper.findComponent(RecentOrders).exists()).toBe(false);
    expect(wrapper.findComponent(TopMenuItems).exists()).toBe(false);
    expect(wrapper.text().match(/common\.loadFailed/g)).toHaveLength(3);
    Object.assign(dashboardStore, before);
  });

  it("shows today's completion rate, and a dash for a figure it was not given", async () => {
    const before = { ...dashboardStore };
    Object.assign(dashboardStore, {
      lastUpdated: new Date(),
      averageOrderValue: null,
      completionRate: 0.5,
    });
    const wrapper = shallowMount(DashboardView, {
      global: { renderStubDefaultSlot: true },
    });
    await flushPromises();

    const figure = (label: string) =>
      wrapper
        .findAll("dt")
        .find((term) => term.text() === label)
        ?.element.parentElement?.querySelector("dd")
        ?.textContent?.trim();
    expect(figure("dashboard.completionRate")).toBe("0.5%");
    expect(figure("dashboard.averageOrderValue")).toBe("–");
    expect(figure("dashboard.todayRevenue")).toBe("$500");
    Object.assign(dashboardStore, before);
  });

  it("leads with the orders waiting to be confirmed", async () => {
    const wrapper = shallowMount(DashboardView, {
      global: { renderStubDefaultSlot: true },
    });
    await flushPromises();

    expect(dashboardStore.fetchWaitingOrders).toHaveBeenCalledOnce();
    const waiting = wrapper.get('[data-testid="dashboard-waiting-orders"]');
    expect(waiting.text()).toContain("dashboard.waitingOrders");
    expect(waiting.text()).toContain("3");
  });

  it("sends the waiting-list shortcut to the waiting list", () => {
    const wrapper = shallowMount(DashboardView);
    const { quickLinks } = wrapper.vm as unknown as {
      quickLinks: Array<{ to: string; label: string }>;
    };

    expect(quickLinks).toContainEqual({
      to: "/dashboard/seating/waiting-list",
      label: "dashboard.waitingManagement",
    });
    wrapper.unmount();
  });
});
