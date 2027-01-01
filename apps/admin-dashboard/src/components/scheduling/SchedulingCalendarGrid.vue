<template>
  <!-- Phones and tablets: the range as a list, one day after another. -->
  <ul
    v-if="isCompact"
    class="divide-y divide-ios-separator border-t border-ios-separator"
  >
    <li v-for="col in dateColumns" :key="col.dateStr" class="p-4">
      <h3
        class="text-sm font-semibold"
        :class="col.isToday && 'text-primary-600'"
        :aria-current="col.isToday ? 'date' : undefined"
      >
        {{ col.weekday }} {{ col.day }}
      </h3>
      <div
        v-for="template in shiftTemplates"
        :key="template.id"
        class="mt-2 space-y-1"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="min-w-0 truncate text-xs text-ios-secondary">
            {{ template.name }} · {{ template.startTime }}–{{
              template.endTime
            }}
          </p>
          <button
            v-if="template.isActive !== false"
            type="button"
            class="btn-ghost btn-icon"
            :aria-label="addLabel(template, col)"
            @click="emit('cell-click', template.id, col.dateStr)"
          >
            <Plus class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div
          v-for="schedule in getCellSchedules(template.id, col.dateStr)"
          :key="schedule.id"
          class="group/shift flex items-center gap-2 rounded-xl py-1 pl-2.5 pr-1 text-start"
          :style="{ backgroundColor: tint(template) }"
        >
          <span
            class="h-2 w-2 shrink-0 rounded-full"
            :style="{ backgroundColor: dot(template) }"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1">
            <p
              class="truncate text-sm font-medium"
              :title="employeeLabel(schedule)"
            >
              {{ employeeLabel(schedule) }}
            </p>
            <p class="text-xs tabular-nums text-ios-secondary">
              {{ schedule.startTime }}–{{ schedule.endTime }}
            </p>
          </div>
          <button
            type="button"
            class="btn-ghost btn-icon"
            :aria-label="
              t('employees.scheduling.removeShift', {
                name: employeeLabel(schedule),
              })
            "
            @click.stop="emit('remove', schedule.id)"
          >
            <X class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  </ul>

  <div v-else class="ui-table-scroll border-t border-ios-separator">
    <table class="min-w-[50rem] table-fixed">
      <thead>
        <tr>
          <th class="w-32">{{ t("scheduling.columns.shift") }}</th>
          <th
            v-for="col in dateColumns"
            :key="col.dateStr"
            class="!text-center"
            :class="viewMode === 'month' && 'w-36'"
            :aria-current="col.isToday ? 'date' : undefined"
          >
            <span :class="col.isToday && 'text-primary-600'">
              {{ col.weekday }}
            </span>
            <span
              class="mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold"
              :class="
                col.isToday ? 'bg-primary-700 text-white' : 'text-ios-text'
              "
            >
              {{ col.day }}
            </span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="template in shiftTemplates" :key="template.id">
          <th scope="row" class="!whitespace-normal align-top">
            <span class="flex items-center gap-2 text-sm text-ios-text">
              <span
                class="h-2 w-2 shrink-0 rounded-full"
                :style="{ backgroundColor: dot(template) }"
                aria-hidden="true"
              />
              {{ template.name }}
            </span>
            <span class="text-xs font-normal tabular-nums">
              {{ template.startTime }}–{{ template.endTime }}
            </span>
          </th>
          <td
            v-for="col in dateColumns"
            :key="col.dateStr"
            class="group/cell border-l border-ios-separator !p-1.5 !align-top transition-colors"
            :class="isDragOver(template.id, col.dateStr) && 'bg-ios-bg'"
            @dragover.prevent="onDragOver(template.id, col.dateStr)"
            @dragleave="onDragLeave"
            @drop.prevent="onDrop(template.id, col.dateStr, $event)"
            @click="openCell(template, col.dateStr)"
          >
            <div class="flex flex-col gap-1">
              <div
                v-for="schedule in getCellSchedules(template.id, col.dateStr)"
                :key="schedule.id"
                class="group/shift relative flex items-center gap-2 rounded-xl py-1 pl-2.5 pr-2 text-start [@media(hover:none)]:pr-10"
                :style="{ backgroundColor: tint(template) }"
              >
                <span
                  class="h-2 w-2 shrink-0 rounded-full"
                  :style="{ backgroundColor: dot(template) }"
                  aria-hidden="true"
                />
                <div class="min-w-0 flex-1">
                  <p
                    class="truncate text-sm font-medium"
                    :title="employeeLabel(schedule)"
                  >
                    {{ employeeLabel(schedule) }}
                  </p>
                  <p
                    class="whitespace-nowrap text-xs tabular-nums text-ios-secondary"
                  >
                    {{ schedule.startTime }}–{{ schedule.endTime }}
                  </p>
                </div>
                <button
                  type="button"
                  class="btn-ghost btn-icon btn-sm !absolute right-0 top-1 bg-white opacity-0 focus-visible:opacity-100 group-hover/shift:opacity-100 [@media(hover:none)]:opacity-100"
                  :aria-label="
                    t('employees.scheduling.removeShift', {
                      name: employeeLabel(schedule),
                    })
                  "
                  @click.stop="emit('remove', schedule.id)"
                >
                  <X class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <button
                v-if="template.isActive !== false"
                type="button"
                class="flex w-full justify-center rounded-xl text-ios-secondary opacity-0 transition-opacity hover:bg-ios-bg focus-visible:opacity-100 group-hover/cell:opacity-100 [@media(hover:none)]:opacity-100"
                :aria-label="addLabel(template, col)"
                @click.stop="emit('cell-click', template.id, col.dateStr)"
              >
                <Plus class="my-3 h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "@/i18n";
