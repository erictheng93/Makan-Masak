// @vitest-environment jsdom
import { shallowMount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Sidebar from "@/components/layout/Sidebar.vue";
import DefaultLayout from "./DefaultLayout.vue";

vi.mock("@/composables/useRealtimeConnection", () => ({
  useRealtimeConnection: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
}));
vi.mock("@/composables/useRestaurantCurrency", () => ({
  useRestaurantCurrency: vi.fn(),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: null }),
}));
vi.mock("vue-toastification", () => ({ useToast: () => ({ info: vi.fn() }) }));

describe("DefaultLayout sidebar", () => {
  beforeEach(() => localStorage.clear());

  const mountAt = (width: number) => {
    window.innerWidth = width;
    return shallowMount(DefaultLayout, {
      global: { stubs: { "router-view": true } },
    });
  };
  const collapsed = (wrapper: ReturnType<typeof mountAt>) =>
    wrapper.findComponent(Sidebar).props("isCollapsed");

  it("remembers the desktop collapse", async () => {
    const first = mountAt(1440);
    await first.findComponent(Sidebar).vm.$emit("toggle");
    first.unmount();

    const second = mountAt(1440);
    expect(collapsed(second)).toBe(true);
    second.unmount();
  });

  it("closes the phone drawer on Escape", async () => {
    const wrapper = mountAt(390);
    await wrapper.findComponent(Sidebar).vm.$emit("toggle");
    expect(collapsed(wrapper)).toBe(false);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await wrapper.vm.$nextTick();
    expect(collapsed(wrapper)).toBe(true);
    wrapper.unmount();
  });
});
