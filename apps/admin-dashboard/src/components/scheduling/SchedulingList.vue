<template>
  <section class="ui-panel">
    <div class="ui-toolbar p-4">
      <div class="relative min-w-60 flex-1">
        <MagnifyingGlassIcon
          class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
          aria-hidden="true"
        />
        <input
          v-model="searchQuery"
          type="search"
          :placeholder="t('scheduling.filters.searchEmployee')"
          :aria-label="t('scheduling.filters.searchEmployee')"
          class="w-full pl-10"
        />
      </div>
      <div class="flex gap-2 max-sm:w-full">
        <input
          v-model="startDate"
          type="date"
          class="min-w-0 flex-1"
          :aria-label="t('scheduling.filters.startDate')"
        />
        <input
          v-model="endDate"
          type="date"
          class="min-w-0 flex-1"
          :aria-label="t('scheduling.filters.endDate')"
        />
      </div>
      <select
        v-model="statusFilter"
        :aria-label="t('scheduling.filters.status')"
      >
        <option value="">{{ t("scheduling.filters.allStatus") }}</option>
        <option
          v-for="status in Object.keys(STATUS_BADGE)"
          :key="status"
          :value="status"
        >
          {{ getStatusLabel(status) }}
        </option>
      </select>
      <button
        v-if="selectedItems.length"
        type="button"
        class="btn-secondary"
        @click="batchExport"
      >
        {{ t("scheduling.batch.exportSelected") }} ({{ selectedItems.length }})
      </button>
      <button type="button" class="btn-secondary" @click="handleExport">
        <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("scheduling.exportReport") }}
      </button>
    </div>

    <div
      v-if="loading && !schedules.length"
      class="space-y-3 p-4 pt-0"
      role="status"
      :aria-label="t('scheduling.loadingList')"
    >
      <div v-for="n in 5" :key="n" class="ui-skeleton h-12" />
    </div>

    <div v-else-if="!filteredSchedules.length" class="ui-empty-state">
      <CalendarIcon aria-hidden="true" />
      <h2>{{ t("scheduling.noData") }}</h2>
      <p>{{ t("scheduling.noDataHint") }}</p>
      <button
        v-if="hasFilters"
        type="button"
        class="btn-secondary mt-2"
        @click="clearFilters"
      >
        {{ t("orders.filter.clear") }}
      </button>
    </div>

    <ul
      v-else-if="isCompact"
      class="divide-y divide-ios-separator border-t border-ios-separator"
    >
      <li v-for="schedule in paginatedSchedules" :key="schedule.id" class="p-4">
        <div class="flex items-center justify-between gap-3">
          <p class="min-w-0 truncate text-sm font-semibold">
            {{ nameOf(schedule) }}
          </p>
          <span :class="STATUS_BADGE[schedule.status] ?? 'badge'">
            {{ getStatusLabel(schedule.status) }}
          </span>
        </div>
        <p class="text-sm tabular-nums">
          {{ formatDate(schedule.workDate) }} · {{ schedule.startTime }}–{{
            schedule.endTime
          }}
        </p>
        <p class="text-xs tabular-nums text-ios-secondary">
          <template v-if="schedule.shiftTemplate">
            {{ schedule.shiftTemplate.name }} ·
          </template>
          {{ schedule.scheduledHours }} {{ t("scheduling.hoursUnit") }}
          <template v-if="schedule.clockInTime">
            · {{ formatClockTime(schedule.clockInTime) }}–{{
              formatClockTime(schedule.clockOutTime)
            }}
          </template>
        </p>
        <div class="mt-2 flex gap-2">
          <button
            type="button"
            class="btn-secondary btn-sm flex-1"
            @click="emit('edit', schedule)"
          >
            {{ t("common.edit") }}
          </button>
          <button
            type="button"
            class="btn-ghost btn-sm text-ios-red"
            @click="emit('delete', schedule)"
          >
            {{ t("common.delete") }}
          </button>
        </div>
      </li>
    </ul>

    <div v-else class="ui-table-scroll border-t border-ios-separator">
      <table>
        <thead>
          <tr>
            <th class="w-10">
              <input
                type="checkbox"
                :checked="isAllSelected"
                :aria-label="t('scheduling.batch.exportSelected')"
                @change="toggleSelectAll"
              />
            </th>
            <th
              v-for="column in COLUMNS"
              :key="column.key"
              :class="column.end && '!text-end'"
              :aria-sort="
                column.sort && sortBy === column.sort
                  ? sortOrder === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : undefined
              "
            >
              <button
                v-if="column.sort"
                type="button"
                class="inline-flex items-center gap-1"
                @click="toggleSort(column.sort)"
              >
                {{ t(`scheduling.columns.${column.key}`) }}
                <component
                  :is="sortOrder === 'asc' ? ChevronUpIcon : ChevronDownIcon"
                  v-if="sortBy === column.sort"
                  class="h-4 w-4"
                  aria-hidden="true"
                />
              </button>
              <template v-else>
                {{ t(`scheduling.columns.${column.key}`) }}
              </template>
            </th>
            <th>
              <span class="sr-only">{{ t("common.actions") }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="schedule in paginatedSchedules" :key="schedule.id">
            <td>
              <input
                type="checkbox"
                :checked="isSelected(schedule.id)"
                :aria-label="`${nameOf(schedule)} ${formatDate(schedule.workDate)}`"
                @change="toggleSelect(schedule.id)"
              />
            </td>
            <td class="whitespace-nowrap">
              {{ formatDate(schedule.workDate) }}
            </td>
            <td class="max-w-40 truncate font-medium">
              {{ nameOf(schedule) }}
            </td>
            <td class="whitespace-nowrap">
              <span
                v-if="schedule.shiftTemplate"
                class="inline-flex items-center gap-2"
              >
                <span
                  class="h-2 w-2 rounded-full"
                  :style="{
                    backgroundColor: schedule.shiftTemplate.colorCode,
                  }"
                  aria-hidden="true"
                />
                {{ schedule.shiftTemplate.name }}
              </span>
              <span v-else class="text-ios-secondary">—</span>
            </td>
            <td class="whitespace-nowrap">
              {{ schedule.startTime }}–{{ schedule.endTime }}
            </td>
            <td class="!text-end">{{ schedule.scheduledHours }}</td>
            <td class="whitespace-nowrap text-ios-secondary">
              {{ formatClockTime(schedule.clockInTime) }}
            </td>
            <td class="whitespace-nowrap text-ios-secondary">
              {{ formatClockTime(schedule.clockOutTime) }}
            </td>
            <td class="!text-end">
              {{
                schedule.actualHours != null
                  ? Math.round(schedule.actualHours * 10) / 10
                  : "—"
              }}
            </td>
            <td>
              <span :class="STATUS_BADGE[schedule.status] ?? 'badge'">
                {{ getStatusLabel(schedule.status) }}
              </span>
            </td>
            <td>
              <div class="flex justify-end gap-1">
                <button
                  type="button"
                  class="btn-ghost btn-icon"
                  :aria-label="t('common.edit')"
                  @click="emit('edit', schedule)"
                >
                  <PencilIcon class="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="btn-ghost btn-icon text-ios-red"
                  :aria-label="t('common.delete')"
                  @click="emit('delete', schedule)"
                >
                  <TrashIcon class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <ListPagination
      class="border-t border-ios-separator"
      :page="currentPage"
      :pages="totalPages"
      :total="filteredSchedules.length"
      @change="currentPage = $event"
    />
  </section>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { ref, computed, watch } from "vue";
