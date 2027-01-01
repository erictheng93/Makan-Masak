// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import ContactProfileSettings from "./ContactProfileSettings.vue";

const { get, put } = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/services/api", () => ({ api: { get, put } }));

describe("ContactProfileSettings", () => {
  it("keeps text typed while the save was running", async () => {
    get.mockResolvedValue({ data: { data: {} } });
    let done!: () => void;
    put.mockReturnValue(new Promise<void>((resolve) => (done = resolve)));
    const wrapper = mount(ContactProfileSettings, {
      props: { restaurantId: "rest-1" },
    });
    await flushPromises();
    const line = () => wrapper.get<HTMLInputElement>("#contact-line");

    await line().setValue("https://line.me/a");
    await wrapper.get("button.btn-primary").trigger("click");
    await line().setValue("https://line.me/ab");
    done();
    await flushPromises();

    expect(line().element.value).toBe("https://line.me/ab");
    // Still unsaved, so the save bar stays.
    expect(wrapper.find("button.btn-primary").exists()).toBe(true);
  });
});
