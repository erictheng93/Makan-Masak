<script setup lang="ts">
import { useUiLabels } from "../utils/ui-labels";

/** In place of content that did not load: what failed, and a way to try again. */
defineProps<{ title: string; hint?: string; busy?: boolean }>();
defineEmits<{ retry: [] }>();

const label = useUiLabels();
</script>

<template>
  <div class="ui-empty-state" role="alert">
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        d="M12 9v4m0 3.5v.01M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20.2h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"
      />
    </svg>
    <h2>{{ title }}</h2>
    <p v-if="hint && hint !== title">{{ hint }}</p>
    <button
      type="button"
      class="btn-secondary mt-2"
      data-testid="load-error-retry"
      :disabled="busy"
      @click="$emit('retry')"
    >
      {{ label("retry") }}
    </button>
    <slot />
  </div>
</template>
