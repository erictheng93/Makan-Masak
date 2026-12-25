import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import ErrorBoundary from "@/components/ErrorBoundary.vue";

vi.mock("vue-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn() }),
}));
vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

const Broken = defineComponent({
  setup() {
    throw new Error("boom");
  },
  render: () => h("div"),
});

afterEach(() => vi.unstubAllGlobals());

describe("ErrorBoundary", () => {
  it("shows the report to copy by hand when there is no clipboard", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const prompt = vi.fn();
    vi.stubGlobal("prompt", prompt);
    vi.stubGlobal("navigator", { userAgent: "test" });
    const wrapper = mount(ErrorBoundary, { slots: { default: h(Broken) } });
    await flushPromises();

    await wrapper.get('[data-testid="report-issue"]').trigger("click");

    expect(prompt).not.toHaveBeenCalled();
    expect(
      (wrapper.get("textarea").element as HTMLTextAreaElement).value,
    ).toContain("boom");
  });
});
