<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('terms.title')" @back="router.push('/')" />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <nav :aria-label="t('terms.title')" class="flex flex-wrap gap-x-4">
        <a href="#usage" class="ui-link inline-flex min-h-11 items-center">
          {{ t("terms.usage.title") }}
        </a>
        <a
          href="#responsibility"
          class="ui-link inline-flex min-h-11 items-center"
        >
          {{ t("terms.responsibility.title") }}
        </a>
        <a href="#disclaimer" class="ui-link inline-flex min-h-11 items-center">
          {{ t("terms.disclaimer.title") }}
        </a>
        <a href="#changes" class="ui-link inline-flex min-h-11 items-center">
          {{ t("terms.changes.title") }}
        </a>
      </nav>
      <div class="ui-panel customer-prose space-y-4 p-4 sm:p-6">
        <section id="usage" class="scroll-mt-24">
          <h2 class="text-base font-semibold">{{ t("terms.usage.title") }}</h2>
          <p class="mt-1 text-sm">{{ t("terms.usage.description") }}</p>
        </section>
        <section id="responsibility" class="scroll-mt-24">
          <h2 class="text-base font-semibold">
            {{ t("terms.responsibility.title") }}
          </h2>
          <p class="mt-1 text-sm">
            {{ t("terms.responsibility.description") }}
          </p>
        </section>
        <section id="disclaimer" class="scroll-mt-24">
          <h2 class="text-base font-semibold">
            {{ t("terms.disclaimer.title") }}
          </h2>
          <p class="mt-1 text-sm">{{ t("terms.disclaimer.description") }}</p>
        </section>
        <section id="changes" class="scroll-mt-24">
          <h2 class="text-base font-semibold">
            {{ t("terms.changes.title") }}
          </h2>
          <p class="mt-1 text-sm">{{ t("terms.changes.description") }}</p>
        </section>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import { useI18n } from "@/composables/useI18n";

const router = useRouter();
const { t } = useI18n();
</script>
