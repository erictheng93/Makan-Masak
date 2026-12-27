<template>
  <div ref="root" class="space-y-6">
    <fieldset
      v-for="group in groups"
      :key="group.id"
      :data-option-group="group.id"
      class="min-w-0"
    >
      <legend
        class="flex w-full items-center justify-between gap-3 text-base font-semibold"
      >
        <span class="min-w-0 [overflow-wrap:anywhere]">{{ group.name }}</span>
        <span v-if="hintFor(group)" class="badge">{{ hintFor(group) }}</span>
      </legend>
      <p
        v-if="attempted && isMissing(group)"
        role="alert"
        class="ui-field-error"
      >
        {{ t("customization.invalidSelection") }}
      </p>
      <ul class="divide-y divide-ios-separator">
        <li
          v-for="choice in group.choices"
          :key="choice.id"
          class="flex items-center gap-3"
        >
          <label
            class="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2"
            :class="
              isBlocked(group, choice)
                ? 'cursor-not-allowed text-ios-tertiary'
                : 'cursor-pointer'
            "
          >
            <input
              :type="group.multiple ? 'checkbox' : 'radio'"
              :name="`option-${group.id}`"
              :value="choice.id"
              :checked="isPicked(group, choice)"
              :disabled="isBlocked(group, choice)"
              class="scroll-mt-24"
              @change="pick(group, choice, $event)"
            />
            <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {{ choice.name }}
              <span
                v-if="choice.description"
                class="block text-sm text-ios-secondary"
              >
                {{ choice.description }}
              </span>
            </span>
            <span v-if="!choice.available" class="badge">
              {{ t("menuItemCard.soldOut") }}
            </span>
            <span
              v-else-if="choice.price"
              class="text-sm tabular-nums text-ios-secondary"
            >
              {{ choice.price > 0 ? "+" : "−"
              }}{{ formatPrice(Math.abs(choice.price)) }}
            </span>
          </label>
          <!-- Outside the label, where a tap would untick the add-on. -->
          <div
            v-if="hasPortions(group, choice)"
            class="ui-stepper"
            role="group"
            :aria-label="choice.name"
          >
            <button
              type="button"
              :data-testid="`addon-decrease-${choice.id}`"
              :aria-label="t('customizationLimits.decrease')"
              :disabled="portionsOf(choice) <= 1"
              @click="portions[choice.id] = portionsOf(choice) - 1"
            >
              <MinusIcon aria-hidden="true" />
            </button>
            <output :data-testid="`addon-quantity-${choice.id}`">{{
              portionsOf(choice)
            }}</output>
            <button
              type="button"
              :data-testid="`addon-increase-${choice.id}`"
              :aria-label="t('customizationLimits.increase')"
              :disabled="portionsOf(choice) >= (choice.maxQuantity ?? 99)"
              @click="portions[choice.id] = portionsOf(choice) + 1"
            >
              <PlusIcon aria-hidden="true" />
            </button>
          </div>
        </li>
      </ul>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { MinusIcon, PlusIcon } from "@heroicons/vue/24/outline";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import type {
  MenuItem,
  SelectedCustomizations,
} from "@makanmasak/shared-types";

/**
 * Sizes, option groups and add-ons, as one kind of list. The rules are the
 * order service's own (required, maxSelections, maxQuantity, sold out): it
 * refuses the whole order over any of them, so they have to hold here first.
 */
interface Choice {
  id: string;
  name: string;
  description?: string;
  price: number;
  available: boolean;
  maxQuantity?: number;
}
interface Group {
  id: string;
  kind: "size" | "option" | "addOn";
  name: string;
  multiple: boolean;
  required: boolean;
  max?: number;
  choices: Choice[];
}

const props = defineProps<{ item: MenuItem }>();
const model = defineModel<SelectedCustomizations>();

const { t, tWithParams } = useI18n();
const { formatPrice } = useCurrency();

const groups = computed<Group[]>(() => {
  const { sizes, customizations, addOns } = props.item.options ?? {};
  const list: Group[] = [
    {
      id: "$size",
      kind: "size",
      name: t("customization.size"),
      multiple: false,
      required: true,
      choices: (sizes ?? []).map((size) => ({
        ...size,
        price: size.priceAdjustment ?? 0,
        available: size.available !== false,
      })),
    },
    ...(customizations ?? []).map((option): Group => {
      const multiple = option.type === "multiple";
      return {
        id: option.id,
        kind: "option",
        name: option.name,
        multiple,
        required: option.required === true,
        max: multiple ? option.maxSelections : undefined,
        choices: option.choices.map((choice) => ({
          ...choice,
          price: choice.priceAdjustment ?? 0,
          available: choice.available !== false,
        })),
      };
    }),
    {
      id: "$addOns",
      kind: "addOn",
      name: t("customization.addOns"),
      multiple: true,
      required: false,
      choices: (addOns ?? []).map((addOn) => ({
        ...addOn,
        available: addOn.available !== false,
      })),
    },
  ];
  return list.filter((group) => group.choices.length > 0);
});

const root = ref<HTMLElement>();
const picked = ref<Record<string, string[]>>({});
/** Portions of a chosen add-on; one until the diner asks for more. */
const portions = ref<Record<string, number>>({});
const attempted = ref(false);

const pickedIn = (group: Group) => picked.value[group.id] ?? [];
const isPicked = (group: Group, choice: Choice) =>
  pickedIn(group).includes(choice.id);
const isMissing = (group: Group) =>
  group.required && pickedIn(group).length === 0;
const isBlocked = (group: Group, choice: Choice) =>
  !choice.available ||
  (group.max != null &&
    pickedIn(group).length >= group.max &&
    !isPicked(group, choice));
const portionsOf = (choice: Choice) => portions.value[choice.id] ?? 1;
const hasPortions = (group: Group, choice: Choice) =>
  group.kind === "addOn" && choice.maxQuantity !== 1 && isPicked(group, choice);

function hintFor(group: Group): string {
  return [
    group.required && t("customization.required"),
    group.max != null &&
      tWithParams("customizationLimits.maxSelections", { count: group.max }),
  ]
    .filter(Boolean)
    .join(" · ");
}

function pick(group: Group, choice: Choice, event: Event) {
  const others = group.multiple
    ? pickedIn(group).filter((id) => id !== choice.id)
    : [];
  const { checked } = event.target as HTMLInputElement;
  picked.value[group.id] = checked ? [...others, choice.id] : others;
  if (!checked) delete portions.value[choice.id];
}

const chosen = computed(() => {
  const result: SelectedCustomizations = {};
  for (const group of groups.value) {
    for (const choice of group.choices) {
      if (!isPicked(group, choice)) continue;
      const { id, name, price } = choice;
      if (group.kind === "size") {
        result.size = { id, name, priceAdjustment: price };
      } else if (group.kind === "addOn") {
        const quantity = portionsOf(choice);
        (result.addOns ??= []).push({
          id,
          name,
          unitPrice: price,
          quantity,
          totalPrice: price * quantity,
        });
      } else {
        (result.options ??= []).push({
          id: group.id,
          optionName: group.name,
          choiceId: id,
          choiceName: name,
          priceAdjustment: price,
        });
      }
    }
  }
  return result;
});
watch(chosen, (value) => (model.value = value));

defineExpose({
  /** Points at the first required group left open; true when there is none. */
  validate(): boolean {
    attempted.value = true;
    const open = groups.value.findIndex(isMissing);
    if (open < 0) return true;
    root.value
      ?.querySelectorAll("fieldset")
      [open]?.querySelector<HTMLElement>("input:not(:disabled)")
      ?.focus();
    return false;
  },
});
</script>
