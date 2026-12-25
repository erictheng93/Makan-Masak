<template>
  <div>
    <label class="label" :for="id">{{ label }}</label>
    <component
      :is="multiline ? 'textarea' : 'input'"
      :id="id"
      v-bind="$attrs"
      class="w-full"
      :value="modelValue"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="error ? `${id}-error` : undefined"
      @input="
        emit('update:modelValue', ($event.target as HTMLInputElement).value)
      "
    />
    <p v-if="error" :id="`${id}-error`" class="ui-field-error" role="alert">
      {{ error }}
    </p>
  </div>
</template>

<script setup lang="ts">
/** A labelled text field with its error under it. Other attributes go to the field. */
defineOptions({ inheritAttrs: false });
defineProps<{
  id: string;
  label: string;
  modelValue: string;
  error?: string;
  multiline?: boolean;
}>();
const emit = defineEmits<{ "update:modelValue": [value: string] }>();
</script>
