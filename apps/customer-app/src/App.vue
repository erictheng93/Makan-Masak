<template>
  <div id="app" class="flex min-h-screen flex-col bg-ios-bg">
    <!-- 錯誤邊界 -->
    <ErrorBoundary>
      <!-- Not a <main>: every view brings its own. -->
      <div class="flex-1">
        <RouterView v-slot="{ Component, route }">
          <component
            :is="Component"
            :key="
              route.name === 'MarketDetail'
                ? String(route.params.slug)
                : undefined
            "
          />
        </RouterView>
      </div>
    </ErrorBoundary>

    <!-- 全域通知 -->
    <div id="toast-container" />

    <!-- 全域確認彈窗 -->
    <ConfirmDialog />
  </div>
</template>

<script setup lang="ts">
import { onErrorCaptured, provide } from "vue";
import { RouterView } from "vue-router";
import { useToast } from "vue-toastification";
import ConfirmDialog from "@makanmasak/shared/components/ConfirmDialog.vue";
import { uiLocaleKey } from "@makanmasak/shared/utils/ui-labels";
import ErrorBoundary from "@/components/ErrorBoundary.vue";
import { useAppStore } from "@/stores/app";
import { useI18n } from "@/composables/useI18n";

const appStore = useAppStore();
const toast = useToast();
const { t, currentLanguage } = useI18n();
provide(uiLocaleKey, currentLanguage);
try {
  appStore.initialize();
} catch (error) {
  console.error("應用初始化失敗:", error);
  toast.error(t("toast.appLoadFailed"));
}

// 全域錯誤處理
onErrorCaptured((error: Error) => {
  console.error("Vue錯誤:", error);
  toast.error(t("toast.unexpectedError"));
  return false;
});

// PWA Service Worker is managed by VitePWA plugin (registerType: "autoUpdate")
</script>
