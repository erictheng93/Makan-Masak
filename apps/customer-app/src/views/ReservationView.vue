<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('reservationBooking.title')"
      :subtitle="restaurant?.name"
      @back="goBack"
    />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div v-if="isLoadingRestaurant" class="space-y-6" aria-busy="true">
        <p class="sr-only">{{ t("serviceBooking.loading") }}</p>
        <div class="ui-skeleton h-56" />
        <div class="ui-skeleton h-72" />
      </div>
      <div v-else-if="loadError" class="ui-panel ui-empty-state" role="alert">
        <ExclamationTriangleIcon aria-hidden="true" />
        <h2>{{ loadError }}</h2>
        <button type="button" class="btn-primary" @click="start">
          {{ t("common.retry") }}
        </button>
      </div>

      <ModuleUnavailable
        v-else-if="moduleUnavailable"
        :message="t(moduleUnavailableI18nKey('reservation'))"
      />

      <template v-else-if="restaurant">
        <p
          class="px-1 text-sm text-ios-secondary"
          data-testid="reservation-restaurant-summary"
        >
          {{ restaurant.address || restaurant.name }}
        </p>

        <form
          v-if="!createdReservation"
          class="space-y-6"
          novalidate
          @submit.prevent="submit"
        >
          <section class="ui-panel space-y-4 p-4">
            <h2 class="text-base font-semibold">
              {{ t("serviceBooking.when") }}
            </h2>
            <div class="grid gap-4">
              <FormField
                id="reservation-date"
                v-model="bookingDate"
                data-testid="reservation-date"
                :label="t('serviceBooking.bookingDate')"
                type="date"
                :min="today"
                @change="reload"
              />
              <div class="flex items-center justify-between gap-3">
                <label class="text-sm font-medium" for="reservation-party">
                  {{ t("serviceBooking.partySize") }}
                </label>
                <div class="ui-stepper">
                  <button
                    type="button"
                    :aria-label="t('customizationLimits.decrease')"
                    :disabled="form.partySize <= 1"
                    @click="changeParty(-1)"
                  >
                    <MinusIcon aria-hidden="true" />
                  </button>
                  <input
                    id="reservation-party"
                    v-model.number="form.partySize"
                    data-testid="reservation-party-size"
                    type="number"
                    inputmode="numeric"
                    min="1"
                    max="20"
                    class="w-14 !border-0 !bg-transparent !px-0 text-center font-semibold"
                    @change="reload"
                  />
                  <button
                    type="button"
                    :aria-label="t('customizationLimits.increase')"
                    :disabled="form.partySize >= 20"
                    @click="changeParty(1)"
                  >
                    <PlusIcon aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <div
              v-if="isLoadingSlots && !slots.length"
              class="ui-skeleton h-24"
            />
            <div v-else class="grid grid-cols-3 gap-2">
              <button
                v-for="slot in slots"
                :key="slot.time"
                type="button"
                data-testid="reservation-slot"
                class="flex-col !gap-0 !px-2"
                :class="
                  chosen?.time === slot.time ? 'btn-primary' : 'btn-secondary'
                "
                :disabled="!slot.available"
                :aria-pressed="chosen?.time === slot.time"
                @click="selectedTime = slot.time"
              >
                <span class="text-base tabular-nums">{{ slot.time }}</span>
                <span class="text-xs font-normal">
                  {{
                    slot.available
                      ? tWithParams("serviceBooking.slotRemaining", {
                          count: slot.remainingTables,
                        })
                      : t("serviceBooking.slotFull")
                  }}
                </span>
              </button>
            </div>
            <p
              v-if="!slots.length && !isLoadingSlots && !errorMessage"
              data-testid="reservation-empty-slots"
              class="text-sm text-ios-secondary"
            >
              {{ t("serviceBooking.noSlots") }}
            </p>
            <p
              v-if="errorMessage && messageContext === 'availability'"
              class="ui-field-error"
              role="alert"
            >
              {{ errorMessage }}
            </p>
            <button
              type="button"
              data-testid="reservation-load-slots"
              class="btn-ghost -ml-3"
              :disabled="isLoadingSlots"
              @click="reload"
            >
              <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("serviceBooking.checkSlots") }}
            </button>
          </section>

          <section class="ui-panel space-y-4 p-4">
            <h2 class="text-base font-semibold">
              {{ t("serviceBooking.who") }}
            </h2>
            <FormField
              id="reservation-name"
              v-model="form.customerName"
              data-testid="reservation-name"
              :label="t('serviceBooking.name')"
              :error="fieldErrors.name"
              autocomplete="name"
              maxlength="100"
              required
            />
            <FormField
              id="reservation-phone"
              v-model="form.customerPhone"
              data-testid="reservation-phone"
              :label="t('serviceBooking.phone')"
              :error="fieldErrors.phone"
              type="tel"
              autocomplete="tel"
              maxlength="30"
              required
            />
            <FormField
              id="reservation-email"
              v-model="form.customerEmail"
              data-testid="reservation-email"
              :label="t('serviceBooking.emailOptional')"
              :error="fieldErrors.email"
              type="email"
              autocomplete="email"
              maxlength="254"
            />
            <FormField
              id="reservation-requests"
              v-model="form.specialRequests"
              data-testid="reservation-requests"
              :label="t('serviceBooking.notes')"
              multiline
              rows="2"
              maxlength="500"
            />
          </section>

          <div class="space-y-3">
            <p
              data-testid="booking-summary"
              class="text-center text-base font-semibold"
              aria-live="polite"
            >
              {{ summary }}
            </p>
            <p
              v-if="errorMessage && messageContext === 'create'"
              class="ui-field-error text-center"
              role="alert"
            >
              {{ errorMessage }}
            </p>
            <button
              type="submit"
              data-testid="reservation-create"
              class="btn-primary btn-lg w-full"
              :disabled="isCreating || isLoadingSlots || !chosen"
            >
              {{
                isCreating
                  ? t("serviceBooking.creating")
                  : t("serviceBooking.create")
              }}
            </button>
          </div>
        </form>

        <section
          v-else
          class="ui-panel space-y-3 p-4"
          data-testid="reservation-confirmation"
          tabindex="-1"
          role="status"
        >
          <CheckCircleIcon
            class="h-10 w-10 text-ios-green"
            aria-hidden="true"
          />
          <h2 class="text-xl font-semibold">
            {{ t("serviceBooking.created") }}
          </h2>
          <div>
            <p class="text-xs text-ios-secondary">
              {{ t("serviceBooking.confirmationCode") }}
            </p>
            <p class="break-all text-3xl font-semibold tabular-nums">
              {{ createdReservation.confirmationCode }}
            </p>
          </div>
          <p class="text-base font-semibold">
            {{
              summaryOf(
                createdReservation.reservationDate,
                createdReservation.reservationTime,
                createdReservation.partySize,
              )
            }}
            <span :class="statusBadge(createdReservation.status)">
              {{ reservationStatusLabel(createdReservation.status) }}
            </span>
          </p>
          <p v-if="restaurant.address" class="text-sm">
            {{ restaurant.name }} · {{ restaurant.address }}
          </p>
          <p class="text-sm text-ios-secondary">
            {{ t("serviceBooking.howToCancel") }}
          </p>
          <button
            type="button"
            data-testid="reservation-new"
            class="btn-secondary w-full"
            @click="startAnother"
          >
            {{ t("serviceBooking.newBooking") }}
          </button>
        </section>

        <section class="ui-panel space-y-3 p-4">
          <h2 class="text-base font-semibold">
            {{ t("serviceBooking.lookupTitle") }}
          </h2>
          <form class="space-y-3" novalidate @submit.prevent="lookUp">
            <FormField
              id="reservation-verify-code"
              v-model="verifyCode"
              data-testid="reservation-verify-code"
              :label="t('serviceBooking.confirmationCode')"
              :placeholder="t('serviceBooking.confirmationCodePlaceholder')"
              autocapitalize="characters"
              spellcheck="false"
            />
            <button
              type="submit"
              data-testid="reservation-verify"
              class="btn-secondary w-full"
            >
              {{ t("serviceBooking.lookup") }}
            </button>
          </form>
          <p
            v-if="errorMessage && messageContext === 'lookup'"
            class="ui-field-error"
            role="alert"
          >
            {{ errorMessage }}
          </p>
          <p
            v-if="successMessage && messageContext === 'lookup'"
            class="text-sm text-ios-green"
            role="status"
          >
            {{ successMessage }}
          </p>
          <div
            v-if="verifiedReservation"
            data-testid="reservation-verified"
            tabindex="-1"
            role="status"
            class="space-y-2 border-t border-ios-separator pt-3 text-sm"
          >
            <p>
              {{ verifiedReservation.reservationDate }}
              {{ verifiedReservation.reservationTime }} ·
              {{
                tWithParams("waitingList.form.partySizeOption", {
                  size: verifiedReservation.partySize,
                })
              }}
              <span :class="statusBadge(verifiedReservation.status)">
                {{ reservationStatusLabel(verifiedReservation.status) }}
              </span>
            </p>
            <button
              v-if="canCancel(verifiedReservation.status)"
              type="button"
              data-testid="reservation-cancel"
              class="btn-ghost text-ios-red -ml-3"
              :disabled="isCancelling"
              @click="cancel"
            >
              {{ t("serviceBooking.cancel") }}
            </button>
          </div>
        </section>
      </template>
    </main>
  </div>
