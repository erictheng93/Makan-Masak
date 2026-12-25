<template>
  <header class="ui-page-heading">
    <div class="flex items-center gap-3">
      <button
        type="button"
        class="btn-secondary btn-icon"
        :aria-label="t('common.back')"
        @click="$router.back()"
      >
        <ArrowLeft class="h-5 w-5" aria-hidden="true" />
      </button>
      <div>
        <h1>{{ title }}</h1>
        <p v-if="subtitle">{{ subtitle }}</p>
      </div>
    </div>
    <slot />
  </header>
</template>

<script setup lang="ts">
import { ArrowLeft } from "lucide-vue-next";
import { useI18n } from "@/i18n";

defineProps<{ title: string; subtitle?: string }>();
const { t } = useI18n();
</script>
