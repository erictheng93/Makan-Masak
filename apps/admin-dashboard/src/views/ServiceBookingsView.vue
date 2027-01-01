<template>
  <div class="ui-page" data-testid="service-bookings-view">
    <header class="ui-page-heading">
      <h1>{{ t("serviceBookings.title") }}</h1>
      <button
        type="button"
        data-testid="service-bookings-refresh"
        class="btn-secondary"
        :disabled="isLoading"
        @click="loadBookings()"
      >
        <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("common.refresh") }}
      </button>
      <p>{{ t("serviceBookings.subtitle") }}</p>
    </header>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <input
          v-model="filters.date"
          data-testid="service-bookings-date"
          type="date"
          :aria-label="t('serviceBookings.filters.date')"
          @change="loadBookings()"
        />
        <select
          v-model="filters.status"
          data-testid="service-bookings-status"
          :aria-label="t('serviceBookings.filters.status')"
          @change="loadBookings()"
        >
          <option value="">
            {{ t("serviceBookings.filters.allStatuses") }}
          </option>
          <option value="pending">
            {{ t("serviceBookings.status.pendingPayment") }}
          </option>
          <option v-for="status in STATUSES" :key="status" :value="status">
            {{ statusLabel(status) }}
          </option>
        </select>
      </div>
      <p v-if="errorMessage" class="ui-field-error px-4 pb-4" role="alert">
        {{ errorMessage }}
      </p>
      <p
        v-if="successMessage"
        class="px-4 pb-4 text-sm text-ios-green"
        role="status"
      >
        {{ successMessage }}
      </p>

      <div
        v-if="isLoading && !bookings.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 5" :key="n" class="ui-skeleton h-12" />
      </div>

      <LoadError
        v-else-if="loadFailed"
        :title="t('serviceBookings.messages.loadFailed')"
        @retry="loadBookings()"
      />

      <div v-else-if="!bookings.length" class="ui-empty-state">
        <CalendarDaysIcon aria-hidden="true" />
        <h2>{{ t("serviceBookings.empty") }}</h2>
        <button
          v-if="filters.date || filters.status"
          type="button"
          class="btn-secondary mt-2"
          data-testid="service-bookings-show-all"
          @click="showAll"
        >
          {{ t("serviceBookings.showAll") }}
        </button>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="booking in bookings"
          :key="booking.id"
          data-testid="service-booking-row"
          class="p-4 text-sm"
        >
          <div class="flex items-center justify-between gap-3">
            <p class="min-w-0 truncate font-semibold">
              {{ booking.serviceNameSnapshot }}
            </p>
            <span :class="STATUS_BADGES[booking.status]">
              {{ statusLabel(booking.status) }}
            </span>
          </div>
          <p class="mt-1">
            {{ booking.bookingDate }} {{ booking.bookingTime }} ·
            {{ t("serviceBookings.partySize", { count: booking.partySize }) }}
          </p>
          <p class="text-ios-secondary [overflow-wrap:anywhere]">
            {{ booking.customerName }} · {{ booking.customerPhone }}
            <template v-if="booking.customerEmail">
              · {{ booking.customerEmail }}
            </template>
          </p>
          <p class="text-xs text-ios-secondary">
            {{ formatCents(booking.amountDueCents) }} ·
            {{ paymentMethodLabel(booking.paymentMethod) }} ·
            {{ paymentStatusLabel(booking.paymentStatus) }} ·
            {{ booking.confirmationCode }}
          </p>
          <p v-if="booking.specialRequests" class="mt-1">
            {{ booking.specialRequests }}
          </p>
          <div class="mt-3 flex flex-wrap gap-2 empty:hidden">
            <button
              v-for="action in actionsFor(booking)"
              :key="action.testId"
              type="button"
              class="btn-sm"
              :class="action.class"
              :data-testid="action.testId"
              :disabled="isPending(booking.id)"
              @click="action.run"
            >
              {{ action.label }}
            </button>
          </div>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("serviceBookings.table.booking") }}</th>
              <th>{{ t("serviceBookings.table.customer") }}</th>
              <th>{{ t("serviceBookings.table.time") }}</th>
              <th>{{ t("serviceBookings.table.payment") }}</th>
              <th>{{ t("serviceBookings.table.status") }}</th>
              <th>
                <span class="sr-only">
                  {{ t("serviceBookings.table.actions") }}
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="booking in bookings"
              :key="booking.id"
              data-testid="service-booking-row"
            >
              <td class="max-w-64">
                <p class="font-medium">{{ booking.serviceNameSnapshot }}</p>
                <p class="text-xs text-ios-secondary">
                  {{ booking.confirmationCode }}
                </p>
                <p
                  v-if="booking.specialRequests"
                  class="text-xs text-ios-secondary"
                >
                  {{ booking.specialRequests }}
                </p>
              </td>
              <td class="text-ios-secondary">
                <p class="font-medium text-ios-text">
                  {{ booking.customerName }}
                </p>
                <p>{{ booking.customerPhone }}</p>
                <p v-if="booking.customerEmail">{{ booking.customerEmail }}</p>
                <p>
                  {{
                    t("serviceBookings.partySize", { count: booking.partySize })
                  }}
                </p>
              </td>
              <td class="whitespace-nowrap">
                <p>{{ booking.bookingDate }}</p>
                <p>{{ booking.bookingTime }}</p>
              </td>
              <td class="whitespace-nowrap">
                <p class="font-medium">
                  {{ formatCents(booking.amountDueCents) }}
                </p>
                <p class="text-xs text-ios-secondary">
                  {{ paymentMethodLabel(booking.paymentMethod) }} ·
                  {{ paymentStatusLabel(booking.paymentStatus) }}
                </p>
              </td>
              <td>
                <span :class="STATUS_BADGES[booking.status]">
                  {{ statusLabel(booking.status) }}
                </span>
              </td>
              <td>
                <div class="flex justify-end gap-1">
                  <button
                    v-for="action in actionsFor(booking)"
                    :key="action.testId"
                    type="button"
                    class="btn-sm"
                    :class="action.class"
                    :data-testid="action.testId"
                    :disabled="isPending(booking.id)"
                    @click="action.run"
                  >
                    {{ action.label }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { useI18n } from "@/i18n";
import { useAuthStore } from "@/stores/auth";
import { useCurrency } from "@/composables/useCurrency";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { markErrorHandled } from "@/utils/errorHandler";
import { ArrowPathIcon, CalendarDaysIcon } from "@heroicons/vue/24/outline";
import {
  serviceBookingsService,
  type ServiceBooking,
  type ServiceBookingStatus,
} from "@/services/serviceBookingsService";
import { useRowWrites } from "@/composables/useRowWrites";

const authStore = useAuthStore();
const { t } = useI18n();
const { formatPrice } = useCurrency();
const { confirm } = useConfirmModal();
const today = toLocalDateStr(new Date());
const isCompact = useIsCompactViewport();
const STATUSES = ["confirmed", "completed", "no_show", "cancelled"] as const;
const STATUS_BADGES: Record<ServiceBookingStatus, string> = {
  pending: "badge badge-warning",
  confirmed: "badge badge-info",
  completed: "badge badge-success",
  cancelled: "badge",
  no_show: "badge badge-danger",
};

const bookings = ref<ServiceBooking[]>([]);
const isLoading = ref(false);
const { run, isPending, track, read } = useRowWrites<string>();
let latestLoad = 0;
const loadFailed = ref(false);
const errorMessage = ref("");
const successMessage = ref("");

const filters = reactive<{
  date: string;
  status: "" | ServiceBookingStatus;
}>({
  date: today,
  status: "",
});

watch(
  () => authStore.restaurantId,
  () => {
    void loadBookings();
  },
);

// Customers book while this page is open. Skip a tick mid-load.
const bookingsPoller = createVisibilityAwarePoller({
  intervalMs: 30_000,
  onTick: () => {
    if (isLoading.value) return;
    return loadBookings({ background: true });
  },
});

onMounted(() => {
  void loadBookings();
  bookingsPoller.start();
});
onBeforeUnmount(() => bookingsPoller.stop());

/**
 * A background tick keeps the rows on screen and leaves the messages alone,
 * so it neither flashes the loading row nor clears a success notice. A load
 * the user asked for that fails must not leave another filter's rows.
 */
async function loadBookings({ background = false } = {}) {
  if (!authStore.restaurantId) {
    bookings.value = [];
    return;
  }
  if (!background) {
    isLoading.value = true;
    errorMessage.value = "";
    successMessage.value = "";
  }
  const load = ++latestLoad;
  try {
    const rows = await read(() =>
      serviceBookingsService.listBookings({
        restaurantId: authStore.restaurantId!,
        date: filters.date || undefined,
        status: filters.status || undefined,
      }),
    );
    if (load === latestLoad) {
      bookings.value = rows;
      loadFailed.value = false;
    }
  } catch (error) {
    if (load !== latestLoad) return;
    console.error("Load service bookings failed:", error);
    if (!background) {
      bookings.value = [];
      loadFailed.value = true;
      markErrorHandled(error);
    }
  } finally {
    if (!background && load === latestLoad) isLoading.value = false;
  }
}

const findBooking = (id: string) =>
  bookings.value.find((booking) => booking.id === id);

/** Applies the server's row, which may then fall outside the status filter. */
function patchBooking(id: string, updated: Partial<ServiceBooking>) {
  const row = findBooking(id);
  if (!row) return;
  Object.assign(row, updated);
  if (filters.status && row.status !== filters.status) {
    bookings.value = bookings.value.filter((booking) => booking.id !== id);
  }
}

function runAction(id: string, action: () => Promise<string>) {
  return run(id, async () => {
    errorMessage.value = "";
    successMessage.value = "";
    try {
      successMessage.value = await action();
    } catch (error) {
      markErrorHandled(error); // shown above the list
      console.error("Service booking action failed:", error);
      errorMessage.value = resolveUserFacingError(error, t, {
        codeKeys: {
          BOOKING_REFUND_FAILED: "serviceBookings.messages.cancelRefundFailed",
        },
        fallbackKey: "serviceBookings.messages.updateFailed",
      }).message;
      // A failed refund still cancelled the booking.
      await loadBookings({ background: true });
    }
  });
}

async function confirmCash(id: string): Promise<string> {
  patchBooking(id, await track(() => serviceBookingsService.confirmCash(id)));
  return t("serviceBookings.messages.confirmCashSuccess");
}

/** Shows the new status at once and puts the old one back on failure. */
async function setStatusNow(
  id: string,
  status: ServiceBookingStatus,
  request: () => Promise<ServiceBooking>,
) {
  const row = findBooking(id);
  if (!row) return;
  const previous = row.status;
  row.status = status;
  try {
    patchBooking(id, await track(request));
  } catch (error) {
    const current = findBooking(id);
    if (current?.status === status) current.status = previous;
    throw error;
  }
}

async function completeBooking(id: string): Promise<string> {
  await setStatusNow(id, "completed", () =>
    serviceBookingsService.complete(id),
  );
  return t("serviceBookings.messages.completeSuccess");
}

async function askNoShow(id: string) {
  const confirmed = await confirm({
    type: "danger",
    title: t("serviceBookings.actions.noShow"),
    message: t("serviceBookings.messages.noShowConfirm"),
    confirmLabel: t("serviceBookings.actions.noShow"),
  });
  if (confirmed) await runAction(id, () => markNoShow(id));
}

async function markNoShow(id: string): Promise<string> {
  await setStatusNow(id, "no_show", () =>
    serviceBookingsService.markNoShow(id),
  );
  return t("serviceBookings.messages.noShowSuccess");
}

function holdsPayment(booking: ServiceBooking): boolean {
  return (
    booking.amountPaidCents > 0 &&
    (booking.paymentStatus === "paid" ||
      booking.paymentStatus === "deposit_paid")
  );
}

/** Cancelled, but returning the credits failed: cancelling again retries it. */
function needsRefundRetry(booking: ServiceBooking): boolean {
  return (
    booking.status === "cancelled" &&
    booking.paymentMethod === "credits" &&
    holdsPayment(booking)
  );
}

async function cancelBooking(booking: ServiceBooking) {
  if (!needsRefundRetry(booking)) {
    const paid = holdsPayment(booking);
    const label = t(
      paid
        ? "serviceBookings.actions.cancelAndRefund"
        : "serviceBookings.actions.cancelBooking",
    );
    const confirmed = await confirm({
      type: "danger",
      title: label,
      message: paid
        ? t("serviceBookings.messages.cancelRefundConfirm", {
            amount: formatCents(booking.amountPaidCents),
          })
        : t("serviceBookings.messages.cancelConfirm"),
      confirmLabel: label,
    });
    if (!confirmed) return;
  }
  await runAction(booking.id, async () => {
    patchBooking(
      booking.id,
      await track(() => serviceBookingsService.cancel(booking.id)),
    );
    return t("serviceBookings.messages.cancelSuccess");
  });
}

function showAll() {
  filters.date = "";
  filters.status = "";
  void loadBookings();
}

/** One list for the table row and the phone block. */
function actionsFor(booking: ServiceBooking) {
  const id = booking.id;
  const actions = [];
  if (booking.status === "pending") {
    actions.push({
      testId: `booking-confirm-cash-${id}`,
      class: "btn-primary",
      label: t("serviceBookings.actions.confirmCash"),
      run: () => runAction(id, () => confirmCash(id)),
    });
  }
  if (booking.status === "confirmed") {
    actions.push(
      {
        testId: `booking-complete-${id}`,
        class: "btn-secondary",
        label: t("serviceBookings.actions.complete"),
        run: () => runAction(id, () => completeBooking(id)),
      },
      {
        testId: `booking-no-show-${id}`,
        class: "btn-secondary",
        label: t("serviceBookings.actions.noShow"),
        run: () => askNoShow(id),
      },
    );
  }
  const retry = needsRefundRetry(booking);
  if (["pending", "confirmed"].includes(booking.status) || retry) {
    actions.push({
      testId: `booking-cancel-${id}`,
      class: "btn-ghost text-ios-red",
      label: retry
        ? t("serviceBookings.actions.retryRefund")
        : t("serviceBookings.actions.cancelBooking"),
      run: () => cancelBooking(booking),
    });
  }
  return actions;
}

function formatCents(cents: number): string {
  return formatPrice(cents / 100);
}

function statusLabel(status: ServiceBookingStatus): string {
  return t(`serviceBookings.status.${status}`);
}

function paymentMethodLabel(method: ServiceBooking["paymentMethod"]): string {
  return t(`serviceBookings.paymentMethods.${method}`);
}

function paymentStatusLabel(status: ServiceBooking["paymentStatus"]): string {
  return t(`serviceBookings.paymentStatuses.${status}`);
}
</script>
