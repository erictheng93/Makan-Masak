// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import IngredientTable from "./IngredientTable.vue";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

describe("IngredientTable unit cost", () => {
  it("keeps the entered precision in a currency without cents", () => {
    const wrapper = mount(IngredientTable, {
      props: {
        items: [
          { id: 1, name: "Flour", unit: "kg", costPerUnit: 12.5 },
          { id: 2, name: "Salt", unit: "kg", costPerUnit: 60 },
        ] as never,
      },
    });

    expect(wrapper.text()).toContain("NT$12.5");
    expect(wrapper.text()).toContain("NT$60");
    expect(wrapper.text()).not.toContain("NT$60.");
  });
});
