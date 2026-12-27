<script setup lang="ts">
import { isDark, toggleTheme } from "../composables/useTheme";
import { useUiLabels } from "../utils/ui-labels";

const label = useUiLabels();
</script>

<template>
  <button
    type="button"
    class="btn-ghost btn-icon"
    :aria-label="label('darkMode')"
    :aria-pressed="isDark"
    :title="label('darkMode')"
    @click="toggleTheme"
  >
    <svg
      class="ui-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <template v-if="isDark">
        <circle cx="12" cy="12" r="4" />
        <path
          d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
        />
      </template>
      <path v-else d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  </button>
</template>