</template>
<script setup lang="ts">
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  MinusIcon,
  PlusIcon,
} from "@heroicons/vue/24/outline";
import AppBar from "@/components/AppBar.vue";
import FormField from "@/components/FormField.vue";
import { formatShopDay, shopDay } from "@/utils/shop-time";
import { bookingFieldErrors, focusFirstInvalid } from "@/utils/booking-form";
import ModuleUnavailable from "@/components/ModuleUnavailable.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import {
  isModuleNotEnabled,
  moduleUnavailableI18nKey,
} from "@/utils/module-unavailable";
import { computed, onMounted, reactive, ref, nextTick } from "vue";
import { useRouter } from "vue-router";
import type {
  ReservationResponse,
  ReservationStatus,
  Restaurant,
  TimeSlotAvailability,
} from "@makanmasak/shared-types";
import { useI18n } from "@/composables/useI18n";
import { menuApi } from "@/services/menuApi";
import { reservationsApi } from "@/services/reservationsApi";

const props = defineProps<{ restaurantId: string }>();

const router = useRouter();
const { t, tWithParams, currentLanguage } = useI18n();
const restaurant = ref<Restaurant | null>(null);
const slots = ref<TimeSlotAvailability[]>([]);
const createdReservation = ref<ReservationResponse | null>(null);
const verifiedReservation = ref<ReservationResponse | null>(null);
const isLoadingRestaurant = ref(true);
const isLoadingSlots = ref(false);
const isCreating = ref(false);
const isCancelling = ref(false);
const loadError = ref("");
const messageContext = ref("availability");
const errorMessage = ref("");
// The shop no longer offers this feature: a calm state, never a retry prompt.
const moduleUnavailable = ref(false);
const successMessage = ref("");
// The shop's day, once the restaurant has told us its time zone.
const today = ref("");
const bookingDate = ref("");
const fieldErrors = ref({ name: "", phone: "", email: "" });
// What the diner asked for. It stays through another day or party size, and
// counts only while the times on screen have it open.
const selectedTime = ref("");
const chosen = computed(() =>
  slots.value.find(
    (slot) => slot.available && slot.time === selectedTime.value,
  ),
);
let availabilityRequest = 0;
const verifyCode = ref("");
const createIdempotencyKey = ref(crypto.randomUUID());
const lastCreatePayload = ref<string | null>(null);
const cancelIdempotencyKey = ref("");
const lastCancelPayload = ref<string | null>(null);
const form = reactive({
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  partySize: 2,
  specialRequests: "",
});

