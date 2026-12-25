import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ActiveOrderRow from "@/components/ActiveOrderRow.vue";
import { orderApi } from "@/services/orderApi";
import { customerOrderApi } from "@/services/customerOrderApi";

const auth = vi.hoisted(() => ({ isAuthenticated: false }));

vi.mock("@/stores/auth", () => ({ useAuthStore: () => auth }));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/services/orderApi", () => ({
  orderApi: { getGuestOrder: vi.fn() },
}));
vi.mock("@/services/customerOrderApi", () => ({
  customerOrderApi: { getMyOrders: vi.fn() },
}));

/** A UUIDv7 carries the millisecond it was made in its first 48 bits. */
const orderId = (ageMs: number, tail = "0") => {
  const hex = (Date.now() - ageMs).toString(16).padStart(12, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8)}-7000-8000-00000000000${tail}`;
};
const hour = 60 * 60 * 1000;
const order = (id: string, extra: Record<string, unknown> = {}) =>
  ({
    id,
    restaurantId: "r1",
    status: "preparing",
    orderType: "takeaway",
    restaurant: { name: "示範小館" },
    ...extra,
  }) as never;

const mountRow = async (props: Record<string, string> = {}) => {
  const wrapper = mount(ActiveOrderRow, {
    props,
    global: { stubs: { RouterLink: RouterLinkStub } },
  });
  await flushPromises();
  return wrapper;
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  auth.isAuthenticated = false;
});

describe("ActiveOrderRow", () => {
  it("shows nothing, and asks nothing, on a device that never ordered", async () => {
    const wrapper = await mountRow();

    expect(wrapper.find('[data-testid="active-order-row"]').exists()).toBe(
      false,
    );
    expect(orderApi.getGuestOrder).not.toHaveBeenCalled();
    expect(customerOrderApi.getMyOrders).not.toHaveBeenCalled();
  });

  it("links the newest unfinished guest order to its tracking page", async () => {
    const older = orderId(2 * hour, "1");
    const newer = orderId(hour, "2");
    localStorage.setItem(`guest_auth_token:${older}`, "a");
    localStorage.setItem(`guest_auth_token:${newer}`, "b");
    vi.mocked(orderApi.getGuestOrder).mockResolvedValue(order(newer));

    const wrapper = await mountRow();

    expect(orderApi.getGuestOrder).toHaveBeenCalledOnce();
    expect(orderApi.getGuestOrder).toHaveBeenCalledWith(newer);
    expect(wrapper.text()).toContain("示範小館");
    expect(wrapper.text()).toContain("orderTracking.status.preparing");
    expect(wrapper.getComponent(RouterLinkStub).props("to")).toEqual({
      name: "ShopOrderTracking",
      params: { restaurantId: "r1", orderId: newer },
    });
  });

  it("opens a table order under its table", async () => {
    const id = orderId(hour);
    localStorage.setItem(`guest_auth_token:${id}`, "a");
    vi.mocked(orderApi.getGuestOrder).mockResolvedValue(
      order(id, { orderType: "table", tableId: 7 }),
    );

    const wrapper = await mountRow();

    expect(wrapper.getComponent(RouterLinkStub).props("to")).toEqual({
      name: "OrderTracking",
      params: { restaurantId: "r1", tableId: 7, orderId: id },
    });
  });

  it("passes over finished, unreadable and old orders", async () => {
    const finished = orderId(hour, "1");
    const gone = orderId(2 * hour, "2");
    const open = orderId(3 * hour, "3");
    localStorage.setItem(`guest_auth_token:${orderId(48 * hour, "4")}`, "old");
    localStorage.setItem("guest_auth_token:12", "legacy");
    for (const id of [finished, gone, open])
      localStorage.setItem(`guest_auth_token:${id}`, "a");
    vi.mocked(orderApi.getGuestOrder).mockImplementation(async (id) => {
      if (id === gone) throw new Error("expired");
      return order(id, id === finished ? { status: "delivered" } : {});
    });

    const wrapper = await mountRow();

    expect(vi.mocked(orderApi.getGuestOrder).mock.calls).toEqual([
      [finished],
      [gone],
      [open],
    ]);
    expect(wrapper.find('[data-testid="active-order-row"]').exists()).toBe(
      true,
    );
  });

  it("asks for a signed-in diner's own orders", async () => {
    auth.isAuthenticated = true;
    const id = orderId(hour);
    vi.mocked(customerOrderApi.getMyOrders).mockResolvedValue({
      orders: [order(orderId(hour, "9"), { status: "paid" }), order(id)],
    } as never);

    const wrapper = await mountRow();

    expect(customerOrderApi.getMyOrders).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 5 }),
    );
    expect(wrapper.getComponent(RouterLinkStub).props("to")).toBe(
      `/orders/${id}`,
    );
  });

  it("keeps to one shop when the page is a shop's page", async () => {
    const id = orderId(hour);
    localStorage.setItem(`guest_auth_token:${id}`, "a");
    vi.mocked(orderApi.getGuestOrder).mockResolvedValue(
      order(id, { orderNumber: "A7K2-9QXM" }),
    );

    const elsewhere = await mountRow({ restaurantId: "r2" });
    expect(elsewhere.find('[data-testid="active-order-row"]').exists()).toBe(
      false,
    );

    // The page already names the shop, so the row names the order.
    const here = await mountRow({ restaurantId: "r1" });
    expect(here.text()).toContain("A7K2-9QXM");
    expect(here.text()).not.toContain("示範小館");
  });
});
