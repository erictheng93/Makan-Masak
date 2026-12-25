<template>
  <div class="ui-page">
    <div class="ui-toolbar justify-between">
      <h2 class="text-base font-semibold">
        {{ t("scheduling.managementTitle") }}
      </h2>
      <div class="ui-toolbar">
        <button
          type="button"
          class="btn-secondary"
          :disabled="isRefreshing"
          @click="refreshData"
        >
          <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("common.refresh") }}
        </button>
        <button
          type="button"
          class="btn-secondary"
          @click="showCreateTemplateModal"
        >
          {{ t("scheduling.addTemplate") }}
        </button>
        <button
          type="button"
          class="btn-primary"
          @click="showCreateScheduleModal"
        >
          <PlusIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("scheduling.createSchedule") }}
        </button>
      </div>
    </div>

    <div v-if="error" role="alert" class="ui-panel ui-toolbar p-4">
      <p class="flex-1 text-sm text-ios-red">{{ error }}</p>
      <button type="button" class="btn-secondary" @click="refreshData">
        {{ t("employees.scheduling.retry") }}
      </button>
    </div>

    <dl class="ui-stat-strip">
      <div class="ui-stat">
        <dt>{{ t("scheduling.monthlySchedules") }}</dt>
        <dd class="ui-stat-value">
          {{ isUnknown("schedules") ? "—" : schedules.length }}
        </dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("shiftTemplates.title") }}</dt>
        <dd class="ui-stat-value">
          {{ isUnknown("templates") ? "—" : shiftTemplates.length }}
        </dd>
      </div>
      <div v-if="conflicts.length" class="ui-stat">
        <dt>{{ t("scheduling.pendingConflicts") }}</dt>
        <dd class="ui-stat-value text-ios-orange">{{ conflicts.length }}</dd>
      </div>
      <div v-if="swapRequests.length" class="ui-stat">
        <dt>{{ t("scheduling.pendingSwaps") }}</dt>
        <dd class="ui-stat-value">{{ pendingSwaps }}</dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div class="ui-toolbar justify-between p-4">
        <h2 class="text-base font-semibold">
          {{ t("scheduling.currentlyWorking") }}
        </h2>
        <span class="badge">
          {{
            isUnknown("clockedIn")
              ? "—"
              : t("scheduling.peopleCount", {
                  count: clockedInEmployees.length,
                })
          }}
        </span>
      </div>
      <div v-if="clockedInLoading" class="ui-skeleton mx-4 mb-4 h-6" />
      <p
        v-else-if="!clockedInEmployees.length"
        class="px-4 pb-4 text-sm text-ios-secondary"
      >
        {{
          failed.has("clockedIn")
            ? t("common.loadFailed")
            : t("scheduling.noEmployeesWorking")
        }}
      </p>
      <ul v-else class="flex flex-wrap gap-x-8 gap-y-2 px-4 pb-4 text-sm">
        <li v-for="emp in clockedInEmployees" :key="emp.id">
          <span class="font-medium">
            {{
              emp.employeeName ||
              t("scheduling.employeeNumber", { id: emp.employeeId })
            }}
          </span>
          <span class="text-ios-secondary">
            {{
              t("scheduling.since", {
                time: formatClockTime(emp.clockInTime),
              })
            }}
          </span>
        </li>
      </ul>
    </section>

    <nav
      class="ui-tabs"
      :aria-label="t('scheduling.managementTitle')"
      tabindex="0"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        :aria-pressed="activeTab === tab.id"
        @click="activeTab = tab.id"
      >
        {{ tab.label }}
        <span v-if="tab.badge" class="tabular-nums">{{ tab.badge }}</span>
      </button>
    </nav>

    <p
      v-if="tabFailed"
      class="ui-panel p-4 text-sm text-ios-secondary"
      data-testid="scheduling-tab-failed"
    >
      {{ t("common.loadFailed") }}
    </p>
    <SchedulingCalendar
      v-else-if="activeTab === 'calendar'"
      :schedules="schedules"
      :loading="schedulesLoading"
    />
    <SchedulingList
      v-else-if="activeTab === 'list'"
      :schedules="schedules"
      :loading="schedulesLoading"
      @edit="handleEditSchedule"
      @delete="handleDeleteSchedule"
    />
    <ShiftTemplatesList
      v-else-if="activeTab === 'templates'"
      :templates="shiftTemplates"
      :loading="templatesLoading"
      @add="showCreateTemplateModal"
      @edit="handleEditTemplate"
      @delete="handleDeleteTemplate"
    />
    <SchedulingConflicts
      v-else-if="activeTab === 'conflicts'"
      :conflicts="conflicts"
      :loading="conflictsLoading"
      :employee-names="employeeNames"
      @resolve="noteFor = { conflict: $event }"
    />
    <SwapRequests
      v-else
      :requests="swapRequests"
      :loading="swapsLoading"
      @approve="handleApproveSwap"
      @reject="noteFor = { swap: $event }"
    />

    <ScheduleFormModal
      v-if="showScheduleModal"
      :schedule="selectedSchedule"
      :shift-templates="shiftTemplates"
      :saving="saving"
      @save="handleSaveSchedule"
      @close="closeScheduleModal"
    />

    <ShiftTemplateFormModal
      v-model="showTemplateFormModal"
      :template="selectedTemplate"
      :restaurant-id="restaurantId"
      :saving="saving"
      @save="handleSaveTemplate"
    />

    <AppDialog
      :open="noteFor !== null"
      :title="
        noteFor?.swap
          ? t('swapRequests.actions.reject')
          : t('schedulingConflicts.markResolved')
      "
      size="sm"
      form
      persistent
      @close="noteFor = null"
      @submit="submitNote"
    >
      <label class="label" for="scheduling-note">
        {{
          noteFor?.swap
            ? t("scheduling.enterRejectReason")
            : t("scheduling.enterResolutionNotes")
        }}
      </label>
      <textarea
        id="scheduling-note"
        v-model="note"
        class="input"
        rows="3"
        required
      />
      <template #footer>
        <button type="button" class="btn-secondary" @click="noteFor = null">
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          :class="noteFor?.swap ? 'btn-danger' : 'btn-primary'"
          :disabled="saving || !note.trim()"
        >
          {{
            saving
              ? t("common.saving")
              : noteFor?.swap
                ? t("swapRequests.actions.reject")
                : t("schedulingConflicts.markResolved")
          }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { fetchAllPages } from "@/utils/fetchAllPages";
import { ref, computed, onMounted, watch } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useAuthStore } from "@/stores/auth";
import { unwrapApiList } from "@/services/api";
import { schedulingService } from "@/services/schedulingService";
import type {
  EmployeeSchedule,
  ShiftTemplate,
  SchedulingConflict,
  SwapRequest,
  CreateScheduleData,
} from "@/types/scheduling";
import { PlusIcon, ArrowPathIcon } from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import SchedulingCalendar from "@/components/scheduling/SchedulingCalendar.vue";
import SchedulingList from "@/components/scheduling/SchedulingList.vue";
import ShiftTemplatesList from "@/components/scheduling/ShiftTemplatesList.vue";
import SchedulingConflicts from "@/components/scheduling/SchedulingConflicts.vue";
import SwapRequests from "@/components/scheduling/SwapRequests.vue";
import ScheduleFormModal from "@/components/scheduling/ScheduleFormModal.vue";
import ShiftTemplateFormModal from "@/components/scheduling/ShiftTemplateFormModal.vue";
import type { ShiftTemplateSaveData } from "@/components/scheduling/ShiftTemplateFormModal.vue";

