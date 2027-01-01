// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AIInsightsDashboard from "./AIInsightsDashboard.vue";

const apiError = ref<string | null>(null);
const apiErrorCode = ref<string | null>(null);
const generateReport = vi.fn(async () => {
  apiError.value =
    "AI provider not configured. Please configure an AI provider first.";
  apiErrorCode.value = "AI_PROVIDER_NOT_CONFIGURED";
  return null;
});

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));

vi.mock("@/composables/useAIAnalytics", () => ({
  useAIAnalytics: () => ({
    generateReport,
    error: apiError,
    errorCode: apiErrorCode,
  }),
}));

vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: (value: number) => String(value) }),
}));

describe("AIInsightsDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiError.value = null;
    apiErrorCode.value = null;
  });

  it("guides an unconfigured provider to AI settings instead of retrying", async () => {
    const wrapper = mount(AIInsightsDashboard, {
      global: {
        mocks: {
          $route: { path: "/dashboard/ai-analytics/insights" },
        },
        stubs: {
          ModuleGate: { props: ["module"], template: "<slot />" },
          RouterLink: { props: ["to"], template: '<a :href="to"><slot /></a>' },
        },
      },
    });

    await wrapper
      .findAll("button")
      .find((button) => button.text() === "aiAnalytics.generateNow")
      ?.trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain("aiAnalytics.providerNotConfiguredTitle");
    expect(wrapper.text()).toContain("aiAnalytics.providerNotConfiguredHint");
    expect(wrapper.text()).not.toContain(
      "AI provider not configured. Please configure an AI provider first.",
    );
    expect(wrapper.find('[data-testid="load-error-retry"]').exists()).toBe(
      false,
    );
    expect(wrapper.text()).not.toContain("aiAnalytics.regenerateReport");
    expect(wrapper.text()).not.toContain("aiAnalytics.generateNow");
    expect(
      wrapper
        .findAll('a[href="/dashboard/ai-analytics/config"]')
        .find((link) => link.text() === "aiAnalytics.configureProvider")
        ?.exists(),
    ).toBe(true);
  });

  it("keeps retry available for other report errors", async () => {
    generateReport.mockImplementationOnce(async () => {
      apiError.value = "Temporary service failure";
      apiErrorCode.value = "AI_SERVICE_UNAVAILABLE";
      return null;
    });

    const wrapper = mount(AIInsightsDashboard, {
      global: {
        mocks: {
          $route: { path: "/dashboard/ai-analytics/insights" },
        },
        stubs: {
          ModuleGate: { props: ["module"], template: "<slot />" },
          RouterLink: { props: ["to"], template: '<a :href="to"><slot /></a>' },
        },
      },
    });

    await wrapper
      .findAll("button")
      .find((button) => button.text() === "aiAnalytics.generateNow")
      ?.trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain("Temporary service failure");
    expect(wrapper.find('[data-testid="load-error-retry"]').exists()).toBe(
      true,
    );
    expect(wrapper.text()).not.toContain(
      "aiAnalytics.providerNotConfiguredTitle",
    );
  });

  it("keeps the newest range's report when an older one finishes last", async () => {
    const report = (executiveSummary: string) =>
      ({ executiveSummary, insights: [] }) as never;
    let resolveOld!: (value: never) => void;
    generateReport
      .mockImplementationOnce(
        () => new Promise((resolve) => (resolveOld = resolve)),
      )
      .mockImplementationOnce(async () => report("seven days"));
    const wrapper = mount(AIInsightsDashboard, {
      global: {
        mocks: { $route: { path: "/dashboard/ai-analytics/insights" } },
        stubs: {
          ModuleGate: { props: ["module"], template: "<slot />" },
          RouterLink: true,
        },
      },
    });

    await wrapper.get("select").setValue("90d");
    await wrapper.get("select").setValue("7d");
    await flushPromises();
    resolveOld(report("ninety days"));
    await flushPromises();

    expect(wrapper.text()).toContain("seven days");
    expect(wrapper.text()).not.toContain("ninety days");
  });
});
