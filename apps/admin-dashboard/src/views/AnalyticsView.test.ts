// @vitest-environment jsdom

import { flushPromises, shallowMount, type VueWrapper } from "@vue/test-utils";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Component } from "vue";
import { api } from "@/services/api";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: { count: number }) =>
      params ? `${key}:${params.count}` : key,
  }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));
vi.mock("@/services/api", () => ({ api: { get: vi.fn() } }));

let AnalyticsView: Component;

describe("AnalyticsView business hours", () => {
  beforeAll(async () => {
    AnalyticsView = (await import("./AnalyticsView.vue")).default;
  }, 30_000);

  it("lists from the first to the last hour with orders, gaps included", async () => {
    vi.mocked(api.get).mockImplementation(
      async (url: string) =>
        ({
          data: {
            success: url.includes("performance"),
            data: {
              popularTimeSlots: [
                { hour: 11, orderCount: 2 },
                { hour: 17, orderCount: 1 },
              ],
              totalRevenue: [],
              averageOrderValue: [],
              revenueGrowth: [],
              averageOrderValueGrowth: [],
            },
          },
        }) as never,
    );

    const wrapper = shallowMount(AnalyticsView);
    await flushPromises();

    const rows = wrapper.findAll('[data-testid="analytics-hour"]');
    expect(rows.map((row) => row.attributes("data-hour"))).toEqual([
      "10:00 - 12:00",
      "12:00 - 14:00",
      "14:00 - 16:00",
      "16:00 - 18:00",
    ]);
  });
});

const performance = {
  totalOrders: 0,
  popularTimeSlots: [],
  totalRevenue: [],
  averageOrderValue: [],
  revenueGrowth: [],
  averageOrderValueGrowth: [],
};
const ok = (data: unknown) => ({ data: { success: true, data } }) as never;
const answer = (url: string) => {
  if (url.includes("performance")) return ok(performance);
  if (url.includes("products")) return ok({ popularItems: [] });
  if (url.includes("realtime")) return ok({ tableUtilization: 40 });
  return ok([]);
};

describe("AnalyticsView loading", () => {
  const panel = (wrapper: VueWrapper, title: string) =>
    wrapper
      .findAll("section")
      .find((s) => s.get("h2").text() === title)!
      .text();

  it("says what did not load instead of zeros and 'no data'", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (/performance|revenue/.test(url)) throw new Error("offline");
      return answer(url);
    });
    const wrapper = shallowMount(AnalyticsView);
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toContain(
      "analytics.fetchError",
    );
    expect(wrapper.findAll(".ui-stat-value").map((v) => v.text())).toEqual([
      "–",
      "–",
      "–",
      "40%",
    ]);
    for (const title of [
      "analytics.charts.revenueTrend",
      "analytics.charts.orderStatusDist",
      "analytics.businessHours.title",
      "analytics.detailedReport.title",
    ]) {
      expect(panel(wrapper, title)).toContain("common.loadFailed");
    }
    expect(panel(wrapper, "analytics.popularItems.title")).toContain(
      "analytics.noData",
    );
    const exportButton = wrapper
      .findAll("button")
      .find((b) => b.text() === "analytics.exportReport")!;
    expect(exportButton.attributes("disabled")).toBeDefined();
  });

  it.each([
    ["nothing to compare with", null, "— analytics.metrics.vsPrevious"],
    ["the same as before", 0, "+0.0% analytics.metrics.vsPrevious"],
    ["fewer orders", -12.5, "-12.5% analytics.metrics.vsPrevious"],
  ])("order change: %s", async (_, orderGrowth, shown) => {
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      url.includes("performance")
        ? ok({ ...performance, totalOrders: 15, orderGrowth })
        : answer(url),
    );
    const wrapper = shallowMount(AnalyticsView);
    await flushPromises();

    expect(
      wrapper
        .findAll("dl > div")
        .find((s) => s.text().includes("analytics.metrics.totalOrders"))!
        .findAll("dd")
        .map((dd) => dd.text()),
    ).toEqual(["15", shown]);
  });

  it("names the currency of a change when only one of two has one", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      url.includes("performance")
        ? ok({
            ...performance,
            totalRevenue: [
              { currency: "MYR", amountCents: 10000 },
              { currency: "TWD", amountCents: 20000 },
            ],
            revenueGrowth: [{ currency: "TWD", percentage: 12 }],
          })
        : answer(url),
    );
    const wrapper = shallowMount(AnalyticsView);
    await flushPromises();

    expect(wrapper.text()).toContain("+12.0% TWD analytics.metrics.vsPrevious");
  });

  it("asks only for what the page shows", async () => {
    vi.mocked(api.get)
      .mockClear()
      .mockImplementation(async (url) => answer(url));
    shallowMount(AnalyticsView);
    await flushPromises();
    expect(
      vi.mocked(api.get).mock.calls.map(([url]) => String(url).split("?")[0]),
    ).toEqual([
      "/analytics/performance",
      "/analytics/products",
      "/analytics/revenue",
      "/analytics/realtime-dashboard",
    ]);
  });

  it("ignores a slow answer for a period that is no longer selected", async () => {
    let finishToday!: () => void;
    const today = new Promise<void>((resolve) => (finishToday = resolve));
    let asked = 0;
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (!url.includes("performance")) return answer(url);
      if (++asked > 1) return ok({ ...performance, totalOrders: 700 });
      await today;
      return ok({ ...performance, totalOrders: 3 });
    });
    const wrapper = shallowMount(AnalyticsView);
    await wrapper.get("select").setValue("year");
    await flushPromises();
    expect(wrapper.findAll(".ui-stat-value")[1].text()).toBe("700");

    finishToday();
    await flushPromises();
    expect(wrapper.findAll(".ui-stat-value")[1].text()).toBe("700");
  });

  it("keeps the old figures, marked busy, while another period loads", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      url.includes("performance")
        ? ok({ ...performance, totalOrders: 15 })
        : answer(url),
    );
    const wrapper = shallowMount(AnalyticsView);
    await flushPromises();
    vi.mocked(api.get).mockImplementation(() => new Promise(() => {}));

    await wrapper.get("select").setValue("year");

    expect(wrapper.findAll(".ui-stat-value")[1].text()).toBe("15");
    expect(wrapper.get("dl.ui-stat-strip").attributes("aria-busy")).toBe(
      "true",
    );
  });
});
