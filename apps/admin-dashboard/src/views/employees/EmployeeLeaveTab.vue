<template>
  <div class="space-y-6">
    <section class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("employees.leave.balances") }}
      </h2>

      <div
        v-if="leavesLoading"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 2" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="!leaveBalances"
        :title="t('common.loadFailed')"
        @retry="$emit('retry')"
      />

      <div v-else-if="!leaveBalances.length" class="ui-empty-state">
        <CalendarOff aria-hidden="true" />
        <p>{{ t("employees.leave.noBalances") }}</p>
      </div>

      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="balance in leaveBalances"
          :key="balance.id"
          class="flex items-center justify-between gap-3 px-4 py-3"
        >
          <div class="min-w-0">
            <p class="text-sm font-semibold">
              {{ balance.leaveType?.name || t("employees.leave.unknown") }}
              <span v-if="balance.leaveType?.isPaid" class="badge ms-1">
                {{ t("employees.leave.paid") }}
              </span>
            </p>
            <p class="text-xs text-ios-secondary">
              {{ t("employees.leave.used") }}: {{ balance.usedDays }}
              <span v-if="balance.pendingDays > 0" class="text-ios-orange">
                · {{ t("employees.leave.pending") }}: {{ balance.pendingDays }}
              </span>
            </p>
          </div>
          <p class="shrink-0 tabular-nums">
            <span class="text-2xl font-semibold">
              {{ balance.remainingDays }}
            </span>
            <span class="text-sm text-ios-secondary">
              / {{ balance.totalDays }} {{ t("employees.leave.days") }}
            </span>
          </p>
        </li>
      </ul>
    </section>

    <section v-if="leavesLoading || leaveRequests" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("employees.leave.requests") }}
      </h2>

      <div
        v-if="leavesLoading"
        class="ui-skeleton mx-4 mb-4 h-12"
        role="status"
        :aria-label="t('common.loading')"
      />

      <p
        v-else-if="!leaveRequests?.length"
        class="p-4 pt-0 text-sm text-ios-secondary"
      >
        {{ t("employees.leave.noRequests") }}
      </p>

      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="request in leaveRequests"
          :key="request.id"
          class="px-4 py-3"
        >
          <div class="flex items-center justify-between gap-3">
            <span class="min-w-0 text-sm font-semibold">
              {{ request.leaveType?.name || t("employees.leave.unknown") }}
            </span>
            <span
              :class="leaveStatusBadge(request.status)"
              :data-status="request.status"
            >
              {{ t(`leaves.status.${request.status}`) }}
            </span>
          </div>
          <p class="text-xs text-ios-secondary">
            {{ formatDate(request.startDate) }} -
            {{ formatDate(request.endDate) }}
            <span
              v-if="
                request.startPeriod !== 'full' || request.endPeriod !== 'full'
              "
            >
              ({{ periodText(request.startPeriod) }} -
              {{ periodText(request.endPeriod) }})
            </span>
          </p>
          <p
            v-if="request.reason"
            class="mt-1 text-sm [overflow-wrap:anywhere]"
          >
            {{ request.reason }}
          </p>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import type { Employee, LeaveBalance, LeaveRequest } from "@/types/employee";
import { CalendarOff } from "lucide-vue-next";
import { leaveStatusBadge } from "@/components/leaves/leaveStatus";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

defineProps<{
  employee?: Employee | null;
  leaveBalances?: LeaveBalance[];
  leaveRequests?: LeaveRequest[];
  leavesLoading?: boolean;
}>();
defineEmits<{ retry: [] }>();

const { t } = useI18n();
const { formatDate } = useDateFormatter();

const periodText = (period: string) => {
  const map: Record<string, string> = {
    full: t("employees.leave.fullDay"),
    am: t("employees.leave.morning"),
    pm: t("employees.leave.afternoon"),
  };
  return map[period] || period;
};
</script>
