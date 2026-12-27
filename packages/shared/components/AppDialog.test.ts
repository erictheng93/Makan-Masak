// @vitest-environment jsdom

import { mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import AppDialog from "./AppDialog.vue";

const mounted: VueWrapper[] = [];
const render = (props: Record<string, unknown> = {}, slots = {}) => {
  const wrapper = mount(AppDialog, {
    attachTo: document.body,
    props: { open: true, title: "Edit item", ...props },
    slots: {
      default: '<input id="first" /><button id="last">Last</button>',
      ...slots,
    },
  });
  mounted.push(wrapper);
  return wrapper;
};
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const byId = (id: string) => document.getElementById(id)!;
const press = (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
};

afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("AppDialog", () => {
  it("is announced by its title", () => {
    render();
    const label = dialog().getAttribute("aria-labelledby")!;
    expect(byId(label).textContent).toContain("Edit item");
    expect(dialog().getAttribute("aria-modal")).toBe("true");
  });

  it("starts in the content rather than on the close button", async () => {
    render();
    await nextTick();
    expect(document.activeElement).toBe(byId("first"));
  });

  it("starts on the control marked autofocus", async () => {
    render({}, { default: '<input /><button id="safe" autofocus>No</button>' });
    await nextTick();
    expect(document.activeElement).toBe(byId("safe"));
  });

  it("keeps Tab inside, in both directions", async () => {
    render();
    await nextTick();
    byId("last").focus();
    press("Tab");
    expect(dialog().contains(document.activeElement)).toBe(true);
    const first = document.activeElement;
    expect(first).not.toBe(byId("last"));
    press("Tab", { shiftKey: true });
    expect(document.activeElement).toBe(byId("last"));
  });

  it("brings focus back when it was lost to the page", async () => {
    render();
    await nextTick();
    (document.activeElement as HTMLElement).blur();
    press("Tab");
    expect(dialog().contains(document.activeElement)).toBe(true);
  });

  it("closes on Escape, also after focus was lost", async () => {
    const wrapper = render();
    await nextTick();
    (document.activeElement as HTMLElement).blur();
    press("Escape");
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("leaves Escape to an input method that is still composing", async () => {
    const wrapper = render();
    await nextTick();
    press("Escape", { isComposing: true });
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("closes from the backdrop unless it holds unsaved input", async () => {
    const plain = render();
    await plain.findComponent(AppDialog).vm.$nextTick();
    (document.querySelector("[data-dialog-backdrop]") as HTMLElement).click();
    expect(plain.emitted("close")).toHaveLength(1);
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());

    const form = render({ persistent: true });
    (document.querySelector("[data-dialog-backdrop]") as HTMLElement).click();
    expect(form.emitted("close")).toBeUndefined();
  });

  it("submits as a form when asked to", async () => {
    const wrapper = render({ form: true });
    const panel = dialog().querySelector("form")!;
    panel.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(wrapper.emitted("submit")).toHaveLength(1);
  });

  it("returns focus to the control that opened it", async () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    trigger.focus();
    const wrapper = render();
    await nextTick();
    expect(document.activeElement).not.toBe(trigger);
    await wrapper.setProps({ open: false });
    expect(document.activeElement).toBe(trigger);
  });

  it("puts the one opened last on top, whichever was created first", async () => {
    // The app's ConfirmDialog is created with the app, before any page dialog.
    const confirm = render({ open: false, title: "Sure?" });
    render({ title: "Edit item" });
    await confirm.setProps({ open: true });
    await nextTick();
    const layer = (title: string) => {
      const all = [
        ...document.querySelectorAll<HTMLElement>('[role="dialog"]'),
      ];
      return Number(
        all.find((el) => el.textContent?.includes(title))!.style.zIndex,
      );
    };
    expect(layer("Sure?")).toBeGreaterThan(layer("Edit item"));
  });

  it("only closes the top one when two are open", async () => {
    const closed: string[] = [];
    const inner = ref(false);
    const Host = defineComponent(() => () => [
      h(
        AppDialog,
        { open: true, title: "Outer", onClose: () => closed.push("outer") },
        () => h("button", "outer"),
      ),
      h(
        AppDialog,
        {
          open: inner.value,
          title: "Inner",
          onClose: () => {
            closed.push("inner");
            inner.value = false;
          },
        },
        () => h("button", "inner"),
      ),
    ]);
    mounted.push(mount(Host, { attachTo: document.body }));
    inner.value = true;
    await nextTick();
    await nextTick();
    press("Escape");
    expect(closed).toEqual(["inner"]);
    await nextTick();
    press("Escape");
    expect(closed).toEqual(["inner", "outer"]);
  });

  // Where the browser has CloseWatcher (Chrome), Android's Back goes there.
  describe("with the Back button of Android", () => {
    const watchers: { onclose?: () => void; destroyed?: boolean }[] = [];
    const back = () => {
      const watcher = watchers.findLast((one) => !one.destroyed)!;
      watcher.destroyed = true;
      watcher.onclose!();
      return nextTick();
    };
    const listening = () => watchers.filter((one) => !one.destroyed).length;
    beforeEach(() => {
      watchers.length = 0;
      vi.stubGlobal(
        "CloseWatcher",
        class {
          destroyed = false;
          constructor() {
            watchers.push(this);
          }
          destroy() {
            this.destroyed = true;
          }
        },
      );
    });

    it("closes the top one only, then gives Back to the page again", async () => {
      const below = render();
      const above = render({ title: "On top" });
      await back();
      expect(above.emitted("close")).toHaveLength(1);
      expect(below.emitted("close")).toBeUndefined();

      await above.setProps({ open: false });
      await back();
      expect(below.emitted("close")).toHaveLength(1);
      await below.setProps({ open: false });
      expect(listening()).toBe(0);
    });

    it("keeps listening when the page asks before it closes", async () => {
      const wrapper = render();
      await back();
      await back();
      expect(wrapper.emitted("close")).toHaveLength(2);
    });

    it("stops listening when it is closed another way", async () => {
      const wrapper = render();
      expect(listening()).toBe(1);
      await wrapper.setProps({ open: false });
      expect(listening()).toBe(0);
    });
  });
});
