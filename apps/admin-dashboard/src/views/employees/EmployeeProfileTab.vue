<template>
  <div class="space-y-6">
    <dl class="ui-stat-strip grid-cols-3">
      <div class="ui-stat">
        <dt>{{ t("employees.profile.upcomingShifts") }}</dt>
        <dd class="ui-stat-value">{{ upcomingShiftsCount }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("employees.profile.completedShifts") }}</dt>
        <dd class="ui-stat-value">{{ completedShiftsCount }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("employees.profile.pendingLeave") }}</dt>
        <dd
          class="ui-stat-value"
          :class="pendingLeaveCount > 0 && 'text-ios-orange'"
        >
          {{ pendingLeaveCount }}
        </dd>
      </div>
    </dl>

    <section class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("employees.profile.basicInfo") }}
      </h2>
      <dl class="divide-y divide-ios-separator text-sm">
        <div
          v-for="[label, value] in basicInfo"
          :key="label"
          class="flex flex-wrap justify-between gap-x-3 px-4 py-3"
        >
          <dt class="text-ios-secondary">{{ label }}</dt>
          <dd class="min-w-0 [overflow-wrap:anywhere]">{{ value }}</dd>
        </div>
      </dl>
    </section>

    <section class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("employees.profile.recentActivity") }}
      </h2>
      <div
        v-if="schedulesLoading || leavesLoading"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-12" />
      </div>
      <LoadError
        v-else-if="!schedules || !leaveRequests"
        :title="t('common.loadFailed')"
        @retry="$emit('retry')"
      />
      <div v-else-if="recentActivity.length === 0" class="ui-empty-state">
        <Activity aria-hidden="true" />
        <p>{{ t("employees.profile.noActivity") }}</p>
      </div>
      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="item in recentActivity"
          :key="item.key"
          class="flex items-center justify-between gap-3 px-4 py-3"
        >
          <div class="min-w-0">
            <p class="text-sm">{{ item.title }}</p>
            <p class="text-xs text-ios-secondary">{{ item.subtitle }}</p>
          </div>
          <span :class="item.badgeClass">{{ item.badge }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import type { Employee, LeaveBalance, LeaveRequest } from "@/types/employee";
import type { EmployeeSchedule } from "@/types/scheduling";
import { Activity } from "lucide-vue-next";
import { leaveStatusBadge } from "@/components/leaves/leaveStatus";
import {
  scheduleStatusBadge,
  scheduleStatusText,
} from "@/components/employees/scheduleStatus";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

const props = defineProps<{
  employee?: Employee | null;
  schedules?: EmployeeSchedule[];
  leaveBalances?: LeaveBalance[];
  leaveRequests?: LeaveRequest[];
  schedulesLoading?: boolean;
  leavesLoading?: boolean;
}>();
defineEmits<{ retry: [] }>();

const { t } = useI18n();
const { formatDate, formatDateTime } = useDateFormatter();

const upcomingShiftsCount = computed(() => {
  const now = new Date();
  return (props.schedules || []).filter((s) => {
    const workDate = new Date(s.workDate);
    return workDate >= now && s.status !== "cancelled";
  }).length;
});

const completedShiftsCount = computed(() => {
  return (props.schedules || []).filter((s) => s.status === "completed").length;
});

const pendingLeaveCount = computed(() => {
  return (props.leaveRequests || []).filter((r) => r.status === "pending")
    .length;
});

const basicInfo = computed(() => {
  const e = props.employee;
  return [
    [t("users.modal.usernameLabel"), e?.username],
    [t("users.modal.fullNameLabel"), e?.fullName || "-"],
    ["Email", e?.email || "-"],
    [t("users.table.joinDate"), e?.createdAt ? formatDate(e.createdAt) : "-"],
    [
      t("users.table.lastLogin"),
      e?.lastLoginAt
        ? formatDateTime(e.lastLoginAt)
        : t("users.table.neverLoggedIn"),
    ],
  ];
});

const recentActivity = computed(() => {
  const shifts = (props.schedules || []).slice(0, 5).map((s) => ({
    key: `shift-${s.id}`,
    title: `${t("employees.activity.shift")} ${s.startTime || ""} - ${s.endTime || ""}`,
    subtitle: formatDate(s.workDate),
    badge: scheduleStatusText(s.status, t),
    badgeClass: scheduleStatusBadge(s.status),
    date: new Date(s.workDate),
  }));
  const leaves = (props.leaveRequests || []).slice(0, 5).map((r) => ({
    key: `leave-${r.id}`,
    title: `${t("employees.activity.leave")} ${r.leaveType?.name || ""}`,
    subtitle: `${formatDate(r.startDate)} - ${formatDate(r.endDate)}`,
    badge: t(`leaves.status.${r.status}`),
    badgeClass: leaveStatusBadge(r.status),
    date: new Date(r.createdAt),
  }));
  return [...shifts, ...leaves]
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, 8);
});
</script>
