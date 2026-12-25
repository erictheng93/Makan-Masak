<template>
  <AppDialog
    open
    :title="t('ingredients.adjustStock')"
    size="sm"
    form
    persistent
    style="z-index: 40"
    @close="close"
    @submit="submit"
  >
    <p class="mb-4 text-sm text-ios-secondary">
      {{ ingredient.name }} · {{ t("ingredients.currentStock") }}
      {{ ingredient.currentStock ?? 0 }} {{ ingredient.unit }}
    </p>

    <div class="space-y-4">
      <div
        class="ui-tabs"
        role="group"
        :aria-label="t('ingredients.movementDirection')"
      >
        <button
          v-for="option in directions"
          :key="option.value"
          type="button"
          :data-testid="`direction-${option.value}`"
          :aria-pressed="direction === option.value"
          @click="direction = option.value"
        >
          {{ t(option.labelKey) }}
        </button>
      </div>

      <label class="label">
        {{ t("ingredients.movementQuantity") }} ({{ ingredient.unit }})
        <input
          v-model.number="quantity"
          type="number"
          step="0.01"
          min="0"
          required
          autofocus
          data-testid="movement-quantity"
          class="mt-1.5 w-full"
        />
      </label>

      <label class="label">
        {{ t("ingredients.movementReason") }}
        <select
          v-model="reason"
          data-testid="movement-reason"
          class="mt-1.5 w-full"
        >
          <option
            v-for="value in reasonsForDirection"
            :key="value"
            :value="value"
          >
            {{ t(`ingredients.movementReasons.${value}`) }}
          </option>
        </select>
      </label>

      <label class="label">
        {{ t("ingredients.movementNote") }}
        <input
          v-model="note"
          type="text"
          maxlength="500"
          data-testid="movement-note"
          class="mt-1.5 w-full"
        />
      </label>

      <!-- The resulting balance, so the owner is not doing the arithmetic in
           their head before committing to a write. -->
      <p class="text-sm text-ios-secondary" data-testid="movement-preview">
        {{ t("ingredients.movementResult") }}
        <span
          class="font-semibold"
          :class="resultsNegative ? 'text-ios-red' : 'text-ios-text'"
        >
          {{ resultingStock }} {{ ingredient.unit }}
        </span>
      </p>
      <p
        v-if="resultsNegative"
        class="text-xs text-ios-red"
        role="alert"
        data-testid="movement-negative-warning"
      >
        {{ t("ingredients.movementNegativeWarning") }}
      </p>

      <p v-if="error" class="ui-field-error" role="alert">{{ error }}</p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="close">
        {{ t("common.cancel") }}
      </button>
      <button
        type="submit"
        :disabled="submitting || !quantity"
        data-testid="movement-submit"
        class="btn-primary"
      >
        {{ submitting ? t("common.submitting") : t("ingredients.adjustStock") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { useI18n } from "@/i18n";
import type {
  IngredientDefinitionResponse,
  ManualStockMovementReason,
} from "@makanmasak/shared-types";

const { t } = useI18n();

const props = defineProps<{
  ingredient: IngredientDefinitionResponse;
  submitting?: boolean;
  error?: string;
}>();

const emit = defineEmits<{
  close: [];
  submit: [
    input: {
      delta: number;
      reason: ManualStockMovementReason;
      note: string | null;
    },
  ];
}>();

/**
 * Direction and quantity are separate inputs because a signed number is a
 * poor thing to ask an owner for — "-2" is easy to mistype as "2". The signed
 * delta the API wants is derived on submit.
 */
const directions = [
  { value: "in" as const, labelKey: "ingredients.movementIn" },
  { value: "out" as const, labelKey: "ingredients.movementOut" },
];

const direction = ref<"in" | "out">("in");
const quantity = ref<number | undefined>();
const note = ref("");

/** Receiving stock is never waste; writing it off is never a purchase. */
const reasonsForDirection = computed<ManualStockMovementReason[]>(() =>
  direction.value === "in"
    ? ["purchase", "correction", "transfer"]
    : ["waste", "correction", "transfer"],
);

const reason = ref<ManualStockMovementReason>("purchase");

// Flipping direction changes the offered reasons, so a stale selection would
// leave the select showing nothing that matches. Snap it to a valid one the
// moment the direction changes rather than only at submit.
watch(reasonsForDirection, (options) => {
  if (!options.includes(reason.value)) reason.value = options[0];
});

const signedDelta = computed(() => {
  const amount = Number(quantity.value) || 0;
  return direction.value === "in" ? amount : -amount;
});

const resultingStock = computed(
  () => (props.ingredient.currentStock ?? 0) + signedDelta.value,
);

const resultsNegative = computed(() => resultingStock.value < 0);

const mayDiscard = useDiscardGuard();
async function close() {
  if (props.submitting) return;
  if (await mayDiscard(!!quantity.value || !!note.value)) emit("close");
}

function submit() {
  if (!signedDelta.value) return;
  emit("submit", {
    delta: signedDelta.value,
    reason: reason.value,
    note: note.value.trim() || null,
  });
}
</script>
