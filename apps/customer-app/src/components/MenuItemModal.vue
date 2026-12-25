<template>
  <AppDialog
    :open="show"
    :title="name"
    data-testid="menu-item-modal"
    @close="$emit('close')"
  >
    <div v-if="item" class="space-y-6">
      <img
        v-if="heroImage.src && !imageFailed"
        v-bind="heroImage"
        :alt="name"
        width="480"
        height="320"
        decoding="async"
        class="aspect-[3/2] w-full rounded-2xl object-cover"
        @error="imageFailed = true"
      />

      <div class="space-y-3">
        <div class="flex items-center justify-between gap-3">
          <p class="text-xl font-semibold tabular-nums">
            {{ formatPrice(item.price) }}
          </p>
          <FollowButton
            target-type="dish"
            :target-id="String(item.id)"
            :name="name"
          />
        </div>
        <p
          v-if="item.description"
          class="text-sm leading-relaxed text-ios-secondary"
        >
          {{ item.description }}
        </p>
        <DishBadges :item="item" />
      </div>

      <CustomizationOptions
        v-if="hasDishOptions(item)"
        ref="options"
        v-model="chosen"
        :item="item"
      />

      <div>
        <label :for="notesId" class="label">
          {{ t("menuItemModal.notesLabel") }}
        </label>
        <textarea
          :id="notesId"
          v-model="notes"
          rows="2"
          :maxlength="NOTES_LIMIT"
          :placeholder="t('menuItemModal.notesPlaceholder')"
          class="w-full"
        />
      </div>
    </div>

    <template #footer>
      <div
        class="ui-stepper self-center"
        role="group"
        :aria-label="t('menuItemModal.quantity')"
      >
        <button
          type="button"
          data-testid="qty-decrease"
          :aria-label="t('customizationLimits.decrease')"
          :disabled="quantity <= 1"
          @click="quantity -= 1"
        >
          <MinusIcon aria-hidden="true" />
        </button>
        <output>{{ quantity }}</output>
        <button
          type="button"
          data-testid="qty-increase"
          :aria-label="t('customizationLimits.increase')"
          :disabled="quantity >= 99"
          @click="quantity += 1"
        >
          <PlusIcon aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        data-testid="menu-item-modal-add"
        class="btn-primary btn-lg flex-1 tabular-nums"
        :disabled="!item || isDishSoldOut(item) || orderingDisabled"
        @click="handleAddToCart"
      >
        {{ buttonText }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { MinusIcon, PlusIcon } from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import CustomizationOptions from "./CustomizationOptions.vue";
import DishBadges from "./DishBadges.vue";
import FollowButton from "@/components/follow/FollowButton.vue";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import { cartUnitPrice } from "@/utils/cart-line";
import { hasDishOptions, isDishSoldOut } from "@/utils/dish";
import { getLocalizedMenuName } from "@/utils/localized-menu-content";
import { menuImageAttrs } from "@/utils/menu-image";
import type {
  MenuItem,
  SelectedCustomizations,
} from "@makanmasak/shared-types";

/** The order schemas refuse a longer note on a dish. */
const NOTES_LIMIT = 200;

const props = defineProps<{
  show: boolean;
  item?: MenuItem;
  /** See `MenuItemCard`: the channel cannot take orders, the dish is fine. */
  orderingDisabled?: boolean;
}>();
const emit = defineEmits<{
  close: [];
  "add-to-cart": [
    data: {
      item: MenuItem;
      quantity: number;
      customizations?: SelectedCustomizations;
      notes?: string;
    },
  ];
}>();

const { t, tWithParams, currentLanguage } = useI18n();
const { formatPrice } = useCurrency();
const notesId = useId();

const options = ref<InstanceType<typeof CustomizationOptions>>();
const quantity = ref(1);
const notes = ref("");
const chosen = ref<SelectedCustomizations>({});
const imageFailed = ref(false);

watch(
  () => props.show,
  (show) => {
    if (!show) return;
    quantity.value = 1;
    notes.value = "";
    chosen.value = {};
    imageFailed.value = false;
  },
);

const name = computed(() =>
  props.item ? getLocalizedMenuName(props.item, currentLanguage?.value) : "",
);

// The sheet is as wide as the phone and 512px from 640px up, less 24px of
// padding on both sides. The photo opens with it, so it is not lazy.
const heroImage = computed(() =>
  menuImageAttrs(
    props.item?.imageUrl,
    props.item?.imageVariants,
    "(min-width: 640px) 464px, calc(100vw - 48px)",
    "large",
  ),
);

const buttonText = computed(() => {
  if (!props.item?.isAvailable) return t("menuItemModal.unavailable");
  if (isDishSoldOut(props.item)) return t("menuItemModal.soldOut");
  // The price is a named parameter of the message, never spliced in afterwards:
  // vue-i18n renders an unset {price} as "".
  return tWithParams("menuItemModal.addToCart", {
    price: formatPrice(
      cartUnitPrice(props.item, chosen.value) * quantity.value,
    ),
  });
});

function handleAddToCart() {
  if (!props.item || options.value?.validate() === false) return;
  emit("add-to-cart", {
    item: props.item,
    quantity: quantity.value,
    customizations: Object.keys(chosen.value).length ? chosen.value : undefined,
    notes: notes.value.trim() || undefined,
  });
  emit("close");
}
</script>
