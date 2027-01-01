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

  it("marks a half-filled FAQ instead of dropping it", async () => {
    get.mockResolvedValue({ data: { data: {} } });
    put.mockClear();
    const wrapper = mount(ContactProfileSettings, {
      props: { restaurantId: "rest-1" },
    });
    await flushPromises();
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "settings.contact.addFaq")!
      .trigger("click");
    await wrapper.get('input[id^="faq-q-"]').setValue("Parking?");
    await wrapper.get("button.btn-primary").trigger("click");
    await flushPromises();

    expect(put).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("settings.validation.required");
  });

  it("puts a server error beside its input", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    get.mockResolvedValue({ data: { data: {} } });
    put.mockRejectedValueOnce({
      response: {
        data: {
          error: {
            details: [{ field: "messagingChannels.line", message: "Bad URL" }],
          },
        },
      },
    });
    const wrapper = mount(ContactProfileSettings, {
      props: { restaurantId: "rest-1" },
    });
    await flushPromises();
    await wrapper.get("#contact-line").setValue("not a url");
    await wrapper.get("button.btn-primary").trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain("Bad URL");
  });
});
