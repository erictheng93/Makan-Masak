<template>
  <AuthShell :title="t('notFound.title')" :subtitle="t('notFound.description')">
    <p class="text-center text-sm text-ios-secondary">
      {{ t("notFound.attemptedPath") }}
      <code class="block break-all text-ios-text">{{ route.fullPath }}</code>
    </p>
    <button type="button" class="btn-primary w-full" @click="goHome">
      {{ t("notFound.goHome") }}
    </button>
    <button type="button" class="btn-secondary w-full" @click="goBack">
      {{ t("notFound.goBack") }}
    </button>
  </AuthShell>
</template>

<script setup lang="ts">
import { useRouter, useRoute } from "vue-router";
import { useI18n } from "@/i18n";
import AuthShell from "@/components/auth/AuthShell.vue";

const router = useRouter();
const route = useRoute();
const { t } = useI18n();

const goHome = () => {
  router.push("/dashboard");
};

const goBack = () => {
  if (window.history.length > 1) {
    router.go(-1);
  } else {
    goHome();
  }
};
</script>
