/** What the diner chose for a dish, as short names the kitchen can read. */
export function dishChoiceNames(
  customizations:
    | {
        size?: { name?: string } | null;
        options?: { choiceName?: string }[] | null;
        addOns?: { name?: string; quantity?: number }[] | null;
      }
    // A delivery platform's order carries a plain list instead.
    | { name?: string }[]
    | null
    | undefined,
): string[] {
  const names = Array.isArray(customizations)
    ? customizations.map((choice) => choice.name)
    : [
        customizations?.size?.name,
        ...(customizations?.options ?? []).map((option) => option.choiceName),
        ...(customizations?.addOns ?? []).map((addOn) =>
          addOn.name && (addOn.quantity ?? 1) > 1
            ? `${addOn.name} ×${addOn.quantity}`
            : addOn.name,
        ),
      ];
  return names.filter((name): name is string => !!name);
}
