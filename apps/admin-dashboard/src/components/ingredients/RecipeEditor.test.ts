// @vitest-environment jsdom
import { config, flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import RecipeEditor from "./RecipeEditor.vue";
import type { RecipeEntryResponse } from "@makanmasak/shared-types";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

config.global.stubs = { teleport: true };

function entry(): RecipeEntryResponse {
  return {
    ingredientId: 1,
    ingredientName: "Chicken",
    quantityPerServing: 0.2,
    unit: "kg",
    isOptional: false,
  };
}

function mountEditor(props: Record<string, unknown> = {}) {
  return mount(RecipeEditor, {
    props: {
      menuItemId: 10,
      menuItemName: "Fried rice",
      initialEntries: [entry()],
      availableIngredients: [],
      ...props,
    },
  });
}

describe("RecipeEditor", () => {
  it("renders the parent's save error without closing", () => {
    const wrapper = mountEditor({ error: "ingredients.recipeSaveFailed" });

    expect(wrapper.get('[data-testid="recipe-save-error"]').text()).toBe(
      "ingredients.recipeSaveFailed",
    );
  });

  it("shows no error region when the parent has none", () => {
    expect(
      mountEditor().find('[data-testid="recipe-save-error"]').exists(),
    ).toBe(false);
  });

  it("disables save while the parent reports the request in flight", async () => {
    // `saving` used to be local state reset in a finally that ran as soon as
    // the synchronous emit returned, so the button never disabled and a
    // double-click sent two PUTs.
    const wrapper = mountEditor({ submitting: true });
    const save = wrapper.findAll("button").at(-1)!;

    expect(save.attributes("disabled")).toBeDefined();
    await save.trigger("click");
    expect(wrapper.emitted("save")).toBeUndefined();
  });

  it("flags a quantity of 0 beside the field instead of sending it", async () => {
    const wrapper = mountEditor({
      initialEntries: [{ ...entry(), quantityPerServing: 0 }],
    });

    await wrapper.findAll("button").at(-1)!.trigger("click");

    expect(wrapper.emitted("save")).toBeUndefined();
    expect(wrapper.text()).toContain("ingredients.recipeQuantityRequired");
    expect(wrapper.get("#recipe-quantity-1").attributes("aria-invalid")).toBe(
      "true",
    );
  });

  it("moves focus to the quantity of an added ingredient", async () => {
    const wrapper = mount(RecipeEditor, {
      attachTo: document.body,
      props: {
        menuItemId: 10,
        menuItemName: "Fried rice",
        initialEntries: [],
        availableIngredients: [
          { id: 7, name: "Egg", unit: "pc", category: null },
        ] as never,
      },
    });
    await wrapper.get("#recipe-search").setValue("egg");
    await wrapper.get("ul button").trigger("click");
    await flushPromises();

    expect(document.activeElement?.id).toBe("recipe-quantity-7");
    wrapper.unmount();
  });

  it("emits the entered rows on save when idle", async () => {
    const wrapper = mountEditor();

    await wrapper.findAll("button").at(-1)!.trigger("click");

    expect(wrapper.emitted("save")?.[0]).toEqual([
      [
        {
          ingredientId: 1,
          quantityPerServing: 0.2,
          unit: "kg",
          isOptional: false,
        },
      ],
    ]);
  });
});
