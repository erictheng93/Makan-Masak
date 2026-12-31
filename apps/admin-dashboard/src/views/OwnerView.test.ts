// @vitest-environment jsdom

import { flushPromises, shallowMount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OwnerView from "./OwnerView.vue";
import { ownerService } from "@/services/ownerService";
import { schedulingService } from "@/services/schedulingService";

const apiGet = vi.hoisted(() => vi.fn());
const authState = vi.hoisted(() => ({ restaurantId: "rest-1" }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("vue-toastification", () => ({ useToast: () => toast }));
vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: (n: number) => `$${n}` }),
}));
vi.mock("@/stores/auth", () => ({ useAuthStore: () => authState }));
vi.mock("@/services/api", () => ({
  api: { get: apiGet },
  unwrapApiList: (payload: unknown) =>
    Array.isArray(payload) ? payload : ((payload as { data?: [] })?.data ?? []),
}));
vi.mock("@/services/ownerService", () => ({
  ownerService: {
    listEmergencyAlerts: vi.fn().mockResolvedValue([]),
    escalateEmergencyAlert: vi.fn().mockResolvedValue(undefined),
    resolveEmergencyAlert: vi.fn().mockResolvedValue(undefined),
    getQuickActionRoute: vi.fn(),
  },
}));
vi.mock("@/services/schedulingService", () => ({
  schedulingService: { getClockedInEmployees: vi.fn().mockResolvedValue([]) },
}));

const ok = (data: unknown) => ({ data: { success: true, data } });
const dashboard = ok({
  summary: {
    todayRevenue: 0,
    todayOrders: 0,
    monthRevenue: 0,
    monthOrders: 0,
    growthRates: { revenueGrowth: 0, orderGrowth: 0 },
  },
});

function respondWith(overrides: Record<string, () => Promise<unknown>> = {}) {
  apiGet.mockImplementation((url: string) => {
    const key = Object.keys(overrides).find((k) => url.startsWith(k));
    if (key) return overrides[key]();
    if (url.startsWith("/analytics/dashboard"))
      return Promise.resolve(dashboard);
    if (url.startsWith("/users/stats"))
      return Promise.resolve(
        ok({
          summary: { total_users: 0, active_users: 0, inactive_users: 0 },
        }),
      );
    if (url.startsWith("/monitoring/health"))
      return Promise.resolve({ data: { overall: "healthy", components: {} } });
    return Promise.resolve(ok([]));
  });
}

async function mountView() {
  const wrapper = shallowMount(OwnerView, {
    global: { stubs: { SetupChecklistCard: true } },
  });
  await flushPromises();
  return wrapper;
}

