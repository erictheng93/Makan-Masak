<script setup lang="ts">
import { provide } from "vue";
import { RouterLink, RouterView } from "vue-router";
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import LanguageSwitcher from "@makanmasak/shared/components/LanguageSwitcher.vue";
import ThemeToggle from "@makanmasak/shared/components/ThemeToggle.vue";
import { uiLocaleKey } from "@makanmasak/shared/utils/ui-labels";
import { useI18n, type Locale } from "@/i18n";

const { t, locale, switchLocale, supportedLocales } = useI18n();
provide(uiLocaleKey, locale);
</script>

<template>
  <div class="flex min-h-screen flex-col bg-ios-bg">
    <header
      class="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8"
    >
      <RouterLink to="/" class="flex min-h-11 items-center gap-3">
        <BrandMark class="h-9 w-9 shrink-0" />
        <span class="text-lg font-bold leading-tight">
          MakanMasak
          <span class="hidden text-xs font-medium text-ios-secondary sm:block">
            {{ t("app.tagline.platformHosted") }}
          </span>
        </span>
      </RouterLink>
      <div class="flex items-center gap-1">
        <LanguageSwitcher
          :model-value="locale"
          :locales="supportedLocales"
          @update:model-value="switchLocale($event as Locale)"
        />
        <ThemeToggle />
      </div>
    </header>

    <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <RouterView />
    </main>

    <footer class="px-4 py-8 text-center text-sm text-ios-secondary">
      {{ t("app.footer.copyright") }}
    </footer>
  </div>
</template>
