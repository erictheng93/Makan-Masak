<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('privacy.title')" @back="router.push('/')" />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <nav :aria-label="t('privacy.title')" class="flex flex-wrap gap-x-4">
        <a
          href="#dataCollection"
          class="ui-link inline-flex min-h-11 items-center"
        >
          {{ t("privacy.dataCollection.title") }}
        </a>
        <a href="#dataUsage" class="ui-link inline-flex min-h-11 items-center">
          {{ t("privacy.dataUsage.title") }}
        </a>
        <a
          href="#dataProtection"
          class="ui-link inline-flex min-h-11 items-center"
        >
          {{ t("privacy.dataProtection.title") }}
        </a>
        <a href="#contact" class="ui-link inline-flex min-h-11 items-center">
          {{ t("privacy.contact.title") }}
        </a>
      </nav>
      <div class="ui-panel customer-prose space-y-4 p-4 sm:p-6">
        <section id="dataCollection" class="scroll-mt-24">
          <h2 class="text-base font-semibold">
            {{ t("privacy.dataCollection.title") }}
          </h2>
          <p class="mt-1 text-sm">
            {{ t("privacy.dataCollection.description") }}
          </p>
        </section>
        <section id="dataUsage" class="scroll-mt-24">
          <h2 class="text-base font-semibold">
            {{ t("privacy.dataUsage.title") }}
          </h2>
          <p class="mt-1 text-sm">{{ t("privacy.dataUsage.description") }}</p>
        </section>
        <section id="dataProtection" class="scroll-mt-24">
          <h2 class="text-base font-semibold">
            {{ t("privacy.dataProtection.title") }}
          </h2>
          <p class="mt-1 text-sm">
            {{ t("privacy.dataProtection.description") }}
          </p>
        </section>
        <section id="contact" class="scroll-mt-24">
          <h2 class="text-base font-semibold">
            {{ t("privacy.contact.title") }}
          </h2>
          <p class="mt-1 text-sm">{{ t("privacy.contact.description") }}</p>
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
