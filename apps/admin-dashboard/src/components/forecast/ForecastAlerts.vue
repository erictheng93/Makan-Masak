<template>
  <ul class="ui-panel divide-y divide-ios-separator px-4">
    <li
      v-for="(alert, index) in alerts"
      :key="index"
      class="flex items-start gap-3 py-3"
    >
      <component
        :is="severityIcons[alert.severity]"
        class="mt-0.5 h-5 w-5 flex-shrink-0"
        :class="severityColors[alert.severity]"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1 text-sm">
        <div class="flex flex-wrap items-center gap-2">
          <span :class="typeStyles[alert.type]">
            {{ typeLabels[alert.type] }}
          </span>
          <span class="font-medium">
            {{ alert.ingredientName || alert.menuItemName }}
          </span>
        </div>
        <p class="mt-1 text-ios-secondary">{{ alertMessage(alert) }}</p>
      </div>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";
import {
  ExclamationTriangleIcon,
  ExclamationCircleIcon,
  InformationCircleIcon,
} from "@heroicons/vue/24/outline";
import type { ForecastAlert } from "@makanmasak/shared-types";

const { t } = useI18n();

defineProps<{
  alerts: ForecastAlert[];
}>();

function alertMessage(alert: ForecastAlert): string {
  return alert.messageKey
    ? t(alert.messageKey, alert.messageParams ?? {})
    : alert.message;
}

const severityIcons = {
  critical: ExclamationTriangleIcon,
  warning: ExclamationCircleIcon,
  info: InformationCircleIcon,
};

const severityColors: Record<string, string> = {
  critical: "text-ios-red",
  warning: "text-ios-orange",
  info: "text-ios-secondary",
};

const typeStyles: Record<string, string> = {
  high_demand: "badge badge-warning",
  low_stock: "badge badge-danger",
  unusual_spike: "badge badge-info",
  procurement_needed: "badge badge-info",
  excess_stock: "badge",
};

const typeLabels: Record<string, string> = {
  high_demand: t("forecast.alertHighDemand"),
  low_stock: t("forecast.alertLowStock"),
  unusual_spike: t("forecast.alertUnusualSpike"),
  procurement_needed: t("forecast.alertProcurementNeeded"),
  excess_stock: t("forecast.alertExcessStock"),
};
</script>
