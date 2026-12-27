<template>
  <div id="app" class="min-h-screen">
    <NavigationProgress />
    <router-view />
    <ConfirmDialog />
  </div>
</template>

<script setup lang="ts">
import { onMounted, provide } from "vue";
import { useRouter } from "vue-router";
import ConfirmDialog from "@makanmasak/shared/components/ConfirmDialog.vue";
import { uiLocaleKey } from "@makanmasak/shared/utils/ui-labels";
import { useAuthStore } from "@/stores/auth";
import { useI18n } from "@/i18n";
import NavigationProgress from "@/components/layout/NavigationProgress.vue";

const authStore = useAuthStore();
const router = useRouter();
provide(uiLocaleKey, useI18n().locale);

onMounted(async () => {
  // Skip auth check on public pages (login, forgot-password, etc.)
  // to avoid triggering unnecessary refresh requests that can
  // abort subsequent login calls (net::ERR_ABORTED).
  const publicRoutes = [
    "Login",
    "ShopLogin",
    "ForgotPassword",
    "ResetPassword",
  ];
  const currentRoute = router.currentRoute.value.name;
  if (currentRoute && publicRoutes.includes(currentRoute as string)) return;

  await authStore.checkAuth();
});
</script>
