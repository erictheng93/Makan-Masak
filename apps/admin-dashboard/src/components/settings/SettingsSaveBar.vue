<template>
  <!-- Sticks to the window's bottom edge for as long as its form is on screen. -->
  <div class="sticky bottom-3 z-10" role="status">
    <div
      v-if="dirty || saving"
      class="ui-panel flex items-center justify-between gap-3 px-4 py-2 [box-shadow:var(--shadow-float)]"
    >
      <p class="text-sm text-ios-secondary">{{ t("settings.unsaved") }}</p>
      <button
        type="button"
        class="btn-primary shrink-0"
        :data-testid="testid"
        :disabled="saving"
        @click="emit('save')"
      >
        {{ saving ? t("settings.qrcode.saving") : label }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";

defineProps<{
  dirty: boolean;
  saving: boolean;
  label: string;
  testid?: string;
}>();
const emit = defineEmits<{ save: [] }>();
const { t } = useI18n();
</script>
