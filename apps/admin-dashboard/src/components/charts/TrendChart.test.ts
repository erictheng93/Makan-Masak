// @vitest-environment jsdom

import { mount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import BaseChart from "./BaseChart.vue";
import TrendChart from "./TrendChart.vue";
import { toLocalDateStr } from "@/utils/dateUtils";
import { schedulingService } from "@/services/schedulingService";
import type { DailyStats } from "@/types/scheduling";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: ref("zh-TW"),
  }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "rest-1" }),
}));

vi.mock("@/services/schedulingService", () => ({
  schedulingService: {
    getDailyStats: vi.fn(),
  },
}));

const dayStats = {
  date: "2026-08-18",
  totalSchedules: 4,
  totalEmployees: 2,
  totalHours: 16,
} as unknown as DailyStats;

// Regression for issue #209: the "average" metric used to read a
// `stats.averageHours` field the daily-stats API never returned, so the
// average line was flat 0 since launch. Average is defined as hours per
// employee (totalHours / totalEmployees).
describe("TrendChart", () => {
  it("derives the average metric from totalHours / totalEmployees", async () => {
    vi.mocked(schedulingService.getDailyStats).mockResolvedValue(dayStats);

    const wrapper = mount(TrendChart, {
      props: { autoFetch: true },
      global: { stubs: { BaseChart: true } },
    });
    await flushPromises();

    expect(schedulingService.getDailyStats).toHaveBeenCalledWith(
      "rest-1",
      expect.any(String),
    );

    // first <select> is the metric picker
    await wrapper.find("select").setValue("average");
    await flushPromises();

    // 16 hours / 2 employees = 8.0 per person; was stuck at 0.0
    expect(wrapper.text()).toContain("8.0charts.workHours.hoursUnit");
  });

  it("keeps the schedules metric on totalSchedules", async () => {
    vi.mocked(schedulingService.getDailyStats).mockResolvedValue(dayStats);

    const wrapper = mount(TrendChart, {
      props: { autoFetch: true },
      global: { stubs: { BaseChart: true } },
    });
    await flushPromises();

    await wrapper.find("select").setValue("schedules");
    await flushPromises();

    expect(wrapper.text()).toContain("4 charts.trend.items");
  });
});

describe("TrendChart change rate", () => {
  it("shows no percentage when the previous day was zero", async () => {
    vi.mocked(schedulingService.getDailyStats).mockImplementation(
      async (_restaurant, date) => {
        const today = new Date().getDate();
        const hours = Number(date.slice(-2)) === today ? 8 : 0;
        return { ...dayStats, totalHours: hours };
      },
    );

    const wrapper = mount(TrendChart, {
      props: { autoFetch: true },
      global: { stubs: { BaseChart: true } },
    });
    await flushPromises();

    expect(wrapper.text()).not.toMatch(/Infinity|NaN/);
  });
});

describe("TrendChart loading", () => {
  const yesterday = () => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return toLocalDateStr(date);
  };
  const mountChart = async () => {
    const wrapper = mount(TrendChart, {
      props: { autoFetch: true },
      global: { stubs: { BaseChart: true } },
    });
    await flushPromises();
    return wrapper;
  };

  it("reports a failed load instead of a flat line at zero", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    vi.mocked(schedulingService.getDailyStats).mockImplementation(async () => {
      throw new Error("offline");
    });
    const wrapper = await mountChart();
    expect(wrapper.getComponent(BaseChart).props("error")).toBe(
      "charts.trend.loadFailed",
    );
    expect(wrapper.text()).not.toContain("0.0");
    expect(wrapper.text()).not.toContain("charts.trend.stable");
  });

  it("leaves out a day that did not load instead of counting it as zero hours", async () => {
    vi.mocked(schedulingService.getDailyStats).mockImplementation(
      async (_restaurant, date) => {
        if (date === yesterday()) throw new Error("offline");
        return dayStats;
      },
    );
    const wrapper = await mountChart();
    expect(
      wrapper.getComponent(BaseChart).props("data").datasets[0].data,
    ).toEqual([16, 16, 16, 16, 16, 16]);
  });
});
