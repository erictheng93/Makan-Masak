<template>
  <div class="kitchen-page ui-page mx-auto min-h-screen !max-w-3xl px-4 py-6">
    <PageHeading
      :title="t('myShifts.title')"
      :subtitle="t('myShifts.subtitle')"
    />

    <!-- Page-level error (module gate, session, network) -->
    <LoadError
      v-if="loadError"
      class="ui-panel"
      data-testid="my-shifts-error"
      :title="t('myShifts.loadFailed')"
      :hint="loadError"
      @retry="loadAll"
    />

    <section v-if="isKnown" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("myShifts.upcomingTitle") }}
      </h2>

      <div v-if="loading" role="status" class="p-4 pt-0">
        <span class="sr-only">{{ t("myShifts.loading") }}</span>
        <div class="ui-skeleton h-24" />
      </div>
      <div
        v-else-if="eligibleShifts.length === 0"
        data-testid="my-shifts-empty"
        class="ui-empty-state"
      >
        <CalendarClock aria-hidden="true" />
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
          <div>
            <p class="text-base font-semibold">{{ shift.workDate }}</p>
            <p class="text-sm tabular-nums text-ios-secondary">
              {{ shift.startTime }} – {{ shift.endTime }}
            </p>
          </div>
          <span
            v-if="pendingScheduleIds.has(shift.id)"
            data-status="swap-pending"
            class="badge badge-warning"
          >
            {{ t("myShifts.alreadyRequested") }}
          </span>
          <button
            v-else
            type="button"
            data-testid="request-swap-button"
            class="btn-secondary"
            @click="openForm(shift)"
          >
            {{ t("myShifts.requestSwap") }}
          </button>
        </li>
      </ul>
    </section>

    <section v-if="isKnown && !loading" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("myShifts.requestsTitle") }}
      </h2>

      <p
        v-if="myRequests.length === 0"
        data-testid="my-requests-empty"
        class="px-4 pb-6 text-sm text-ios-secondary"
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
          <div class="flex flex-wrap items-center gap-2">
            <span class="badge">
              {{ t(`myShifts.type.${request.requestType}`) }}
            </span>
            <span :class="statusBadge(request.status)">
              {{ t(`myShifts.status.${request.status}`) }}
            </span>
            <span class="ml-auto text-sm text-ios-secondary">
              {{ shiftLabel(request.requesterScheduleId) }}
            </span>
          </div>

          <p class="mt-2 text-sm leading-relaxed">{{ request.reason }}</p>
          <p v-if="request.rejectionReason" class="mt-2 text-sm text-ios-red">
            {{ t("myShifts.rejectionReason") }}: {{ request.rejectionReason }}
          </p>

          <button
            v-if="request.status === 'pending'"
            type="button"
            data-testid="cancel-request-button"
            class="btn-secondary mt-3 text-ios-red"
            :disabled="cancelling.has(request.id)"
            @click="cancelRequest(request)"
          >
            {{
              cancelling.has(request.id)
                ? t("common.processing")
                : t("myShifts.cancelRequest")
            }}
          </button>
        </li>
      </ul>
    </section>

    <AppDialog
      :open="!!formShift"
      :title="t('myShifts.formTitle')"
      data-testid="swap-form"
      form
      persistent
      @close="closeForm"
      @submit="submit"
    >
      <div v-if="formShift" class="space-y-4">
        <p class="text-sm text-ios-secondary">
          {{ formShift.workDate }} · {{ formShift.startTime }} –
          {{ formShift.endTime }}
        </p>

        <div v-for="group in choices" :key="group.key">
          <span :id="`swap-${group.key}`" class="label">{{ group.label }}</span>
          <div
            class="ui-tabs"
            role="group"
            :aria-labelledby="`swap-${group.key}`"
          >
            <button
              v-for="option in group.options"
              :key="option.value"
              type="button"
              :aria-pressed="option.active"
              @click="option.pick()"
            >
              {{ option.label }}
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
            :aria-invalid="!!formError"
            :aria-describedby="formError ? 'swap-error' : undefined"
            class="w-full"
          />
          <p
            v-if="formError"
            id="swap-error"
            data-testid="swap-form-error"
            class="ui-field-error"
          >
            {{ formError }}
          </p>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn-secondary" @click="closeForm">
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
 * Chef-facing shift swap entry (#320).
 *
 * Role 2 never reaches the admin dashboard — LoginView there logs chefs out
 * and points them here — so the employee swap entry has to exist in this app
 * too, not only in admin-dashboard's MyShiftsView.
 *
 * Product decision (docs/specs/2026-09-issue-320-shift-swap-entry.md):
 * self-service *open* requests only. No colleague is named, so nothing here
 * reads another employee's schedule.
 */
import { computed, onMounted, reactive, ref } from "vue";
import { CalendarClock } from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import PageHeading from "@/components/layout/PageHeading.vue";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import {
  schedulingApi,
  type MyShift,
  type MySwapRequest,
  type SwapRequestType,
  type SwapUrgency,
} from "@/services/schedulingApi";

const { t } = useI18n();
const toast = useToast();
const authStore = useAuthStore();

const requestTypes: SwapRequestType[] = ["swap", "cover", "drop"];
const urgencies: SwapUrgency[] = ["low", "normal", "high", "urgent"];

const loading = ref(true);
let loadedOnce = false;
const cancelling = reactive(new Set<number>());
const loadError = ref("");
const submitting = ref(false);
const formError = ref("");
const shifts = ref<MyShift[]>([]);
const myRequests = ref<MySwapRequest[]>([]);
const formShift = ref<MyShift | null>(null);
/** After a failed first load, "none" would be a guess. */
const isKnown = computed(
  () => !loadError.value || shifts.value.length + myRequests.value.length > 0,
);

const form = reactive({
  requestType: "swap" as SwapRequestType,
  urgency: "normal" as SwapUrgency,
  reason: "",
});

/** Local YYYY-MM-DD — workDate is a calendar date, so UTC would shift it. */
function isoDate(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const eligibleShifts = computed(() => {
  const today = isoDate(0);
  return shifts.value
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

const pendingScheduleIds = computed(
  () =>
    new Set(
      myRequests.value
        .filter((r) => r.status === "pending" || r.status === "accepted")
        .map((r) => r.requesterScheduleId),
    ),
);

const shiftById = computed(
  () => new Map(shifts.value.map((shift) => [shift.id, shift])),
);

function shiftLabel(scheduleId: number): string {
  const shift = shiftById.value.get(scheduleId);
  // A request can outlive the window we load; an internal id helps nobody.
  return shift ? `${shift.workDate} ${shift.startTime}` : "";
}

const STATUS_TONES: Partial<Record<MySwapRequest["status"], string>> = {
  approved: "badge-success",
  rejected: "badge-danger",
  expired: "badge-danger",
  cancelled: "",
};
const statusBadge = (status: MySwapRequest["status"]) =>
  `badge ${STATUS_TONES[status] ?? "badge-warning"}`;

const choices = computed(() => [
  {
    key: "type",
    label: t("myShifts.typeLabel"),
    options: requestTypes.map((value) => ({
      value,
      label: t(`myShifts.type.${value}`),
      active: form.requestType === value,
      pick: () => (form.requestType = value),
    })),
  },
  {
    key: "urgency",
    label: t("myShifts.urgencyLabel"),
    options: urgencies.map((value) => ({
      value,
      label: t(`myShifts.urgency.${value}`),
      active: form.urgency === value,
      pick: () => (form.urgency = value),
    })),
  },
]);

async function loadAll() {
  const restaurantId = authStore.restaurantId;
  if (!restaurantId) {
    loading.value = false;
    loadError.value = t("myShifts.noRestaurant");
    return;
  }

  loading.value = !loadedOnce;
  loadError.value = "";

  try {
    const [shiftRows, requestRows] = await Promise.all([
      schedulingApi.getMyShifts(
        String(restaurantId),
        isoDate(-30),
        isoDate(60),
      ),
      schedulingApi.getMySwapRequests(String(restaurantId)),
    ]);
    shifts.value = shiftRows;
    myRequests.value = requestRows;
    loadedOnce = true;
  } catch (error) {
    loadError.value = resolveUserFacingError(error, t, {
      fallbackKey: "myShifts.loadFailed",
    }).message;
  } finally {
    loading.value = false;
  }
}

function openForm(shift: MyShift) {
  formShift.value = shift;
  form.requestType = "swap";
  form.urgency = "normal";
  form.reason = "";
  formError.value = "";
}

function closeForm() {
  formShift.value = null;
}

async function submit() {
  const shift = formShift.value;
  const restaurantId = authStore.restaurantId;
  if (!shift || !restaurantId) return;

  if (!form.reason.trim()) {
    formError.value = t("myShifts.reasonRequired");
    return;
  }

  submitting.value = true;
  formError.value = "";

  try {
    await schedulingApi.createSwapRequest(String(restaurantId), {
      requesterScheduleId: shift.id,
      requestType: form.requestType,
      urgency: form.urgency,
      reason: form.reason.trim(),
      isOpenRequest: true,
    });
    toast.success(t("myShifts.submitSuccess"));
    closeForm();
    await loadAll();
  } catch (error) {
    formError.value = resolveUserFacingError(error, t, {
      fallbackKey: "myShifts.submitFailed",
    }).message;
  } finally {
    submitting.value = false;
  }
}

async function cancelRequest(request: MySwapRequest) {
  if (cancelling.has(request.id)) return;
  cancelling.add(request.id);
  try {
    await schedulingApi.cancelSwapRequest(request.id);
    toast.success(t("myShifts.cancelSuccess"));
    await loadAll();
  } catch (error) {
    toast.error(
      resolveUserFacingError(error, t, {
        fallbackKey: "myShifts.cancelFailed",
      }).message,
    );
  } finally {
    cancelling.delete(request.id);
  }
}

onMounted(loadAll);
</script>