// i18n
const { t } = useI18n();
const toast = useToast();
const { confirm: confirmModal } = useConfirmModal();
const { formatTime } = useDateFormatter();

// Auth
const authStore = useAuthStore();

// Per-section loading states (tiered progressive loading)
const schedulesLoading = ref(true);
const templatesLoading = ref(true);
const conflictsLoading = ref(true);
const swapsLoading = ref(true);
const clockedInLoading = ref(true);
const isRefreshing = computed(
  () =>
    schedulesLoading.value ||
    templatesLoading.value ||
    conflictsLoading.value ||
    swapsLoading.value ||
    clockedInLoading.value,
);
const error = ref<string | null>(null);
/** Lists whose last load failed: unknown, which is not the same as empty. */
type Section = "schedules" | "templates" | "conflicts" | "swaps" | "clockedIn";
const failed = ref(new Set<Section>());
const activeTab = ref("calendar");
const schedules = ref<EmployeeSchedule[]>([]);
const shiftTemplates = ref<ShiftTemplate[]>([]);
const conflicts = ref<SchedulingConflict[]>([]);
const swapRequests = ref<SwapRequest[]>([]);
const clockedInEmployees = ref<EmployeeSchedule[]>([]);
const showScheduleModal = ref(false);
const selectedSchedule = ref<EmployeeSchedule | null>(null);
const showTemplateFormModal = ref(false);
const selectedTemplate = ref<ShiftTemplate | null>(null);

// Get restaurant ID from auth store — use authStore.restaurantId which handles admin managing other restaurants
const restaurantId = computed(() => authStore.restaurantId || "");

