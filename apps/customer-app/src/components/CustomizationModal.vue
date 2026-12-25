<template>
  <div
    v-if="show"
    class="fixed inset-0 z-50 flex items-end justify-center bg-black/30"
    @click.self="$emit('close')"
  >
    <div
      class="bg-white rounded-t-ios-lg shadow-card-lg w-full max-w-md max-h-[80vh] overflow-hidden"
      @click.stop
    >
      <!-- 頂部把手和標題 -->
      <div class="px-6 py-4">
        <div class="flex justify-center mb-3">
          <div class="w-10 h-1 bg-gray-300 rounded-full" />
        </div>
        <div class="flex items-center justify-between">
          <h3 class="text-lg font-semibold text-ios-text">
            {{ t("customization.title") }}
          </h3>
          <button class="btn-secondary btn-icon" @click="$emit('close')">
            <svg
              class="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      </div>

      <div class="overflow-y-auto flex-1">
        <div class="p-6 space-y-6">
          <!-- 尺寸選擇 -->
          <div v-if="item?.options?.sizes?.length">
            <h4 class="text-base font-semibold text-ios-text mb-3">
              {{ t("customization.size") }} <span class="text-ios-red">*</span>
            </h4>
            <div class="space-y-2">
              <label
                v-for="size in item.options.sizes"
                :key="size.id"
                class="flex items-center justify-between p-3.5 rounded-2xl cursor-pointer transition-all duration-200"
                :class="{
                  'bg-ios-blue/10 shadow-card-sm': selectedSize?.id === size.id,
                  'bg-gray-50 active:bg-gray-100': selectedSize?.id !== size.id,
                }"
              >
                <div class="flex items-center">
                  <input
                    v-model="selectedSizeId"
                    type="radio"
                    :value="size.id"
                    class="sr-only"
                  />
                  <div class="flex items-center">
                    <div
                      class="w-5 h-5 rounded-full border-2 flex items-center justify-center mr-3 transition-all duration-200"
                      :class="{
                        'border-ios-blue bg-ios-blue':
                          selectedSize?.id === size.id,
                        'border-gray-300': selectedSize?.id !== size.id,
                      }"
                    >
                      <div
                        v-if="selectedSize?.id === size.id"
                        class="w-2 h-2 rounded-full bg-white"
                      />
                    </div>
                    <div>
                      <div class="font-medium text-ios-text">
                        {{ size.name }}
                      </div>
                      <div
                        v-if="size.description"
                        class="text-sm text-ios-secondary"
                      >
                        {{ size.description }}
                      </div>
                    </div>
                  </div>
                </div>
                <div class="text-sm font-medium text-ios-text">
                  <span
                    v-if="(size.priceAdjustment || size.priceModifier || 0) > 0"
                    >+{{
                      formatPrice(
                        size.priceAdjustment || size.priceModifier || 0,
                      )
                    }}</span
                  >
                  <span
                    v-else-if="
                      (size.priceAdjustment || size.priceModifier || 0) < 0
                    "
                    >-{{
                      formatPrice(
                        Math.abs(
                          size.priceAdjustment || size.priceModifier || 0,
                        ),
                      )
                    }}</span
                  >
                </div>
              </label>
            </div>
          </div>

          <!-- 客製化選項 -->
          <div v-if="item?.options?.customizations?.length">
            <h4 class="text-base font-semibold text-ios-text mb-3">
              {{ t("customization.options") }}
            </h4>
            <div class="space-y-3">
              <div
                v-for="option in item.options.customizations"
                :key="option.id"
              >
                <div class="flex items-center justify-between mb-2">
                  <span class="font-medium text-ios-text">{{
                    option.name
                  }}</span>
                  <span class="flex items-center gap-2">
                    <span
                      v-if="maxSelectionsOf(option)"
                      :data-testid="`customization-max-${option.id}`"
                      class="text-xs text-ios-secondary"
                      >{{
                        tWithParams("customizationLimits.maxSelections", {
                          count: maxSelectionsOf(option),
                        })
                      }}</span
                    >
                    <span v-if="option.required" class="text-xs text-ios-red">{{
                      t("customization.required")
                    }}</span>
                  </span>
                </div>

                <!-- 單選選項 -->
                <div v-if="option.type === 'single'" class="space-y-2">
                  <label
                    v-for="choice in option.choices"
                    :key="choice.id"
                    class="flex items-center justify-between p-3.5 rounded-2xl cursor-pointer transition-all duration-200"
                    :class="{
                      'bg-ios-blue/10 shadow-card-sm':
                        selectedOptions[getOptionKey(option)] ===
                        getChoiceKey(choice),
                      'bg-gray-50 active:bg-gray-100':
                        selectedOptions[getOptionKey(option)] !==
                        getChoiceKey(choice),
                    }"
                  >
                    <div class="flex items-center">
                      <input
                        v-model="selectedOptions[getOptionKey(option)]"
                        type="radio"
                        :value="choice.id"
                        class="sr-only"
                      />
                      <div
                        class="w-5 h-5 rounded-full border-2 flex items-center justify-center mr-3 transition-all duration-200"
                        :class="{
                          'border-ios-blue bg-ios-blue':
                            selectedOptions[getOptionKey(option)] ===
                            getChoiceKey(choice),
                          'border-gray-300':
                            selectedOptions[getOptionKey(option)] !==
                            getChoiceKey(choice),
                        }"
                      >
                        <div
                          v-if="
                            selectedOptions[getOptionKey(option)] ===
                            getChoiceKey(choice)
                          "
                          class="w-2 h-2 rounded-full bg-white"
                        />
                      </div>
                      <span class="text-ios-text">{{ choice.name }}</span>
                    </div>
                    <span
                      v-if="
                        (choice.priceAdjustment || choice.priceModifier || 0) >
                        0
                      "
                      class="text-sm font-medium text-ios-text"
                    >
                      +{{
                        formatPrice(
                          choice.priceAdjustment || choice.priceModifier || 0,
                        )
                      }}
                    </span>
                  </label>
                </div>

                <!-- 多選選項 -->
                <div v-else-if="option.type === 'multiple'" class="space-y-2">
                  <label
                    v-for="choice in option.choices"
                    :key="choice.id"
                    class="flex items-center justify-between p-3.5 rounded-2xl cursor-pointer transition-all duration-200"
                    :class="{
                      'bg-ios-blue/10 shadow-card-sm': selectedMultipleOptions[
                        getOptionKey(option)
                      ]?.includes(getChoiceKey(choice)),
                      'bg-gray-50 active:bg-gray-100': !selectedMultipleOptions[
                        getOptionKey(option)
                      ]?.includes(getChoiceKey(choice)),
                      'opacity-40 cursor-not-allowed': isChoiceBlockedByCap(
                        option,
                        choice,
                      ),
                    }"
                  >
                    <div class="flex items-center">
                      <input
                        v-model="selectedMultipleOptions[getOptionKey(option)]"
                        type="checkbox"
                        :value="choice.id"
                        :disabled="isChoiceBlockedByCap(option, choice)"
                        class="sr-only"
                      />
                      <div
                        class="w-5 h-5 rounded-lg border-2 flex items-center justify-center mr-3 transition-all duration-200"
                        :class="{
                          'border-ios-blue bg-ios-blue':
                            selectedMultipleOptions[
                              getOptionKey(option)
                            ]?.includes(getChoiceKey(choice)),
                          'border-gray-300': !selectedMultipleOptions[
                            getOptionKey(option)
                          ]?.includes(getChoiceKey(choice)),
                        }"
                      >
                        <svg
                          v-if="
                            selectedMultipleOptions[
                              getOptionKey(option)
                            ]?.includes(getChoiceKey(choice))
                          "
                          class="w-3 h-3 text-white"
                          fill="currentColor"
                          viewBox="0 0 20 20"
                        >
                          <path
                            fill-rule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clip-rule="evenodd"
                          />
                        </svg>
                      </div>
                      <span class="text-ios-text">{{ choice.name }}</span>
                    </div>
                    <span
                      v-if="
                        (choice.priceAdjustment || choice.priceModifier || 0) >
                        0
                      "
                      class="text-sm font-medium text-ios-text"
                    >
                      +{{
                        formatPrice(
                          choice.priceAdjustment || choice.priceModifier || 0,
                        )
                      }}
                    </span>
                  </label>
                </div>
              </div>
            </div>
          </div>

          <!-- 加購項目 -->
          <div v-if="item?.options?.addOns?.length">
            <h4 class="text-base font-semibold text-ios-text mb-3">
              {{ t("customization.addOns") }}
            </h4>
            <div class="space-y-2">
              <div
                v-for="addOn in item.options.addOns"
                :key="addOn.id"
                class="flex items-center justify-between p-3.5 rounded-2xl transition-all duration-200"
                :class="{
                  'bg-ios-blue/10 shadow-card-sm': selectedAddOns.includes(
                    getAddOnKey(addOn),
                  ),
                  'bg-gray-50 active:bg-gray-100': !selectedAddOns.includes(
                    getAddOnKey(addOn),
                  ),
                }"
              >
                <label class="flex flex-1 items-center cursor-pointer">
                  <input
                    v-model="selectedAddOns"
                    type="checkbox"
                    :value="getAddOnKey(addOn)"
                    class="sr-only"
                  />
                  <div
                    class="w-5 h-5 rounded-lg border-2 flex items-center justify-center mr-3 transition-all duration-200"
                    :class="{
                      'border-ios-blue bg-ios-blue': selectedAddOns.includes(
                        getAddOnKey(addOn),
                      ),
                      'border-gray-300': !selectedAddOns.includes(
                        getAddOnKey(addOn),
                      ),
                    }"
                  >
                    <svg
                      v-if="selectedAddOns.includes(getAddOnKey(addOn))"
                      class="w-3 h-3 text-white"
                      fill="currentColor"
                      viewBox="0 0 20 20"
                    >
                      <path
                        fill-rule="evenodd"
                        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                        clip-rule="evenodd"
                      />
                    </svg>
                  </div>
                  <div>
                    <div class="font-medium text-ios-text">
                      {{ addOn.name }}
                    </div>
                    <div
                      v-if="addOn.description"
                      class="text-sm text-ios-secondary"
                    >
                      {{ addOn.description }}
                    </div>
                  </div>
                </label>
                <div class="flex items-center gap-3">
                  <!-- Sits outside the label on purpose: inside it, every tap
                       on a stepper would also toggle the checkbox. -->
                  <div
                    v-if="showsQuantityStepper(addOn)"
                    class="flex items-center gap-2"
                  >
                    <button
                      type="button"
                      :data-testid="`addon-decrease-${addOn.id}`"
                      :aria-label="t('customizationLimits.decrease')"
                      :disabled="addOnQuantity(addOn) <= 1"
                      class="btn-secondary w-7"
                      @click="changeAddOnQuantity(addOn, -1)"
                    >
                      −
                    </button>
                    <span
                      :data-testid="`addon-quantity-${addOn.id}`"
                      class="min-w-4 text-center text-sm font-medium text-ios-text"
                      >{{ addOnQuantity(addOn) }}</span
                    >
                    <button
                      type="button"
                      :data-testid="`addon-increase-${addOn.id}`"
                      :aria-label="t('customizationLimits.increase')"
                      :disabled="isAddOnAtMaxQuantity(addOn)"
                      class="btn-secondary w-7"
                      @click="changeAddOnQuantity(addOn, 1)"
                    >
                      +
                    </button>
                  </div>
                  <div class="text-sm font-medium text-ios-text">
                    +{{ formatPrice(addOn.price * addOnQuantity(addOn)) }}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 底部價格和確認按鈕 -->
      <div
        class="sticky bottom-0 bg-white/95 backdrop-blur-xl p-6 shadow-[0_-4px_16px_rgb(0,0,0,0.04)]"
      >
        <div class="flex items-center justify-between mb-4">
          <span class="text-base font-medium text-ios-secondary">{{
            t("customization.totalPrice")
          }}</span>
          <span class="text-xl font-bold text-ios-text">
            {{ formatPrice(totalPrice) }}
          </span>
        </div>
        <button
          :disabled="!isValidSelection"
          class="btn-primary btn-lg w-full"
          @click="handleConfirm"
        >
          {{ t("customization.confirmSelection") }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import type {
  MenuItem,
  SelectedCustomizations,
} from "@makanmasak/shared-types";

const { t, tWithParams } = useI18n();
const { formatPrice } = useCurrency();

interface CustomizationChoice {
  id: string;
  name: string;
  priceAdjustment?: number;
}

interface CustomizationOption {
  id: string;
  name: string;
  type: "single" | "multiple";
  choices?: CustomizationChoice[];
  maxSelections?: number;
}

interface AddOnOption {
  id: string;
  name: string;
  price: number;
  maxQuantity?: number;
}

// Props
const props = defineProps<{
  show: boolean;
  item?: MenuItem;
}>();

// Emits
const emits = defineEmits<{
  close: [];
  confirm: [customizations: SelectedCustomizations, totalPrice: number];
}>();

// State
const selectedSizeId = ref<string>();
const selectedOptions = ref<Record<string, string>>({});
const selectedMultipleOptions = ref<Record<string, string[]>>({});
const selectedAddOns = ref<string[]>([]);

// Helper functions for consistent key access
const getOptionKey = (option: CustomizationOption): string => {
  return String(option.id || "");
};

const getChoiceKey = (choice: CustomizationChoice): string => {
  return String(choice.id || "");
};

/**
 * `maxSelections` caps a multiple-choice group ("pick up to 3 toppings"). The
 * owner can set it in the admin form, so it has to actually hold here — the
 * API stores `options` as opaque JSON and never checks it on submit.
 */
const maxSelectionsOf = (option: CustomizationOption): number | undefined => {
  const max = option?.maxSelections;
  return option?.type === "multiple" &&
    typeof max === "number" &&
    Number.isInteger(max) &&
    max > 0
    ? max
    : undefined;
};

const isChoiceBlockedByCap = (
  option: CustomizationOption,
  choice: CustomizationChoice,
): boolean => {
  const max = maxSelectionsOf(option);
  if (max === undefined) return false;
  const selected = selectedMultipleOptions.value[getOptionKey(option)] ?? [];
  return selected.length >= max && !selected.includes(getChoiceKey(choice));
};

/**
 * Add-on quantities. The order service has always accepted a quantity and
 * bounded it by `maxQuantity`; this modal used to hardcode 1, so "加購兩份蛋"
 * meant adding the item to the cart twice.
 */
const addOnQuantities = ref<Record<string, number>>({});

const maxAddOnQuantity = (addOn: AddOnOption): number | undefined => {
  const max = addOn?.maxQuantity;
  return typeof max === "number" && Number.isInteger(max) && max > 0
    ? max
    : undefined;
};

const addOnQuantity = (addOn: AddOnOption): number => {
  const chosen = addOnQuantities.value[getAddOnKey(addOn)] ?? 1;
  const max = maxAddOnQuantity(addOn);
  return max === undefined ? chosen : Math.min(chosen, max);
};

// A cap of exactly 1 leaves nothing to step through, so the row stays a plain
// checkbox rather than growing controls that can never move.
const showsQuantityStepper = (addOn: AddOnOption): boolean =>
  selectedAddOns.value.includes(getAddOnKey(addOn)) &&
  maxAddOnQuantity(addOn) !== 1;

const isAddOnAtMaxQuantity = (addOn: AddOnOption): boolean => {
  const max = maxAddOnQuantity(addOn);
  return max !== undefined && addOnQuantity(addOn) >= max;
};

// Drop the count when an add-on is unticked, so re-ticking starts at one
// instead of silently restoring a quantity the customer already dismissed.
watch(selectedAddOns, (selected) => {
  for (const key of Object.keys(addOnQuantities.value)) {
    if (!selected.includes(key)) delete addOnQuantities.value[key];
  }
});

const changeAddOnQuantity = (addOn: AddOnOption, delta: number) => {
  const max = maxAddOnQuantity(addOn);
  const next = addOnQuantity(addOn) + delta;
  if (next < 1) return;
  if (max !== undefined && next > max) return;
  addOnQuantities.value[getAddOnKey(addOn)] = next;
};

const getAddOnKey = (addOn: AddOnOption): string => {
  return String(addOn.id || "");
};

// Computed
const selectedSize = computed(() => {
  if (!selectedSizeId.value || !props.item?.options?.sizes) return undefined;
  return props.item.options.sizes.find(
    (size) => size.id === selectedSizeId.value,
  );
});

const totalPrice = computed(() => {
  if (!props.item) return 0;

  let price = props.item.price;

  // 尺寸價格調整
  if (selectedSize.value) {
    price += selectedSize.value.priceAdjustment || 0;
  }

  // 客製化選項價格
  if (props.item.options?.customizations) {
    for (const option of props.item.options.customizations) {
      const optionKey = getOptionKey(option);
      if (!optionKey) continue;

      if (option.type === "single" && selectedOptions.value[optionKey]) {
        const choice = option.choices?.find(
          (c) => getChoiceKey(c) === selectedOptions.value[optionKey],
        );
        if (choice) {
          price += choice.priceAdjustment || 0;
        }
      } else if (
        option.type === "multiple" &&
        selectedMultipleOptions.value[optionKey]
      ) {
        for (const choiceId of selectedMultipleOptions.value[optionKey]) {
          const choice = option.choices?.find(
            (c) => getChoiceKey(c) === choiceId,
          );
          if (choice) {
            price += choice.priceAdjustment || 0;
          }
        }
      }
    }
  }

  // 加購項目價格
  if (props.item.options?.addOns) {
    for (const addOnId of selectedAddOns.value) {
      const addOn = props.item.options.addOns.find(
        (a) => getAddOnKey(a) === addOnId,
      );
      if (addOn) {
        price += addOn.price * addOnQuantity(addOn);
      }
    }
  }

  return price;
});

const isValidSelection = computed(() => {
  if (!props.item) return false;

  // 檢查必選尺寸
  if (props.item.options?.sizes?.length && !selectedSizeId.value) {
    return false;
  }

  // 檢查必選客製化選項
  if (props.item.options?.customizations) {
    for (const option of props.item.options.customizations) {
      if (option.required) {
        if (
          option.type === "single" &&
          !selectedOptions.value[getOptionKey(option)]
        ) {
          return false;
        }
        if (
          option.type === "multiple" &&
          (!selectedMultipleOptions.value[getOptionKey(option)] ||
            selectedMultipleOptions.value[getOptionKey(option)].length === 0)
        ) {
          return false;
        }
      }

      // The disabled checkboxes above are the guard a customer sees; this is
      // the one that holds if a selection survives an option list changing
      // under an open modal.
      const max = maxSelectionsOf(option);
      if (
        max !== undefined &&
        (selectedMultipleOptions.value[getOptionKey(option)]?.length ?? 0) > max
      ) {
        return false;
      }
    }
  }

  return true;
});

// Methods
const handleConfirm = () => {
  if (!isValidSelection.value || !props.item) return;

  const customizations: SelectedCustomizations = {};

  // 尺寸
  if (selectedSize.value) {
    customizations.size = {
      id: selectedSize.value.id,
      name: selectedSize.value.name,
      priceAdjustment: selectedSize.value.priceAdjustment,
    };
  }

  // 客製化選項
  const options: Array<{
    id: string;
    optionName: string;
    choiceId: string;
    choiceName: string;
    priceAdjustment?: number;
  }> = [];

  if (props.item.options?.customizations) {
    for (const option of props.item.options.customizations) {
      const optionKey = getOptionKey(option);

      if (option.type === "single" && selectedOptions.value[optionKey]) {
        const choice = option.choices?.find(
          (c) => getChoiceKey(c) === selectedOptions.value[optionKey],
        );
        if (choice) {
          options.push({
            id: choice.id,
            optionName: option.name,
            choiceId: choice.id,
            choiceName: choice.name,
            priceAdjustment: choice.priceAdjustment,
          });
        }
      } else if (
        option.type === "multiple" &&
        selectedMultipleOptions.value[optionKey]
      ) {
        for (const choiceId of selectedMultipleOptions.value[optionKey]) {
          const choice = option.choices?.find(
            (c) => getChoiceKey(c) === choiceId,
          );
          if (choice) {
            options.push({
              id: choice.id,
              optionName: option.name,
              choiceId: choice.id,
              choiceName: choice.name,
              priceAdjustment: choice.priceAdjustment,
            });
          }
        }
      }
    }
  }

  if (options.length > 0) {
    customizations.options = options;
  }

  // 加購項目
  if (selectedAddOns.value.length > 0 && props.item.options?.addOns) {
    customizations.addOns = selectedAddOns.value.map((addOnId) => {
      const addOn = props.item!.options!.addOns!.find(
        (a) => getAddOnKey(a) === addOnId,
      )!;
      const quantity = addOnQuantity(addOn);
      return {
        id: addOn.id,
        name: addOn.name,
        unitPrice: addOn.price,
        quantity,
        totalPrice: addOn.price * quantity,
      };
    });
  }

  emits("confirm", customizations, totalPrice.value);
  resetForm();
};

const resetForm = () => {
  selectedSizeId.value = undefined;
  selectedOptions.value = {};
  selectedMultipleOptions.value = {};
  selectedAddOns.value = [];
  addOnQuantities.value = {};
};

// 監聽 show 屬性變化
watch(
  () => props.show,
  (newShow) => {
    if (!newShow) {
      resetForm();
    } else if (props.item?.options?.customizations) {
      // 初始化多選選項的響應式對象
      for (const option of props.item.options.customizations) {
        if (option.type === "multiple") {
          selectedMultipleOptions.value[getOptionKey(option)] = [];
        }
      }
    }
  },
  // Without this the arrays only exist after `show` flips, so a modal mounted
  // already open writes a boolean into the v-model instead of pushing into an
  // array, and every `.includes` on it throws.
  { immediate: true },
);
</script>
