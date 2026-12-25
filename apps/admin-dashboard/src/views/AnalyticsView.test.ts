// @vitest-environment jsdom

import { flushPromises, shallowMount } from "@vue/test-utils";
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
