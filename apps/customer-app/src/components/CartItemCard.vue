<template>
  <li
    class="py-3"
    data-testid="cart-item"
    :data-menu-item-id="item.menuItem.id"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <!-- Two lines, not truncate: a non-Chinese, non-English locale
             renders "English（中文）", and one line would ellipsis away the
             Chinese half, the half a customer points at to order. -->
        <p class="line-clamp-2 font-medium">{{ name }}</p>
        <p v-if="choices" class="mt-0.5 text-sm text-ios-secondary">
          {{ choices }}
        </p>
        <p
          v-if="item.notes && !editingNote"
          class="mt-0.5 text-sm text-ios-secondary"
        >
          {{ item.notes }}
        </p>
      </div>
      <span class="shrink-0 font-medium tabular-nums">
        {{ formatPrice(item.totalPrice) }}
      </span>
    </div>

    <textarea
      v-if="editingNote"
      ref="noteField"
      class="mt-2 w-full"
      rows="2"
      :maxlength="LINE_NOTE_LIMIT"
      :data-testid="`cart-item-notes-${item.id}`"
      :aria-label="`${t('cart.notes')} ${name}`"
      :placeholder="t('menuItemModal.notesPlaceholder')"
      :value="item.notes"
      @input="
        $emit(
          'update-notes',
          item.id,
          ($event.target as HTMLTextAreaElement).value,
        )
      "
    />

    <div class="mt-1 flex flex-wrap items-center justify-end gap-x-1">
      <button
        type="button"
        class="btn-ghost btn-sm -ml-3.5 mr-auto"
        :data-testid="`cart-item-notes-toggle-${item.id}`"
        :aria-label="`${noteAction} ${name}`"
        :aria-expanded="editingNote"
        @click="toggleNote"
      >
        {{ noteAction }}
      </button>
      <button
        type="button"
        class="btn-ghost btn-icon"
        data-testid="remove-item"
        :aria-label="`${t('cart.remove')} ${name}`"
        @click="$emit('remove', item.id)"
      >
        <TrashIcon aria-hidden="true" />
      </button>
      <div class="ui-stepper" role="group" :aria-label="name">
        <button
          type="button"
          :data-testid="`qty-decrease-${item.id}`"
          :aria-label="`${t('customizationLimits.decrease')} ${name}`"
          :disabled="item.quantity <= 1"
          @click="$emit('update-quantity', item.id, item.quantity - 1)"
        >
          <MinusIcon aria-hidden="true" />
        </button>
        <output :data-testid="`cart-item-quantity-${item.id}`">{{
          item.quantity
        }}</output>
        <button
          type="button"
          :data-testid="`qty-increase-${item.id}`"
          :aria-label="`${t('customizationLimits.increase')} ${name}`"
          :disabled="item.quantity >= 99"
          @click="$emit('update-quantity', item.id, item.quantity + 1)"
        >
          <PlusIcon aria-hidden="true" />
        </button>
      </div>
    </div>
  </li>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { MinusIcon, PlusIcon, TrashIcon } from "@heroicons/vue/24/outline";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import { choicesText, LINE_NOTE_LIMIT } from "@/utils/cart-line";
import { getLocalizedMenuName } from "@/utils/localized-menu-content";
import type { CartItem } from "@makanmasak/shared-types";

/** One line of a cart, for inside a list: the same on every page that has one. */
const props = defineProps<{ item: CartItem }>();
defineEmits<{
  "update-quantity": [itemId: string, quantity: number];
  "update-notes": [itemId: string, notes: string];
  remove: [itemId: string];
}>();

const { t, currentLanguage } = useI18n();
const { formatPrice } = useCurrency();

const name = computed(() =>
  getLocalizedMenuName(props.item.menuItem, currentLanguage?.value),
);
const choices = computed(() => choicesText(props.item.customizations));

const noteField = ref<HTMLTextAreaElement>();
const editingNote = ref(false);
const noteAction = computed(() => {
  if (editingNote.value) return t("cart.done");
  return t(props.item.notes ? "cart.editNotes" : "cart.addNotes");
});

async function toggleNote() {
  editingNote.value = !editingNote.value;
  await nextTick();
  noteField.value?.focus();
}
</script>