import { useI18n } from "@/i18n";
import { useToast } from "vue-toastification";
import { useDateFormatter } from "@/composables/useDateFormatter";
import type { EmployeeSchedule } from "@/types/scheduling";
import { toCsv } from "@/utils/csv";
import ListPagination from "@/components/common/ListPagination.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";

const { t } = useI18n();
const toast = useToast();
const { formatTime } = useDateFormatter();
const isCompact = useIsCompactViewport();
import {
  MagnifyingGlassIcon,
  CalendarIcon,
  ArrowDownTrayIcon,
  PencilIcon,
  TrashIcon,
  ChevronUpIcon,
  ChevronDownIcon,
} from "@heroicons/vue/24/outline";

interface Props {
  schedules: EmployeeSchedule[];
  loading?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  loading: false,
});

const emit = defineEmits<{
  (e: "edit", schedule: EmployeeSchedule): void;
  (e: "delete", schedule: EmployeeSchedule): void;
}>();

// State
const searchQuery = ref("");
const statusFilter = ref("");
const startDate = ref("");
const endDate = ref("");
const selectedItems = ref<number[]>([]);

// Sorting
const sortBy = ref<"workDate" | "employeeName" | "scheduledHours">("workDate");
const sortOrder = ref<"asc" | "desc">("desc");