const saving = ref(false);
const noteFor = ref<{
  swap?: SwapRequest;
  conflict?: SchedulingConflict;
} | null>(null);
const note = ref("");
// Typed text stays if the save fails; a new question starts empty.
watch(noteFor, () => (note.value = ""));

const pendingSwaps = computed(
  () => swapRequests.value.filter((r) => r.status === "pending").length,
);
const employeeNames = computed(() =>
  Object.fromEntries(
    schedules.value.map((s) => [
      s.employeeId,
      s.employee?.fullName || s.employeeName || "",
    ]),
  ),
);

/** Runs one change, says how it went, and reloads. */
async function change(
  action: () => Promise<unknown>,
  successKey: string,
  failureKey: string,
): Promise<boolean> {
  if (saving.value) return false;
  saving.value = true;
  try {
    await action();
  } catch (err) {
    console.error(err);
    toast.error(
      resolveUserFacingError(err, t, { fallbackKey: failureKey }).message,
    );
    return false;
  } finally {
    saving.value = false;
  }
  toast.success(t(successKey));
  await refreshData();
  return true;
}

const isUnknown = (section: "schedules" | "templates" | "clockedIn") =>
  failed.value.has(section) ||
  {
    schedules: schedulesLoading,
    templates: templatesLoading,
    clockedIn: clockedInLoading,
  }[section].value;
const TAB_SECTIONS: Record<string, Section> = {
  calendar: "schedules",
  list: "schedules",
  templates: "templates",
  conflicts: "conflicts",
  swaps: "swaps",
};
const tabFailed = computed(() =>
  failed.value.has(TAB_SECTIONS[activeTab.value]),
);

function loadFailed(section: Section, err: unknown) {
  console.error(err);
  failed.value.add(section);
  error.value = resolveUserFacingError(err, t, {
    fallbackKey: "employees.scheduling.loadFailed",
  }).message;
}

// Tabs
const tabs = computed(() => [
  { id: "calendar", label: t("scheduling.calendar") },
  {
    id: "list",
    label: t("scheduling.list"),
    badge: schedules.value.length,
  },
  {
    id: "templates",
    label: t("shiftTemplates.title"),
    badge: shiftTemplates.value.length,
  },
  {
    id: "conflicts",
    label: t("scheduling.conflictWarnings"),
    badge: conflicts.value.filter((c) => c.severity === "error").length,
  },
  { id: "swaps", label: t("swapRequests.title"), badge: pendingSwaps.value },
]);

// Methods
const refreshData = async () => {
  error.value = null;
  failed.value.clear();
  await Promise.all([
    fetchSchedules(),
    fetchShiftTemplates(),
    fetchConflicts(),
    fetchSwapRequests(),
    fetchClockedIn(),
  ]);
};

const fetchSchedules = async () => {
  schedulesLoading.value = true;
  try {
    const today = new Date();
    const endDate = new Date();
    endDate.setDate(endDate.getDate() + 30);

    schedules.value = await fetchAllPages(async (page, limit) =>
      unwrapApiList<EmployeeSchedule>(
        await schedulingService.getSchedules({
          restaurantId: restaurantId.value,
          startDate: formatDate(today),
          endDate: formatDate(endDate),
          page,
          limit,
        }),
      ),
    );
  } catch (err) {
    loadFailed("schedules", err);
  } finally {
    schedulesLoading.value = false;
  }
};

const fetchShiftTemplates = async () => {
  templatesLoading.value = true;
  try {
    shiftTemplates.value = await schedulingService.getShiftTemplates(
      restaurantId.value,
    );
  } catch (err) {
    loadFailed("templates", err);
  } finally {
    templatesLoading.value = false;
  }
};

const fetchConflicts = async () => {
  conflictsLoading.value = true;
  try {
    const response = await schedulingService.getConflicts({
      restaurantId: restaurantId.value,
      status: "unresolved",
      limit: 50,
    });
    conflicts.value = unwrapApiList<SchedulingConflict>(response);
  } catch (err) {
    loadFailed("conflicts", err);
  } finally {
    conflictsLoading.value = false;
  }
};

const fetchSwapRequests = async () => {
  swapsLoading.value = true;
  try {
    const response = await schedulingService.getSwapRequests({
      restaurantId: restaurantId.value,
      status: "pending",
      limit: 50,
    });
    swapRequests.value = unwrapApiList<SwapRequest>(response);
  } catch (err) {
    loadFailed("swaps", err);
  } finally {
    swapsLoading.value = false;
  }
};

