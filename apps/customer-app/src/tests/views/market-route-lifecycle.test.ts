import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, onMounted, onUnmounted } from "vue";
import { createMemoryHistory, createRouter, useRoute } from "vue-router";
import { expect, it, vi } from "vitest";
import App from "@/App.vue";

vi.mock("@/stores/app", () => ({
  useAppStore: () => ({ initialize: vi.fn().mockResolvedValue(undefined) }),
}));
vi.mock("vue-toastification", () => ({ useToast: () => ({ error: vi.fn() }) }));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

it("resets market detail state on a new slug and preserves it on filter changes", async () => {
  const mounted = vi.fn();
  const unmounted = vi.fn();
  const detail = defineComponent({
    setup() {
      const slug = useRoute().params.slug;
      onMounted(() => mounted(slug));
      onUnmounted(() => unmounted(slug));
      return () => h("div", String(slug));
    },
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/markets/:slug", name: "MarketDetail", component: detail },
    ],
  });
  await router.push("/markets/a");
  const page = mount(App, {
    global: {
      plugins: [router],
      stubs: { ConfirmModal: true, ErrorBoundary: { template: "<slot />" } },
    },
  });
  try {
    await router.push("/markets/a?q=rice");
    await flushPromises();
    expect(mounted.mock.calls).toEqual([["a"]]);
    expect(unmounted).not.toHaveBeenCalled();
    await router.push("/markets/b");
    await flushPromises();
    expect(unmounted.mock.calls).toEqual([["a"]]);
    expect(mounted.mock.calls).toEqual([["a"], ["b"]]);
  } finally {
    page.unmount();
  }
});