import { X, Plus } from "@lucide/vue";
import {
  chartSeriesColor,
  withAlpha,
} from "@makanmasak/shared/utils/chart-palette";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import type { ShiftTemplate, EmployeeSchedule } from "@/types/scheduling";
import type { UserId } from "@/types/api-user";
import { toLocalDateStr } from "@/utils/dateUtils";

const { t } = useI18n();
const isCompact = useIsCompactViewport();

// A template's colour is data; it shows as a dot and a light tint under ink.
const dot = (template: ShiftTemplate) =>
  template.colorCode || chartSeriesColor(0);
const tint = (template: ShiftTemplate) => withAlpha(dot(template), 0.14);
const addLabel = (
  template: ShiftTemplate,
  col: { weekday: string; day: number },
) => `${t("a11y.addShift")} ${template.name} ${col.weekday} ${col.day}`;

/**
 * A past shift still names whoever worked it, including someone who has since
 * left -- the roster hides them, the history does not. Without the marker the
 * cell reads as though they are still on staff (#337).
 */
function employeeLabel(schedule: EmployeeSchedule): string {
  const name = schedule.employee?.fullName || schedule.employeeName || "";
  if (!name || !schedule.employee?.isArchived) return name;
  return `${name}（${t("users.roster.archived")}）`;
}

const openCell = (template: ShiftTemplate, dateStr: string) => {
  if (template.isActive !== false) emit("cell-click", template.id, dateStr);
};

const props = defineProps<{
  schedules: EmployeeSchedule[];
  shiftTemplates: ShiftTemplate[];
  dateRange: { start: Date; end: Date };
  viewMode: "week" | "month";
}>();

const emit = defineEmits<{
  (e: "assign", templateId: number, date: string, employeeId: UserId): void;
  (e: "remove", scheduleId: number): void;
  (e: "cell-click", templateId: number, date: string): void;
}>();

// --- Date columns ---
const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const dateColumns = computed(() => {
  const cols: Array<{
    dateStr: string;
    weekday: string;
    day: number;
    isToday: boolean;
  }> = [];
  const todayStr = toLocalDateStr(new Date());
  const cursor = new Date(props.dateRange.start);
  cursor.setHours(0, 0, 0, 0);
  const end = new Date(props.dateRange.end);
  end.setHours(23, 59, 59, 999);

  while (cursor <= end) {
    const dateStr = toLocalDateStr(cursor);
    cols.push({
      dateStr,
      weekday: t(`weekdays.short.${WEEKDAYS[cursor.getDay()]}`),
      day: cursor.getDate(),
      isToday: dateStr === todayStr,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  return cols;
});

// --- Cell data ---
const scheduleIndex = computed(() => {
  const idx = new Map<string, EmployeeSchedule[]>();
  for (const s of props.schedules) {
    const key = `${s.shiftTemplateId}::${s.workDate}`;
    if (!idx.has(key)) idx.set(key, []);
    idx.get(key)!.push(s);
  }
  return idx;
});

function getCellSchedules(
  templateId: number,
  dateStr: string,
): EmployeeSchedule[] {
  return scheduleIndex.value.get(`${templateId}::${dateStr}`) ?? [];
}

// --- Drag and drop ---
const dragOverCell = ref<{ templateId: number; dateStr: string } | null>(null);

function isDragOver(templateId: number, dateStr: string): boolean {
  return (
    dragOverCell.value?.templateId === templateId &&
    dragOverCell.value?.dateStr === dateStr
  );
}

function onDragOver(templateId: number, dateStr: string) {
  dragOverCell.value = { templateId, dateStr };
}

function onDragLeave() {
  dragOverCell.value = null;
}

function onDrop(templateId: number, dateStr: string, event: DragEvent) {
  dragOverCell.value = null;
  const employeeIdStr = event.dataTransfer?.getData("employeeId");
  const template = props.shiftTemplates.find((row) => row.id === templateId);
  if (!employeeIdStr || template?.isActive === false) return;
  emit("assign", templateId, dateStr, employeeIdStr);
}
</script>