const fetchClockedIn = async () => {
  clockedInLoading.value = true;
  try {
    const response = await schedulingService.getClockedInEmployees(
      restaurantId.value,
    );
    clockedInEmployees.value = response;
  } catch (err) {
    loadFailed("clockedIn", err);
  } finally {
    clockedInLoading.value = false;
  }
};

const formatClockTime = (timeStr: string | null | undefined): string => {
  if (!timeStr) return "—";
  try {
    const date = new Date(timeStr);
    if (isNaN(date.getTime())) return "—";
    return formatTime(date);
  } catch {
    return "—";
  }
};

const formatDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const showCreateScheduleModal = () => {
  selectedSchedule.value = null;
  showScheduleModal.value = true;
};

const closeScheduleModal = () => {
  showScheduleModal.value = false;
  selectedSchedule.value = null;
};

const handleEditSchedule = (schedule: EmployeeSchedule) => {
  selectedSchedule.value = schedule;
  showScheduleModal.value = true;
};

const handleDeleteSchedule = async (schedule: EmployeeSchedule) => {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("scheduling.deleteSchedule"),
    message: t("scheduling.confirmDeleteSchedule"),
    confirmLabel: t("common.delete"),
  });
  if (!confirmed) return;
  await change(
    () => schedulingService.deleteSchedule(schedule.id),
    "success.deleted",
    "scheduling.deleteScheduleFailed",
  );
};

const handleSaveSchedule = async (scheduleData: CreateScheduleData) => {
  const id = selectedSchedule.value?.id;
  const saved = await change(
    () =>
      id
        ? schedulingService.updateSchedule(id, scheduleData)
        : schedulingService.createSchedule(restaurantId.value, scheduleData),
    "success.saved",
    "scheduling.saveScheduleFailed",
  );
  if (saved) closeScheduleModal();
};

const handleEditTemplate = (template: ShiftTemplate) => {
  selectedTemplate.value = template;
  showTemplateFormModal.value = true;
};

const showCreateTemplateModal = () => {
  selectedTemplate.value = null;
  showTemplateFormModal.value = true;
};

const handleSaveTemplate = async (templateData: ShiftTemplateSaveData) => {
  const id = selectedTemplate.value?.id;
  const saved = await change(
    () =>
      id
        ? schedulingService.updateShiftTemplate(id, templateData)
        : schedulingService.createShiftTemplate(
            restaurantId.value,
            templateData,
          ),
    "success.saved",
    "scheduling.saveTemplateFailed",
  );
  if (saved) {
    showTemplateFormModal.value = false;
    selectedTemplate.value = null;
  }
};

const handleDeleteTemplate = async (template: ShiftTemplate) => {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("scheduling.deleteTemplate"),
    message: t("scheduling.confirmDeleteTemplate", { name: template.name }),
    confirmLabel: t("common.delete"),
  });
  if (!confirmed) return;
  await change(
    () => schedulingService.deleteShiftTemplate(template.id),
    "success.deleted",
    "scheduling.deleteTemplateFailed",
  );
};

const handleApproveSwap = async (request: SwapRequest) => {
  const confirmed = await confirmModal({
    type: "warning",
    title: t("swapRequests.actions.approve"),
    message: t("swapRequests.actions.approveConfirm"),
    confirmLabel: t("swapRequests.actions.approve"),
  });
  if (!confirmed) return;

  const managerId = authStore.user?.id;
  if (!managerId) {
    toast.error(t("scheduling.cannotGetManagerInfo"));
    return;
  }
  await change(
    () => schedulingService.approveSwapRequest(request.id, managerId),
    "success.approved",
    "scheduling.approveSwapFailed",
  );
};

// Rejecting a swap and resolving a conflict both need a written note.
const submitNote = async () => {
  const target = noteFor.value;
  const text = note.value.trim();
  const userId = authStore.user?.id;
  if (!target || !text) return;
  if (!userId) {
    toast.error(t("scheduling.cannotGetUserInfo"));
    return;
  }
  const { swap, conflict } = target;
  const done = await change(
    () =>
      swap
        ? schedulingService.rejectSwapRequest(swap.id, userId, text)
        : schedulingService.resolveConflict(conflict!.id, userId, text),
    swap ? "success.rejected" : "success.updated",
    swap ? "scheduling.rejectSwapFailed" : "scheduling.resolveConflictFailed",
  );
  if (done) noteFor.value = null;
};

// Lifecycle — tiered progressive loading
onMounted(async () => {
  // Tier 1: await critical path — default calendar tab needs this
  await fetchSchedules();

  // Tier 2 & 3: fire-and-forget — UI renders immediately, data fills in
  fetchClockedIn();
  fetchShiftTemplates();
  fetchConflicts();
  fetchSwapRequests();
});
</script>