// Pagination
const currentPage = ref(1);
const PAGE_SIZE = 20;

type SortField = "workDate" | "employeeName" | "scheduledHours";
const COLUMNS: Array<{ key: string; sort?: SortField; end?: boolean }> = [
  { key: "date", sort: "workDate" },
  { key: "employee", sort: "employeeName" },
  { key: "shift" },
  { key: "time" },
  { key: "hours", sort: "scheduledHours", end: true },
  { key: "clockIn" },
  { key: "clockOut" },
  { key: "actualHours", end: true },
  { key: "status" },
];
const STATUS_BADGE: Record<string, string> = {
  scheduled: "badge badge-info",
  confirmed: "badge badge-success",
  completed: "badge",
  cancelled: "badge badge-danger",
  no_show: "badge badge-warning",
};

const nameOf = (schedule: EmployeeSchedule) =>
  schedule.employee?.fullName || schedule.employeeName || "";

const hasFilters = computed(() =>
  Boolean(
    searchQuery.value || statusFilter.value || startDate.value || endDate.value,
  ),
);
const clearFilters = () => {
  searchQuery.value = "";
  statusFilter.value = "";
  startDate.value = "";
  endDate.value = "";
};

// Computed - Filtered and Sorted
const filteredSchedules = computed(() => {
  let result = props.schedules;

  // Search filter
  if (searchQuery.value) {
    const query = searchQuery.value.toLowerCase();
    result = result.filter((s) => nameOf(s).toLowerCase().includes(query));
  }

  // Status filter
  if (statusFilter.value) {
    result = result.filter((s) => s.status === statusFilter.value);
  }

  // Date range filter
  if (startDate.value) {
    result = result.filter(
      (s) => new Date(s.workDate) >= new Date(startDate.value),
    );
  }
  if (endDate.value) {
    result = result.filter(
      (s) => new Date(s.workDate) <= new Date(endDate.value),
    );
  }

  // Sorting
  return [...result].sort((a, b) => {
    let compareValue = 0;

    if (sortBy.value === "workDate") {
      compareValue =
        new Date(a.workDate).getTime() - new Date(b.workDate).getTime();
    } else if (sortBy.value === "employeeName") {
      compareValue = nameOf(a).localeCompare(nameOf(b));
    } else if (sortBy.value === "scheduledHours") {
      compareValue = (a.scheduledHours || 0) - (b.scheduledHours || 0);
    }

    return sortOrder.value === "asc" ? compareValue : -compareValue;
  });
});

// Computed - Pagination
const totalPages = computed(() =>
  Math.max(1, Math.ceil(filteredSchedules.value.length / PAGE_SIZE)),
);
const paginatedSchedules = computed(() => {
  const start = (currentPage.value - 1) * PAGE_SIZE;
  return filteredSchedules.value.slice(start, start + PAGE_SIZE);
});
// A delete can empty the last page.
watch(totalPages, (pages) => {
  currentPage.value = Math.min(currentPage.value, pages);
});

// Computed - Selection
const isAllSelected = computed(() => {
  return (
    paginatedSchedules.value.length > 0 &&
    paginatedSchedules.value.every((s) => selectedItems.value.includes(s.id))
  );
});

// Watch - Reset page when filters change
watch([searchQuery, statusFilter, startDate, endDate], () => {
  currentPage.value = 1;
});

