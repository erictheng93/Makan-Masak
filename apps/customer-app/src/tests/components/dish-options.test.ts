import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import MenuItemModal from "@/components/MenuItemModal.vue";
import { provideRouterInjection } from "@/tests/helpers/router-injection";

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: Record<string, unknown>) =>
      `${key}:${Object.values(params).join(",")}`,
    currentLanguage: { value: "zh-TW" },
  }),
}));

vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({ formatPrice: (price: number) => `$${price}` }),
}));

provideRouterInjection();

const TOPPINGS = {
  id: "toppings",
  name: "配料",
  type: "multiple",
  choices: [
    { id: "pearl", name: "珍珠", priceAdjustment: 5 },
    { id: "jelly", name: "椰果", priceAdjustment: 5 },
    { id: "pudding", name: "布丁", priceAdjustment: 10 },
  ],
};
const SPICE = {
  id: "spice",
  name: "辣度",
  type: "single",
  choices: [
    { id: "mild", name: "小辣", priceAdjustment: 0 },
    { id: "hot", name: "大辣", priceAdjustment: 10 },
  ],
};
const EGG = { id: "egg", name: "加蛋", price: 15 };

/** The sheet a diner gets from the menu, for a dish with these options. */
function openDish(options: Record<string, unknown>) {
  return mount(MenuItemModal, {
    props: {
      show: true,
      item: {
        id: 1,
        name: "滷肉飯",
        price: 50,
        spiceLevel: 0,
        isAvailable: true,
        inventoryCount: null,
        options,
      } as never,
    },
    global: { stubs: { teleport: true, transition: false } },
  });
}

type Sheet = ReturnType<typeof openDish>;
const boxes = (sheet: Sheet) => sheet.findAll('input[type="checkbox"]');
const add = (sheet: Sheet) =>
  sheet.get('[data-testid="menu-item-modal-add"]').trigger("click");
const added = (sheet: Sheet) =>
  sheet.emitted("add-to-cart")?.[0]?.[0] as
    | { quantity: number; customizations?: Record<string, unknown> }
    | undefined;

describe("required choices", () => {
  // The order service refuses the whole order when one is missing, so the diner
  // has to hear about it here and not at checkout.
  it("keeps the dish out of the cart and says which choice is missing", async () => {
    const sheet = openDish({ customizations: [{ ...SPICE, required: true }] });

    expect(sheet.find('[role="alert"]').exists()).toBe(false);
    await add(sheet);

    expect(added(sheet)).toBeUndefined();
    expect(sheet.emitted("close")).toBeUndefined();
    expect(
      sheet.get('[data-option-group="spice"] [role="alert"]').text(),
    ).toContain("customization.invalidSelection");
  });

  it("adds the dish once the choice is made", async () => {
    const sheet = openDish({ customizations: [{ ...SPICE, required: true }] });
    await add(sheet);
    await sheet.get('input[value="hot"]').setValue(true);

    expect(sheet.find('[role="alert"]').exists()).toBe(false);
    await add(sheet);

    expect(added(sheet)?.customizations).toMatchObject({
      options: [{ choiceId: "hot", priceAdjustment: 10 }],
    });
  });

  it("asks for a size when the dish comes in sizes", async () => {
    const sheet = openDish({
      sizes: [
        { id: "s", name: "小", priceAdjustment: 0 },
        { id: "l", name: "大", priceAdjustment: 20 },
      ],
    });
    await add(sheet);
    expect(added(sheet)).toBeUndefined();

    await sheet.get('input[value="l"]').setValue(true);
    await add(sheet);
    expect(added(sheet)?.customizations).toMatchObject({ size: { id: "l" } });
  });
});

// The menu form numbers the choices of every group from "choice-1", so the
// order has to name the group as well or the server cannot tell them apart.
it("keeps two groups with the same choice ids apart", async () => {
  const level = (id: string, name: string) => ({
    id,
    name,
    type: "single",
    choices: [
      { id: "choice-1", name: `${name}正常`, priceAdjustment: 0 },
      { id: "choice-2", name: `${name}減半`, priceAdjustment: 0 },
    ],
  });
  const sheet = openDish({
    customizations: [level("group-1", "甜度"), level("group-2", "冰塊")],
  });
  await sheet
    .get('[data-option-group="group-1"] input[value="choice-2"]')
    .setValue(true);
  await sheet
    .get('[data-option-group="group-2"] input[value="choice-1"]')
    .setValue(true);
  await add(sheet);

  expect(added(sheet)?.customizations?.options).toMatchObject([
    { id: "group-1", choiceId: "choice-2", choiceName: "甜度減半" },
    { id: "group-2", choiceId: "choice-1", choiceName: "冰塊正常" },
  ]);
});

