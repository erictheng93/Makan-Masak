<template>
  <section class="ui-panel w-full max-w-lg p-4 sm:p-6">
    <slot />

    <div
      v-if="loading && !todaySchedule"
      class="space-y-3"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div class="ui-skeleton h-6 w-1/2" />
      <div class="ui-skeleton h-12" />
      <div class="ui-skeleton h-[52px]" />
    </div>

    <div
      v-else-if="loadError"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <p class="text-sm text-ios-red">{{ t("clockInOut.loadError") }}</p>
      <button type="button" class="btn-secondary" @click="fetchTodaySchedule">
        {{ t("common.retry") }}
      </button>
    </div>

    <div v-else-if="!todaySchedule" class="ui-empty-state">
      <CalendarOff aria-hidden="true" />
      <h2>{{ t("clockInOut.noSchedule") }}</h2>
      <p>{{ t("clockInOut.noScheduleHint") }}</p>
    </div>

    <template v-else>
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs text-ios-secondary">
            {{ t("clockInOut.today") }}
            {{ formatDate(todaySchedule.workDate) }}
          </p>
          <p class="text-base font-semibold tabular-nums">
            {{ todaySchedule.startTime }} - {{ todaySchedule.endTime }}
          </p>
          <p class="text-xs text-ios-secondary">
            <template v-if="todaySchedule.shiftTemplate">
              {{ todaySchedule.shiftTemplate.name }} ·
            </template>
            {{ t("clockInOut.estimatedHours") }}
            {{ todaySchedule.scheduledHours }} {{ t("clockInOut.hoursUnit") }}
          </p>
        </div>
        <span :class="scheduleStatusBadge(todaySchedule.status)">
          {{ scheduleStatusText(todaySchedule.status, t) }}
        </span>
      </div>

      <p class="my-6 text-center text-5xl font-semibold tabular-nums">
        {{ currentTime }}
      </p>

      <form
        v-if="pendingAction"
        class="space-y-3"
        @submit.prevent="confirmClock"
      >
        <div>
          <label class="label" for="clock-notes">
            {{ t("clockInOut.notesLabel") }}
          </label>
          <textarea
            id="clock-notes"
            v-model="notes"
            class="w-full"
            :placeholder="t('clockInOut.notesPlaceholder')"
            rows="2"
            maxlength="200"
          />
        </div>
        <div class="flex gap-2">
          <button
            type="button"
            class="btn-secondary btn-lg"
            data-testid="clock-notes-cancel"
            :disabled="saving"
            @click="cancelNotes"
          >
            {{ t("common.cancel") }}
          </button>
          <button
            type="submit"
            class="btn-primary btn-lg flex-1"
            data-testid="clock-notes-confirm"
            :disabled="saving"
          >
            {{
              saving
                ? t("clockInOut.processing")
                : pendingAction === "clock-in"
                  ? t("clockInOut.clockIn")
                  : t("clockInOut.clockOut")
            }}
          </button>
        </div>
      </form>

      <button
        v-else-if="!todaySchedule.clockInTime"
        type="button"
        class="btn-primary btn-lg w-full"
        data-testid="clock-in-button"
        @click="pendingAction = 'clock-in'"
      >
        <LogIn class="h-5 w-5" aria-hidden="true" />
        {{ t("clockInOut.clockIn") }}
      </button>
      <button
        v-else-if="!todaySchedule.clockOutTime"
        type="button"
        class="btn-primary btn-lg w-full"
        data-testid="clock-out-button"
        @click="pendingAction = 'clock-out'"
      >
        <LogOut class="h-5 w-5" aria-hidden="true" />
        {{ t("clockInOut.clockOut") }}
      </button>
      <p
        v-else
        class="flex items-center justify-center gap-2 text-sm font-semibold text-ios-green"
        data-testid="shift-completed"
      >
        <CheckCircle2 class="h-5 w-5" aria-hidden="true" />
        {{ t("clockInOut.shiftCompleted") }}
      </p>

      <dl
        v-if="todaySchedule.clockInTime || todaySchedule.clockOutTime"
        class="mt-4 divide-y divide-ios-separator text-sm"
      >
        <div v-if="todaySchedule.clockInTime" class="flex justify-between py-2">
          <dt class="text-ios-secondary">{{ t("clockInOut.clockInTime") }}</dt>
          <dd class="tabular-nums" data-testid="clock-in-time">
            {{ formatClockTime(todaySchedule.clockInTime) }}
          </dd>
        </div>
        <div
          v-if="todaySchedule.clockOutTime"
          class="flex justify-between py-2"
        >
          <dt class="text-ios-secondary">{{ t("clockInOut.clockOutTime") }}</dt>
          <dd class="tabular-nums" data-testid="clock-out-time">
            {{ formatClockTime(todaySchedule.clockOutTime) }}
          </dd>
        </div>
        <div v-if="todaySchedule.actualHours" class="flex justify-between py-2">
          <dt class="text-ios-secondary">{{ t("clockInOut.actualHours") }}</dt>
          <dd class="tabular-nums">
            {{ todaySchedule.actualHours.toFixed(1) }}
            {{ t("clockInOut.hoursUnit") }}
          </dd>
        </div>
      </dl>
    </template>

    <div v-if="recentRecords.length > 0" class="mt-6">
      <h2 class="text-base font-semibold">
        {{ t("clockInOut.recentRecords") }}
      </h2>
      <ul class="mt-2 divide-y divide-ios-separator text-sm tabular-nums">
        <li
          v-for="record in recentRecords"
          :key="record.id"
          class="flex flex-wrap justify-between gap-x-3 py-2"
        >
          <span>{{ formatDate(record.workDate) }}</span>
          <span class="text-ios-secondary">
            {{ formatClockTime(record.clockInTime) }} -
            {{ formatClockTime(record.clockOutTime) }}
          </span>
          <span
            >{{ (record.actualHours || 0).toFixed(1) }}
            {{ t("clockInOut.hoursUnit") }}</span
          >
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import { CalendarOff, CheckCircle2, LogIn, LogOut } from "@lucide/vue";
import { useToast } from "vue-toastification";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import {
  scheduleStatusBadge,
  scheduleStatusText,
} from "@/components/employees/scheduleStatus";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { schedulingService } from "@/services/schedulingService";

