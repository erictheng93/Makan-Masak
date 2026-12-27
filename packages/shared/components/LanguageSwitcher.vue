<script setup lang="ts">
import { computed } from "vue";
import { useUiLabels } from "../utils/ui-labels";

const props = defineProps<{
  modelValue: string;
  locales: ReadonlyArray<{ code: string; nativeName: string }>;
  /** Show only the globe, for crowded headers. */
  compact?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [code: string] }>();

const label = useUiLabels();
const current = computed(() =>
  props.locales.find(({ code }) => code === props.modelValue),
);

function choose(event: Event) {
  const select = event.target as HTMLSelectElement;
  emit("update:modelValue", select.value);
  // Messages load on demand and can fail: show the old language until it lands.
  select.value = props.modelValue;
}
</script>

<template>
  <!-- A native select under the button face: the phone's own picker, keyboard
       support and dismissal come with it. -->
  <span class="ui-language" :title="label('language')">
    <svg
      class="ui-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path
        d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"
      />
    </svg>
    <span v-if="!compact" aria-hidden="true">{{ current?.nativeName }}</span>
    <select
      :value="modelValue"
      :aria-label="label('language')"
      @change="choose"
    >
      <option v-for="{ code, nativeName } in locales" :key="code" :value="code">
        {{ nativeName }}
      </option>
    </select>
  </span>
</template>

<style scoped>
.ui-language {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-inline-size: 44px;
  min-block-size: 44px;
  padding-inline: 0.75rem;
  border-radius: 999px;
  color: var(--ui-muted);
  font-size: 0.875rem;
  font-weight: 500;
  white-space: nowrap;
  transition: background-color 0.2s;
}
.ui-language:hover {
  background: var(--ui-fill);
}
.ui-language:focus-within {
  outline: 2px solid var(--ui-accent-ink);
  outline-offset: 2px;
}
.ui-language select {
  position: absolute;
  inset: 0;
  inline-size: 100%;
  opacity: 0;
  cursor: pointer;
}
</style>
