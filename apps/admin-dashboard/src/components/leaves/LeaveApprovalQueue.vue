<template>
  <section class="ui-panel">
    <div v-if="sortedRequests.length === 0" class="ui-empty-state">
      <CheckCircle aria-hidden="true" />
      <h2>{{ t("leaves.card.emptyTitle") }}</h2>
      <p>{{ t("leaves.card.emptyHint") }}</p>
    </div>

    <!-- Most urgent first -->
    <div v-else class="divide-y divide-ios-separator">
      <LeaveDecisionCard
        v-for="request in sortedRequests"
        :key="request.id"
        :request="request"
        :balance="getBalance(request)"
        :team-leaves="teamLeaves"
        :schedule-count="scheduleCount"
        :staffing-threshold="staffingThreshold"
        :busy="isBusy?.(request.id)"
        @approve="(id) => emit('approve', id)"
        @reject="(id, reason) => emit('reject', id, reason)"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { CheckCircle } from "@lucide/vue";
import LeaveDecisionCard from "./LeaveDecisionCard.vue";
import { useI18n } from "@/i18n";
import { useLeaveConflict } from "@/composables/useLeaveConflict";
import type { LeaveRequest, LeaveBalance } from "@/services/leavesService";

interface Props {
  requests: LeaveRequest[]; // pending only
  balances: LeaveBalance[];
  teamLeaves: LeaveRequest[];
  scheduleCount?: Record<string, number>;
  staffingThreshold?: number;
  /** Whether this request's decision is being saved. */
  isBusy?: (requestId: number) => boolean;
}

const { t } = useI18n();
const props = defineProps<Props>();

const emit = defineEmits<{
  approve: [requestId: number];
  reject: [requestId: number, reason?: string];
}>();

const getBalance = (request: LeaveRequest): LeaveBalance | null => {
  return (
    props.balances.find(
      (b) =>
        b.employeeId === request.employeeId &&
        b.leaveTypeId === request.leaveTypeId,
    ) ?? null
  );
};

const sortedRequests = computed(() => {
  const pending = [...props.requests];
  const scores = new Map<number, number>();
  for (const r of pending) {
    const { urgencyScore } = useLeaveConflict(
      computed(() => r),
      computed(() => props.teamLeaves),
      computed(() => props.scheduleCount),
      computed(() => props.staffingThreshold),
    );
    scores.set(r.id, urgencyScore.value);
  }
  return pending.sort((a, b) => {
    const diff = (scores.get(a.id) ?? 2) - (scores.get(b.id) ?? 2);
    return diff !== 0 ? diff : a.startDate.localeCompare(b.startDate);
  });
});
</script>
