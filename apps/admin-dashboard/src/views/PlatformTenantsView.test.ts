// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { platformTenantsService } from "@/services/platformTenantsService";
import PlatformTenantsView from "./PlatformTenantsView.vue";

const { push, selectRestaurant } = vi.hoisted(() => ({
  push: vi.fn(),
  selectRestaurant: vi.fn(),
}));

vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ selectRestaurant }),
}));
vi.mock("@/services/platformTenantsService", () => ({
  TENANT_STATUSES: ["active", "suspended"],
  platformTenantsService: { list: vi.fn() },
}));

const buildTenant = (overrides = {}) => ({
  id: "T-1",
  businessName: "Laksa Shop",
  contactEmail: "tan@example.test",
  status: "active" as const,
  platformRestaurantId: "rest-1",
  createdAt: "2026-06-01T00:00:00.000Z",
  ...overrides,
});

const list = vi.mocked(platformTenantsService.list);

describe("PlatformTenantsView", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    list.mockResolvedValue({
      tenants: [
        buildTenant(),
        buildTenant({ id: "T-2", platformRestaurantId: null }),
      ],
      total: 21,
      totalPages: 2,
    });
  });
  afterEach(() => vi.useRealTimers());

  it("opens the shop a tenant belongs to, when it has one", async () => {
    const wrapper = mount(PlatformTenantsView);
    await flushPromises();
    await wrapper.get('[data-testid="tenant-manage-T-1"]').trigger("click");

    expect(selectRestaurant).toHaveBeenCalledWith("rest-1", "Laksa Shop");
    expect(push).toHaveBeenCalledWith("/dashboard");
    expect(wrapper.find('[data-testid="tenant-manage-T-2"]').exists()).toBe(
      false,
    );
  });

  it("goes back to page one when the filter changes", async () => {
    const wrapper = mount(PlatformTenantsView);
    await flushPromises();
    await wrapper.get('[data-testid="tenant-next-page"]').trigger("click");
    await flushPromises();
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));

    await wrapper
      .get('[data-testid="tenant-status-filter"]')
      .setValue("suspended");
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, status: "suspended" }),
    );
  });

  it("searches on the server once typing stops", async () => {
    const wrapper = mount(PlatformTenantsView);
    await flushPromises();
    vi.useFakeTimers();
    const input = wrapper.get('[data-testid="tenant-search"]');
    await input.setValue("lak");
    await input.setValue("laksa");
    vi.advanceTimersByTime(300);

    expect(list).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1, search: "laksa" }),
    );
  });

  it("shows a failure as a failure, not as an empty list", async () => {
    list.mockRejectedValueOnce(new Error("down"));
    const wrapper = mount(PlatformTenantsView);
    await flushPromises();

    expect(wrapper.find('[data-testid="tenant-load-error"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="tenant-empty"]').exists()).toBe(false);
  });
});
