// @vitest-environment jsdom

import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { nextTick, ref } from "vue";
import { useConfirmModal } from "../composables/useConfirmModal";
import { isDark } from "../composables/useTheme";
import { UI_LABELS, uiLocaleKey } from "../utils/ui-labels";
import ConfirmDialog from "./ConfirmDialog.vue";
import LanguageSwitcher from "./LanguageSwitcher.vue";
import LoadError from "./LoadError.vue";
import ThemeToggle from "./ThemeToggle.vue";

const locales = [
  { code: "zh-TW", nativeName: "繁體中文" },
  { code: "ms-MY", nativeName: "Bahasa Malaysia" },
];

afterEach(() => {
  document.body.innerHTML = "";
});

describe("LanguageSwitcher", () => {
  const render = () =>
    mount(LanguageSwitcher, { props: { modelValue: "zh-TW", locales } });

  it("lists every language in its own name", () => {
    expect(
      render()
        .findAll("option")
        .map((option) => option.text()),
    ).toEqual(["繁體中文", "Bahasa Malaysia"]);
  });

  it("asks for the change and keeps showing the current language until it lands", async () => {
    const wrapper = render();
    const select = wrapper.get("select");
    await select.setValue("ms-MY");
    expect(wrapper.emitted("update:modelValue")).toEqual([["ms-MY"]]);
    expect(select.element.value).toBe("zh-TW");
    await wrapper.setProps({ modelValue: "ms-MY" });
    expect(select.element.value).toBe("ms-MY");
  });
});

describe("LoadError", () => {
  it("says a reason once when it only repeats the title", () => {
    const wrapper = mount(LoadError, {
      props: { title: "Could not load", hint: "Could not load" },
    });
    expect(wrapper.text().match(/Could not load/g)).toHaveLength(1);
  });

  it("says what did not load and asks for it again", async () => {
    const wrapper = mount(LoadError, {
      props: { title: "Orders did not load", hint: "Check the connection." },
      global: { provide: { [uiLocaleKey as symbol]: ref("en-US") } },
    });
    expect(wrapper.attributes("role")).toBe("alert");
    expect(wrapper.get("h2").text()).toBe("Orders did not load");
    expect(wrapper.text()).toContain("Check the connection.");
    const retry = wrapper.get("button");
    expect(retry.text()).toBe("Try again");
    await retry.trigger("click");
    expect(wrapper.emitted("retry")).toHaveLength(1);
  });

  it("takes no second request while the first is on its way", async () => {
    const wrapper = mount(LoadError, { props: { title: "x", busy: true } });
    await wrapper.get("button").trigger("click");
    expect(wrapper.emitted("retry")).toBeUndefined();
  });
});

describe("ThemeToggle", () => {
  it("says what it does in the app's language, and whether it is on", async () => {
    const locale = ref("zh-TW");
    const wrapper = mount(ThemeToggle, {
      global: { provide: { [uiLocaleKey as symbol]: locale } },
    });
    const button = wrapper.get("button");
    expect(button.attributes("aria-label")).toBe("深色模式");
    expect(button.attributes("aria-pressed")).toBe("false");
    isDark.value = true;
    locale.value = "en-US";
    await nextTick();
    expect(button.attributes("aria-pressed")).toBe("true");
    expect(button.attributes("aria-label")).toBe("Dark mode");
    isDark.value = false;
  });
});

describe("shared labels", () => {
  it("covers the same controls in every language", () => {
    const keys = Object.keys(UI_LABELS["zh-TW"]).sort();
    for (const [locale, labels] of Object.entries(UI_LABELS))
      expect(Object.keys(labels).sort(), locale).toEqual(keys);
  });
});

describe("ConfirmDialog", () => {
  const button = (name: string) =>
    document.querySelector<HTMLButtonElement>(
      `[data-testid="confirm-modal-${name}"]`,
    )!;

  it.each([
    ["confirm", true],
    ["cancel", false],
  ])("resolves the caller when %s is pressed", async (name, expected) => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body });
    const answer = useConfirmModal().confirm({
      title: "Delete item",
      message: "This cannot be undone.",
      confirmLabel: "Delete",
    });
    await nextTick();
    expect(document.body.textContent).toContain("This cannot be undone.");
    button(name).click();
    await expect(answer).resolves.toBe(expected);
    wrapper.unmount();
  });

  it("names the way out when plain Cancel would be misread", async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body });
    void useConfirmModal().confirm({
      title: "Cancel order",
      message: "m",
      confirmLabel: "Cancel order",
      cancelLabel: "Keep order",
    });
    await nextTick();
    expect(button("cancel").textContent).toContain("Keep order");
    wrapper.unmount();
  });

  it("describes itself with the message", async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body });
    void useConfirmModal().confirm({
      title: "t",
      message: "Read me first",
      confirmLabel: "go",
    });
    await nextTick();
    const id = document
      .querySelector('[role="dialog"]')!
      .getAttribute("aria-describedby")!;
    expect(document.getElementById(id)?.textContent).toContain("Read me first");
    wrapper.unmount();
  });

  it("lists each section and keeps confirm usable by default", async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body });
    void useConfirmModal().confirm({
      title: "t",
      message: "m",
      confirmLabel: "go",
      sections: [{ heading: "Lost", items: ["a", "b"] }],
    });
    await nextTick();
    const section = document.querySelector(
      '[data-testid="confirm-modal-section"]',
    );
    expect(section?.textContent).toContain("Lost");
    expect(section?.querySelectorAll("li")).toHaveLength(2);
    expect(button("confirm").disabled).toBe(false);
    wrapper.unmount();
  });

  it("disables confirm and shows the way out when blocked", async () => {
    const wrapper = mount(ConfirmDialog, {
      attachTo: document.body,
      global: { stubs: { RouterLink: { template: "<a><slot /></a>" } } },
    });
    const answer = useConfirmModal().confirm({
      title: "t",
      message: "m",
      confirmLabel: "go",
      confirmDisabled: true,
      link: { to: { name: "POSCheckout" }, label: "Close the shift" },
    });
    await nextTick();
    expect(button("confirm").disabled).toBe(true);
    const link = document.querySelector<HTMLElement>(
      '[data-testid="confirm-modal-link"]',
    )!;
    expect(link.textContent).toContain("Close the shift");
    link.click();
    await expect(answer).resolves.toBe(false);
    wrapper.unmount();
  });

  it("starts on the safe choice", async () => {
    const wrapper = mount(ConfirmDialog, { attachTo: document.body });
    void useConfirmModal().confirm({
      title: "Delete item",
      message: "m",
      confirmLabel: "Delete",
    });
    await nextTick();
    await nextTick();
    expect(document.activeElement).toBe(button("cancel"));
    wrapper.unmount();
  });
});
