<template>
  <nav class="sticky top-0 z-40 border-b border-ios-separator bg-ios-bg">
    <div
      class="mx-auto px-4 md:px-6 lg:px-8"
      :class="wide ? 'max-w-lg md:max-w-3xl lg:max-w-6xl' : 'max-w-md'"
    >
      <div class="flex min-h-14 items-center gap-1 py-1">
        <slot name="leading">
          <button
            type="button"
            class="btn-ghost btn-icon -ml-3"
            :data-testid="backTestid"
            :aria-label="t('common.back')"
            @click="$emit('back')"
          >
            <ChevronLeftIcon aria-hidden="true" />
          </button>
        </slot>
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-base font-semibold leading-snug">
            {{ title }}
          </h1>
          <p v-if="subtitle" class="truncate text-xs text-ios-secondary">
            {{ subtitle }}
          </p>
        </div>
        <slot name="actions" />
      </div>
      <slot />
    </div>
  </nav>
</template>

<script setup lang="ts">
import { ChevronLeftIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";

/** The bar on top of every page: way back, page name (its h1), actions. */
defineProps<{
  title: string;
  subtitle?: string;
  /** As wide as the menu pages, instead of one reading column. */
  wide?: boolean;
  backTestid?: string;
}>();
defineEmits<{ back: [] }>();

const { t } = useI18n();
</script>
