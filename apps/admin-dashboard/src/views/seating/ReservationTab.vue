<template>
  <div class="ui-page">
    <section class="ui-panel">
      <div class="ui-toolbar justify-between p-4">
        <h2 class="text-base font-semibold">
          {{ t("seating.tabs.reservations") }}
        </h2>
        <button
          type="button"
          class="btn-primary"
          data-testid="create-reservation"
          @click="showCreateDialog = true"
        >
          <Plus class="h-4 w-4" aria-hidden="true" />
          {{ t("reservation.create") }}
        </button>
      </div>

      <!-- The phone filter matches the whole number, so it waits for Enter. -->
      <form class="ui-toolbar px-4 pb-4" @submit.prevent="applyFilters">
        <input
          v-model="filters.date"
          type="date"
          :aria-label="t('reservation.filter.date')"
          class="max-sm:flex-1"
          @change="applyFilters"
        />
        <select
          v-model="filters.status"
          :aria-label="t('reservation.filter.status')"
          class="max-sm:flex-1"
          @change="applyFilters"
        >
          <option value="">{{ t("reservation.filter.allStatus") }}</option>
          <option v-for="status in STATUSES" :key="status" :value="status">
            {{ getStatusText(status) }}
          </option>
        </select>
        <div class="relative min-w-52 flex-1">
          <Search
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            v-model="filters.phone"
            type="search"
            inputmode="tel"
            :placeholder="t('reservation.filter.enterPhone')"
            :aria-label="t('reservation.customerPhone')"
            class="w-full pl-10"
          />
        </div>
        <button type="submit" class="btn-secondary">
          {{ t("common.search") }}
        </button>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-ghost"
          @click="resetFilters"
        >
          {{ t("seating.clearFilters") }}
        </button>
      </form>

      <div
        v-if="loading && !reservations.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 5" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="loadFailed && !reservations.length"
        :title="t('reservation.loadError')"
        @retry="loadReservations()"
      />

      <div v-else-if="!reservations.length" class="ui-empty-state">
        <Calendar aria-hidden="true" />
        <h3>{{ t("reservation.noRecords") }}</h3>
        <p>
          {{ t(hasFilters ? "seating.noMatches" : "reservation.emptyHint") }}
        </p>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-secondary mt-2"
          @click="resetFilters"
        >
          {{ t("seating.clearFilters") }}
        </button>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li v-for="r in reservations" :key="r.id" class="p-4">
          <div class="flex items-center justify-between gap-3">
            <p class="min-w-0 truncate font-semibold">{{ r.customerName }}</p>
            <span :class="statusBadge(r.status)">
              {{ getStatusText(r.status) }}
            </span>
          </div>
          <p class="mt-1 text-sm tabular-nums">
            {{ r.reservationDate }} {{ r.reservationTime }} · {{ r.partySize }}
            {{ t("reservation.people") }}
            <template v-if="formatAssignedTable(r)">
              · {{ t("reservation.table") }} {{ formatAssignedTable(r) }}
            </template>
          </p>
          <p class="text-sm text-ios-secondary">
            <a class="ui-link" :href="`tel:${r.customerPhone}`">{{
              r.customerPhone
            }}</a>
            · {{ r.confirmationCode }}
          </p>
          <p v-if="r.specialRequests" class="text-sm text-ios-secondary">
            {{ r.specialRequests }}
          </p>
          <div class="mt-3 grid grid-cols-2 gap-2">
            <button
              v-if="nextStep(r)"
              type="button"
              class="btn-primary"
              :disabled="isPending(r.id)"
              @click="nextStep(r)!.run()"
            >
              {{ nextStep(r)!.label }}
            </button>
            <button
              v-if="r.status === 'confirmed'"
              type="button"
              class="btn-secondary"
              :disabled="isPending(r.id)"
              @click="markNoShow(r.id)"
            >
              {{ t("reservation.noShow") }}
            </button>
            <button type="button" class="btn-secondary" @click="viewDetail(r)">
              {{ t("reservation.viewDetail") }}
            </button>
            <button
              v-if="canCancel(r)"
              type="button"
              class="btn-secondary text-ios-red"
              :disabled="isPending(r.id)"
              @click="cancelReservation(r.id)"
            >
              {{ t("reservation.cancelReservation") }}
            </button>
          </div>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("reservation.datetime") }}</th>
              <th>{{ t("reservation.customerName") }}</th>
              <th class="text-end">{{ t("reservation.partySize") }}</th>
              <th>{{ t("reservation.status") }}</th>
              <th>{{ t("reservation.specialRequests") }}</th>
              <th>{{ t("reservation.confirmationCode") }}</th>
              <th>
                <span class="sr-only">{{ t("common.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in reservations" :key="r.id">
              <td class="whitespace-nowrap font-medium">
                <p>{{ r.reservationDate }} {{ r.reservationTime }}</p>
                <p
                  v-if="formatAssignedTable(r)"
                  class="font-normal text-ios-secondary"
                >
                  {{ t("reservation.table") }} {{ formatAssignedTable(r) }}
                </p>
              </td>
              <td>
                <p class="font-medium">{{ r.customerName }}</p>
                <p class="text-ios-secondary">{{ r.customerPhone }}</p>
              </td>
              <td class="text-end">{{ r.partySize }}</td>
              <td>
                <span :class="statusBadge(r.status)">
                  {{ getStatusText(r.status) }}
                </span>
              </td>
              <td class="max-w-48 truncate text-ios-secondary">
                {{ r.specialRequests }}
              </td>
              <td
                class="max-w-28 truncate text-ios-secondary"
                :title="r.confirmationCode"
              >
                {{ r.confirmationCode }}
              </td>
              <td>
                <div class="flex items-center justify-end gap-1">
                  <button
                    v-if="nextStep(r)"
                    type="button"
                    class="btn-secondary btn-sm whitespace-nowrap"
                    :disabled="isPending(r.id)"
                    @click="nextStep(r)!.run()"
                  >
                    {{ nextStep(r)!.label }}
                  </button>
                  <button
                    v-if="r.status === 'confirmed'"
                    type="button"
                    class="btn-ghost btn-sm whitespace-nowrap"
                    :disabled="isPending(r.id)"
                    @click="markNoShow(r.id)"
                  >
                    {{ t("reservation.noShow") }}
                  </button>
                  <button
                    type="button"
                    class="btn-ghost btn-sm whitespace-nowrap"
                    @click="viewDetail(r)"
                  >
                    {{ t("reservation.viewDetail") }}
                  </button>
                  <button
                    v-if="canCancel(r)"
                    type="button"
                    class="btn-ghost btn-icon text-ios-red"
                    :title="t('reservation.cancelReservation')"
                    :aria-label="t('reservation.cancelReservation')"
                    :disabled="isPending(r.id)"
                    @click="cancelReservation(r.id)"
                  >
                    <X class="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ListPagination
        class="border-t border-ios-separator"
        :page="pagination.page"
        :pages="Math.ceil(pagination.total / pagination.limit)"
        :total="pagination.total"
        test-id="reservations"
        @change="goToPage"
      />
    </section>

    <AppDialog
      :open="showCreateDialog"
      :title="t('reservation.create')"
      form
      persistent
      @close="closeCreateDialog"
      @submit="createReservation"
    >
      <div class="grid grid-cols-2 gap-4">
        <div class="col-span-2">
          <label class="label" for="reservation-name">{{
            t("reservation.customerNameRequired")
          }}</label>
          <input
            id="reservation-name"
            v-model="form.customerName"
            type="text"
            class="input"
            required
            autofocus
          />
        </div>
        <div class="col-span-2">
          <label class="label" for="reservation-phone">{{
            t("reservation.customerPhoneRequired")
          }}</label>
          <input
            id="reservation-phone"
            v-model="form.customerPhone"
            type="tel"
            class="input"
            required
          />
        </div>
        <div class="col-span-2">
          <label class="label" for="reservation-email">{{
            t("reservation.customerEmail")
          }}</label>
          <input
            id="reservation-email"
            v-model="form.customerEmail"
            type="email"
            class="input"
          />
        </div>
        <div>
          <label class="label" for="reservation-date">{{
            t("reservation.reservationDate")
          }}</label>
          <input
            id="reservation-date"
            v-model="formDate"
            type="date"
            class="input"
            required
          />
        </div>
        <div>
          <label class="label" for="reservation-time">{{
            t("reservation.reservationTime")
          }}</label>
          <input
            id="reservation-time"
            v-model="formTime"
            type="time"
            class="input"
            required
          />
        </div>
        <div>
          <label class="label" for="reservation-party">{{
            t("reservation.partySizeRequired")
          }}</label>
          <input
            id="reservation-party"
            v-model.number="form.partySize"
            type="number"
            min="1"
            max="20"
            class="input"
            required
          />
        </div>
        <div>
          <label class="label" for="reservation-duration">{{
            t("reservation.durationLabel")
          }}</label>
          <input
            id="reservation-duration"
            v-model.number="form.durationMinutes"
            type="number"
            min="30"
            max="240"
            step="30"
            class="input"
          />
        </div>
        <div class="col-span-2">
          <label class="label" for="reservation-requests">{{
            t("reservation.specialRequests")
          }}</label>
          <textarea
            id="reservation-requests"
            v-model="form.specialRequests"
            rows="3"
            class="input"
            :placeholder="t('reservation.specialRequestsPlaceholder')"
          />
        </div>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="closeCreateDialog">
          {{ t("common.cancel") }}
        </button>
        <button type="submit" class="btn-primary" :disabled="submitting">
          {{
            submitting
              ? t("reservation.creating")
              : t("reservation.confirmCreate")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="selectedReservation !== null"
      :title="t('reservation.detail')"
      @close="selectedReservation = null"
    >
      <dl v-if="selectedReservation" class="grid grid-cols-2 gap-4 text-sm">
        <div v-for="[label, value] in detailRows" :key="label" class="min-w-0">
          <dt class="text-ios-secondary">{{ label }}</dt>
          <dd class="mt-1 font-medium [overflow-wrap:anywhere]">
            {{ value }}
          </dd>
        </div>
      </dl>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onBeforeUnmount, onMounted, computed } from "vue";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { notifySeatingChanged } from "./seatingEvents";
import { Plus, Calendar, Search, X } from "@lucide/vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useAuthStore } from "@/stores/auth";
import { ReservationService } from "@/services/reservationService";
import { useRowWrites } from "@/composables/useRowWrites";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { markErrorHandled } from "@/utils/errorHandler";
import {
  ReservationStatus,
  type Reservation,
  type ReservationResponse,
  type CreateReservationRequest,
} from "@makanmasak/shared-types";

type ReservationFilterStatus = "" | ReservationStatus;

interface ReservationFiltersState {
  date: string;
  status: ReservationFilterStatus;
  phone: string;
}

const toast = useToast();
const authStore = useAuthStore();
const { t } = useI18n();
const { confirm: confirmModal } = useConfirmModal();

const STATUSES = [
  "pending",
  "confirmed",
  "arrived",
  "seated",
  "completed",
  "cancelled",
  "no_show",
] as const;
const isCompact = useIsCompactViewport();
const { run, isPending, track, read } = useRowWrites<string>();
let latestLoad = 0;

// State
const loading = ref(false);
const loadFailed = ref(false);
const submitting = ref(false);
const showCreateDialog = ref(false);
const reservations = ref<ReservationResponse[]>([]);
const selectedReservation = ref<ReservationResponse | null>(null);

// Filters
const filters = reactive<ReservationFiltersState>({
  date: "",
  status: "",
  phone: "",
});

// Pagination
const pagination = reactive({
  page: 1,
  limit: 20,
  total: 0,
});

// Form
const form = reactive<Partial<CreateReservationRequest>>({
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  partySize: 2,
  durationMinutes: 90,
  specialRequests: "",
});

const formDate = ref("");
const formTime = ref("");

const hasFilters = computed(() =>
  Boolean(filters.date || filters.status || filters.phone),
);

// Restaurant ID — use authStore.restaurantId which handles admin managing other restaurants
const restaurantId = computed(() => authStore.restaurantId || "");

/**
 * Load reservations list
 */
async function loadReservations({ background = false, initial = false } = {}) {
  // A background tick keeps the rows on screen and stays quiet on failure;
  // the placeholder and the toast are for loads the user asked for.
  if (!background) loading.value = true;
  const load = ++latestLoad;
  try {
    const response = await read(() =>
      ReservationService.listReservations({
        restaurantId: restaurantId.value,
        reservationDate: filters.date || undefined,
        status: filters.status || undefined,
        customerPhone: filters.phone || undefined,
        page: pagination.page,
        limit: pagination.limit,
      }),
    );
    if (load !== latestLoad) return;

    // Extract data from API response wrapper { success, data, meta }
    const payload = response?.success ? response.data : response;
    reservations.value = Array.isArray(payload) ? payload : [];
    const { pagination: page } = response as {
      pagination?: { total?: number };
    };
    pagination.total = page?.total ?? reservations.value.length;
    loadFailed.value = false;
    // Every create/confirm/arrive/seat/cancel ends in this reload.
    // The page entry already loaded the stat cards; only later reloads recount.
    if (!background && !initial) notifySeatingChanged();
  } catch (error) {
    if (load !== latestLoad) return;
    console.error("Load reservations error:", error);
    if (!background) loadFailed.value = true;
    if (!background) toast.error(t("reservation.loadError"));
  } finally {
    if (!background) loading.value = false;
  }
}

// Customers book online while this tab is open.
const reservationsPoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  onTick: () => {
    if (loading.value || submitting.value) return;
    return loadReservations({ background: true });
  },
});

/**
 * Create reservation
 */
async function createReservation() {
  if (
    !form.customerName ||
    !form.customerPhone ||
    !formDate.value ||
    !formTime.value ||
    !form.partySize
  ) {
    toast.warning(t("common.fillRequired"));
    return;
  }

  submitting.value = true;
  try {
    const request: CreateReservationRequest = {
      restaurantId: restaurantId.value,
      customerName: form.customerName.trim(),
      customerPhone: form.customerPhone.trim(),
      customerEmail: form.customerEmail?.trim() || undefined,
      partySize: form.partySize,
      reservationDate: formDate.value,
      reservationTime: formTime.value,
      durationMinutes: form.durationMinutes || 90,
      specialRequests: form.specialRequests?.trim() || undefined,
    };

    await ReservationService.createReservation(request);
    toast.success(t("reservation.createSuccess"));
    showCreateDialog.value = false;
    resetForm();
    await loadReservations();
  } catch (error: unknown) {
    markErrorHandled(error);
    console.error("Create reservation error:", error);
    toast.error(
      resolveUserFacingError(error, t, {
        codeKeys: {
          RESERVATION_SLOT_NOT_FOUND: "reservation.errors.slotNotFound",
          RESERVATION_SLOT_UNAVAILABLE: "reservation.errors.slotUnavailable",
          NO_AVAILABLE_TABLE: "reservation.errors.noAvailableTable",
          RESERVATION_TIME_IN_PAST: "reservation.errors.timeInPast",
        },
        fallbackKey: "reservation.createError",
      }).message,
    );
  } finally {
    submitting.value = false;
  }
}

const confirmDiscard = useDiscardGuard();

async function closeCreateDialog() {
  const dirty = Boolean(
    form.customerName ||
    form.customerPhone ||
    form.customerEmail ||
    form.specialRequests ||
    formDate.value ||
    formTime.value,
  );
  if (!(await confirmDiscard(dirty))) return;
  showCreateDialog.value = false;
  resetForm();
}

const findRow = (id: string) => reservations.value.find((r) => r.id === id);

/** Applies a finished write to its row, which may then fall outside the filter. */
function patchRow(id: string, patch: Partial<Reservation>) {
  const row = findRow(id);
  if (!row) return;
  Object.assign(row, patch);
  if (filters.status && row.status !== filters.status) {
    reservations.value = reservations.value.filter((r) => r.id !== id);
    pagination.total--;
    // Other pages exist: pull the next rows up behind the ones shown.
    if (pagination.total > reservations.value.length) {
      pagination.page = Math.min(
        pagination.page,
        Math.ceil(pagination.total / pagination.limit),
      );
      void loadReservations({ background: true });
    }
  }
}

/** A claim: nothing changes until the server has answered. */
async function transition(
  id: string,
  status: ReservationStatus,
  request: () => Promise<{ data?: unknown } | undefined>,
  successKey: string,
  errorKey: string,
) {
  try {
    const response = await track(request);
    const table = (response?.data as ReservationResponse | undefined)?.table
      ?.number;
    patchRow(id, { status, ...(response?.data as Partial<Reservation>) });
    toast.success(
      status === ReservationStatus.SEATED && table
        ? `${t(successKey)} · ${t("queue.heldTable", { table })}`
        : t(successKey),
    );
    notifySeatingChanged();
  } catch (error: unknown) {
    markErrorHandled(error);
    console.error("Reservation action error:", error);
    toast.error(
      resolveUserFacingError(error, t, { fallbackKey: errorKey }).message,
    );
  }
}

/**
 * Confirm reservation
 */
function confirmReservation(id: string) {
  return run(id, async () => {
    const confirmed = await confirmModal({
      type: "warning",
      title: t("reservation.confirmTitle"),
      message: t("reservation.confirmPrompt"),
      confirmLabel: t("reservation.confirmAction"),
    });
    if (!confirmed) return;
    await transition(
      id,
      ReservationStatus.CONFIRMED,
      () => ReservationService.confirmReservation(id),
      "reservation.confirmSuccess",
      "reservation.confirmError",
    );
  });
}

/**
 * Mark arrived: shown at once, put back if the server refuses.
 */
function markArrived(id: string) {
  return run(id, async () => {
    const row = findRow(id);
    if (!row) return;
    const previous = row.status;
    row.status = ReservationStatus.ARRIVED;
    try {
      const response = await track(() => ReservationService.markArrived(id));
      patchRow(id, response?.data as Partial<Reservation>);
      toast.success(t("reservation.arrivedSuccess"));
      notifySeatingChanged();
    } catch (error: unknown) {
      const current = findRow(id);
      if (current?.status === ReservationStatus.ARRIVED) {
        current.status = previous;
      }
      console.error("Mark arrived error:", error);
      toast.error(
        resolveUserFacingError(error, t, {
          fallbackKey: "reservation.arrivedError",
        }).message,
      );
    }
  });
}

/**
 * Mark seated
 */
function markSeated(id: string) {
  return run(id, () =>
    transition(
      id,
      ReservationStatus.SEATED,
      () => ReservationService.markSeated(id),
      "reservation.seatedSuccess",
      "reservation.seatedError",
    ),
  );
}

/**
 * Cancel reservation
 */
function cancelReservation(id: string) {
  return run(id, async () => {
    const confirmed = await confirmModal({
      type: "danger",
      title: t("reservation.cancelTitle"),
      message: t("reservation.cancelPrompt"),
      confirmLabel: t("reservation.cancelAction"),
    });
    if (!confirmed) return;
    await transition(
      id,
      ReservationStatus.CANCELLED,
      () => ReservationService.cancelReservation(id),
      "reservation.cancelSuccess",
      "reservation.cancelError",
    );
  });
}

function markNoShow(id: string) {
  return run(id, async () => {
    const confirmed = await confirmModal({
      type: "danger",
      title: t("reservation.noShowTitle"),
      message: t("reservation.noShowPrompt"),
      confirmLabel: t("reservation.noShow"),
    });
    if (!confirmed) return;
    await transition(
      id,
      ReservationStatus.NO_SHOW,
      () => ReservationService.markNoShow(id),
      "reservation.noShowSuccess",
      "reservation.noShowError",
    );
  });
}

function completeReservation(id: string) {
  return run(id, () =>
    transition(
      id,
      ReservationStatus.COMPLETED,
      () => ReservationService.completeReservation(id),
      "reservation.completeSuccess",
      "reservation.completeError",
    ),
  );
}

function formatAssignedTable(r: ReservationResponse): string {
  if (r.table?.number) return r.table.number;
  if (r.tableId) return `#${r.tableId}`;
  return "";
}

function viewDetail(reservation: ReservationResponse) {
  selectedReservation.value = reservation;
}

/** The one thing staff do next with a booking in this state. */
function nextStep(r: Reservation) {
  const step = {
    pending: ["reservation.confirmReservation", confirmReservation],
    confirmed: ["reservation.markArrived", markArrived],
    arrived: ["reservation.markSeated", markSeated],
    seated: ["reservation.complete", completeReservation],
  }[r.status as string] as [string, (id: string) => unknown] | undefined;
  return step && { label: t(step[0]), run: () => step[1](r.id) };
}

const canCancel = (r: Reservation) =>
  ["pending", "confirmed"].includes(r.status);

const detailRows = computed(() => {
  const r = selectedReservation.value;
  if (!r) return [];
  return [
    [t("reservation.confirmationCode"), r.confirmationCode],
    [t("reservation.status"), getStatusText(r.status)],
    [t("reservation.customerName"), r.customerName],
    [t("reservation.customerPhone"), r.customerPhone],
    [t("reservation.datetime"), `${r.reservationDate} ${r.reservationTime}`],
    [t("reservation.partySize"), `${r.partySize} ${t("reservation.people")}`],
    [t("reservation.table"), formatAssignedTable(r) || "–"],
    [
      t("reservation.duration"),
      `${r.durationMinutes} ${t("reservation.minutes")}`,
    ],
    [t("reservation.specialRequests"), r.specialRequests || "–"],
    [t("reservation.notes"), r.notes || "–"],
  ];
});

function applyFilters() {
  pagination.page = 1;
  loadReservations();
}

function goToPage(page: number) {
  pagination.page = page;
  loadReservations();
}

/**
 * Reset filters
 */
function resetFilters() {
  filters.date = "";
  filters.status = "";
  filters.phone = "";
  pagination.page = 1;
  loadReservations();
}

/**
 * Reset form
 */
function resetForm() {
  form.customerName = "";
  form.customerPhone = "";
  form.customerEmail = "";
  form.partySize = 2;
  form.durationMinutes = 90;
  form.specialRequests = "";
  formDate.value = "";
  formTime.value = "";
}

/**
 * Get status text
 */
function getStatusText(status: string): string {
  const key = `reservation.statusText.${status}`;
  const result = t(key);
  return result === key ? status : result;
}

const STATUS_TONES: Record<string, string> = {
  pending: "badge-warning",
  confirmed: "badge-info",
  arrived: "badge-info",
  seated: "badge-success",
  cancelled: "badge-danger",
  no_show: "badge-danger",
};
const statusBadge = (status: string) => `badge ${STATUS_TONES[status] ?? ""}`;

// Initialize
onMounted(async () => {
  reservationsPoller.start();
  await loadReservations({ initial: true });
});
onBeforeUnmount(() => reservationsPoller.stop());
</script>
