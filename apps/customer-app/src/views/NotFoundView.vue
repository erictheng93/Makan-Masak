<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar :title="t('errorBoundary.notFoundTitle')" @back="goBack" />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <p class="text-sm text-ios-secondary">
        {{ t("errorBoundary.notFoundMessage") }}
      </p>
      <button type="button" class="btn-primary btn-lg w-full" @click="goHome">
        {{ t("common.home") }}
      </button>
    </main>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import AppBar from "@/components/AppBar.vue";
import { useI18n } from "@/composables/useI18n";

const router = useRouter();
const { t } = useI18n();

const goBack = () => {
  window.history.back();
};

const goHome = () => {
  router.push("/");
};
</script>
