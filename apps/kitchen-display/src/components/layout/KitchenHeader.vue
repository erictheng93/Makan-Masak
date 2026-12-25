<template>
  <header class="sticky top-0 z-40 bg-ios-bg">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-5">
      <div class="flex min-w-0 items-center gap-3">
        <BrandMark class="h-9 w-9 shrink-0" />
        <h1 class="truncate text-xl font-bold">{{ t("header.title") }}</h1>
        <span
          class="flex items-center gap-1.5 text-sm font-medium"
          data-testid="kitchen-connection-status"
          :data-connection-status="status"
          :class="STATUS[status].text"
        >
          <span class="h-2.5 w-2.5 rounded-full" :class="STATUS[status].dot" />
          {{ t(STATUS[status].label) }}
        </span>
      </div>

      <!-- Late orders are counted once, here. -->
      <span
        v-if="urgentCount > 0"
        class="badge badge-danger !text-base tabular-nums"
        data-testid="kitchen-urgent-count"
      >
        {{ t("orders.urgent") }} {{ urgentCount }}
      </span>

      <div class="ui-tabs" role="group">
        <button
          v-for="[mode, label] in VIEW_MODES"
          :key="mode"
          type="button"
          :aria-pressed="viewMode === mode"
          @click="$emit('update:viewMode', mode)"
        >
          {{ t(label) }}
        </button>
      </div>

      <div
        class="ml-auto flex w-full flex-wrap items-center justify-between sm:w-auto sm:justify-end sm:gap-1"
      >
        <button
          v-if="!isConnected"
          type="button"
          class="btn-secondary text-ios-red"
          @click="$emit('reconnect')"
        >
          <RefreshCw class="h-5 w-5" />
          {{ t("header.reconnect") }}
        </button>
        <button
          v-else
          type="button"
          class="btn-ghost btn-icon"
          :title="t('header.refreshOrders')"
          :aria-label="t('header.refreshOrders')"
          @click="$emit('refresh')"
        >
          <RefreshCw class="h-5 w-5" />
        </button>
        <button
          type="button"
          class="btn-ghost btn-icon"
          data-testid="kitchen-audio-toggle"
          :data-audio-enabled="String(audioEnabled)"
          :title="audioLabel"
          :aria-label="audioLabel"
          @click="settingsStore.toggleAudio()"
        >
          <Volume2 v-if="audioEnabled" class="h-5 w-5" />
          <VolumeX v-else class="h-5 w-5 text-ios-red" />
        </button>
        <button
          type="button"
          class="btn-ghost btn-icon"
          :title="t('header.fullscreen')"
          :aria-label="t('header.fullscreen')"
          @click="$emit('toggle-fullscreen')"
        >
          <Minimize2 v-if="isFullscreen" class="h-5 w-5" />
          <Maximize2 v-else class="h-5 w-5" />
        </button>
        <!-- The employee swap entry (#320) -->
        <button
          type="button"
          class="btn-ghost btn-icon"
          :title="t('header.myShifts')"
          :aria-label="t('header.myShifts')"
          data-testid="open-my-shifts"
          @click="$emit('open-my-shifts')"
        >
          <CalendarClock class="h-5 w-5" />
        </button>
        <LanguageSwitcher
          compact
          :model-value="locale"
          :locales="supportedLocales"
          @update:model-value="switchLocale($event as Locale)"
        />
        <ThemeToggle />
        <button
          type="button"
          class="btn-ghost btn-icon"
          :title="t('header.settings')"
          :aria-label="t('header.settings')"
          @click="$emit('open-settings')"
        >
          <Settings class="h-5 w-5" />
        </button>
        <button
          type="button"
          class="btn-ghost btn-icon"
          :title="t('header.logout')"
          :aria-label="t('header.logout')"
          @click="confirmLogout"
        >
          <LogOut class="h-5 w-5" />
        </button>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { storeToRefs } from "pinia";
import {
  RefreshCw,
  Maximize2,
  Minimize2,
  CalendarClock,
  Settings,
  LogOut,
  Volume2,
  VolumeX,
} from "lucide-vue-next";
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import LanguageSwitcher from "@makanmasak/shared/components/LanguageSwitcher.vue";
import ThemeToggle from "@makanmasak/shared/components/ThemeToggle.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useI18n, type Locale } from "@/i18n";
import { useSettingsStore } from "@/stores/settings";
import type { ConnectionStatus } from "@/types";

const { t, locale, switchLocale, supportedLocales } = useI18n();
const { confirm } = useConfirmModal();
const settingsStore = useSettingsStore();
const { audioEnabled } = storeToRefs(settingsStore);

interface Props {
  isConnected?: boolean;
  connectionStatus?: ConnectionStatus;
  urgentCount?: number;
  viewMode?: "kanban" | "grid";
}

const props = withDefaults(defineProps<Props>(), {
  isConnected: false,
  connectionStatus: undefined,
  urgentCount: 0,
  viewMode: "kanban",
});

const status = computed(
  () =>
    props.connectionStatus ??
    (props.isConnected ? "connected" : "disconnected"),
);
const offline = {
  text: "text-ios-red",
  dot: "bg-ios-red",
  label: "header.disconnected",
};
const STATUS = {
  connected: {
    text: "text-ios-green",
    dot: "bg-ios-green",
    label: "header.connected",
  },
  connecting: {
    text: "text-ios-orange",
    dot: "bg-ios-orange",
    label: "connection.connecting",
  },
  disconnected: offline,
  error: offline,
};

const emit = defineEmits<{
  logout: [];
  refresh: [];
  reconnect: [];
  "toggle-fullscreen": [];
  "open-my-shifts": [];
  "open-settings": [];
  "update:viewMode": ["kanban" | "grid"];
}>();

const VIEW_MODES = [
  ["kanban", "header.boardView"],
  ["grid", "header.gridView"],
] as const;

const audioLabel = computed(() =>
  t(
    audioEnabled.value ? "shortcuts.audioToggleOff" : "shortcuts.audioToggleOn",
  ),
);

const confirmLogout = async () => {
  const confirmed = await confirm({
    title: t("header.logoutConfirmTitle"),
    message: t("header.logoutConfirmMessage"),
    confirmLabel: t("header.logout"),
  });
  if (confirmed) emit("logout");
};

const isFullscreen = ref(false);
const checkFullscreenStatus = () => {
  isFullscreen.value = !!document.fullscreenElement;
};
onMounted(() => {
  document.addEventListener("fullscreenchange", checkFullscreenStatus);
  checkFullscreenStatus();
});
onUnmounted(() => {
  document.removeEventListener("fullscreenchange", checkFullscreenStatus);
});
</script>
