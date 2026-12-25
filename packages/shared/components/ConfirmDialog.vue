<script setup lang="ts">
import { ref, useId, watch } from "vue";
import { useConfirmModal } from "../composables/useConfirmModal";
import { useUiLabels } from "../utils/ui-labels";
import AppDialog from "./AppDialog.vue";

const label = useUiLabels();
const { modalState, close } = useConfirmModal();
const messageId = useId();

// The panel fades out after the state is cleared, so keep the last question.
const shown = ref(modalState.value);
watch(modalState, (state) => {
  if (state) shown.value = state;
});
</script>

<template>
  <AppDialog
    :open="Boolean(modalState)"
    :title="shown?.title ?? ''"
    size="sm"
    :aria-describedby="messageId"
    data-testid="confirm-modal"
    @close="close(false)"
  >
    <template v-if="shown">
      <p
        :id="messageId"
        class="break-words text-sm leading-relaxed text-ios-secondary"
      >
        {{ shown.message }}
      </p>
      <section
        v-for="section in shown.sections"
        :key="section.heading"
        class="mt-4"
        :class="section.caution && 'rounded-xl bg-orange-50 p-3'"
        data-testid="confirm-modal-section"
        :data-blocking="String(Boolean(section.blocking))"
        :data-caution="String(Boolean(section.caution))"
      >
        <h3 class="mb-1.5 text-sm font-semibold">{{ section.heading }}</h3>
        <ul
          class="list-disc space-y-1 pl-5 text-sm"
          :class="section.blocking ? 'text-ios-red' : 'text-ios-secondary'"
        >
          <li v-for="item in section.items" :key="item">{{ item }}</li>
        </ul>
      </section>
      <p v-if="shown.link || shown.help" class="mt-4 flex flex-wrap gap-4">
        <router-link
          v-if="shown.link"
          :to="shown.link.to"
          class="ui-link"
          data-testid="confirm-modal-link"
          @click="close(false)"
        >
          {{ shown.link.label }}
        </router-link>
        <a
          v-if="shown.help"
          :href="shown.help.href"
          target="_blank"
          rel="noopener noreferrer"
          class="ui-link"
          data-testid="confirm-modal-help"
        >
          {{ shown.help.label }}
        </a>
      </p>
    </template>
    <template #footer>
      <button
        type="button"
        class="btn-secondary"
        autofocus
        data-testid="confirm-modal-cancel"
        @click="close(false)"
      >
        {{ shown?.cancelLabel ?? label("cancel") }}
      </button>
      <button
        type="button"
        :class="shown?.type === 'danger' ? 'btn-danger' : 'btn-primary'"
        :disabled="shown?.confirmDisabled"
        data-testid="confirm-modal-confirm"
        @click="close(true)"
      >
        {{ shown?.confirmLabel }}
      </button>
    </template>
  </AppDialog>
</template>
