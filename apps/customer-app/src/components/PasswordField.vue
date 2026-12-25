<template>
  <div>
    <label :for="id" class="label">{{ label }}</label>
    <div class="relative">
      <input
        :id="id"
        v-model="value"
        :type="shown ? 'text' : 'password'"
        required
        :autocomplete="autocomplete"
        autocapitalize="none"
        :data-testid="testid"
        class="w-full pr-12"
        :placeholder="placeholder"
        :aria-invalid="!!error"
        :aria-describedby="
          error ? `${id}-error` : hint ? `${id}-rule` : undefined
        "
      />
      <button
        type="button"
        class="btn-ghost btn-icon absolute inset-y-0 right-0"
        :aria-label="t(shown ? 'auth.hidePassword' : 'auth.showPassword')"
        @click="shown = !shown"
      >
        <EyeSlashIcon v-if="shown" class="h-5 w-5" aria-hidden="true" />
        <EyeIcon v-else class="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
    <p v-if="error" :id="`${id}-error`" role="alert" class="ui-field-error">
      {{ error }}
    </p>
    <p
      v-else-if="hint"
      :id="`${id}-rule`"
      class="mt-1.5 text-xs text-ios-secondary"
    >
      {{ hint }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { EyeIcon, EyeSlashIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";

defineProps<{
  id: string;
  label: string;
  testid?: string;
  autocomplete?: string;
  placeholder?: string;
  error?: string;
  hint?: string;
}>();
const value = defineModel<string>({ required: true });

const { t } = useI18n();
const shown = ref(false);
</script>
