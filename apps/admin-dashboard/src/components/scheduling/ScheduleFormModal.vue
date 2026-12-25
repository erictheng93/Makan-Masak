<template>
  <AppDialog
    open
    :title="schedule ? t('scheduleForm.editTitle') : t('scheduleForm.addTitle')"
    form
    persistent
    @close="$emit('close')"
    @submit="handleSubmit"
  >
    <div class="grid gap-4 sm:grid-cols-2">
      <div class="sm:col-span-2">
        <label class="label" for="schedule-employee">
          {{ t("scheduleForm.employee") }}
        </label>
        <select
          id="schedule-employee"
          v-model="formData.employeeId"
          class="input"
          :disabled="loading || !!schedule"
          required
        >
          <option value="">{{ t("scheduleForm.selectEmployee") }}</option>
          <option v-for="emp in employeeOptions" :key="emp.id" :value="emp.id">
            {{ emp.fullName }}
          </option>
        </select>
        <p v-if="schedule" class="mt-1 text-xs text-ios-secondary">
          {{ t("scheduleForm.cannotChangeEmployee") }}
        </p>
      </div>

      <div>
        <label class="label" for="schedule-date">
          {{ t("scheduleForm.workDate") }}
        </label>
        <input
          id="schedule-date"
          v-model="formData.workDate"
          type="date"
          class="input"
          required
          @change="handleDateChange"
        />
      </div>
      <div>
        <label class="label" for="schedule-template">
          {{ t("scheduleForm.shiftTemplate") }}
        </label>
        <select
          id="schedule-template"
          v-model="formData.shiftTemplateId"
          class="input"
          @change="handleTemplateChange"
        >
          <option value="">{{ t("scheduleForm.customTime") }}</option>
          <option
            v-for="template in shiftTemplates"
            :key="template.id"
            :value="template.id"
          >
            {{ template.name }} ({{ template.startTime }} -
            {{ template.endTime }})
          </option>
        </select>
      </div>

      <div>
        <label class="label" for="schedule-start">
          {{ t("scheduleForm.startTime") }}
        </label>
        <input
          id="schedule-start"
          v-model="formData.startTime"
          type="time"
          class="input"
          required
        />
      </div>
      <div>
        <label class="label" for="schedule-end">
          {{ t("scheduleForm.endTime") }}
        </label>
        <input
          id="schedule-end"
          v-model="formData.endTime"
          type="time"
          class="input"
          required
        />
      </div>

      <div class="sm:col-span-2">
        <label class="label" for="schedule-break">
          {{ t("scheduleForm.breakDuration") }}
        </label>
        <input
          id="schedule-break"
          v-model.number="formData.breakDurationMinutes"
          type="number"
          class="input"
          min="0"
          max="240"
          step="15"
        />
        <p class="mt-1 text-xs text-ios-secondary">
          {{ t("scheduleForm.scheduledHours") }}: {{ calculatedHours }}
          {{ t("scheduling.hoursUnit") }}
        </p>
      </div>

      <div class="sm:col-span-2">
        <label class="label" for="schedule-notes">
          {{ t("scheduleForm.notes") }} ({{ t("scheduleForm.optional") }})
        </label>
        <textarea
          id="schedule-notes"
          v-model="formData.notes"
          class="input"
          rows="3"
          :placeholder="t('scheduleForm.notesPlaceholder')"
        />
      </div>
      <div class="sm:col-span-2">
        <label class="label" for="schedule-manager-notes">
          {{ t("scheduleForm.managerNotes") }}
          ({{ t("scheduleForm.optional") }})
        </label>
        <textarea
          id="schedule-manager-notes"
          v-model="formData.managerNotes"
          class="input"
          rows="2"
          :placeholder="t('scheduleForm.managerNotesPlaceholder')"
        />
      </div>

      <p v-if="error" role="alert" class="ui-field-error sm:col-span-2">
        {{ error }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="$emit('close')">
        {{ t("common.cancel") }}
      </button>
      <button type="submit" class="btn-primary" :disabled="loading || saving">
        {{ saving ? t("scheduleForm.saving") : t("common.save") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useI18n } from "@/i18n";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useAuthStore } from "@/stores/auth";
import { schedulingService } from "@/services/schedulingService";
import type {
  EmployeeSchedule,
  ShiftTemplate,
  AvailableEmployee,
  CreateScheduleData,
} from "@/types/scheduling";
import type { UserId } from "@/types/api-user";

const props = defineProps<{
  schedule?: EmployeeSchedule | null;
  shiftTemplates: ShiftTemplate[];
  saving?: boolean;
}>();

const emit = defineEmits<{
  save: [data: CreateScheduleData];
  close: [];
}>();

const { t } = useI18n();

// Auth
const authStore = useAuthStore();
const restaurantId = computed(() => authStore.user?.restaurantId || "");

// State
const loading = ref(false);
const error = ref<string | null>(null);
const availableEmployees = ref<AvailableEmployee[]>([]);

// Form Data
interface ScheduleFormData {
  employeeId: UserId | "";
  workDate: string;
  shiftTemplateId: number | "";
  startTime: string;
  endTime: string;
  breakDurationMinutes: number;
  scheduledHours: number;
  notes: string;
  managerNotes: string;
}

const formData = reactive<ScheduleFormData>({
  employeeId: "",
  workDate: "",
  shiftTemplateId: "",
  startTime: "",
  endTime: "",
  breakDurationMinutes: 0,
  scheduledHours: 0,
  notes: "",
  managerNotes: "",
});

// Whoever is already on the shift is not listed as "available" again.
const employeeOptions = computed(() => {
  const list = availableEmployees.value;
  const current = props.schedule;
  if (!current || list.some((emp) => emp.id === current.employeeId)) {
    return list;
  }
  const fullName =
    current.employee?.fullName || current.employeeName || current.employeeId;
  return [{ id: current.employeeId, fullName }, ...list];
});

// Calculated Hours
const calculatedHours = computed(() => {
  if (!formData.startTime || !formData.endTime) return "0.0";

  const [startHour, startMin] = formData.startTime.split(":").map(Number);
  const [endHour, endMin] = formData.endTime.split(":").map(Number);

  let totalMinutes = endHour * 60 + endMin - (startHour * 60 + startMin);

  // Handle overnight shifts
  if (totalMinutes < 0) {
    totalMinutes += 24 * 60;
  }

  // Subtract break time
  totalMinutes -= formData.breakDurationMinutes || 0;

  return (totalMinutes / 60).toFixed(1);
});

// Sync calculated hours to formData
watch(
  calculatedHours,
  (hours) => {
    formData.scheduledHours = parseFloat(hours);
  },
  { immediate: true },
);

// Fetch available employees when date changes
const handleDateChange = async () => {
  if (!formData.workDate) return;

  try {
    loading.value = true;
    error.value = null;

    availableEmployees.value = await schedulingService.getAvailableEmployees(
      restaurantId.value,
      formData.workDate,
      formData.shiftTemplateId || undefined,
    );

    // Reset employee selection if current employee is not available
    if (
      formData.employeeId &&
      !employeeOptions.value.some((emp) => emp.id === formData.employeeId)
    ) {
      formData.employeeId = "";
    }
  } catch (err) {
    console.error("Failed to fetch available employees:", err);
    error.value = t("scheduleForm.loadEmployeesError");
  } finally {
    loading.value = false;
  }
};

// Auto-fill time when template is selected
const handleTemplateChange = () => {
  if (!formData.shiftTemplateId) return;

  const template = props.shiftTemplates.find(
    (t) => t.id === Number(formData.shiftTemplateId),
  );

  if (template) {
    formData.startTime = template.startTime;
    formData.endTime = template.endTime;
    formData.breakDurationMinutes = template.breakDurationMinutes || 0;
  }
};

// Form Validation
const validateForm = (): boolean => {
  error.value = null;

  if (!formData.employeeId) {
    error.value = t("scheduleForm.errorSelectEmployee");
    return false;
  }

  if (!formData.workDate) {
    error.value = t("scheduleForm.errorSelectDate");
    return false;
  }

  if (!formData.startTime || !formData.endTime) {
    error.value = t("scheduleForm.errorSetTime");
    return false;
  }

  if (formData.scheduledHours <= 0) {
    error.value = t("scheduleForm.errorPositiveHours");
    return false;
  }

  return true;
};

// Submit Form. The parent saves, and closes the dialog when that succeeds.
const handleSubmit = () => {
  if (props.saving || !validateForm()) return;

  const scheduleData: CreateScheduleData = {
    employeeId: formData.employeeId,
    workDate: formData.workDate,
    shiftTemplateId: formData.shiftTemplateId
      ? Number(formData.shiftTemplateId)
      : undefined,
    startTime: formData.startTime,
    endTime: formData.endTime,
    breakDurationMinutes: formData.breakDurationMinutes || 0,
    scheduledHours: formData.scheduledHours,
    notes: formData.notes || undefined,
    managerNotes: formData.managerNotes || undefined,
  };

  emit("save", scheduleData);
};

// Initialize form when editing
const initializeForm = () => {
  if (props.schedule) {
    formData.employeeId = props.schedule.employeeId;
    formData.workDate = props.schedule.workDate;
    formData.shiftTemplateId = props.schedule.shiftTemplateId || "";
    formData.startTime = props.schedule.startTime;
    formData.endTime = props.schedule.endTime;
    formData.breakDurationMinutes = props.schedule.breakDurationMinutes || 0;
    formData.scheduledHours = props.schedule.scheduledHours;
    formData.notes = props.schedule.notes || "";
    formData.managerNotes = props.schedule.managerNotes || "";
  } else {
    // Default to today for new schedules
    const today = new Date();
    formData.workDate = toLocalDateStr(today);
  }
};

// Watch for schedule changes
watch(
  () => props.schedule,
  () => {
    initializeForm();
  },
  { immediate: true },
);

// Fetch available employees on mount if date is set
onMounted(() => {
  if (formData.workDate) {
    handleDateChange();
  }
});
</script>
