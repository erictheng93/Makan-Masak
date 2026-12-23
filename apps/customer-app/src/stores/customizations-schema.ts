import { z } from "zod";

// Persisted-cart validation of `SelectedCustomizations`. A field rejected or
// stripped here is lost on reload, so it has to follow that type: ids are
// strings (numbers are what older menus stored).
const id = z.union([z.string().min(1).max(100), z.number()]);
const name = z.string().min(1).max(200);

export const SelectedCustomizationsSchema = z
  .object({
    size: z
      .object({ id, name, priceAdjustment: z.number().optional() })
      .loose()
      .optional(),
    options: z
      .array(
        z
          .object({
            id,
            optionName: name.optional(),
            choiceId: id.optional(),
            choiceName: name.optional(),
            priceAdjustment: z.number().optional(),
          })
          .loose(),
      )
      .optional(),
    addOns: z
      .array(
        z
          .object({
            id,
            name,
            unitPrice: z.number().min(0),
            quantity: z.number().int().min(1).optional(),
            totalPrice: z.number().min(0).optional(),
          })
          .loose(),
      )
      .optional(),
    specialInstructions: z.string().max(500).optional(),
  })
  .loose()
  .optional();
