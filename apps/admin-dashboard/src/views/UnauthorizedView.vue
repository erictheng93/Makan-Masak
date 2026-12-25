<template>
  <AuthShell
    :title="t('unauthorized.title')"
    :subtitle="t('unauthorized.permissionMessage')"
  >
    <button type="button" class="btn-primary w-full" @click="goHome">
      {{ t("unauthorized.goHome") }}
    </button>
    <button type="button" class="btn-secondary w-full" @click="goBack">
      {{ t("unauthorized.goBack") }}
    </button>
  </AuthShell>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import AuthShell from "@/components/auth/AuthShell.vue";

const router = useRouter();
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
