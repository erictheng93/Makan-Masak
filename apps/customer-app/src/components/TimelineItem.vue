<template>
  <li
    class="flex items-center gap-3 py-2 text-sm"
    :data-status="status"
    :aria-current="current ? 'step' : undefined"
  >
    <span
      aria-hidden="true"
      class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
      :class="
        current
          ? 'bg-primary-600 text-white'
          : status === 'completed'
            ? 'bg-ios-bg text-ios-secondary'
            : 'border-2 border-ios-separator'
      "
    >
      <span v-if="current" class="h-2 w-2 rounded-full bg-white" />
      <CheckIcon v-else-if="status === 'completed'" class="h-4 w-4" />
    </span>
    <span
      class="min-w-0 flex-1"
      :class="[
        current && 'font-semibold',
        status === 'pending' && 'text-ios-secondary',
      ]"
    >
      {{ title }}
      <span v-if="status === 'completed' && !current" class="sr-only">{{
        t("orderTracking.stepDone")
      }}</span>
    </span>
    <span v-if="timestamp" class="shrink-0 text-ios-secondary tabular-nums">
      {{ formatDateTime(timestamp, "HH:mm") }}
    </span>
  </li>
</template>

<script setup lang="ts">
import { CheckIcon } from "@heroicons/vue/24/outline";
import { formatDateTime } from "@/utils/format";
import { useI18n } from "@/composables/useI18n";

/** One step of an order. `current` is the step the order is at right now. */
defineProps<{
  title: string;
  status: "completed" | "pending";
  current?: boolean;
  timestamp?: string | Date | number | null;
}>();

const { t } = useI18n();
</script>
