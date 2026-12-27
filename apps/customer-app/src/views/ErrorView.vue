<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('errors.general')" @back="goHome" />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <p class="text-sm text-ios-secondary" role="alert">
        {{ errorMessage || t("errors.generalDesc") }}
      </p>
      <div class="space-y-3">
        <button type="button" class="btn-primary btn-lg w-full" @click="retry">
          {{ t("errorView.retry") }}
        </button>
        <button type="button" class="btn-ghost w-full" @click="goHome">
          {{ t("errorView.goHome") }}
        </button>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { useRouter, useRoute } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import { useI18n } from "@/composables/useI18n";

const router = useRouter();
const route = useRoute();
const { t } = useI18n();

const errorMessage = ref((route.query.message as string) || "");

const retry = () => {
  window.location.reload();
};

const goHome = () => {
  router.push("/");
};
</script>
