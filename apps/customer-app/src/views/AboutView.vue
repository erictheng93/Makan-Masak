<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('about.title')" @back="router.push('/')" />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div class="ui-panel customer-prose space-y-4 p-4 sm:p-6">
        <section>
          <h2 class="text-base font-semibold">MakanMasak</h2>
          <p class="mt-1 text-sm">{{ t("about.description") }}</p>
        </section>

        <section>
          <h2 class="text-base font-semibold">
            {{ t("about.features.title") }}
          </h2>
          <ul class="mt-1 list-inside list-disc space-y-1 text-sm">
            <li>{{ t("about.features.qrOrder") }}</li>
            <li>{{ t("about.features.tracking") }}</li>
            <li>{{ t("about.features.payment") }}</li>
            <li>{{ t("about.features.customization") }}</li>
            <li>{{ t("about.features.management") }}</li>
          </ul>
        </section>

        <section>
          <h2 class="text-base font-semibold">
            {{ t("about.contact.title") }}
          </h2>
          <p class="mt-1 text-sm">{{ t("about.contact.description") }}</p>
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
