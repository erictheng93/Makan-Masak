<template>
  <div class="ui-page">
    <div class="ui-toolbar justify-between">
      <h2 class="text-base font-semibold">
        {{ t("employees.attendance.title") }}
      </h2>
      <RouterLink
        :to="{ name: 'SchedulingAnalytics' }"
        data-testid="scheduling-analytics-link"
        class="btn-secondary btn-sm"
      >
        {{ t("pages.schedulingAnalytics") }}
      </RouterLink>
    </div>

    <LoadError
      v-if="loadFailed"
      class="ui-panel"
      :title="t('employees.attendance.loadFailed')"
      :hint="employeeList.error.value ?? undefined"
      @retry="employeeList.fetchAll()"
    />
    <dl
      v-else
      class="ui-stat-strip -mt-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-6"
      data-testid="attendance-stats"
    >
      <div v-for="stat in attendanceStats" :key="stat.label" class="ui-stat">
        <dt>{{ stat.label }}</dt>
        <dd class="ui-stat-value" :class="stat.alert && 'text-ios-red'">
          {{ stat.value }}
        </dd>
      </div>
    </dl>

    <div class="grid items-start gap-6 lg:grid-cols-2">
      <ClockInOutPanel
        v-if="restaurantId && clockTargetId !== undefined"
        :key="String(clockTargetId)"
        class="lg:max-w-none"
        :restaurant-id="restaurantId"
        :employee-id="clockTargetId"
        @clock-in="refreshAttendance"
        @clock-out="refreshAttendance"
      >
        <!-- Remount on target change: the panel loads its schedule onMounted. -->
        <div class="mb-4">
          <label class="label" for="clock-target-select">
            {{ t("employees.attendance.clockFor") }}
          </label>
          <select
            id="clock-target-select"
            v-model="clockTargetId"
            data-testid="clock-target-select"
            class="w-full"
          >
            <option
              v-for="emp in clockableEmployees"
              :key="emp.id"
              :value="emp.id"
            >
              {{ emp.fullName || emp.username }}
            </option>
          </select>
        </div>
      </ClockInOutPanel>
      <div v-else-if="!loadFailed" class="ui-panel ui-empty-state">
        <Clock aria-hidden="true" />
        <p>{{ t("employees.attendance.noClockableStaff") }}</p>
      </div>

      <div v-if="!loadFailed" class="space-y-6">
        <section class="ui-panel p-4">
          <h2 class="text-base font-semibold">
            {{ t("employees.attendance.working") }}
            <span class="text-ios-secondary">
              ({{ clockedInEmployees.length }})
            </span>
          </h2>
          <div
            v-if="clockedInLoading && !clockedInEmployees.length"
            class="ui-skeleton mt-3 h-12"
            role="status"
            :aria-label="t('common.loading')"
          />
          <p
            v-else-if="!clockedInEmployees.length"
            class="mt-2 text-sm text-ios-secondary"
          >
            {{ t("employees.attendance.noOneWorking") }}
          </p>
          <ul v-else class="divide-y divide-ios-separator">
            <li
              v-for="emp in clockedInEmployees"
              :key="emp.id"
              class="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <button
                type="button"
                class="ui-link min-w-0 truncate text-start"
                @click="navigateToDetail(emp.employeeId)"
              >
                {{ emp.employeeName || t("leaves.card.unknownEmployee") }}
              </button>
              <span class="shrink-0 tabular-nums text-ios-secondary">
                {{ emp.clockInTime ? formatClockTime(emp.clockInTime) : "" }}
                {{
                  emp.startTime && emp.endTime
                    ? `(${emp.startTime} - ${emp.endTime})`
                    : ""
                }}
              </span>
            </li>
          </ul>
        </section>

        <section class="ui-panel p-4">
          <h2 class="text-base font-semibold">
            {{ t("employees.attendance.onLeave") }}
            <span class="text-ios-secondary">
              ({{ onLeaveEmployees.length }})
            </span>
          </h2>
          <div
            v-if="leaveLoading && !onLeaveEmployees.length"
            class="ui-skeleton mt-3 h-12"
            role="status"
            :aria-label="t('common.loading')"
          />
          <p
            v-else-if="!onLeaveEmployees.length"
            class="mt-2 text-sm text-ios-secondary"
          >
            {{ t("employees.attendance.noOneOnLeave") }}
          </p>
          <ul v-else class="divide-y divide-ios-separator">
            <li
              v-for="emp in onLeaveEmployees"
              :key="emp.employeeId"
              class="flex justify-between gap-3 py-3 text-sm"
            >
              <span class="min-w-0 truncate font-medium">
                {{
                  getEmployeeName(emp.employeeId) ||
                  t("leaves.card.unknownEmployee")
                }}
              </span>
              <span class="shrink-0 text-ios-secondary">
                {{ emp.leaveTypeName }}
              </span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { useEmployeeList } from "@/composables/useEmployeeList";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ClockInOutPanel from "@/components/scheduling/ClockInOutPanel.vue";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { Clock } from "lucide-vue-next";
import type { EmployeeWithStatus } from "@/types/employee";
import type { UserId } from "@/types/api-user";

