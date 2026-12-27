<template>
  <label class="flex cursor-pointer items-center justify-between gap-4 py-3">
    <span class="min-w-0">
      <span class="block text-sm font-medium text-ios-text">{{ label }}</span>
      <span v-if="hint" class="block text-xs leading-5 text-ios-secondary">
        {{ hint }}
      </span>
    </span>
    <input
      v-model="model"
      v-bind="$attrs"
      type="checkbox"
      role="switch"
      class="ui-switch"
    />
  </label>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });
defineProps<{ label: string; hint?: string }>();
const model = defineModel<boolean>({ required: true });
</script>
