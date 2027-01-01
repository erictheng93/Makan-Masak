<template>
  <div class="ui-page max-w-3xl">
    <header class="ui-page-heading">
      <h1>{{ t("myShifts.title") }}</h1>
      <p>{{ t("myShifts.subtitle") }}</p>
    </header>

    <!-- Page-level error (module gate, session, network) -->
    <LoadError
      v-if="loadError"
      class="ui-panel"
      data-testid="my-shifts-error"
      :title="t('myShifts.loadFailed')"
      :hint="loadError"
      @retry="loadAll"
    />

    <!-- ── My upcoming shifts ───────────────────────────── -->
    <section v-if="isKnown" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("myShifts.upcomingTitle") }}
      </h2>

      <div
        v-if="loading && !schedules.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 3" :key="n" class="ui-skeleton h-12" />
      </div>

      <div
        v-else-if="eligibleShifts.length === 0"
        data-testid="my-shifts-empty"
        class="ui-empty-state"
      >
        <CalendarIcon aria-hidden="true" />
        <h3>{{ t("myShifts.noShifts") }}</h3>
        <p>{{ t("myShifts.noShiftsHint") }}</p>
      </div>

      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="shift in eligibleShifts"
          :key="shift.id"
          data-testid="my-shift-row"
          class="flex flex-wrap items-center justify-between gap-3 p-4"
        >
          <div class="min-w-0">
            <p class="text-sm font-semibold">
              {{ formatDate(shift.workDate, true) }}
            </p>
            <p class="text-sm tabular-nums text-ios-secondary">
              {{ shift.startTime }} – {{ shift.endTime }}
            </p>
          </div>

          <span
            v-if="pendingByScheduleId.has(shift.id)"
            data-status="swap-pending"
            class="badge badge-warning"
          >
            {{ t("myShifts.alreadyRequested") }}
          </span>
          <button
            v-else
            type="button"
            data-testid="request-swap-button"
            class="btn-secondary btn-sm"
            @click="openForm(shift)"
          >
            {{ t("myShifts.requestSwap") }}
          </button>
        </li>
      </ul>
    </section>

    <!-- ── My swap requests ─────────────────────────────── -->
    <section v-if="isKnown" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("myShifts.requestsTitle") }}
      </h2>

      <p
        v-if="!loading && myRequests.length === 0"
        data-testid="my-requests-empty"
        class="p-4 pt-0 text-sm text-ios-secondary"
      >
        {{ t("myShifts.noRequests") }}
      </p>

      <ul v-else class="divide-y divide-ios-separator">
        <li
          v-for="request in myRequests"
          :key="request.id"
          data-testid="my-request-row"
          :data-status="request.status"
          class="p-4"
        >
          <div class="flex items-center justify-between gap-3">
            <p class="min-w-0 text-sm font-semibold">
              {{ t(`myShifts.type.${request.requestType}`) }}
              <span class="font-normal tabular-nums text-ios-secondary">
                {{ shiftLabel(request.requesterScheduleId) }}
              </span>
            </p>
            <span :class="statusBadge(request.status)">
              {{ t(`myShifts.status.${request.status}`) }}
            </span>
          </div>

          <p class="mt-1 text-sm [overflow-wrap:anywhere]">
            {{ request.reason }}
          </p>
          <p v-if="request.rejectionReason" class="mt-1 text-sm text-ios-red">
            {{ t("myShifts.rejectionReason") }}: {{ request.rejectionReason }}
          </p>

          <button
            v-if="request.status === 'pending'"
            type="button"
            data-testid="cancel-request-button"
            class="btn-ghost btn-sm -ms-3.5 mt-1 text-ios-red"
            @click="cancelRequest(request)"
          >
            {{ t("myShifts.cancelRequest") }}
          </button>
        </li>
      </ul>
    </section>

    <!-- ── Request form ───────────────────────────────────── -->
    <AppDialog
      :open="formShift !== null"
      :title="t('myShifts.formTitle')"
      form
      persistent
      data-testid="swap-form"
      @close="closeForm"
      @submit="submit"
    >
      <div v-if="formShift" class="space-y-4">
        <p class="text-sm tabular-nums text-ios-secondary">
          {{ formatDate(formShift.workDate, true) }} ·
          {{ formShift.startTime }} – {{ formShift.endTime }}
        </p>

        <div role="group" aria-labelledby="swap-type-label">
          <p id="swap-type-label" class="label">
            {{ t("myShifts.typeLabel") }}
          </p>
          <div class="ui-tabs">
            <button
              v-for="option in requestTypes"
              :key="option"
              type="button"
              :aria-pressed="form.requestType === option"
              @click="form.requestType = option"
            >
              {{ t(`myShifts.type.${option}`) }}
            </button>
          </div>
        </div>

        <div role="group" aria-labelledby="swap-urgency-label">
          <p id="swap-urgency-label" class="label">
            {{ t("myShifts.urgencyLabel") }}
          </p>
          <div class="ui-tabs">
            <button
              v-for="option in urgencies"
              :key="option"
              type="button"
              :aria-pressed="form.urgency === option"
              @click="form.urgency = option"
            >
              {{ t(`myShifts.urgency.${option}`) }}
            </button>
          </div>
        </div>

        <div>
          <label for="swap-reason" class="label">
            {{ t("myShifts.reasonLabel") }}
          </label>
          <textarea
            id="swap-reason"
            v-model="form.reason"
            data-testid="swap-reason"
            rows="3"
            maxlength="500"
            :placeholder="t('myShifts.reasonPlaceholder')"
            class="w-full"
            :aria-invalid="!!formError"
            :aria-describedby="formError ? 'swap-form-error' : undefined"
          />
          <p
            v-if="formError"
            id="swap-form-error"
            data-testid="swap-form-error"
            role="alert"
            class="ui-field-error"
          >
            {{ formError }}
          </p>
        </div>
      </div>

      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          :disabled="submitting"
          @click="closeForm"
        >
          {{ t("myShifts.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="swap-submit"
          :disabled="submitting"
          class="btn-primary"
        >
          {{ submitting ? t("myShifts.submitting") : t("myShifts.submit") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
/**
 * Employee-facing shift swap entry (#320).
 *
 * The product decision recorded in docs/specs/2026-09-issue-320-shift-swap-entry.md
 * is *self-service, open request*: an employee raises a request against one of
 * their own shifts without naming a colleague, and a manager resolves it on the
 * advanced scheduling page (#314). That shape needs no new API — the requester
 * is bound to the session by the route handler (#99), and the only shifts this
 * page can reach are the caller's own within their own restaurant.
 */
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { computed, onMounted, reactive, ref } from "vue";
import { useToast } from "vue-toastification";
import { CalendarIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useRowWrites } from "@/composables/useRowWrites";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { schedulingService } from "@/services/schedulingService";
import { unwrapApiList } from "@/services/api";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import type { EmployeeSchedule, SwapRequest } from "@/types/scheduling";

const { t } = useI18n();
const toast = useToast();
const authStore = useAuthStore();
const { formatDate } = useDateFormatter();
const { confirm: confirmModal } = useConfirmModal();

const requestTypes = ["swap", "cover", "drop"] as const;
const urgencies = ["low", "normal", "high", "urgent"] as const;

const loading = ref(true);
const loadError = ref("");
const submitting = ref(false);
const formError = ref("");
const schedules = ref<EmployeeSchedule[]>([]);
const myRequests = ref<SwapRequest[]>([]);
const formShift = ref<EmployeeSchedule | null>(null);
const writes = useRowWrites<SwapRequest["id"]>();
/** After a failed first load, "none" would be a guess. */
const isKnown = computed(
  () =>
    !loadError.value || schedules.value.length + myRequests.value.length > 0,
);

const form = reactive({
  requestType: "swap" as (typeof requestTypes)[number],
  urgency: "normal" as (typeof urgencies)[number],
  reason: "",
});

const restaurantId = computed(() => authStore.restaurantId || "");
const employeeId = computed(() => authStore.user?.id ?? "");

/** Local YYYY-MM-DD — workDate is a calendar date, so UTC would shift it. */
function isoDate(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * A shift can be swapped only while it is still ahead and still standing.
 * The server scopes the rows to this employee and restaurant; this narrows
 * them to the ones an employee could actually hand over.
 */
const eligibleShifts = computed(() => {
  const today = isoDate(0);
  return schedules.value
    .filter(
      (shift) =>
        shift.workDate >= today &&
        shift.status !== "cancelled" &&
        shift.status !== "completed" &&
        shift.status !== "no_show",
    )
    .sort((a, b) =>
      a.workDate === b.workDate
        ? a.startTime.localeCompare(b.startTime)
        : a.workDate.localeCompare(b.workDate),
    );
});

/** Schedule ids already carrying an unresolved request, to hide the button. */
const pendingByScheduleId = computed(
  () =>
    new Set(
      myRequests.value
        .filter((r) => r.status === "pending" || r.status === "accepted")
        .map((r) => r.requesterScheduleId),
    ),
);

const scheduleById = computed(
  () => new Map(schedules.value.map((shift) => [shift.id, shift])),
);

function shiftLabel(scheduleId: number): string {
  const shift = scheduleById.value.get(scheduleId);
  // A request can outlive the window we load; an id means nothing to a person.
  if (!shift) return "";
  return `${formatDate(shift.workDate)} ${shift.startTime}`;
}

function statusBadge(status: SwapRequest["status"]): string {
  if (status === "approved") return "badge badge-success";
  if (status === "rejected" || status === "expired")
    return "badge badge-danger";
  if (status === "cancelled") return "badge";
  return "badge badge-warning";
}

async function loadAll() {
  if (!restaurantId.value || !employeeId.value) {
    loading.value = false;
    loadError.value = t("myShifts.noRestaurant");
    return;
  }

  loading.value = true;
  loadError.value = "";

  try {
    // employeeId is passed explicitly: the API pins it to the session user for
    // roles 2-4, but a manager opening their own page would otherwise see the
    // whole restaurant's shifts.
    const [scheduleResponse, requestResponse] = await writes.read(() =>
      Promise.all([
        schedulingService.getSchedules({
          restaurantId: restaurantId.value,
          employeeId: employeeId.value,
          startDate: isoDate(-30),
          endDate: isoDate(60),
          limit: 100,
        }),
        schedulingService.getSwapRequests({
          restaurantId: restaurantId.value,
          requesterEmployeeId: employeeId.value,
          limit: 50,
        }),
      ]),
    );

    schedules.value = unwrapApiList<EmployeeSchedule>(scheduleResponse);
    myRequests.value = unwrapApiList<SwapRequest>(requestResponse);
  } catch (err) {
    loadError.value = resolveUserFacingError(err, t, {
      fallbackKey: "myShifts.loadFailed",
    }).message;
  } finally {
    loading.value = false;
  }
}

function openForm(shift: EmployeeSchedule) {
  formShift.value = shift;
  form.requestType = "swap";
  form.urgency = "normal";
  form.reason = "";
  formError.value = "";
}

let isConfirmingClose = false;
async function closeForm() {
  if (submitting.value || isConfirmingClose) return;
  isConfirmingClose = true;
  try {
    if (
      (form.reason.trim() ||
        form.requestType !== "swap" ||
        form.urgency !== "normal") &&
      !(await confirmModal({
        type: "warning",
        title: t("myShifts.cancel"),
        message: t("confirmations.unsavedChanges"),
        confirmLabel: t("common.confirm"),
      }))
    )
      return;
    if (!submitting.value) formShift.value = null;
  } finally {
    isConfirmingClose = false;
  }
}

async function submit() {
  const shift = formShift.value;
  if (!shift || submitting.value) return;

  if (!form.reason.trim()) {
    formError.value = t("myShifts.reasonRequired");
    return;
  }

  submitting.value = true;
  formError.value = "";

  try {
    await schedulingService.createSwapRequest(restaurantId.value, {
      requesterScheduleId: shift.id,
      requestType: form.requestType,
      reason: form.reason.trim(),
      urgency: form.urgency,
      // No colleague is named: the manager resolves it. See the spec note above.
      isOpenRequest: true,
    });

    toast.success(t("myShifts.submitSuccess"));
    formShift.value = null;
    await loadAll();
  } catch (err) {
    formError.value = resolveUserFacingError(err, t, {
      fallbackKey: "myShifts.submitFailed",
    }).message;
  } finally {
    submitting.value = false;
  }
}

async function cancelRequest(request: SwapRequest) {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("myShifts.cancelRequest"),
    message: t("myShifts.cancelConfirm"),
    confirmLabel: t("myShifts.cancelRequest"),
  });
  if (!confirmed) return;

  await writes.run(request.id, async () => {
    const find = () => myRequests.value.find((r) => r.id === request.id);
    const row = find();
    if (!row) return;
    const previous = row.status;
    row.status = "cancelled";
    try {
      await writes.track(() => schedulingService.cancelSwapRequest(request.id));
    } catch (err) {
      const current = find();
      if (current?.status === "cancelled") current.status = previous;
      toast.error(
        resolveUserFacingError(err, t, { fallbackKey: "myShifts.cancelFailed" })
          .message,
      );
      return;
    }
    toast.success(t("myShifts.cancelSuccess"));
    void loadAll();
  });
}

onMounted(loadAll);
</script>
