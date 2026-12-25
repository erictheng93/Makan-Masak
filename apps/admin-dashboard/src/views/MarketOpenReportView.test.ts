// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MarketOpenReportView from "./MarketOpenReportView.vue";

const marketsService = vi.hoisted(() => ({
  listRestaurantMemberships: vi.fn(),
}));

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "r1" }),
}));
vi.mock("@/services/marketsService", () => ({ marketsService }));

describe("MarketOpenReportView", () => {
  beforeEach(() => vi.clearAllMocks());

  it("says the markets could not load, not that there are none, and retries", async () => {
    marketsService.listRestaurantMemberships
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue([]);
    const wrapper = mount(MarketOpenReportView);
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain("common.loadFailed");
    expect(wrapper.text()).not.toContain("marketOpenReport.noMarkets");

    await wrapper.get('[data-testid="open-report-retry"]').trigger("click");
    await flushPromises();
    expect(marketsService.listRestaurantMemberships).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain("marketOpenReport.noMarkets");
  });
});
