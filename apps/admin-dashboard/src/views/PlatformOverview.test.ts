// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Component } from "vue";

const get = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const selectRestaurant = vi.hoisted(() => vi.fn());

vi.mock("@/services/api", () => ({
  api: { get },
  unwrapApiList: (payload: unknown) => payload,
}));
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ selectRestaurant }),
}));

let PlatformOverview: Component;

const shops = [
  { id: "a", name: "阿婆小吃", address: "中山路 1 號", isActive: true },
  { id: "b", name: "夜市攤位", address: "Seed Road", isActive: false },
];

async function mountView() {
  const wrapper = mount(PlatformOverview);
  await flushPromises();
  return wrapper;
}

describe("PlatformOverview", () => {
  beforeAll(async () => {
    PlatformOverview = (await import("./PlatformOverview.vue")).default;
  }, 30_000);

  beforeEach(() => {
    vi.clearAllMocks();
    get.mockResolvedValue({ data: { success: true, data: shops } });
  });

  it("narrows the list by name or address", async () => {
    const wrapper = await mountView();

    await wrapper.get('input[type="search"]').setValue("seed");

    expect(wrapper.text()).toContain("夜市攤位");
    expect(wrapper.text()).not.toContain("阿婆小吃");
  });

  it("opens the shop behind the row's manage action", async () => {
    const wrapper = await mountView();

    await wrapper.get('[data-testid="platform-manage-a"]').trigger("click");

    expect(selectRestaurant).toHaveBeenCalledWith("a", "阿婆小吃");
    expect(push).toHaveBeenCalledWith("/dashboard");
  });

  it("says the list failed to load and retries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    get.mockRejectedValueOnce(new Error("offline"));
    const wrapper = await mountView();

    const failed = wrapper.get('[role="alert"]');
    await failed.get("button").trigger("click");
    await flushPromises();

    expect(get).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain("阿婆小吃");
  });
});