const { confirm } = useConfirmModal();
const confirmCancel = () =>
  confirm({
    title: t("serviceBooking.cancel"),
    message: t("serviceBooking.cancelMessage"),
    confirmLabel: t("serviceBooking.cancelAnyway"),
    cancelLabel: t("serviceBooking.keep"),
  });

const summaryOf = (date: string, time: string, count: number) =>
  tWithParams("serviceBooking.summary", {
    date: formatShopDay(date, currentLanguage?.value ?? "zh-TW"),
    time,
    count,
  });

const summary = computed(() =>
  chosen.value
    ? summaryOf(bookingDate.value, chosen.value.time, form.partySize)
    : t("serviceBooking.summaryPending"),
);

async function start() {
  await loadRestaurant();
  await loadAvailability();
}

onMounted(start);

function reload() {
  messageContext.value = "availability";
  void loadAvailability();
}

function changeParty(delta: number) {
  form.partySize = Math.min(20, Math.max(1, form.partySize + delta));
  reload();
}

async function submit(event: Event) {
  messageContext.value = "create";
  errorMessage.value = "";
  fieldErrors.value = bookingFieldErrors(form, t);
  if (Object.values(fieldErrors.value).some(Boolean)) {
    await focusFirstInvalid(event.currentTarget as HTMLElement);
    return;
  }
  await createReservation();
}

function startAnother() {
  createdReservation.value = null;
  form.specialRequests = "";
}

function lookUp() {
  messageContext.value = "lookup";
  void verifyReservation();
}

async function cancel() {
  if (!(await confirmCancel())) return;
  messageContext.value = "lookup";
  await cancelVerifiedReservation();
}

async function loadRestaurant() {
  isLoadingRestaurant.value = true;
  loadError.value = "";
  try {
    restaurant.value = await menuApi.getRestaurant(props.restaurantId);
    today.value = shopDay(restaurant.value?.timezone);
    bookingDate.value ||= today.value;
  } catch (error) {
    console.error("Load reservation restaurant failed:", error);
    loadError.value = t("serviceBooking.loadFailed");
  } finally {
    isLoadingRestaurant.value = false;
  }
}

