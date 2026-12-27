// @vitest-environment jsdom
import { shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Header from "@/components/layout/Header.vue";
import NotificationPanel from "@/components/layout/NotificationPanel.vue";
import ServiceLayout from "./ServiceLayout.vue";

const realtime = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn() }));

vi.mock("@/composables/useRealtimeConnection", () => ({
  useRealtimeConnection: () => realtime,
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1", user: null }),
}));
vi.mock("vue-router", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ matched: [] }),
}));
vi.mock("vue-toastification", () => ({ useToast: () => ({ info: vi.fn() }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

describe("ServiceLayout", () => {
  beforeEach(() => vi.clearAllMocks());

  const mountLayout = () =>
    shallowMount(ServiceLayout, {
      global: { stubs: { "router-view": true, "router-link": true } },
    });

  it("holds the realtime socket open for the service screen", () => {
    const wrapper = mountLayout();
    expect(realtime.connect).toHaveBeenCalledOnce();

    wrapper.unmount();
    expect(realtime.disconnect).toHaveBeenCalledOnce();
  });

  it("shows the order alerts behind the header bell", async () => {
    const wrapper = mountLayout();
    expect(wrapper.findComponent(NotificationPanel).exists()).toBe(false);

    await wrapper.findComponent(Header).vm.$emit("toggle-notifications");
    expect(wrapper.findComponent(NotificationPanel).exists()).toBe(true);

    await wrapper.findComponent(NotificationPanel).vm.$emit("close");
    expect(wrapper.findComponent(NotificationPanel).exists()).toBe(false);
  });
});
