<template>
  <details v-if="conflicts.length" class="ui-panel">
    <summary
      class="flex min-h-11 cursor-pointer items-center gap-2 px-4 py-2 text-sm font-semibold"
    >
      <AlertTriangle
        class="h-4 w-4 shrink-0 text-ios-orange"
        aria-hidden="true"
      />
      {{ t("employees.scheduling.warnings", { count: conflicts.length }) }}
    </summary>
    <ul class="divide-y divide-ios-separator border-t border-ios-separator">
      <li
        v-for="(conflict, idx) in conflicts"
        :key="idx"
        class="px-4 py-3 text-sm"
        :class="conflict.severity === 'error' && 'text-ios-red'"
      >
        {{ conflict.message }}
      </li>
    </ul>
  </details>
</template>

<script setup lang="ts">
import { AlertTriangle } from "lucide-vue-next";
import { useI18n } from "@/i18n";

defineProps<{
  conflicts: Array<{ message: string; severity: "warning" | "error" }>;
}>();

const { t } = useI18n();
</script>
