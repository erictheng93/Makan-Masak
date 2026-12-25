<template>
  <div
    v-if="loading"
    class="ui-panel space-y-3 p-4"
    role="status"
    :aria-label="t('schedulingConflicts.loading')"
  >
    <div v-for="n in 4" :key="n" class="ui-skeleton h-12" />
  </div>

  <section v-else class="ui-panel">
    <div class="ui-toolbar p-4">
      <div class="ui-tabs">
        <button
          v-for="value in SEVERITIES"
          :key="value"
          type="button"
          :aria-pressed="selectedSeverity === value"
          @click="selectedSeverity = value"
        >
          {{ t(`schedulingConflicts.${value}`) }}
          <span v-if="count(value)" class="tabular-nums">
            {{ count(value) }}
          </span>
        </button>
      </div>
    </div>

    <div
      v-if="!filteredConflicts.length"
      class="ui-empty-state border-t border-ios-separator"
    >
      <CheckCircleIcon aria-hidden="true" />
      <h2>{{ t("schedulingConflicts.noConflicts") }}</h2>
      <p>
        {{
          selectedSeverity === "all"
            ? t("schedulingConflicts.allNormal")
            : t("schedulingConflicts.noConflictsForSeverity", {
                severity: t(`schedulingConflicts.${selectedSeverity}`),
              })
        }}
      </p>
    </div>

    <ul
      v-else
      class="divide-y divide-ios-separator border-t border-ios-separator"
    >
      <li
        v-for="conflict in filteredConflicts"
        :key="conflict.id"
        class="flex flex-wrap items-center gap-3 p-4"
      >
        <div class="min-w-60 flex-1">
          <p class="flex flex-wrap items-center gap-2">
            <span :class="SEVERITY_BADGE[conflict.severity] ?? 'badge'">
              {{ t(`schedulingConflicts.${conflict.severity}`) }}
            </span>
            <span class="text-xs text-ios-secondary">
              {{ label(TYPE_KEYS, conflict.conflictType) }} ·
              {{ label(STATUS_KEYS, conflict.status) }}
            </span>
          </p>
          <p class="mt-1 text-sm font-medium">{{ conflict.message }}</p>
          <p class="text-xs text-ios-secondary">
            <template v-if="employeeNames?.[conflict.employeeId]">
              {{ employeeNames[conflict.employeeId] }} ·
            </template>
            {{ t("schedulingConflicts.detectedAt") }}
            {{ formatDateTime(conflict.createdAt) }}
          </p>
        </div>
        <button
          type="button"
          class="btn-secondary btn-sm"
          :disabled="conflict.status !== 'unresolved'"
          @click="emit('resolve', conflict)"
        >
          {{ t("schedulingConflicts.markResolved") }}
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import type { SchedulingConflict } from "@/types/scheduling";
import { CheckCircleIcon } from "@heroicons/vue/24/outline";

interface Props {
  conflicts: SchedulingConflict[];
  loading?: boolean;
  /** Names by employee id; an id on its own means nothing to a manager. */
  employeeNames?: Record<string, string>;
}

const props = withDefaults(defineProps<Props>(), {
  loading: false,
  employeeNames: undefined,
});

const emit = defineEmits<{
  resolve: [conflict: SchedulingConflict];
}>();

const { t } = useI18n();
const { formatDateTime } = useDateFormatter();

// State
const selectedSeverity = ref<string>("all");

const SEVERITIES = ["all", "error", "warning", "info"];
const SEVERITY_BADGE: Record<string, string> = {
  error: "badge badge-danger",
  warning: "badge badge-warning",
  info: "badge badge-info",
};
const TYPE_KEYS: Record<string, string> = {
  overlapping_shifts: "typeOverlapping",
  insufficient_rest: "typeInsufficientRest",
  max_hours_exceeded: "typeMaxHours",
  consecutive_days_exceeded: "typeConsecutiveDays",
  skill_mismatch: "typeSkillMismatch",
  leave_conflict: "typeLeaveConflict",
  availability_conflict: "typeAvailability",
};
const STATUS_KEYS: Record<string, string> = {
  unresolved: "statusUnresolved",
  acknowledged: "statusAcknowledged",
  resolved: "statusResolved",
  ignored: "statusIgnored",
};
const label = (keys: Record<string, string>, value: string) =>
  keys[value] ? t(`schedulingConflicts.${keys[value]}`) : value;

// Computed
const filteredConflicts = computed(() => {
  if (selectedSeverity.value === "all") {
    return props.conflicts;
  }
  return props.conflicts.filter((c) => c.severity === selectedSeverity.value);
});

const count = (severity: string) =>
  severity === "all"
    ? props.conflicts.length
    : props.conflicts.filter((c) => c.severity === severity).length;
</script>
