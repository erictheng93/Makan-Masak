// @vitest-environment jsdom
import { config, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import BulkImportDialog from "./BulkImportDialog.vue";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${Object.values(params).join(",")}` : key,
  }),
}));

config.global.stubs = { teleport: true };

async function paste(text: string) {
  const wrapper = mount(BulkImportDialog);
  await wrapper.get("textarea").setValue(text);
  return wrapper;
}

describe("BulkImportDialog parsing", () => {
  it("skips a header row and accepts tab separated lines", async () => {
    const wrapper = await paste("name\tunit\nFlour\tkg\t\t12.5");
    await wrapper.findAll("button").at(-1)!.trigger("click");

    expect(wrapper.emitted("import")?.[0]?.[0]).toEqual([
      expect.objectContaining({ name: "Flour", unit: "kg", costPerUnit: 12.5 }),
    ]);
  });

  it("names the line and column of an unreadable number", async () => {
    const wrapper = await paste("name,unit\n\nFlour,kg,,abc");

    expect(wrapper.get('[role="alert"]').text()).toBe(
      "ingredients.bulkImportNumberError:3,ingredients.costPerUnit",
    );
  });
});
