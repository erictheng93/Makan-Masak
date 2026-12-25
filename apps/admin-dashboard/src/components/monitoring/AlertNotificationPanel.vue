<template>
  <section class="ui-panel">
    <div class="ui-toolbar justify-between p-4">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-base font-semibold">
          {{ t("monitoring.alertPanel.title") }}
        </h2>
        <span v-if="unacknowledgedCount" class="badge badge-danger">
          {{ unacknowledgedCount }}
        </span>
        <span
          v-if="showConnectionStatus"
          role="status"
          class="text-xs"
          :class="
            connectionStatus.connected
              ? 'text-ios-secondary'
              : 'text-ios-orange'
          "
        >
          {{ connectionStatusText }}
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="showConnectionStatus && !connectionStatus.connected"
          type="button"
          class="btn-secondary btn-sm"
          @click="$emit('reconnect')"
        >
          {{ t("monitoring.alertPanel.reconnect") }}
        </button>
        <label class="flex min-h-11 items-center gap-2 text-sm">
          {{ t("monitoring.alertPanel.sound") }}
          <input
            v-model="soundEnabled"
            type="checkbox"
            role="switch"
            class="ui-switch"
          />
        </label>
        <button
          v-if="alerts.length"
          type="button"
          class="btn-ghost btn-sm"
          @click="clearAll"
        >
          {{ t("monitoring.alertPanel.clearAll") }}
        </button>
      </div>
    </div>

    <ul
      v-if="alerts.length"
      class="max-h-96 divide-y divide-ios-separator overflow-y-auto border-t border-ios-separator"
    >
      <li
        v-for="alert in alerts"
        :key="alert.id"
        class="flex flex-wrap items-start gap-x-4 gap-y-2 p-4 text-sm"
      >
        <div class="min-w-0 flex-1 basis-60">
          <p class="flex flex-wrap items-center gap-2 font-medium">
            <span :class="severityBadge(alert.severity)">
              {{ t(`monitoring.alerts.severity.${alert.severity}`) }}
            </span>
            {{ alert.title }}
          </p>
          <p class="[overflow-wrap:anywhere]">{{ alert.message }}</p>
          <p class="text-xs text-ios-secondary">
            {{ formatTimestamp(alert.timestamp) }}
            <template v-if="alert.ruleName"> · {{ alert.ruleName }}</template>
            <template v-if="alert.currentValue !== undefined">
              · {{ t("monitoring.alertPanel.currentValue") }}
              {{ alert.currentValue }}
              <template v-if="alert.threshold !== undefined">
                ({{ t("monitoring.alertPanel.threshold") }}
                {{ alert.threshold }})
              </template>
            </template>
          </p>
        </div>
        <span v-if="alert.acknowledged" class="badge">
          {{ t("monitoring.alertPanel.acknowledged") }}
        </span>
        <button
          v-else
          type="button"
          class="btn-secondary btn-sm"
          @click="acknowledgeAlert(alert.id)"
        >
          {{ t("monitoring.alertPanel.acknowledge") }}
        </button>
      </li>
    </ul>

    <div v-else class="ui-empty-state">
      <CheckCircleIcon aria-hidden="true" />
      <h3>{{ t("monitoring.alertPanel.noAlerts") }}</h3>
      <p>{{ t("monitoring.alertPanel.systemNormal") }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { CheckCircleIcon } from "@heroicons/vue/24/outline";
import type {
  AlertNotification,
  ConnectionStatus,
} from "@/services/monitoringWebSocket";

interface Props {
  alerts: AlertNotification[];
  connectionStatus: ConnectionStatus;
  showConnectionStatus?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  showConnectionStatus: true,
});

const emit = defineEmits<{
  acknowledge: [alertId: string];
  clearAll: [];
  reconnect: [];
}>();

const { t } = useI18n();
const { formatDateTime } = useDateFormatter();
const soundEnabled = ref(true);

// ============================================================================
// Computed
// ============================================================================

const unacknowledgedCount = computed(() => {
  return props.alerts.filter((a) => !a.acknowledged).length;
});

const connectionStatusText = computed(() => {
  if (props.connectionStatus.connected) {
    return t("monitoring.polling.connected");
  }
  if (props.connectionStatus.reconnecting) {
    return t("monitoring.alertPanel.reconnecting", {
      attempts: props.connectionStatus.reconnectAttempts,
    });
  }
  return t("monitoring.polling.disconnected");
});

// ============================================================================
// Methods
// ============================================================================

function acknowledgeAlert(alertId: string) {
  emit("acknowledge", alertId);
}

function clearAll() {
  emit("clearAll");
}

function severityBadge(severity: string) {
  if (severity === "info") return "badge badge-info";
  if (severity === "warning") return "badge badge-warning";
  return "badge badge-danger";
}

function formatTimestamp(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;

  if (diff < 60000) {
    return t("monitoring.alertPanel.justNow");
  } else if (diff < 3600000) {
    return t("monitoring.alertPanel.minutesAgo", {
      count: Math.floor(diff / 60000),
    });
  } else if (diff < 86400000) {
    return t("monitoring.alertPanel.hoursAgo", {
      count: Math.floor(diff / 3600000),
    });
  } else {
    return formatDateTime(new Date(timestamp));
  }
}

// Play alert sound when new alert arrives
function playAlertSound() {
  if (!soundEnabled.value) return;

  try {
    const audio = new Audio("/alert-sound.mp3");
    audio.volume = 0.5;
    audio.play().catch((e) => console.warn("Failed to play alert sound:", e));
  } catch (error) {
    console.warn("Alert sound not available:", error);
  }
}

// Watch for new alerts and play sound
const lastAlertCount = ref(props.alerts.length);
// Watch alerts for changes and play sound on new alerts
watch(
  () => props.alerts.length,
  (newCount) => {
    if (newCount > lastAlertCount.value) {
      playAlertSound();
    }
    lastAlertCount.value = newCount;
  },
);
</script>
