<!-- The frame of the screens outside the app: sign-in, password, 404, no access. -->
<template>
  <main class="ui-page min-h-screen min-h-dvh px-4">
    <div class="flex justify-end gap-1 pt-2">
      <LanguageSwitcher
        :model-value="locale"
        :locales="supportedLocales"
        @update:model-value="changeLocale"
      />
      <ThemeToggle />
    </div>

    <div class="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">
      <div class="mb-8 flex items-center justify-center gap-2">
        <BrandMark class="h-9 w-9" />
        <span class="font-semibold">MakanMasak</span>
      </div>
      <header class="ui-page-heading justify-center text-center">
        <h1>{{ title }}</h1>
        <p v-if="subtitle" class="text-balance">{{ subtitle }}</p>
      </header>
      <div class="mt-6 space-y-4">
        <slot />
      </div>
    </div>

    <p class="pb-4 text-center text-xs text-ios-secondary">
      © 2026 MakanMasak. All rights reserved.
    </p>
  </main>
</template>

<script setup lang="ts">
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import LanguageSwitcher from "@makanmasak/shared/components/LanguageSwitcher.vue";
import ThemeToggle from "@makanmasak/shared/components/ThemeToggle.vue";
import { useI18n, type Locale } from "@/i18n";

defineProps<{ title: string; subtitle?: string }>();

const { locale, supportedLocales, switchLocale } = useI18n();

const changeLocale = (code: string) =>
  switchLocale(code as Locale).catch((error: unknown) =>
    console.error("Failed to switch locale:", error),
  );
</script>
