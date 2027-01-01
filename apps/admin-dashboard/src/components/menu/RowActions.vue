<template>
  <div class="ms-auto flex shrink-0 items-center">
    <button
      type="button"
      class="btn-ghost btn-icon"
      :data-testid="upTestid"
      :aria-label="t('menu.form.moveUp')"
      :title="t('menu.form.moveUp')"
      :disabled="index === 0"
      @click="$emit('move', -1)"
    >
      <ArrowUpIcon class="h-4 w-4" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="btn-ghost btn-icon"
      :data-testid="downTestid"
      :aria-label="t('menu.form.moveDown')"
      :title="t('menu.form.moveDown')"
      :disabled="index === length - 1"
      @click="$emit('move', 1)"
    >
      <ArrowDownIcon class="h-4 w-4" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="btn-ghost btn-icon"
      :data-testid="removeTestid"
      :aria-label="removeLabel ?? t('common.delete')"
      :title="removeLabel ?? t('common.delete')"
      :disabled="removeBusy"
      :aria-busy="removeBusy"
      @click="$emit('remove')"
    >
      <TrashIcon class="h-4 w-4" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup lang="ts">
import {
  ArrowDownIcon,
  ArrowUpIcon,
  TrashIcon,
} from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";

defineProps<{
  index: number;
  length: number;
  upTestid?: string;
  downTestid?: string;
  removeTestid?: string;
  removeLabel?: string;
  removeBusy?: boolean;
}>();
defineEmits<{ move: [delta: number]; remove: [] }>();

const { t } = useI18n();
</script>
