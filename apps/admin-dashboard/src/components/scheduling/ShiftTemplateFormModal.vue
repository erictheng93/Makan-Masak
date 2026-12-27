<template>
  <AppDialog
    :open="modelValue"
    :title="isEditing ? t('shiftTemplates.edit') : t('shiftTemplates.create')"
    size="lg"
    form
    persistent
    @close="closeModal"
    @submit="handleSubmit"
  >
    <div class="grid gap-4 sm:grid-cols-2">
      <div>
        <label class="label" for="shift-template-name">{{
          t("shiftTemplates.form.name")
        }}</label>
        <input
          id="shift-template-name"
          v-model="form.name"
          class="input"
          type="text"
          maxlength="100"
          required
          autofocus
          :placeholder="t('shiftTemplates.form.namePlaceholder')"
        />
      </div>
      <div>
        <label class="label" for="shift-template-type">{{
          t("shiftTemplates.form.shiftType")
        }}</label>
        <select id="shift-template-type" v-model="form.shiftType" class="input">
          <option
            v-for="type in ['regular', 'split', 'overnight']"
            :key="type"
            :value="type"
          >
            {{ t(`shiftTemplates.shiftTypes.${type}`) }}
          </option>
        </select>
      </div>
      <div>
        <label class="label" for="shift-template-start">{{
          t("shiftTemplates.form.startTime")
        }}</label>
        <input
          id="shift-template-start"
          v-model="form.startTime"
          class="input"
          type="time"
          required
        />
      </div>
      <div>
        <label class="label" for="shift-template-end">{{
          t("shiftTemplates.form.endTime")
        }}</label>
        <input
          id="shift-template-end"
          v-model="form.endTime"
          class="input"
          type="time"
          required
        />
      </div>

      <label class="flex items-center justify-between gap-3 sm:col-span-2">
        <span class="text-sm font-medium">
          {{ t("shiftTemplates.form.includeBreak") }}
        </span>
        <input
          v-model="form.isSplitShift"
          type="checkbox"
          role="switch"
          class="ui-switch"
        />
      </label>
      <template v-if="form.isSplitShift">
        <div>
          <label class="label" for="shift-template-break-start">{{
            t("shiftTemplates.form.breakStart")
          }}</label>
          <input
            id="shift-template-break-start"
            v-model="form.breakStartTime"
            class="input"
            type="time"
          />
        </div>
        <div>
          <label class="label" for="shift-template-break-end">{{
            t("shiftTemplates.form.breakEnd")
          }}</label>
          <input
            id="shift-template-break-end"
            v-model="form.breakEndTime"
            class="input"
            type="time"
          />
        </div>
      </template>
      <p class="text-xs text-ios-secondary sm:col-span-2">
        {{ t("shiftTemplates.form.estimatedHours") }}: {{ calculatedHours }}
        {{ t("shiftTemplates.form.hoursUnit") }}
      </p>

      <div>
        <label class="label" for="shift-template-min">{{
          t("shiftTemplates.form.minEmployees")
        }}</label>
        <input
          id="shift-template-min"
          v-model.number="form.minEmployees"
          class="input"
          type="number"
          min="1"
          max="50"
          required
        />
      </div>
      <div>
        <label class="label" for="shift-template-max">{{
          t("shiftTemplates.form.maxEmployees")
        }}</label>
        <input
          id="shift-template-max"
          v-model.number="form.maxEmployees"
          class="input"
          type="number"
          min="1"
          max="50"
          required
        />
      </div>

      <fieldset class="sm:col-span-2">
        <legend class="label">
          {{ t("shiftTemplates.sections.applicableDays") }}
        </legend>
        <div class="flex flex-wrap gap-2">
          <label
            v-for="(day, index) in weekdays"
            :key="index"
            class="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-ios-bg text-sm font-medium has-[:checked]:bg-primary-700 has-[:checked]:text-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary-600"
          >
            <input
              v-model="applicableDaysArray"
              type="checkbox"
              class="sr-only"
              :value="index"
            />
            {{ day }}
          </label>
        </div>
      </fieldset>

      <div>
        <label class="label" for="shift-template-rate">{{
          t("shiftTemplates.form.hourlyRate")
        }}</label>
        <input
          id="shift-template-rate"
          v-model.number="form.hourlyRate"
          class="input"
          type="number"
          min="0"
          step="1"
        />
      </div>
      <div>
        <label class="label" for="shift-template-overtime">{{
          t("shiftTemplates.form.overtimeMultiplier")
        }}</label>
        <select
          id="shift-template-overtime"
          v-model.number="form.overtimeMultiplier"
          class="input"
        >
          <option
            v-for="option in overtimeOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>
      </div>

      <ShiftColorField
        :key="template?.id ?? 'new'"
        v-model="form.colorCode"
        class="sm:col-span-2"
      />
      <div>
        <label class="label" for="shift-template-icon">{{
          t("shiftTemplates.form.icon")
        }}</label>
        <input
          id="shift-template-icon"
          v-model="form.icon"
          class="input"
          type="text"
          maxlength="50"
        />
      </div>

      <div class="sm:col-span-2">
        <label class="label" for="shift-template-description">
          {{ t("shiftTemplates.form.description") }}
        </label>
        <textarea
          id="shift-template-description"
          v-model="form.description"
          class="input"
          rows="2"
          maxlength="500"
          :placeholder="t('shiftTemplates.form.descriptionPlaceholder')"
        />
      </div>

      <label class="flex items-center justify-between gap-3 sm:col-span-2">
        <span class="text-sm font-medium">
          {{ t("shiftTemplates.form.isActive") }}
        </span>
        <input
          v-model="form.isActive"
          type="checkbox"
          role="switch"
          class="ui-switch"
        />
      </label>

      <p v-if="error" role="alert" class="ui-field-error sm:col-span-2">
        {{ error }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="closeModal">
        {{ t("common.cancel") }}
      </button>
      <button type="submit" class="btn-primary" :disabled="saving">
        {{
          saving
            ? t("common.saving")
            : isEditing
              ? t("common.save")
              : t("common.add")
        }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useI18n } from "@/i18n";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { chartSeriesColor } from "@makanmasak/shared/utils/chart-palette";
import ShiftColorField from "./ShiftColorField.vue";
import type {
  CreateShiftTemplateData,
  ShiftTemplate,
} from "@/types/scheduling";

const { t } = useI18n();

interface Props {
  modelValue: boolean;
  template?: ShiftTemplate | null;
  restaurantId: string;
  saving?: boolean;
}

const props = defineProps<Props>();

export type ShiftTemplateSaveData = CreateShiftTemplateData & {
  restaurantId: string;
  isActive: boolean;
};

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  save: [data: ShiftTemplateSaveData];
}>();