const { t } = useI18n();
import type { EmployeeSchedule } from "@/types/scheduling";
import type { UserId } from "@/types/api-user";

interface Props {
  employeeId?: UserId;
  restaurantId: string;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  clockIn: [schedule: EmployeeSchedule];
  clockOut: [schedule: EmployeeSchedule];
}>();

// Auth
const authStore = useAuthStore();

const toast = useToast();

// State
const loading = ref(false);
const saving = ref(false);
const loadError = ref(false);
const todaySchedule = ref<EmployeeSchedule | null>(null);
const recentRecords = ref<EmployeeSchedule[]>([]);
const currentTime = ref("");
const notes = ref("");
const pendingAction = ref<"clock-in" | "clock-out" | null>(null);

// Timer for current time
let timeInterval: number | null = null;

// Computed
const effectiveEmployeeId = computed(
  () => props.employeeId || authStore.user?.id,
);

// Methods
const updateCurrentTime = () => {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  const seconds = String(now.getSeconds()).padStart(2, "0");
  currentTime.value = `${hours}:${minutes}:${seconds}`;
};

const fetchTodaySchedule = async () => {
  try {
    loading.value = true;
    loadError.value = false;

    const today = formatDateISO(new Date());
    const response = await schedulingService.getSchedules({
      restaurantId: props.restaurantId,
      employeeId: effectiveEmployeeId.value,
      startDate: today,
      endDate: today,
      limit: 1,
    });

    if (response.data.length > 0) {
      todaySchedule.value = response.data[0];
    } else {
      todaySchedule.value = null;
    }
  } catch (err) {
    console.error("Failed to fetch today schedule:", err);
    loadError.value = true;
  } finally {
    loading.value = false;
  }
};

const fetchRecentRecords = async () => {
  try {
    const today = new Date();
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const response = await schedulingService.getSchedules({
      restaurantId: props.restaurantId,
      employeeId: effectiveEmployeeId.value,
      startDate: formatDateISO(sevenDaysAgo),
      endDate: formatDateISO(today),
      status: "completed",
      limit: 5,
    });

    recentRecords.value = response.data.filter(
      (r) => r.clockInTime || r.clockOutTime,
    );
  } catch (err) {
    console.error("Failed to fetch recent records:", err);
  }
};

const cancelNotes = () => {
  notes.value = "";
  pendingAction.value = null;
};

const confirmClock = async () => {
  if (!todaySchedule.value || saving.value) return;
  const isClockIn = pendingAction.value === "clock-in";

  try {
    saving.value = true;
    const clockData = {
      scheduleId: todaySchedule.value.id,
      employeeId: effectiveEmployeeId.value!,
      notes: notes.value || undefined,
    };
    const updated = await schedulingService[isClockIn ? "clockIn" : "clockOut"](
      todaySchedule.value.id,
      clockData,
    );
    todaySchedule.value = updated;
    cancelNotes();
    toast.success(
      t(isClockIn ? "clockInOut.clockInSuccess" : "clockInOut.clockOutSuccess"),
    );
    if (isClockIn) emit("clockIn", updated);
    else {
      emit("clockOut", updated);
      fetchRecentRecords(); // Refresh recent records
    }
  } catch (err) {
    console.error("Clock action failed:", err);
    toast.error(
      resolveUserFacingError(err, t, {
        fallbackKey: "clockInOut.clockFailed",
      }).message,
    );
  } finally {
    saving.value = false;
  }
};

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

/**
 * clock_in_time_ms / clock_out_time_ms are INTEGER timestamp_ms columns, so the
 * API hands back an ISO datetime, not an "HH:mm" time-of-day. Render the local
 * wall-clock time rather than the raw string.
 */
const formatClockTime = (timeStr: string | null | undefined): string => {
  if (!timeStr) return "—";
  const date = new Date(timeStr);
  if (Number.isNaN(date.getTime())) return "—";
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
};

const formatDateISO = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// Lifecycle
onMounted(() => {
  updateCurrentTime();
  timeInterval = window.setInterval(updateCurrentTime, 1000);
  fetchTodaySchedule();
  fetchRecentRecords();
});

onUnmounted(() => {
  if (timeInterval) {
    clearInterval(timeInterval);
  }
});

// Expose refresh method
defineExpose({
  refresh: fetchTodaySchedule,
});
</script>
