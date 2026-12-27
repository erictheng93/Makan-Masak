<template>
  <div class="kitchen-page ui-page mx-auto min-h-screen !max-w-2xl px-4 py-6">
    <PageHeading :title="t('settings.title')">
      <button
        type="button"
        class="btn-ghost text-ios-red"
        @click="resetToDefaults"
      >
        {{ t("settings.restoreDefaults") }}
      </button>
    </PageHeading>

    <section class="ui-panel divide-y divide-ios-separator">
      <h2 class="p-4 text-base font-semibold">{{ t("settings.display") }}</h2>
      <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <span id="font-size-label" class="text-sm font-medium">
          {{ t("settings.fontSize") }}
        </span>
        <div class="ui-tabs" role="group" aria-labelledby="font-size-label">
          <button
            v-for="opt in fontSizeOptions"
            :key="opt.value"
            type="button"
            :aria-pressed="settings.fontSize === opt.value"
            @click="settingsStore.setFontSize(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <label class="flex items-center justify-between gap-4 px-4 py-3">
        <span class="text-sm font-medium">
          {{ t("settings.showCustomerName") }}
        </span>
        <input
          type="checkbox"
          role="switch"
          class="ui-switch"
          :checked="settings.showCustomerNames"
          @change="settingsStore.toggleCustomerNames()"
        />
      </label>
      <label class="flex items-center justify-between gap-4 px-4 py-3">
        <span class="text-sm font-medium">
          {{ t("settings.showEstimatedTime") }}
        </span>
        <input
          type="checkbox"
          role="switch"
          class="ui-switch"
          :checked="settings.showEstimatedTime"
          @change="settingsStore.toggleEstimatedTime()"
        />
      </label>
    </section>

    <section class="ui-panel divide-y divide-ios-separator">
      <h2 class="p-4 text-base font-semibold">{{ t("settings.audio") }}</h2>
      <label class="flex items-center justify-between gap-4 px-4 py-3">
        <span class="text-sm font-medium">
          {{ t("settings.audioNotifications") }}
        </span>
        <input
          type="checkbox"
          role="switch"
          class="ui-switch"
          :checked="settings.audioEnabled"
          @change="settingsStore.toggleAudio()"
        />
      </label>
      <div class="px-4 py-3">
        <div class="flex justify-between text-sm font-medium">
          <label for="sound-volume">{{ t("settings.volume") }}</label>
          <span class="tabular-nums text-ios-secondary">
            {{ settings.soundVolume }}%
          </span>
        </div>
        <input
          id="sound-volume"
          type="range"
          min="0"
          max="100"
          step="5"
          class="h-11 w-full"
          :value="settings.soundVolume"
          :disabled="!settings.audioEnabled"
          @input="
            settingsStore.setSoundVolume(
              Number(($event.target as HTMLInputElement).value),
            )
          "
        />
      </div>
    </section>

    <section class="ui-panel divide-y divide-ios-separator">
      <h2 class="p-4 text-base font-semibold">
        {{ t("settings.timeThresholds") }}
      </h2>
      <div class="flex items-center justify-between gap-4 px-4 py-3">
        <label class="text-sm font-medium" for="urgent-threshold">
          {{ t("settings.urgentTime") }}
        </label>
        <select
          id="urgent-threshold"
          :value="settings.urgentThreshold"
          @change="settingsStore.setUrgentThreshold(selected($event))"
        >
          <option v-for="val in URGENT_OPTIONS" :key="val" :value="val">
            {{ val }} {{ t("common.minutes") }}
          </option>
        </select>
      </div>
      <div class="flex items-center justify-between gap-4 px-4 py-3">
        <label class="text-sm font-medium" for="refresh-interval">
          {{ t("settings.autoRefreshInterval") }}
        </label>
        <select
          id="refresh-interval"
          :value="settings.refreshInterval"
          @change="settingsStore.setRefreshInterval(selected($event))"
        >
          <option v-for="val in REFRESH_OPTIONS" :key="val" :value="val">
            {{ val }} {{ t("common.seconds") }}
          </option>
        </select>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useSettingsStore } from "@/stores/settings";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useI18n } from "@/i18n";
import { storeToRefs } from "pinia";
import PageHeading from "@/components/layout/PageHeading.vue";

const settingsStore = useSettingsStore();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
const { t } = useI18n();
const { settings } = storeToRefs(settingsStore);

const fontSizeOptions = computed(() => [
  { value: "normal" as const, label: t("settings.fontNormal") },
  { value: "large" as const, label: t("settings.fontLarge") },
  { value: "extra-large" as const, label: t("settings.fontExtraLarge") },
]);

const URGENT_OPTIONS = [5, 10, 15, 20, 25, 30, 45, 60];
const REFRESH_OPTIONS = [5, 10, 15, 20, 30, 45, 60, 120];

const selected = (event: Event) =>
  Number((event.target as HTMLSelectElement).value);

const resetToDefaults = async () => {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("settings.restoreConfirmTitle"),
    message: t("settings.restoreConfirmMessage"),
    confirmLabel: t("settings.restoreConfirmLabel"),
  });
  if (!confirmed) return;

  settingsStore.resetSettings();
  toast.success(t("settings.restoredSuccess"));
};
</script>
