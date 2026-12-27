<template>
  <section class="ui-panel">
    <h2 class="p-4 text-base font-semibold">
      {{ t("employees.scheduling.unassigned") }}
    </h2>
    <p
      v-if="employees.length === 0"
      class="px-4 pb-4 text-sm text-ios-secondary"
    >
      {{ t("employees.scheduling.allAssigned") }}
    </p>
    <ul v-else class="flex flex-wrap gap-2 px-4 pb-4">
      <li
        v-for="emp in employeesWithStatus"
        :key="emp.id"
        draggable="true"
        class="flex cursor-grab select-none items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-ios-bg active:cursor-grabbing"
        @dragstart="onDragStart($event, emp.id)"
      >
        <span class="font-medium">{{ emp.fullName || emp.name }}</span>
        <span class="text-xs text-ios-secondary">
          {{ roleLabel(emp.role) }}
        </span>
        <span v-if="emp.statusLabel" :class="emp.statusClass">
          {{ emp.statusLabel }}
        </span>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "@/i18n";
import type { LeaveRequest } from "@/services/leavesService";
import type { UserId } from "@/types/api-user";

interface EmployeeBasic {
  id: UserId;
  name?: string;
  fullName?: string;
  role: number;
}

const props = defineProps<{
  employees: EmployeeBasic[];
  leaveRequests: LeaveRequest[];
  selectedDate: string | null;
  weeklyHours?: Record<UserId, number>;
}>();

const { t } = useI18n();

const WEEKLY_HOURS_WARNING = 35;
const WEEKLY_HOURS_MAX = 40;

const employeesWithStatus = computed(() =>
  props.employees.map((emp) => {
    const leave = props.leaveRequests.find(
      (r) =>
        r.employeeId === emp.id &&
        r.status === "approved" &&
        (!props.selectedDate ||
          (r.startDate <= props.selectedDate &&
            r.endDate >= props.selectedDate)),
    );
    const hours = props.weeklyHours?.[emp.id] ?? 0;
    let statusLabel = "";
    let statusClass = "badge badge-warning";
    if (leave) {
      statusLabel = leave.leaveType?.name
        ? `${t("employees.clockIn.onLeave")} · ${leave.leaveType.name}`
        : t("employees.clockIn.onLeave");
      statusClass = "badge";
    } else if (hours >= WEEKLY_HOURS_MAX) {
      statusLabel = t("employees.scheduling.hoursAtLimit", { hours });
      statusClass = "badge badge-danger";
    } else if (hours >= WEEKLY_HOURS_WARNING) {
      statusLabel = t("employees.scheduling.weekHours", { hours });
    }
    return { ...emp, statusLabel, statusClass };
  }),
);

function onDragStart(event: DragEvent, employeeId: UserId) {
  event.dataTransfer?.setData("employeeId", String(employeeId));
}

const ROLE_KEYS: Record<number, string> = {
  1: "owner",
  2: "chef",
  3: "service",
  4: "cashier",
};

const roleLabel = (role: number) =>
  ROLE_KEYS[role] ? t(`users.stats.${ROLE_KEYS[role]}`) : "";
</script>
