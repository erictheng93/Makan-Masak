// @vitest-environment jsdom

import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNotificationStore } from "@/stores/notification";
import NotificationPanel from "./NotificationPanel.vue";

const push = vi.hoisted(() => vi.fn());
const role = vi.hoisted(() => ({ value: 1 }));

vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/composables/useDateFormatter", () => ({
  useDateFormatter: () => ({ formatShortDateTime: String }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ userRole: role.value }),
}));

describe("NotificationPanel", () => {
  beforeEach(() => {
    localStorage.clear();
    push.mockReset();
    setActivePinia(createPinia());
  });

  const add = (type: "order_new" | "order_ready") =>
    useNotificationStore().addNotification({
      type,
      title: "Order",
      message: "A12",
      persistent: true,
    });

  it.each([
    ["order_new", 1, "/dashboard/orders"],
    ["order_ready", 1, "/dashboard/orders"],
    ["order_ready", 3, "/service"],
  ] as const)("opens a %s for role %i at %s", async (type, user, path) => {
    role.value = user;
    add(type);
    const wrapper = mount(NotificationPanel);
    await wrapper.get('[data-testid="notification-item"]').trigger("click");

    expect(push).toHaveBeenCalledWith(path);
    expect(useNotificationStore().unreadCount).toBe(0);
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("remembers that the sound was switched off", async () => {
    const wrapper = mount(NotificationPanel);
    await wrapper.get('[aria-label="a11y.muteSound"]').trigger("click");

    setActivePinia(createPinia());
    expect(useNotificationStore().soundEnabled).toBe(false);
  });

  it("closes on Escape", () => {
    const wrapper = mount(NotificationPanel);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("closes on a press outside, but not inside or on the bell", () => {
    const bell = document.createElement("button");
    bell.setAttribute("data-notification-toggle", "");
    document.body.append(bell);
    const wrapper = mount(NotificationPanel, { attachTo: document.body });
    const press = (el: Element) =>
      el.dispatchEvent(new Event("pointerdown", { bubbles: true }));

    press(wrapper.element);
    press(bell);
    expect(wrapper.emitted("close")).toBeUndefined();
    press(document.body);
    expect(wrapper.emitted("close")).toHaveLength(1);
    wrapper.unmount();
    bell.remove();
  });
});
