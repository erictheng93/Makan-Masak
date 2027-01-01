// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import ShiftTemplateFormModal from "./ShiftTemplateFormModal.vue";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

describe("ShiftTemplateFormModal", () => {
  it("stays open with the typed text until the parent has saved", async () => {
    const wrapper = mount(ShiftTemplateFormModal, {
      props: { modelValue: true, restaurantId: "rest-1" },
      global: { stubs: { teleport: true } },
    });

    await wrapper.get("#shift-template-name").setValue("Brunch");
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    expect(wrapper.emitted("save")?.[0]?.[0]).toEqual(
      expect.objectContaining({ name: "Brunch", restaurantId: "rest-1" }),
    );
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();

    await wrapper.setProps({ saving: true });
    expect(
      wrapper.get('button[type="submit"]').attributes("disabled"),
    ).toBeDefined();
  });
});

it("names the field that is missing", async () => {
  const wrapper = mount(ShiftTemplateFormModal, {
    props: {
      modelValue: true,
      restaurantId: "rest-1",
      template: {
        name: "Brunch",
        startTime: "09:00",
        endTime: "13:00",
        minEmployees: 1,
        maxEmployees: 2,
        colorCode: "#007AFF",
        applicableDays: "[]",
      } as never,
    },
    global: { stubs: { teleport: true } },
  });
  await wrapper.get("form").trigger("submit");

  expect(wrapper.get('[role="alert"]').text()).toBe(
    "shiftTemplates.errors.noDaysSelected",
  );
});
