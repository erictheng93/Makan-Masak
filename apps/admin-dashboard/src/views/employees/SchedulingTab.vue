<template>
  <div class="ui-page">
    <div
      v-if="loading && !gridTemplates.length"
      class="ui-panel space-y-3 p-4"
      role="status"
      :aria-label="t('employees.scheduling.loading')"
    >
      <div v-for="n in 4" :key="n" class="ui-skeleton h-14" />
    </div>

    <div v-else-if="loadError" role="alert" class="ui-panel ui-toolbar p-4">
      <p class="flex-1 text-sm text-ios-red">{{ loadError }}</p>
      <button type="button" class="btn-secondary" @click="loadAll">
        {{ t("employees.scheduling.retry") }}
      </button>
    </div>

    <section v-else-if="!gridTemplates.length" class="ui-panel ui-empty-state">
      <CalendarDays aria-hidden="true" />
      <h2>{{ t("shiftTemplates.empty.title") }}</h2>
      <p>{{ t("employees.scheduling.noTemplatesHint") }}</p>
      <button
        type="button"
        class="btn-primary mt-2"
        data-testid="create-first-template"
        @click="showTemplateManager = true"
      >
        {{ t("shiftTemplates.addFirstTemplate") }}
      </button>
      <div class="ui-toolbar justify-center">
        <RouterLink
          :to="{ name: 'AdvancedScheduling' }"
          data-testid="advanced-scheduling-link"
          class="ui-link inline-flex min-h-11 items-center"
        >
          {{ t("employees.scheduling.advancedScheduling") }}
        </RouterLink>
        <RouterLink
          :to="{ name: 'SchedulingAnalytics' }"
          data-testid="scheduling-analytics-link"
          class="ui-link inline-flex min-h-11 items-center"
        >
          {{ t("pages.schedulingAnalytics") }}
        </RouterLink>
      </div>
    </section>

    <template v-else>
      <SchedulingConflictBar :conflicts="conflicts" />

      <section class="ui-panel">
        <div class="ui-toolbar p-4">
          <div class="flex items-center">
            <button
              type="button"
              data-testid="nav-prev"
              :aria-label="t('common.previousPage')"
              class="btn-ghost btn-icon"
              @click="shiftRange(-1)"
            >
              <ChevronLeft class="h-5 w-5" aria-hidden="true" />
            </button>
            <span
              class="min-w-28 text-center text-base font-semibold tabular-nums"
              aria-live="polite"
            >
              {{ rangeLabel }}
            </span>
            <button
              type="button"
              data-testid="nav-next"
              :aria-label="t('common.nextPage')"
              class="btn-ghost btn-icon"
              @click="shiftRange(1)"
            >
              <ChevronRight class="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            class="btn-secondary btn-sm"
            :disabled="isCurrentPeriod"
            @click="goToToday"
          >
            {{ t("employees.scheduling.today") }}
          </button>
          <div class="ui-tabs">
            <button
              v-for="mode in ['week', 'month'] as const"
              :key="mode"
              type="button"
              :aria-pressed="viewMode === mode"
              :data-active="viewMode === mode"
              @click="viewMode = mode"
            >
              {{ t(`employees.scheduling.${mode}`) }}
            </button>
          </div>
          <div class="ui-toolbar ml-auto">
            <RouterLink
              :to="{ name: 'AdvancedScheduling' }"
              data-testid="advanced-scheduling-link"
              class="ui-link inline-flex min-h-11 items-center"
            >
              {{ t("employees.scheduling.advancedScheduling") }}
            </RouterLink>
            <RouterLink
              :to="{ name: 'SchedulingAnalytics' }"
              data-testid="scheduling-analytics-link"
              class="ui-link inline-flex min-h-11 items-center"
            >
              {{ t("pages.schedulingAnalytics") }}
            </RouterLink>
            <button
              type="button"
              class="btn-secondary"
              @click="showTemplateManager = true"
            >
              <Settings class="h-4 w-4" aria-hidden="true" />
              {{ t("employees.scheduling.manageTemplates") }}
            </button>
          </div>
        </div>

        <SchedulingCalendarGrid
          :schedules="schedules"
          :shift-templates="gridTemplates"
          :date-range="dateRange"
          :view-mode="viewMode"
          @assign="handleAssign"
          @remove="handleRemove"
          @cell-click="handleCellClick"
        />
      </section>

      <UnassignedSidebar
        :employees="unassignedEmployees"
        :leave-requests="leaveRequests"
        :selected-date="selectedDate"
        :weekly-hours="weeklyHoursMap"
      />
    </template>

    <AppDialog
      :open="pendingAssignment !== null"
      :title="t('employees.scheduling.confirmAssign')"
      size="sm"
      @close="pendingAssignment = null"
    >
      <p v-if="pendingAssignment" class="text-sm">
        {{
          t("employees.scheduling.assignMessage", {
            name: pendingAssignment.employeeName,
            date: pendingAssignment.date,
            template: pendingAssignment.templateName,
          })
        }}
      </p>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          @click="pendingAssignment = null"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="button"
          class="btn-primary"
          autofocus
          :disabled="assigning"
          @click="confirmAssign"
        >
          {{
            assigning
              ? t("employees.scheduling.assigning")
              : t("employees.scheduling.confirm")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="cellClickTarget !== null"
      :title="t('employees.scheduling.selectEmployee')"
      size="sm"
      @close="cellClickTarget = null"
    >
      <p
        v-if="availableForCell.length === 0"
        class="text-sm text-ios-secondary"
      >
        {{ t("employees.scheduling.noAvailableEmployees") }}
      </p>
      <ul v-else class="divide-y divide-ios-separator">
        <li v-for="emp in availableForCell" :key="emp.id">
          <button
            type="button"
            class="ui-menu-item"
            @click="selectEmployeeForCell(emp.id, emp.name)"
          >
            {{ emp.name }}
          </button>
        </li>
      </ul>
    </AppDialog>

    <ShiftTemplateManager
      :is-open="showTemplateManager"
      :templates="shiftTemplates"
      :restaurant-id="restaurantId"
      @close="showTemplateManager = false"
      @template-created="onTemplateCreated"
      @template-updated="onTemplateUpdated"
      @template-deleted="onTemplateDeleted"
    />
  </div>
</template>

<script setup lang="ts">
import { fetchAllPages } from "@/utils/fetchAllPages";
import { ref, computed, onMounted, watch } from "vue";
import { CalendarDays, ChevronLeft, ChevronRight, Settings } from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/auth";
import { useEmployeeList } from "@/composables/useEmployeeList";
import { toLocalDateStr } from "@/utils/dateUtils";
import { useRowWrites } from "@/composables/useRowWrites";
import { schedulingService } from "@/services/schedulingService";
import { leavesService } from "@/services/leavesService";
import type { Employee } from "@/types/employee";
import type { UserId } from "@/types/api-user";
import type { ShiftTemplate, EmployeeSchedule } from "@/types/scheduling";
import type { LeaveRequest } from "@/services/leavesService";
import { scheduleErrorMessage } from "@/components/scheduling/scheduleError";
import SchedulingCalendarGrid from "@/components/scheduling/SchedulingCalendarGrid.vue";
import UnassignedSidebar from "@/components/scheduling/UnassignedSidebar.vue";
import ShiftTemplateManager from "@/components/scheduling/ShiftTemplateManager.vue";
import SchedulingConflictBar from "@/components/scheduling/SchedulingConflictBar.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

// ── Auth / restaurant ────────────────────────────────────
const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
const authStore = useAuthStore();
const restaurantId = computed(() => authStore.restaurantId ?? "");

// ── Employee list ────────────────────────────────────────
const { users, fetchUsers } = useEmployeeList();

// ── View mode & date range ───────────────────────────────
const viewMode = ref<"week" | "month">("week");

function getWeekStart(d: Date): Date {
  const copy = new Date(d);
  const dow = copy.getDay(); // 0=Sun
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  copy.setDate(copy.getDate() + mondayOffset);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function getMonthStart(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function getMonthEnd(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

const anchorDate = ref(new Date()); // pivot date for navigation

const dateRange = computed<{ start: Date; end: Date }>(() => {
  if (viewMode.value === "week") {
    const start = getWeekStart(anchorDate.value);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  } else {
    const start = getMonthStart(anchorDate.value);
    const end = getMonthEnd(anchorDate.value);
    end.setHours(23, 59, 59, 999);
    return { start, end };
  }
});

const rangeLabel = computed(() => {
  const { start, end } = dateRange.value;
  if (viewMode.value === "week") {
    const sm = start.getMonth() + 1;
    const sd = start.getDate();
    const em = end.getMonth() + 1;
    const ed = end.getDate();
    return sm === em ? `${sm}/${sd} - ${ed}` : `${sm}/${sd} - ${em}/${ed}`;
  } else {
    return t("employees.scheduling.monthLabel", {
      year: start.getFullYear(),
      month: start.getMonth() + 1,
    });
  }
});

const isCurrentPeriod = computed(() => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today >= dateRange.value.start && today <= dateRange.value.end;
});

function shiftRange(dir: 1 | -1) {
  const copy = new Date(anchorDate.value);
  if (viewMode.value === "week") {
    copy.setDate(copy.getDate() + dir * 7);
  } else {
    copy.setMonth(copy.getMonth() + dir);
  }
  anchorDate.value = copy;
}

function goToToday() {
  anchorDate.value = new Date();
}

// ── Data ─────────────────────────────────────────────────
const shiftTemplates = ref<ShiftTemplate[]>([]);
const savedSchedules = ref<EmployeeSchedule[]>([]);
const writes = useRowWrites<number>();
/** A shift being removed is hidden at once, and comes back if that fails. */
const schedules = computed(() =>
  savedSchedules.value.filter((s) => !writes.isPending(s.id)),
);
const leaveRequests = ref<LeaveRequest[]>([]);
const loading = ref(false);
const loadError = ref<string | null>(null);

const selectedDate = ref<string | null>(null);

/** A deleted template keeps its row while shifts built from it are shown. */
const gridTemplates = computed(() => {
  const rows = new Map(shiftTemplates.value.map((tpl) => [tpl.id, tpl]));
  for (const { shiftTemplate } of schedules.value) {
    if (shiftTemplate && !rows.has(shiftTemplate.id)) {
      rows.set(shiftTemplate.id, { ...shiftTemplate, isActive: false });
    }
  }
  return [...rows.values()];
});

let latestLoad = 0;

async function loadAll() {
  if (!restaurantId.value) return;
  const load = ++latestLoad;
  loading.value = true;
  loadError.value = null;
  try {
    const startDateStr = toLocalDateStr(dateRange.value.start);
    const endDateStr = toLocalDateStr(dateRange.value.end);

    const [templates, sched, leaves] = await writes.read(() =>
      Promise.all([
        schedulingService.getShiftTemplates(restaurantId.value),
        fetchAllPages((page, limit) =>
          schedulingService
            .getSchedules({
              restaurantId: restaurantId.value!,
              startDate: startDateStr,
              endDate: endDateStr,
              page,
              limit,
            })
            .then((response) => response.data),
        ),
        fetchAllPages((page, limit) =>
          leavesService.getRequests(restaurantId.value!, {
            status: "approved",
            startDate: startDateStr,
            endDate: endDateStr,
            page,
            limit,
          }),
        ),
      ]),
    );

    if (load !== latestLoad) return;
    shiftTemplates.value = templates;
    // Removing a shift only cancels it, so the API still returns it.
    savedSchedules.value = sched.filter((s) => s.status !== "cancelled");
    leaveRequests.value = leaves;
  } catch (e: unknown) {
    if (load !== latestLoad) return;
    loadError.value = resolveUserFacingError(e, t, {
      fallbackKey: "employees.scheduling.loadFailed",
    }).message;
  } finally {
    if (load === latestLoad) loading.value = false;
  }
}

onMounted(async () => {
  await Promise.all([fetchUsers(), loadAll()]);
});

// Reload when date range changes
watch(dateRange, () => {
  loadAll();
});

/**
 * Whether this person can still be put on a shift.
 *
 * A departure is recorded by deactivating the account: the row is kept for its
 * order history, its sessions are revoked and it can no longer log in. Both
 * staff pickers below read the same unfiltered user list the roster does, so
 * without this they went on offering people who had left the restaurant --
 * shown with a green dot, and assignable.
 */
const isSchedulable = (employee: Employee): boolean =>
  employee.isActive && employee.status !== "suspended" && !employee.isArchived;

// ── Computed: unassigned employees ───────────────────────
const unassignedEmployees = computed(() => {
  const startStr = toLocalDateStr(dateRange.value.start);
  const endStr = toLocalDateStr(dateRange.value.end);

  // Employees that have at least one schedule in this period
  const assignedIds = new Set(
    schedules.value
      .filter((s) => s.workDate >= startStr && s.workDate <= endStr)
      .map((s) => s.employeeId),
  );

  return users.value
    .filter(isSchedulable)
    .filter((u) => !assignedIds.has(u.id))
    .map((u) => ({
      id: u.id,
      name: u.fullName || u.username,
      fullName: u.fullName,
      role: u.role,
    }));
});

// ── Computed: weekly hours per employee ──────────────────
const weeklyHoursMap = computed<Record<UserId, number>>(() => {
  const map: Record<UserId, number> = {};
  for (const s of schedules.value) {
    if (s.scheduledHours) {
      map[s.employeeId] = (map[s.employeeId] ?? 0) + s.scheduledHours;
    }
  }
  return map;
});

// ── Computed: conflicts ──────────────────────────────────
const conflicts = computed(() => {
  const list: Array<{
    type: string;
    message: string;
    severity: "warning" | "error";
  }> = [];

  const startStr = toLocalDateStr(dateRange.value.start);
  const endStr = toLocalDateStr(dateRange.value.end);

  // Compute scheduled days per employee
  const daysPerEmployee: Record<UserId, Set<string>> = {};
  for (const s of schedules.value) {
    if (s.workDate >= startStr && s.workDate <= endStr) {
      if (!daysPerEmployee[s.employeeId])
        daysPerEmployee[s.employeeId] = new Set();
      daysPerEmployee[s.employeeId].add(s.workDate);
    }
  }

  // Check for employees scheduled 6+ days
  for (const [empId, days] of Object.entries(daysPerEmployee)) {
    if (
      viewMode.value === "week" &&
      endStr >= toLocalDateStr(new Date()) &&
      days.size >= 6
    ) {
      const emp = users.value.find((u) => u.id === empId);
      const name =
        emp?.fullName ||
        emp?.username ||
        t("employees.scheduling.employeeFallback", { id: empId });
      list.push({
        type: "consecutive_days",
        message: t("employees.scheduling.consecutiveDays", {
          name,
          days: days.size,
        }),
        severity: "warning",
      });
    }
  }

  // Check for understaffed slots (template cells with 0 employees on weekdays)
  if (viewMode.value === "week") {
    const cursor = new Date(dateRange.value.start);
    while (cursor <= dateRange.value.end) {
      const dow = cursor.getDay();
      const dateStr = toLocalDateStr(cursor);
      // Weekdays only, and nothing can be done about a day that has passed.
      if (dow !== 0 && dow !== 6 && dateStr >= toLocalDateStr(new Date())) {
        for (const tpl of shiftTemplates.value) {
          const assigned = schedules.value.filter(
            (s) => s.shiftTemplateId === tpl.id && s.workDate === dateStr,
          ).length;
          if (assigned < (tpl.minEmployees ?? 1)) {
            const dayLabel = t(`employees.scheduling.weekday${dow}`);
            list.push({
              type: "understaffed",
              message: t("employees.scheduling.understaffed", {
                day: dayLabel,
                template: tpl.name,
                assigned,
                required: tpl.minEmployees ?? 1,
              }),
              severity: "warning",
            });
          }
        }
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  // Limit to 8 most important
  return list.slice(0, 8);
});

// ── Drag-and-drop assign ─────────────────────────────────
interface PendingAssignment {
  templateId: number;
  templateName: string;
  date: string;
  employeeId: UserId;
  employeeName: string;
}

const pendingAssignment = ref<PendingAssignment | null>(null);
const assigning = ref(false);
const cellClickTarget = ref<{ templateId: number; dateStr: string } | null>(
  null,
);

const availableForCell = computed(() => {
  if (!cellClickTarget.value) return [];
  const { templateId, dateStr } = cellClickTarget.value;
  const assignedIds = new Set(
    schedules.value
      .filter((s) => s.shiftTemplateId === templateId && s.workDate === dateStr)
      .map((s) => s.employeeId),
  );
  return users.value
    .filter(isSchedulable)
    .filter((u) => !assignedIds.has(u.id))
    .map((u) => ({ id: u.id, name: u.fullName || u.username, role: u.role }));
});

function handleAssign(templateId: number, date: string, employeeId: UserId) {
  const template = shiftTemplates.value.find((t) => t.id === templateId);
  const employee = users.value.find((u) => u.id === employeeId);
  if (!template || !employee) return;

  pendingAssignment.value = {
    templateId,
    templateName: template.name,
    date,
    employeeId,
    employeeName: employee.fullName || employee.username,
  };
}

async function confirmAssign() {
  if (!pendingAssignment.value || !restaurantId.value) return;
  const { templateId, date, employeeId } = pendingAssignment.value;
  const template = shiftTemplates.value.find((t) => t.id === templateId);
  if (!template) return;

  assigning.value = true;
  try {
    const newSchedule = await writes.track(() =>
      schedulingService.createSchedule(restaurantId.value!, {
        employeeId,
        shiftTemplateId: templateId,
        workDate: date,
        startTime: template.startTime,
        endTime: template.endTime,
        scheduledHours: template.durationMinutes / 60,
      }),
    );
    const employee = users.value.find((u) => u.id === employeeId);
    const enrichedSchedule = {
      ...newSchedule,
      employeeName: employee?.fullName || employee?.username || "",
      employee: employee
        ? { id: employee.id, fullName: employee.fullName || employee.username }
        : undefined,
    };
    savedSchedules.value = [...savedSchedules.value, enrichedSchedule];
    pendingAssignment.value = null;
    toast.success(t("success.scheduled"));
  } catch (e: unknown) {
    toast.error(
      scheduleErrorMessage(e, t, "employees.scheduling.assignFailed"),
    );
  } finally {
    assigning.value = false;
  }
}

async function handleRemove(scheduleId: number) {
  const schedule = schedules.value.find((s) => s.id === scheduleId);
  const confirmed = await confirmModal({
    type: "danger",
    title: t("employees.scheduling.confirmRemove"),
    message: t("employees.scheduling.removeMessage", {
      name: schedule?.employee?.fullName || schedule?.employeeName || "",
      date: schedule?.workDate ?? "",
    }),
    confirmLabel: t("common.delete"),
  });
  if (!confirmed) return;
  await writes.run(scheduleId, async () => {
    try {
      await writes.track(() => schedulingService.deleteSchedule(scheduleId));
      savedSchedules.value = savedSchedules.value.filter(
        (s) => s.id !== scheduleId,
      );
      toast.success(t("success.deleted"));
    } catch (e: unknown) {
      toast.error(
        resolveUserFacingError(e, t, {
          fallbackKey: "employees.scheduling.removeFailed",
        }).message,
      );
    }
  });
}

function handleCellClick(templateId: number, date: string) {
  selectedDate.value = date;
  cellClickTarget.value = { templateId, dateStr: date };
}

function selectEmployeeForCell(employeeId: UserId, employeeName: string) {
  if (!cellClickTarget.value) return;
  const { templateId, dateStr } = cellClickTarget.value;
  const template = shiftTemplates.value.find((t) => t.id === templateId);
  if (!template) return;
  pendingAssignment.value = {
    templateId,
    templateName: template.name,
    date: dateStr,
    employeeId,
    employeeName,
  };
  cellClickTarget.value = null;
}

// ── Template manager callbacks ───────────────────────────
const showTemplateManager = ref(false);

function onTemplateCreated(template: ShiftTemplate) {
  shiftTemplates.value = [...shiftTemplates.value, template];
}

function onTemplateUpdated(template: ShiftTemplate) {
  shiftTemplates.value = shiftTemplates.value.map((t) =>
    t.id === template.id ? template : t,
  );
}

function onTemplateDeleted(id: number) {
  shiftTemplates.value = shiftTemplates.value.filter((t) => t.id !== id);
}
</script>
