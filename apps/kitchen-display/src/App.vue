<template>
  <div id="app" class="min-h-screen bg-ios-bg">
    <ErrorBoundary>
      <router-view />
    </ErrorBoundary>

    <AppDialog
      :open="showKeyboardHelp"
      :title="t('shortcuts.title')"
      size="sm"
      @close="showKeyboardHelp = false"
    >
      <dl class="space-y-3 text-sm">
        <div
          v-for="[key, label] in SHORTCUTS"
          :key="key"
          class="flex items-center justify-between gap-4"
        >
          <dt>{{ t(label) }}</dt>
          <dd class="keyboard-hint">{{ key }}</dd>
        </div>
      </dl>
    </AppDialog>
    <ConfirmDialog />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, provide } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import ConfirmDialog from "@makanmasak/shared/components/ConfirmDialog.vue";
import { uiLocaleKey } from "@makanmasak/shared/utils/ui-labels";
import { useI18n } from "@/i18n";
import { useSettingsStore } from "@/stores/settings";
import ErrorBoundary from "@/components/error/ErrorBoundary.vue";
import { useGlobalErrorHandler } from "@/composables/useErrorHandling";

const { t, locale } = useI18n();
provide(uiLocaleKey, locale);
const settingsStore = useSettingsStore();

// Global error handling
const { setupGlobalHandlers } = useGlobalErrorHandler();

const SHORTCUTS = [
  ["M", "shortcuts.audioToggle"],
  ["F", "shortcuts.fullscreen"],
  ["?", "shortcuts.help"],
] as const;
const showKeyboardHelp = ref(false);

// Keyboard shortcuts
const handleKeyDown = (event: KeyboardEvent) => {
  // Ctrl+F and friends belong to the browser.
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  // 避免在輸入框中觸發快捷鍵
  if (
    event.target instanceof HTMLElement &&
    event.target.matches("input, textarea, select")
  ) {
    return;
  }

  switch (event.key) {
    case "m":
    case "M":
      event.preventDefault();
      settingsStore.toggleAudio();
      break;
    case "?":
      event.preventDefault();
      showKeyboardHelp.value = !showKeyboardHelp.value;
      break;
    case "f":
    case "F":
      event.preventDefault();
      // 全屏切換
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        document.documentElement.requestFullscreen();
      }
      break;
  }
};

// 生命週期
onMounted(() => {
  document.addEventListener("keydown", handleKeyDown);
  // Setup global error handlers
  setupGlobalHandlers();
});

onUnmounted(() => {
  document.removeEventListener("keydown", handleKeyDown);
});
</script>

<style>
/* Wall screens already start at 18px or 20px (main.css), so "large" and
   "extra large" have to start above that to change anything there. */
@media (min-width: 1920px) {
  html.text-lg {
    font-size: 1.25rem;
  }
  html.text-xl {
    font-size: 1.5rem;
  }
}
</style>