// State
const error = ref<string | null>(null);
const weekdays = computed(() => [
  t("weekdays.mini.sunday"),
  t("weekdays.mini.monday"),
  t("weekdays.mini.tuesday"),
  t("weekdays.mini.wednesday"),
  t("weekdays.mini.thursday"),
  t("weekdays.mini.friday"),
  t("weekdays.mini.saturday"),
]);

// Form data
const defaultForm = () => ({
  name: "",
  description: "",
  shiftType: "regular" as "regular" | "split" | "overnight",
  startTime: "09:00",
  endTime: "18:00",
  isSplitShift: false,
  breakStartTime: "",
  breakEndTime: "",
  minEmployees: 1,
  maxEmployees: 5,
  hourlyRate: null as number | null,
  overtimeMultiplier: 1.5,
  colorCode: chartSeriesColor(0),
  icon: "",
  isActive: true,
});

const form = ref(defaultForm());
const applicableDaysArray = ref<number[]>([1, 2, 3, 4, 5]); // Mon-Fri by default

// Computed
const isEditing = computed(() => !!props.template);

// The default (1.5) and any saved value stay selectable.
const overtimeOptions = computed(() => {
  const named: Array<[number, string]> = [
    [1, "normal"],
    [1.34, "weekday"],
    [1.67, "restDay"],
    [2, "holiday"],
  ];
  const options = named.map(([value, key]) => ({
    value,
    label: `${value}x (${t(`shiftTemplates.overtime.${key}`)})`,
  }));
  for (const value of [1.5, form.value.overtimeMultiplier]) {
    if (!options.some((option) => option.value === value)) {
      options.push({ value, label: `${value}x` });
    }
  }
  return options.sort((a, b) => a.value - b.value);
});

