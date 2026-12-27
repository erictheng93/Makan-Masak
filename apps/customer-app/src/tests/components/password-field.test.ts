import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import PasswordField from "@/components/PasswordField.vue";

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));

const mountField = (props: Record<string, string> = {}) =>
  mount(PasswordField, {
    props: { id: "password", label: "Password", modelValue: "", ...props },
  });

describe("PasswordField", () => {
  it("shows the typed password on request and hides it again", async () => {
    const wrapper = mountField();
    const toggle = wrapper.get("button");

    expect(wrapper.get("input").attributes("type")).toBe("password");
    expect(toggle.attributes("aria-label")).toBe("auth.showPassword");

    await toggle.trigger("click");
    expect(wrapper.get("input").attributes("type")).toBe("text");
    expect(toggle.attributes("aria-label")).toBe("auth.hidePassword");

    await toggle.trigger("click");
    expect(wrapper.get("input").attributes("type")).toBe("password");
  });

  it("ties the error to the field, in place of the hint", () => {
    const wrapper = mountField({ error: "Too short", hint: "10 or more" });
    const input = wrapper.get("input");

    expect(input.attributes("aria-invalid")).toBe("true");
    expect(input.attributes("aria-describedby")).toBe("password-error");
    expect(wrapper.text()).toContain("Too short");
    expect(wrapper.text()).not.toContain("10 or more");
  });
});
