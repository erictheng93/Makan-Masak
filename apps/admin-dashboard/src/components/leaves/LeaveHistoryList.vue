<template>
  <section class="ui-panel">
    <div class="ui-toolbar p-4">
      <select v-model="statusFilter" :aria-label="t('users.table.status')">
        <option value="">{{ t("leaves.history.allStatuses") }}</option>
        <option v-for="status in STATUSES" :key="status" :value="status">
          {{ t(`leaves.status.${status}`) }}
        </option>
      </select>
      <select v-model="typeFilter" :aria-label="t('leaves.request.leaveType')">
        <option value="">{{ t("leaves.history.allTypes") }}</option>
        <option v-for="lt in leaveTypes" :key="lt.id" :value="lt.id">
          {{ lt.name }}
        </option>
      </select>
    </div>

    <div v-if="filteredRequests.length === 0" class="ui-empty-state">
      <CalendarX aria-hidden="true" />
      <h2>{{ t("leaves.list.noRequests") }}</h2>
      <button
        v-if="statusFilter || typeFilter !== ''"
        type="button"
        class="btn-secondary mt-2"
        @click="
          statusFilter = '';
          typeFilter = '';
        "
      >
        {{ t("users.search.clear") }}
      </button>
    </div>

    <ul
      v-else
      class="divide-y divide-ios-separator border-t border-ios-separator"
    >
      <li v-for="request in filteredRequests" :key="request.id" class="p-4">
        <div class="flex items-center justify-between gap-3">
          <span class="min-w-0 truncate text-sm font-semibold">
            {{ request.employee?.fullName || t("leaves.card.unknownEmployee") }}
          </span>
          <span :class="leaveStatusBadge(request.status)">
            {{ t(`leaves.status.${request.status}`) }}
          </span>
        </div>
        <p class="mt-1 text-sm">
          {{ request.leaveType?.name || t("leaves.balance.unknownType") }} ·
          {{ formatDateRange(request.startDate, request.endDate) }} ·
          {{ request.totalDays }} {{ t("leaves.balance.days") }}
        </p>
        <p v-if="request.rejectionReason" class="mt-1 text-xs text-ios-red">
          {{ t("myShifts.rejectionReason") }}: {{ request.rejectionReason }}
        </p>
        <p class="mt-1 text-xs text-ios-secondary">
          {{
            t("leaves.history.appliedOn", {
              date: formatDate(request.createdAt),
            })
          }}
        </p>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { CalendarX } from "lucide-vue-next";
import { LEAVE_STATUSES as STATUSES } from "@makanmasak/shared-types";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { leaveStatusBadge } from "./leaveStatus";
import type { LeaveRequest, LeaveType } from "@/services/leavesService";

interface Props {
  requests: LeaveRequest[];
  leaveTypes: LeaveType[];
}

const props = defineProps<Props>();
const { t } = useI18n();
const { formatDate, formatDateRange } = useDateFormatter();

const statusFilter = ref("");
const typeFilter = ref<number | "">("");

const filteredRequests = computed(() => {
  return props.requests
    .filter((r) => {
      if (statusFilter.value && r.status !== statusFilter.value) return false;
      if (typeFilter.value !== "" && r.leaveTypeId !== typeFilter.value)
        return false;
      return true;
    })
    .sort((a, b) => {
      // Most recent first
      return b.createdAt.localeCompare(a.createdAt);
    });
});
</script>