const calculatedHours = computed(() => {
  const { startTime, endTime, isSplitShift, breakStartTime, breakEndTime } =
    form.value;

  if (!startTime || !endTime) return "0.0";

  const start = timeToMinutes(startTime);
  let end = timeToMinutes(endTime);

  // Handle overnight shifts
  if (end <= start) {
    end += 24 * 60;
  }

  let totalMinutes = end - start;

  // Subtract break time if applicable
  if (isSplitShift && breakStartTime && breakEndTime) {
    const breakStart = timeToMinutes(breakStartTime);
    const breakEnd = timeToMinutes(breakEndTime);
    const breakMinutes = breakEnd > breakStart ? breakEnd - breakStart : 0;
    totalMinutes -= breakMinutes;
  }

  return (totalMinutes / 60).toFixed(1);
});

const isFormValid = computed(() => {
  return (
    form.value.name &&
    form.value.startTime &&
    form.value.endTime &&
    form.value.minEmployees > 0 &&
    form.value.maxEmployees >= form.value.minEmployees &&
    applicableDaysArray.value.length > 0
  );
});

// Methods
const timeToMinutes = (time: string): number => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const closeModal = () => {
  emit("update:modelValue", false);
  error.value = null;
};

const resetForm = () => {
  if (props.template) {
    // Load existing template data
    form.value = {
      name: props.template.name,
      description: props.template.description || "",
      shiftType: props.template.shiftType,
      startTime: props.template.startTime,
      endTime: props.template.endTime,
      isSplitShift: props.template.isSplitShift,
      breakStartTime: props.template.breakStartTime || "",
      breakEndTime: props.template.breakEndTime || "",
      minEmployees: props.template.minEmployees,
      maxEmployees: props.template.maxEmployees,
      hourlyRate: props.template.hourlyRate,
      overtimeMultiplier: props.template.overtimeMultiplier,
      colorCode: props.template.colorCode,
      icon: props.template.icon || "",
      isActive: props.template.isActive,
    };

    // Parse applicable days
    try {
      const days = JSON.parse(props.template.applicableDays || "[]");
      applicableDaysArray.value = Array.isArray(days) ? days : [];
    } catch {
      applicableDaysArray.value = [1, 2, 3, 4, 5];
    }
  } else {
    form.value = defaultForm();
    applicableDaysArray.value = [1, 2, 3, 4, 5];
  }
};

const handleSubmit = () => {
  if (props.saving) return;
  error.value = null;

  if (!isFormValid.value) {
    error.value = t("common.fillRequired");
    return;
  }

  if (form.value.minEmployees > form.value.maxEmployees) {
    error.value = t("shiftTemplates.errors.minExceedsMax");
    return;
  }

  if (applicableDaysArray.value.length === 0) {
    error.value = t("shiftTemplates.errors.noDaysSelected");
    return;
  }

  const submitData = {
    restaurantId: props.restaurantId,
    ...form.value,
    hourlyRate: form.value.hourlyRate ?? undefined,
    durationMinutes: Math.round(parseFloat(calculatedHours.value) * 60),
    breakDurationMinutes:
      form.value.isSplitShift &&
      form.value.breakStartTime &&
      form.value.breakEndTime
        ? Math.abs(
            timeToMinutes(form.value.breakEndTime) -
              timeToMinutes(form.value.breakStartTime),
          )
        : 0,
    applicableDays: JSON.stringify(applicableDaysArray.value.sort()),
    sortOrder: 0,
  };

  // The parent closes the dialog once the save has succeeded.
  emit("save", submitData);
};

// Watch for modal open/close
watch(
  () => props.modelValue,
  (newValue) => {
    if (newValue) {
      resetForm();
    }
  },
  { immediate: true },
);
</script>
