// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { expect, it, vi } from "vitest";
import ProductAnalyticsView from "./ProductAnalyticsView.vue";

const error = ref<string | null>("errorPresentation.network");
const none = vi.fn(async () => []);

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));
vi.mock("@/composables/useAIAnalytics", () => ({
  useAIAnalytics: () => ({
    getTrafficDrivers: none,
    getBestsellers: none,
    getProfitLeaders: none,
    error,
  }),
}));
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: String }),
}));

it("does not call an unanswered analysis an empty one", async () => {
  const wrapper = mount(ProductAnalyticsView, {
    global: { stubs: { RouterLink: true } },
  });
  await flushPromises();
  expect(wrapper.text()).toContain("errorPresentation.network");
  expect(wrapper.text()).not.toContain("productAnalytics.noData");

  error.value = null;
  await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
  await flushPromises();
  expect(none).toHaveBeenCalledTimes(6);
  expect(none).toHaveBeenCalledWith("restaurant-1", "30d", 10);
  expect(wrapper.text()).toContain("productAnalytics.noData");
});
