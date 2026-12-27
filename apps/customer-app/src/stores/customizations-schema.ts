// The mini build: every diner downloads this before the menu shows.
import * as z from "zod/mini";

// Persisted-cart validation of `SelectedCustomizations`. A field rejected or
// stripped here is lost on reload, so it has to follow that type: ids are
// strings (numbers are what older menus stored).
const id = z.union([
  z.string().check(z.minLength(1), z.maxLength(100)),
  z.number(),
]);
const name = z.string().check(z.minLength(1), z.maxLength(200));
const price = z.number().check(z.gte(0));

export const SelectedCustomizationsSchema = z.optional(
  z.looseObject({
    size: z.optional(
      z.looseObject({ id, name, priceAdjustment: z.optional(z.number()) }),
    ),
    options: z.optional(
      z.array(
        z.looseObject({
          id,
          optionName: z.optional(name),
          choiceId: z.optional(id),
          choiceName: z.optional(name),
          priceAdjustment: z.optional(z.number()),
        }),
      ),
    ),
    addOns: z.optional(
      z.array(
        z.looseObject({
          id,
          name,
          unitPrice: price,
          quantity: z.optional(z.int().check(z.gte(1))),
          totalPrice: z.optional(price),
        }),
      ),
    ),
    specialInstructions: z.optional(z.string().check(z.maxLength(500))),
  }),
);

/** One line of a saved cart. Extra fields are kept, the ones used are checked. */
export const CartItemSchema = z.looseObject({
  id: z.string().check(z.minLength(1), z.maxLength(500)),
  menuItem: z.looseObject({ id: z.int().check(z.positive()), name, price }),
  quantity: z.int().check(z.gte(1), z.lte(100)),
  customizations: SelectedCustomizationsSchema,
  notes: z.optional(z.string().check(z.maxLength(500))),
  price,
  totalPrice: price,
});
