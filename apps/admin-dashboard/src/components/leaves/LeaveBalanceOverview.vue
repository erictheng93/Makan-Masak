<template>
  <section class="ui-panel">
    <div v-if="balances.length === 0" class="ui-empty-state">
      <BarChart3 aria-hidden="true" />
      <h2>{{ t("leaves.balance.empty") }}</h2>
      <p>{{ t("leaves.balance.emptyHint") }}</p>
      <button
        type="button"
        class="btn-primary mt-2"
        :disabled="busy"
        @click="$emit('accrue')"
      >
        {{ busy ? t("common.processing") : t("leaves.balance.init") }}
      </button>
    </div>

    <ul v-else-if="compact" class="divide-y divide-ios-separator">
      <li v-for="balance in sortedBalances" :key="balance.id" class="p-4">
        <div class="flex items-baseline justify-between gap-3 text-sm">
          <span class="min-w-0 truncate font-semibold">
            {{ getEmployeeName(balance.employeeId) }}
          </span>
          <span
            class="shrink-0 font-semibold tabular-nums"
            :class="balance.remainingDays <= 0 && 'text-ios-red'"
          >
            {{ t("leaves.balance.remaining") }} {{ balance.remainingDays }}
          </span>
        </div>
        <p class="text-sm">{{ balance.leaveType?.name }}</p>
        <p class="text-xs text-ios-secondary">
          {{ t("leaves.balance.total") }} {{ balance.totalDays }} ·
          {{ t("leaves.balance.used") }} {{ balance.usedDays }} ·
          {{ t("leaves.balance.pending") }} {{ balance.pendingDays }}
        </p>
      </li>
    </ul>

    <div v-else class="ui-table-scroll">
      <table>
        <thead>
          <tr>
            <th>{{ t("leaves.balance.employee") }}</th>
            <th>{{ t("leaves.request.leaveType") }}</th>
            <th class="text-end">{{ t("leaves.balance.total") }}</th>
            <th class="text-end">{{ t("leaves.balance.used") }}</th>
            <th class="text-end">{{ t("leaves.balance.pending") }}</th>
            <th class="text-end">{{ t("leaves.balance.remaining") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="balance in sortedBalances" :key="balance.id">
            <td class="font-medium">
              {{ getEmployeeName(balance.employeeId) }}
            </td>
            <td>{{ balance.leaveType?.name }}</td>
            <td class="text-end">{{ balance.totalDays }}</td>
            <td class="text-end">{{ balance.usedDays }}</td>
            <td class="text-end">{{ balance.pendingDays }}</td>
            <td
              class="text-end font-semibold"
              :class="balance.remainingDays <= 0 && 'text-ios-red'"
            >
              {{ balance.remainingDays }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { BarChart3 } from "@lucide/vue";
import { useI18n } from "@/i18n";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import type { LeaveBalance } from "@/services/leavesService";
import type { UserId } from "@/types/api-user";

interface Props {
  balances: LeaveBalance[];
  employees: Array<{ id: UserId; name: string }>;
  busy?: boolean;
}

const props = defineProps<Props>();

defineEmits<{
  accrue: [];
}>();

const { t } = useI18n();
const compact = useIsCompactViewport();
const employeeMap = computed(
  () => new Map(props.employees.map((e) => [e.id, e.name])),
);

const getEmployeeName = (employeeId: UserId): string =>
  employeeMap.value.get(employeeId) ?? t("leaves.card.unknownEmployee");

const sortedBalances = computed(() =>
  [...props.balances].sort((a, b) => {
    // Sort by employee name, then leave type name
    const nameA = getEmployeeName(a.employeeId);
    const nameB = getEmployeeName(b.employeeId);
    const nameCmp = nameA.localeCompare(nameB);
    if (nameCmp !== 0) return nameCmp;
    return (a.leaveType?.name ?? "").localeCompare(b.leaveType?.name ?? "");
  }),
);
</script>