describe("OwnerView data loading", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    // Every case starts from a fully answering API; failures are opted into.
    respondWith();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not start background requests after leaving during the initial load", async () => {
    let finish!: (value: typeof dashboard) => void;
    respondWith({
      "/analytics/dashboard": () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    const wrapper = await mountView();
    wrapper.unmount();
    apiGet.mockClear();
    finish(dashboard);
    await flushPromises();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(apiGet).not.toHaveBeenCalled();
  });

  it("passes the selected restaurant to emergency-alert loading", async () => {
    const wrapper = await mountView();
    expect(ownerService.listEmergencyAlerts).toHaveBeenCalledWith("rest-1");
    wrapper.unmount();
  });

  // The rates are month over month but sit under today's figures.
  it("labels the growth under today's figures as month over month", async () => {
    respondWith({
      "/analytics/dashboard": () =>
        Promise.resolve(
          ok({
            summary: {
              todayRevenue: 0,
              todayOrders: 0,
              monthRevenue: 100,
              monthOrders: 1,
              growthRates: { revenueGrowth: 100, orderGrowth: -3.8 },
            },
          }),
        ),
    });
    const wrapper = await mountView();

    expect(wrapper.text()).toContain("owner.kpi.monthOverMonth +100.0%");
    expect(wrapper.text()).toContain("owner.kpi.monthOverMonth -3.8%");
    wrapper.unmount();
  });

  it("shows a dash when last month has nothing to compare with", async () => {
    respondWith({
      "/analytics/dashboard": () =>
        Promise.resolve(
          ok({
            summary: {
              todayRevenue: 100,
              todayOrders: 1,
              monthRevenue: 100,
              monthOrders: 1,
              growthRates: { revenueGrowth: null, orderGrowth: null },
            },
          }),
        ),
    });
    const wrapper = await mountView();

    expect(wrapper.text().match(/owner\.kpi\.monthOverMonth —/g)).toHaveLength(
      2,
    );
    expect(wrapper.text()).not.toContain("%");
    wrapper.unmount();
  });

  it("shows no error banner when every request succeeds", async () => {
    respondWith();
    const wrapper = await mountView();

    expect(wrapper.text()).not.toContain("owner.fetchError");
    wrapper.unmount();
  });

  it("keeps the dashboard up when the health probe is rejected", async () => {
    respondWith({
      "/monitoring/health": () => Promise.reject(new Error("probe down")),
    });
    const wrapper = await mountView();

    expect(wrapper.text()).not.toContain("owner.fetchError");
    wrapper.unmount();
  });

  // The probe took ~1.7s on production and used to hold every number behind it.
  it("finishes loading the dashboard while the health probe is still pending", async () => {
    let answerHealth!: (value: unknown) => void;
    respondWith({
      "/monitoring/health": () =>
        new Promise((resolve) => {
          answerHealth = resolve;
        }),
    });
    const wrapper = await mountView();

    expect((wrapper.vm as unknown as { isLoading: boolean }).isLoading).toBe(
      false,
    );
    expect(apiGet).toHaveBeenCalledWith(
      expect.stringMatching(/^\/analytics\/dashboard/),
    );

    answerHealth({ data: { overall: "critical", components: {} } });
    await flushPromises();
    expect(
      (wrapper.vm as unknown as { healthData: { overall: string } | null })
        .healthData?.overall,
    ).toBe("critical");
    wrapper.unmount();
  });

  it("still reports a failure of a core request", async () => {
    respondWith({
      "/orders/active": () => Promise.reject(new Error("orders down")),
    });
    const wrapper = await mountView();

    expect(wrapper.text()).toContain("owner.fetchError");
    wrapper.unmount();
  });

  // "NT$0" and "no data" must not be how a failed request reads.
  it("leaves open what did not load, fills in the rest, and keeps figures when a later refresh fails", async () => {
    const stats = ok({
      summary: { total_users: 4, active_users: 4, inactive_users: 0 },
    });
    const down = () => Promise.reject(new Error("down"));
    respondWith({
      "/analytics/dashboard": down,
      "/orders/active": down,
      "/users/stats": () => Promise.resolve(stats),
    });
    const wrapper = await mountView();
    const section = (title: string) =>
      wrapper
        .findAll("section")
        .find((s) => s.find("h2").exists() && s.get("h2").text() === title)!
        .text();

    expect(wrapper.text()).not.toContain("$0");
    expect(wrapper.text()).not.toContain("0/0");
    expect(section("owner.realtimeOrders")).toContain("common.loadFailed");
    expect(section("owner.popularItems")).toContain("common.loadFailed");
    expect(section("owner.staffActivity")).toContain("owner.noData");
    expect(wrapper.text()).toContain("0/4");

    respondWith({ "/users/stats": () => Promise.resolve(stats) });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(section("owner.realtimeOrders")).toContain("owner.noData");
    expect(section("owner.todayFinance")).toContain("$0");

    respondWith({ "/analytics/dashboard": down });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(wrapper.text()).toContain("owner.fetchError");
    expect(section("owner.todayFinance")).toContain("$0");
    wrapper.unmount();
  });

  it("says the health check did not load, instead of giving a verdict", async () => {
    respondWith({
      "/monitoring/health": () => Promise.reject(new Error("probe down")),
    });
    const wrapper = await mountView();
    const panel = wrapper
      .findAll("section")
      .find((section) => section.text().includes("owner.systemHealth"))!;
    expect(panel.text()).toContain("common.loadFailed");
    expect(panel.text()).not.toContain("owner.statusWarning");
    expect(panel.text()).not.toContain("–");
    wrapper.unmount();
  });

  it("shows the average the API reports, not revenue spread over unpaid orders", async () => {
    respondWith({
      "/analytics/dashboard": () =>
        Promise.resolve(
          ok({
            summary: {
              todayRevenue: 1000,
              todayOrders: 4,
              averageOrderValue: 500,
            },
          }),
        ),
    });
    const wrapper = await mountView();
    const finance = wrapper
      .findAll("section")
      .find((section) => section.text().includes("owner.todayFinance"))!;
    expect(finance.text()).toContain("$500");
    expect(finance.text()).not.toContain("$250");
    wrapper.unmount();
  });

  it("shows a dash for the average while the API is too old to send one", async () => {
    respondWith({
      "/analytics/dashboard": () =>
        Promise.resolve(
          ok({ summary: { todayRevenue: 1000, todayOrders: 4 } }),
        ),
    });
    const wrapper = await mountView();
    const average = wrapper
      .findAll("dt")
      .find((term) => term.text() === "owner.avgOrderValue")!;
    expect(average.element.parentElement!.textContent).toContain("–");
    expect(average.element.parentElement!.textContent).not.toContain("$0");
    wrapper.unmount();
  });

  it("gives no health verdict before the probe has answered", async () => {
    respondWith({ "/monitoring/health": () => new Promise(() => {}) });
    const wrapper = await mountView();
    expect(wrapper.text()).toContain("owner.systemNames.api");
    expect(wrapper.text()).not.toContain("owner.statusWarning");
    wrapper.unmount();
  });

  it("does not call everyone off shift when the shift list did not load", async () => {
    vi.mocked(schedulingService.getClockedInEmployees).mockRejectedValueOnce(
      new Error("down"),
    );
    respondWith({
      "/users?": () =>
        Promise.resolve(ok([{ id: 1, username: "mei", role: 3 }])),
    });
    const wrapper = await mountView();
    expect(wrapper.text()).toContain("mei");
    expect(wrapper.text()).not.toContain("owner.statusOffline");
    wrapper.unmount();
  });

  it("accepts a 503 health report as data rather than a failure", async () => {
    respondWith();
    const wrapper = await mountView();

    const healthCall = apiGet.mock.calls.find(([url]) =>
      String(url).startsWith("/monitoring/health"),
    );
    const { validateStatus } = healthCall?.[1] as {
      validateStatus: (status: number) => boolean;
    };
    expect(validateStatus(200)).toBe(true);
    expect(validateStatus(503)).toBe(true);
    expect(validateStatus(500)).toBe(false);
    expect(validateStatus(404)).toBe(false);
    wrapper.unmount();
  });

  it("says so when an alert has been escalated", async () => {
    vi.mocked(ownerService.listEmergencyAlerts).mockResolvedValueOnce([
      {
        id: "alert-1",
        type: "order_overdue",
        params: {},
        createdAt: 0,
      } as never,
    ]);
    const wrapper = await mountView();

    await wrapper.get('[data-testid="escalate-alert-1"]').trigger("click");
    await flushPromises();

    expect(ownerService.escalateEmergencyAlert).toHaveBeenCalledWith(
      "alert-1",
      "rest-1",
    );
    expect(toast.success).toHaveBeenCalledWith("owner.escalated");
    wrapper.unmount();
  });

  const openAlert = {
    id: "alert-1",
    type: "order_overdue",
    params: {},
    createdAt: 0,
  } as never;

  it("escalates once however fast the button is tapped", async () => {
    let finish!: () => void;
    vi.mocked(ownerService.listEmergencyAlerts).mockResolvedValueOnce([
      openAlert,
    ]);
    vi.mocked(ownerService.escalateEmergencyAlert).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }) as never,
    );
    const wrapper = await mountView();
    const button = wrapper.get('[data-testid="escalate-alert-1"]');

    void button.trigger("click");
    await button.trigger("click");
    expect(button.attributes("disabled")).toBeDefined();
    finish();
    await flushPromises();

    expect(ownerService.escalateEmergencyAlert).toHaveBeenCalledOnce();
    wrapper.unmount();
  });

  it("drops a resolved alert at once and brings it back if that fails", async () => {
    let fail!: (error: Error) => void;
    vi.mocked(ownerService.listEmergencyAlerts).mockResolvedValueOnce([
      openAlert,
    ]);
    vi.mocked(ownerService.resolveEmergencyAlert).mockReturnValueOnce(
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      }) as never,
    );
    const wrapper = await mountView();
    const alert = () => wrapper.find('[data-testid="escalate-alert-1"]');

    await wrapper.get(".btn-primary").trigger("click");
    expect(alert().exists()).toBe(false);
    fail(new Error("offline"));
    await flushPromises();

    expect(alert().exists()).toBe(true);
    expect(toast.error).toHaveBeenCalledWith("owner.operationFailed");
    wrapper.unmount();
  });

  it("does not let a poll that started earlier bring a resolved alert back", async () => {
    let answerPoll!: (alerts: never[]) => void;
    vi.mocked(ownerService.listEmergencyAlerts)
      .mockResolvedValueOnce([openAlert])
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerPoll = resolve;
        }),
      );
    const wrapper = await mountView();
    await vi.advanceTimersByTimeAsync(30_000);

    await wrapper.get(".btn-primary").trigger("click");
    await flushPromises();
    answerPoll([openAlert]);
    await flushPromises();

    expect(wrapper.find('[data-testid="escalate-alert-1"]').exists()).toBe(
      false,
    );
    wrapper.unmount();
  });
});