// Methods - Sorting
const toggleSort = (field: SortField) => {
  if (sortBy.value === field) {
    sortOrder.value = sortOrder.value === "asc" ? "desc" : "asc";
  } else {
    sortBy.value = field;
    sortOrder.value = "asc";
  }
};

// Methods - Selection
const toggleSelect = (id: number) => {
  const index = selectedItems.value.indexOf(id);
  if (index > -1) {
    selectedItems.value.splice(index, 1);
  } else {
    selectedItems.value.push(id);
  }
};

const toggleSelectAll = () => {
  if (isAllSelected.value) {
    const currentPageIds = paginatedSchedules.value.map((s) => s.id);
    selectedItems.value = selectedItems.value.filter(
      (id) => !currentPageIds.includes(id),
    );
  } else {
    const currentPageIds = paginatedSchedules.value.map((s) => s.id);
    const newIds = currentPageIds.filter(
      (id) => !selectedItems.value.includes(id),
    );
    selectedItems.value.push(...newIds);
  }
};

const isSelected = (id: number): boolean => {
  return selectedItems.value.includes(id);
};

// Methods - Export selected
const batchExport = () => {
  if (selectedItems.value.length === 0) return;

  const selectedSchedules = props.schedules.filter((s) =>
    selectedItems.value.includes(s.id),
  );
  exportToCSV(
    selectedSchedules,
    `${t("scheduling.exportFilename")}_${t("scheduling.exportSelected")}_${toLocalDateStr(new Date())}.csv`,
  );
};

// Methods - Export
const handleExport = () => {
  exportToCSV(
    filteredSchedules.value,
    `${t("scheduling.exportFilename")}_${toLocalDateStr(new Date())}.csv`,
  );
};

const exportToCSV = (data: EmployeeSchedule[], filename: string) => {
  if (data.length === 0) {
    toast.warning(t("scheduling.noExportData"));
    return;
  }

  const headers = [
    t("scheduling.columns.date"),
    t("scheduling.columns.weekday"),
    t("scheduling.columns.employee"),
    t("scheduling.columns.shift"),
    t("scheduling.columns.startTime"),
    t("scheduling.columns.endTime"),
    t("scheduling.columns.hours"),
    t("scheduling.columns.status"),
  ];
  const rows = data.map((schedule) => {
    const date = new Date(schedule.workDate);
    const dayNames = [
      t("weekdays.mini.sunday"),
      t("weekdays.mini.monday"),
      t("weekdays.mini.tuesday"),
      t("weekdays.mini.wednesday"),
      t("weekdays.mini.thursday"),
      t("weekdays.mini.friday"),
      t("weekdays.mini.saturday"),
    ];

    return [
      schedule.workDate,
      dayNames[date.getDay()],
      nameOf(schedule),
      schedule.shiftTemplate?.name || "-",
      schedule.startTime,
      schedule.endTime,
      schedule.scheduledHours?.toString() || "0",
      getStatusLabel(schedule.status),
    ];
  });

  const csvContent = toCsv([headers, ...rows]);

  const bom = "\uFEFF";
  const blob = new Blob([bom + csvContent], {
    type: "text/csv;charset=utf-8;",
  });

  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

// Methods - Formatting
const formatDate = (dateStr: string): string => {
  const date = new Date(dateStr);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const dayNames = [
    t("weekdays.mini.sunday"),
    t("weekdays.mini.monday"),
    t("weekdays.mini.tuesday"),
    t("weekdays.mini.wednesday"),
    t("weekdays.mini.thursday"),
    t("weekdays.mini.friday"),
    t("weekdays.mini.saturday"),
  ];
  const weekday = dayNames[date.getDay()];
  return `${month}/${day} (${weekday})`;
};

const getStatusLabel = (status: string): string => {
  const key = `status.${status}`;
  const translated = t(key);
  return translated !== key ? translated : status;
};

const formatClockTime = (timeStr: string | null | undefined): string => {
  if (!timeStr) return "—";
  try {
    const date = new Date(timeStr);
    if (isNaN(date.getTime())) return "—";
    // Pass the Date through — formatTime treats a string as an "HH:mm"
    // time-of-day, not an ISO datetime.
    return formatTime(date);
  } catch {
    return "—";
  }
};
</script>
