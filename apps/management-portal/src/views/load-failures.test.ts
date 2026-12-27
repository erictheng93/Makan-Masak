import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import type { Component } from "vue";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deploymentsApi, healthApi, tenantsApi } from "@/services/api";
import DashboardView from "./DashboardView.vue";
import DeploymentsView from "./DeploymentsView.vue";
import HealthView from "./HealthView.vue";

vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));
vi.mock("@/services/api", () => ({
  tenantsApi: { list: vi.fn() },
  healthApi: { getAllStatus: vi.fn() },
  deploymentsApi: { getHistory: vi.fn(), batchDeploy: vi.fn() },
  licensesApi: {},
  isSemver: () => true,
}));
enableAutoUnmount(afterEach);

const tenant = {
  id: "a",
  businessName: "Noodles",
  status: "active",
  createdAt: "2026-01-01",
} as const;
const offline = new Error("offline");
const mountView = async (view: Component) => {
  const wrapper = mount(view, {
    global: {
      plugins: [createPinia()],
      stubs: { RouterLink: { template: "<a><slot /></a>" } },
    },
  });
  await flushPromises();
  return wrapper;
};
const figures = (wrapper: Awaited<ReturnType<typeof mountView>>) =>
  wrapper.findAll(".ui-stat-value").map((value) => value.text());

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(tenantsApi.list).mockResolvedValue({
    data: [tenant],
    pagination: { limit: 100, total: 1, page: 1, totalPages: 1 },
  } as never);
  vi.mocked(healthApi.getAllStatus).mockResolvedValue({
    tenants: [
      { tenantId: "a", tenantName: "Noodles", health: { status: "healthy" } },
    ],
  } as never);
  vi.mocked(deploymentsApi.getHistory).mockResolvedValue([]);
});

// Zeros and "nothing yet" must not be how a failed request reads.
it.each([
  ["health", HealthView, healthApi.getAllStatus, "暫無健康檢查資料"],
  ["deployments", DeploymentsView, tenantsApi.list, "暫無部署記錄"],
])(
  "%s: shows only the failure and a retry until something is known",
  async (_, view, call, empty) => {
    vi.mocked(call).mockRejectedValueOnce(offline);
    const wrapper = await mountView(view);
    expect(wrapper.text()).not.toContain(empty);
    expect(figures(wrapper)).toEqual([]);
    expect(wrapper.find("form").exists()).toBe(false);

    await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("Noodles");
  },
);

it.each([
  ["health", HealthView],
  ["dashboard", DashboardView],
])("%s: shows dashes, not zeros, before the first answer", async (_, view) => {
  vi.mocked(tenantsApi.list).mockReturnValueOnce(new Promise(() => {}));
  vi.mocked(healthApi.getAllStatus).mockReturnValueOnce(new Promise(() => {}));
  const wrapper = await mountView(view);
  expect(figures(wrapper)).toEqual(["–", "–", "–", "–"]);
  expect(wrapper.text()).not.toContain("尚無資料");
});

it("deployments: does not say there are none when the history did not load", async () => {
  vi.mocked(deploymentsApi.getHistory).mockRejectedValueOnce(offline);
  const wrapper = await mountView(DeploymentsView);
  expect(wrapper.text()).not.toContain("暫無部署記錄");
  expect(wrapper.text()).toContain("資料載入失敗");
  expect(wrapper.find("form").exists()).toBe(true);
});

it("dashboard: shows what did load and a dash for what did not", async () => {
  vi.mocked(tenantsApi.list).mockRejectedValueOnce(offline);
  const wrapper = await mountView(DashboardView);
  expect(figures(wrapper)).toEqual(["–", "–", "–", "0"]);
  expect(wrapper.text()).not.toContain("暫無租戶");

  vi.mocked(healthApi.getAllStatus).mockRejectedValueOnce(offline);
  await wrapper.get('[role="alert"] button').trigger("click");
  await flushPromises();
  expect(figures(wrapper)).toEqual(["1", "1", "0", "0"]);
  expect(wrapper.text()).toContain("Noodles");
});

it("dashboard: says the health reading did not load", async () => {
  vi.mocked(healthApi.getAllStatus).mockRejectedValueOnce(offline);
  const wrapper = await mountView(DashboardView);
  expect(figures(wrapper)).toEqual(["1", "1", "0", "–"]);
  expect(wrapper.text()).not.toContain("尚無資料");
});
