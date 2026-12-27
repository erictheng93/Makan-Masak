<script setup lang="ts">
import LanguageSwitcher from "@makanmasak/shared/components/LanguageSwitcher.vue";
import { useI18n } from "@/composables/useI18n";
import type { SupportedLanguage } from "@/i18n";

defineProps<{ compact?: boolean }>();

const { currentLanguage, supportedLanguages, changeLanguage } = useI18n();

const change = (code: string) =>
  changeLanguage(code as SupportedLanguage).catch((error: unknown) =>
    console.error("Language switch failed", error),
  );
</script>

<template>
  <LanguageSwitcher
    :compact="compact"
    :model-value="currentLanguage"
    :locales="supportedLanguages"
    @update:model-value="change"
  />
</template>
