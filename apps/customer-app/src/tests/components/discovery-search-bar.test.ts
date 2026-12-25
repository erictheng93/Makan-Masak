import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SearchBar from "@/components/discovery/SearchBar.vue";

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

describe("discovery SearchBar", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const mountBar = () =>
    mount(SearchBar, { props: { modelValue: "", keywords: ["麵"] } });

  it("searches after a pause in typing", async () => {
    const wrapper = mountBar();
    await wrapper.get("input").setValue("雞");
    vi.advanceTimersByTime(300);
    expect(wrapper.emitted("search")).toEqual([["雞"]]);
  });

  it("goes back to browsing when the text is deleted", async () => {
    const wrapper = mountBar();
    await wrapper.get("input").setValue("雞");
    await wrapper.get("input").setValue("");
    vi.advanceTimersByTime(300);
    expect(wrapper.emitted("clear")).toHaveLength(1);
    expect(wrapper.emitted("search")).toBeUndefined();
  });

  it("drops a pending search when cleared", async () => {
    const wrapper = mountBar();
    await wrapper.get("input").setValue("雞");
    await wrapper.get('button[aria-label="common.clear"]').trigger("click");
    vi.advanceTimersByTime(300);
    expect(wrapper.emitted("search")).toBeUndefined();
  });
});
