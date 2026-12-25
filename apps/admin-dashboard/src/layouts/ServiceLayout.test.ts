// @vitest-environment jsdom
import { shallowMount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import ServiceLayout from "./ServiceLayout.vue";

const realtime = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn() }));

vi.mock("@/composables/useRealtimeConnection", () => ({
  useRealtimeConnection: () => realtime,
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1", user: null }),
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("vue-toastification", () => ({ useToast: () => ({ info: vi.fn() }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

describe("ServiceLayout", () => {
  it("holds the realtime socket open for the service screen", () => {
    const wrapper = shallowMount(ServiceLayout, {
      global: { stubs: { "router-view": true, "router-link": true } },
    });
    expect(realtime.connect).toHaveBeenCalledOnce();

    wrapper.unmount();
    expect(realtime.disconnect).toHaveBeenCalledOnce();
  });
});