describe("a cap on how many choices", () => {
  it("stops selecting past the cap but keeps chosen ones toggleable", async () => {
    const sheet = openDish({
      customizations: [{ ...TOPPINGS, maxSelections: 2 }],
    });
    await boxes(sheet)[0].setValue(true);
    await boxes(sheet)[1].setValue(true);

    expect(boxes(sheet)[2].attributes("disabled")).toBeDefined();
    // Already-chosen rows must stay clickable, or the diner cannot undo.
    expect(boxes(sheet)[0].attributes("disabled")).toBeUndefined();

    await boxes(sheet)[0].setValue(false);
    expect(boxes(sheet)[2].attributes("disabled")).toBeUndefined();
  });

  it("shows the cap so a blocked row is not a mystery", () => {
    const sheet = openDish({
      customizations: [{ ...TOPPINGS, maxSelections: 2 }],
    });
    expect(sheet.text()).toContain("customizationLimits.maxSelections:2");
  });

  it("leaves an uncapped group unrestricted", async () => {
    const sheet = openDish({ customizations: [TOPPINGS] });
    await boxes(sheet)[0].setValue(true);
    await boxes(sheet)[1].setValue(true);

    expect(boxes(sheet)[2].attributes("disabled")).toBeUndefined();
    expect(sheet.text()).not.toContain("customizationLimits.maxSelections");
  });
});

describe("add-on quantity", () => {
  const quantity = (sheet: Sheet) =>
    sheet.find('[data-testid="addon-quantity-egg"]');
  const more = (sheet: Sheet) =>
    sheet.get('[data-testid="addon-increase-egg"]');

  it("has no stepper until the add-on is chosen", async () => {
    const sheet = openDish({ addOns: [{ ...EGG, maxQuantity: 3 }] });
    expect(quantity(sheet).exists()).toBe(false);

    await boxes(sheet)[0].setValue(true);
    expect(quantity(sheet).text()).toBe("1");
  });

  it("counts up to the cap, never below one, and charges for each", async () => {
    const sheet = openDish({ addOns: [{ ...EGG, maxQuantity: 2 }] });
    await boxes(sheet)[0].setValue(true);
    expect(
      sheet.get('[data-testid="addon-decrease-egg"]').attributes("disabled"),
    ).toBeDefined();

    await more(sheet).trigger("click");
    expect(quantity(sheet).text()).toBe("2");
    expect(more(sheet).attributes("disabled")).toBeDefined();

    await add(sheet);
    expect(added(sheet)?.customizations).toMatchObject({
      addOns: [{ id: "egg", quantity: 2, unitPrice: 15, totalPrice: 30 }],
    });
  });

  it("puts every add-on in the price on the button", async () => {
    const sheet = openDish({ addOns: [EGG] });
    await boxes(sheet)[0].setValue(true);
    await more(sheet).trigger("click");

    expect(sheet.get('[data-testid="menu-item-modal-add"]').text()).toContain(
      "$80",
    );
  });

  it("keeps a cap of one as a plain checkbox", async () => {
    const sheet = openDish({ addOns: [{ ...EGG, maxQuantity: 1 }] });
    await boxes(sheet)[0].setValue(true);
    expect(quantity(sheet).exists()).toBe(false);
  });

  it("forgets the count when the add-on is unticked", async () => {
    const sheet = openDish({ addOns: [{ ...EGG, maxQuantity: 5 }] });
    await boxes(sheet)[0].setValue(true);
    await more(sheet).trigger("click");
    await boxes(sheet)[0].setValue(false);
    await boxes(sheet)[0].setValue(true);

    expect(quantity(sheet).text()).toBe("1");
  });
});

// The owner's sold-out switch reaches single choices too, and the order service
// refuses them.
it("shows a sold-out choice, size or add-on without letting it be picked", async () => {
  const sheet = openDish({
    sizes: [{ id: "l", name: "大", priceAdjustment: 0, available: false }],
    customizations: [
      {
        ...TOPPINGS,
        choices: [{ ...TOPPINGS.choices[0], available: false }],
      },
    ],
    addOns: [{ ...EGG, available: false }],
  });
  await flushPromises();

  const inputs = sheet.findAll("input");
  expect(inputs).toHaveLength(3);
  for (const input of inputs)
    expect(input.attributes("disabled")).toBeDefined();
  expect(sheet.text().match(/menuItemCard\.soldOut/g)).toHaveLength(3);
});