defineProps<{
  usersWithStatus?: EmployeeWithStatus[];
  isLoading?: boolean;
}>();

const router = useRouter();
const { t } = useI18n();
const { formatTime } = useDateFormatter();
const authStore = useAuthStore();
const employeeList = useEmployeeList();

const restaurantId = computed(() => authStore.restaurantId);
const loadFailed = computed(
  () => Boolean(employeeList.error.value) || employeeList.todayFailed.value,
);

const clockableEmployees = computed(() =>
  employeeList.users.value.filter((u) => u.isActive),
);

// This tab is ADMIN/OWNER only (router meta), so the panel is a manager
// surface: it defaults to the signed-in user clocking themselves, and 代打 for
// another employee is one select away. POST /schedules/:id/clock-in accepts a
// body employeeId only from a manager, and resolves the schedule within the
// caller's restaurant, so the selector cannot reach another tenant.
const clockTargetId = ref<UserId | undefined>(undefined);

watch(
  clockableEmployees,
  (list) => {
    if (clockTargetId.value !== undefined) return;
    const self = list.find((u) => u.id === authStore.user?.id);
    clockTargetId.value = self?.id ?? list[0]?.id;
  },
  { immediate: true },
);

// A clock action changes who counts as on shift, so the stats above it are
// stale until the clocked-in list is refetched.
const refreshAttendance = () => {
  employeeList.fetchClockedIn();
  // The roster rows carry clockInTime, which is what the present/absent counts
  // are derived from — refetching only the clocked-in list would leave them stale.
  employeeList.fetchTodaySchedules();
};

const clockedInEmployees = employeeList.clockedInList;
const clockedInLoading = employeeList.clockedInLoading;
const leaveLoading = employeeList.leaveLoading;

const onLeaveEmployees = computed(() => {
  const users = employeeList.usersWithStatus.value;
  return users
    .filter((u) => u.leaveStatus?.isOnLeave)
    .map((u) => ({
      employeeId: u.id,
      leaveTypeName: u.leaveStatus?.leaveType || "Leave",
    }));
});

/**
 * Attendance is measured against today's roster, not against headcount.
 *
 * The old denominator was every active employee, so a five-person shop that
 * rosters two could never exceed 40% and the three people who were never due
 * in were counted as absent. The numerator was `currentlyWorking`, which is
 * "clocked in and not yet out" — an instantaneous value, so every shop read
 * 0% after closing. Neither number moved when a shift was added to the roster.
 */
const attendanceStats = computed(() => {
  const totalActive = employeeList.users.value.filter((u) => u.isActive).length;

  // A cancelled shift is not an attendance obligation, so it leaves the
  // denominator. Everything else rostered for today stays in it.
  const rostered = employeeList.todaySchedules.value.filter(
    (schedule) => schedule.status !== "cancelled",
  );
  const rosteredIds = new Set(rostered.map((s) => s.employeeId));
  const scheduled = rosteredIds.size;

  // Present for the day means "clocked in at some point", so someone who has
  // already clocked out still counts. That is the difference from the
  // currently-working list rendered below.
  const presentIds = new Set(
    rostered.filter((s) => s.clockInTime).map((s) => s.employeeId),
  );
  const present = presentIds.size;

  const onLeaveIds = new Set(
    employeeList.usersWithStatus.value
      .filter((u) => u.leaveStatus?.isOnLeave)
      .map((u) => u.id),
  );

  // Absent means "was due in and did not come". Approved leave is not absence,
  // and neither is having no shift today.
  const absent = [...rosteredIds].filter(
    (id) => !presentIds.has(id) && !onLeaveIds.has(id),
  ).length;

  // With nobody rostered there is no rate to report. 0% would read as a
  // failure rather than as "no shifts today".
  const rate = scheduled > 0 ? Math.round((present / scheduled) * 100) : null;

  // Numbers stay in ink; only someone missing needs attention.
  return [
    { label: t("employees.attendance.totalActive"), value: totalActive },
    { label: t("employees.attendance.scheduled"), value: scheduled },
    { label: t("employees.attendance.present"), value: present },
    { label: t("employees.attendance.onLeave"), value: onLeaveIds.size },
    {
      label: t("employees.attendance.absent"),
      value: absent,
      alert: absent > 0,
    },
    {
      label: t("employees.attendance.rate"),
      value: rate === null ? "—" : `${rate}%`,
    },
  ];
});

const getEmployeeName = (employeeId: UserId) => {
  const user = employeeList.users.value.find((u) => u.id === employeeId);
  return user?.fullName || user?.username;
};

// Thin wrapper: keeps the fallback guard and converts the ISO string to a Date
// (formatTime treats a bare string as an "HH:mm" time-of-day, not a datetime).
const formatClockTime = (time: string) => {
  try {
    return formatTime(new Date(time));
  } catch {
    return time;
  }
};

const navigateToDetail = (employeeId: UserId) => {
  router.push(`/dashboard/employees/${employeeId}`);
};

onMounted(() => {
  // Data already loaded by parent EmployeeManagementView
  // Refresh clocked-in data specifically
  employeeList.fetchClockedIn();
  employeeList.fetchTodayLeaves();
  employeeList.fetchTodaySchedules();
});
</script>
