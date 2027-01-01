import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrderHistoryView from "@/views/OrderHistoryView.vue";
import { customerOrderApi } from "@/services/customerOrderApi";

/**
 * The history list spans restaurants: two orders from shops on different
 * currencies must be labelled separately, and the page must actually render
 * the orders the API returned.
 */
const push = vi.hoisted(() => vi.fn());
const confirm = vi.hoisted(() => vi.fn());
vi.mock("vue-router", () => ({
  useRouter: () => ({ push }),
}));

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: Record<string, unknown>) =>
      `${key}:${params.count}`,
  }),
}));

// `formatPriceIn` takes the row's own currency; `formatPrice` would take a
// single page-wide one, so the fake keeps them distinguishable.
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({
    formatPrice: (amount: number) => `PAGE${amount}`,
    formatPriceIn: (amount: number, currency?: string) =>
      `${currency ?? "TWD"}${amount}`,
  }),
}));

vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({ error: vi.fn(), success: vi.fn() }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    isAuthenticated: true,
    checkAuth: vi.fn().mockResolvedValue(true),
    logout: vi.fn(),
  }),
}));

// The view renders the review block, which reaches for the API on open.
// Nothing here opens it; the mock only keeps `@/services/api` (and its
// required VITE_API_BASE_URL) out of the module graph.
vi.mock("@/services/orderApi", () => ({
  orderApi: { getOrderReviews: vi.fn(), getRestaurantReviews: vi.fn() },
}));

vi.mock("@/services/customerOrderApi", () => ({
  customerOrderApi: {
    getMyOrders: vi.fn(),
    cancelOrder: vi.fn(),
  },
}));

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    restaurantId: "r1",
    orderNumber: "ORD-1",
    status: "pending",
    paymentStatus: "pending",
    subtotal: 120,
    totalAmount: 120,
    createdAt: 1_756_000_000_000,
    updatedAt: 1_756_000_000_000,
    confirmedAt: null,
    preparingAt: null,
    readyAt: null,
    deliveredAt: null,
    paidAt: null,
    cancelledAt: null,
    ...overrides,
  };
}

function mountView() {
  return mount(OrderHistoryView, {
    global: {
      stubs: {
        RouterLink: RouterLinkStub,
        OrderReviewSection: true,
      },
    },
  });
}

describe("OrderHistoryView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("locks the row while cancelling and patches it without reloading", async () => {
    confirm.mockResolvedValue(true);
    vi.mocked(customerOrderApi.getMyOrders).mockResolvedValue({
      orders: [order()],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    } as never);
    let finish!: () => void;
    vi.mocked(customerOrderApi.cancelOrder).mockReturnValue(
      new Promise<never>((resolve) => {
        finish = resolve as () => void;
      }),
    );
    const wrapper = mountView();
    await flushPromises();
    const cancel = () =>
      wrapper
        .findAll("button")
        .find((b) => /cancelOrder|common.loading/.test(b.text()));

    await cancel()!.trigger("click");
    await flushPromises();
    expect(cancel()!.attributes("disabled")).toBeDefined();
    await cancel()!.trigger("click");
    finish();
    await flushPromises();

    expect(customerOrderApi.cancelOrder).toHaveBeenCalledOnce();
    expect(customerOrderApi.getMyOrders).toHaveBeenCalledOnce();
    expect(cancel()).toBeUndefined();
    expect(wrapper.text()).toContain("orderTracking.status.cancelled");
  });

  it("leads back home and on to the profile", async () => {
    vi.mocked(customerOrderApi.getMyOrders).mockResolvedValue({
      orders: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    } as never);
    const wrapper = mountView();
    await flushPromises();

    await wrapper.get('button[aria-label="common.back"]').trigger("click");
    expect(push).toHaveBeenLastCalledWith("/");

    // The profile's own back button leads here, so this must not lead there.
    const profile = wrapper
      .findAllComponents(RouterLinkStub)
      .find((link) => link.props("to") === "/profile");
    expect(profile?.attributes("aria-label")).toBe(
      "orderHistory.personalCenter",
    );
  });

  it("renders the orders the API returned", async () => {
    vi.mocked(customerOrderApi.getMyOrders).mockResolvedValue({
      orders: [
        order({ orderNumber: "ORD-A" }),
        order({ id: "order-2", orderNumber: "ORD-B" }),
      ],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    } as never);

    const wrapper = mountView();
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain("ORD-A");
    });
    expect(wrapper.text()).toContain("ORD-B");
  });

  it("labels each order with its own restaurant's currency", async () => {
    vi.mocked(customerOrderApi.getMyOrders).mockResolvedValue({
      orders: [
        order({ orderNumber: "ORD-TWD", totalAmount: 120, currency: "TWD" }),
        order({
          id: "order-2",
          orderNumber: "ORD-MYR",
          totalAmount: 12.5,
          currency: "MYR",
        }),
      ],
      pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
    } as never);

    const wrapper = mountView();

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain("TWD120");
    });
    expect(wrapper.text()).toContain("MYR12.5");
    // Never one currency for the whole page.
    expect(wrapper.text()).not.toContain("PAGE");
  });
});

describe("OrderHistoryView filters and failures", () => {
  const page = (orders: unknown[]) =>
    ({
      orders,
      pagination: { page: 1, limit: 20, total: orders.length, totalPages: 1 },
    }) as never;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(customerOrderApi.getMyOrders).mockResolvedValue(page([order()]));
  });

  it("says a failed load failed instead of claiming there are no orders", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    vi.mocked(customerOrderApi.getMyOrders).mockRejectedValueOnce(
      new Error("offline"),
    );
    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toContain(
      "orderHistory.loadFailed",
    );
    expect(wrapper.text()).not.toContain("orderHistory.noOrders");

    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();
    expect(customerOrderApi.getMyOrders).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain("ORD-1");
  });

  // The API filters on the status names; "0".."6" matched nothing.
  it("filters by the status name the API stores", async () => {
    const wrapper = mountView();
    await flushPromises();

    await wrapper.get("#history-status").setValue("preparing");
    await flushPromises();

    expect(customerOrderApi.getMyOrders).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "preparing", page: 1 }),
    );
  });

  // A bare date is read as UTC midnight, which cut the last day off.
  it("asks for whole local days", async () => {
    const wrapper = mountView();
    await flushPromises();

    await wrapper.get("#history-from").setValue("2026-09-01");
    await wrapper.get("#history-to").setValue("2026-09-02");
    await flushPromises();

    expect(customerOrderApi.getMyOrders).toHaveBeenLastCalledWith(
      expect.objectContaining({
        dateFrom: new Date("2026-09-01T00:00:00.000").toISOString(),
        dateTo: new Date("2026-09-02T23:59:59.999").toISOString(),
      }),
    );
  });
});
