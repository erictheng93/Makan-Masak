// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import AIProviderConfig from "./AIProviderConfig.vue";

const getConfig = vi.fn();

vi.mock("@/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));
vi.mock("@/composables/useAIAnalytics", () => ({
  useAIAnalytics: () => ({
    getConfig,
    getAvailableModels: vi.fn(async () => []),
    saveConfig: vi.fn(),
    testProvider: vi.fn(),
  }),
}));

it("asks to try again instead of showing a provider nobody chose", async () => {
  getConfig.mockResolvedValueOnce(null).mockResolvedValueOnce({
    config: { provider: "openai", model: "gpt" },
  });
  const wrapper = mount(AIProviderConfig, {
    global: { stubs: { RouterLink: true } },
  });
  expect(wrapper.find('input[type="radio"]').exists()).toBe(false);
  await flushPromises();
  expect(wrapper.find('input[type="radio"]').exists()).toBe(false);

  await wrapper.get('[data-testid="load-error-retry"]').trigger("click");
  await flushPromises();

  expect(getConfig).toHaveBeenCalledTimes(2);
  expect(getConfig).toHaveBeenCalledWith("restaurant-1");
  const chosen = wrapper.get<HTMLInputElement>('input[type="radio"]:checked');
  expect(chosen.element.value).toBe("openai");
});