async function loadAvailability() {
  if (!restaurant.value || !bookingDate.value) return;
  const request = ++availabilityRequest;
  isLoadingSlots.value = true;
  errorMessage.value = "";
  try {
    const availability = await reservationsApi.getAvailability({
      restaurantId: props.restaurantId,
      date: bookingDate.value,
      partySize: form.partySize,
    });
    if (request !== availabilityRequest) return;
    slots.value = availability.slots;
    selectedTime.value ||=
      availability.slots.find((slot) => slot.available)?.time ?? "";
  } catch (error) {
    if (request !== availabilityRequest) return;
    if (isModuleNotEnabled(error)) {
      moduleUnavailable.value = true;
      return;
    }
    console.error("Load reservation availability failed:", error);
    slots.value = [];
    errorMessage.value = t("serviceBooking.slotsFailed");
  } finally {
    if (request === availabilityRequest) isLoadingSlots.value = false;
  }
}

async function createReservation() {
  if (!chosen.value || isCreating.value) return;
  isCreating.value = true;
  errorMessage.value = "";
  successMessage.value = "";
  const input = {
    restaurantId: props.restaurantId,
    customerName: form.customerName.trim(),
    customerPhone: form.customerPhone.trim(),
    customerEmail: form.customerEmail.trim() || undefined,
    partySize: form.partySize,
    reservationDate: bookingDate.value,
    reservationTime: chosen.value.time,
    specialRequests: form.specialRequests.trim() || undefined,
  };
  const payload = JSON.stringify(input);
  if (lastCreatePayload.value !== payload) {
    createIdempotencyKey.value = crypto.randomUUID();
    lastCreatePayload.value = payload;
  }
  try {
    createdReservation.value = await reservationsApi.create(
      input,
      createIdempotencyKey.value,
    );
    verifyCode.value = createdReservation.value.confirmationCode;
    verifiedReservation.value = createdReservation.value;
    // Keep the same key through a failed request so a retry is safe, but do
    // not reuse a completed operation's key for a separate reservation.
    createIdempotencyKey.value = crypto.randomUUID();
    lastCreatePayload.value = null;
    await loadAvailability();
    await nextTick();
    const confirmation = document.querySelector<HTMLElement>(
      '[data-testid="reservation-confirmation"]',
    );
    confirmation?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    confirmation?.focus();
  } catch (error) {
    if (isModuleNotEnabled(error)) {
      moduleUnavailable.value = true;
      return;
    }
    console.error("Create reservation failed:", error);
    errorMessage.value = t("serviceBooking.createFailed");
  } finally {
    isCreating.value = false;
  }
}

async function verifyReservation() {
  if (!verifyCode.value.trim()) return;
  errorMessage.value = "";
  successMessage.value = "";
  cancelIdempotencyKey.value = "";
  lastCancelPayload.value = null;
  try {
    verifiedReservation.value = await reservationsApi.verify(
      verifyCode.value.trim(),
    );
  } catch (error) {
    console.error("Verify reservation failed:", error);
    errorMessage.value = t("serviceBooking.lookupFailed");
  }
}

async function cancelVerifiedReservation() {
  if (!verifiedReservation.value || !verifyCode.value.trim()) return;
  isCancelling.value = true;
  errorMessage.value = "";
  successMessage.value = "";
  const input = {
    reservationId: verifiedReservation.value.id,
    confirmationCode: verifyCode.value.trim(),
  };
  const payload = JSON.stringify(input);
  if (lastCancelPayload.value !== payload) {
    cancelIdempotencyKey.value = crypto.randomUUID();
    lastCancelPayload.value = payload;
  }
  try {
    const cancelled = await reservationsApi.cancel(
      input,
      cancelIdempotencyKey.value,
    );
    verifiedReservation.value = cancelled;
    if (createdReservation.value?.id === cancelled.id) {
      createdReservation.value = cancelled;
    }
    successMessage.value = t("serviceBooking.cancelSuccess");
    await loadAvailability();
    await nextTick();
    document
      .querySelector<HTMLElement>('[data-testid="reservation-verified"]')
      ?.focus();
  } catch (error) {
    console.error("Cancel reservation failed:", error);
    errorMessage.value = t("serviceBooking.cancelFailed");
  } finally {
    isCancelling.value = false;
  }
}

function canCancel(status: ReservationStatus) {
  return status === "pending" || status === "confirmed";
}

function reservationStatusLabel(status: ReservationStatus) {
  const supported = [
    "pending",
    "confirmed",
    "cancelled",
    "completed",
    "no_show",
  ];
  return supported.includes(status)
    ? t(`serviceBooking.bookingStatus.${status}`)
    : status;
}

function statusBadge(status: ReservationStatus) {
  if (status === "confirmed") return "badge badge-success";
  if (status === "pending") return "badge badge-warning";
  return "badge";
}

function goBack() {
  router.push({
    name: "ShopMenu",
    params: { restaurantId: props.restaurantId },
  });
}
</script>
