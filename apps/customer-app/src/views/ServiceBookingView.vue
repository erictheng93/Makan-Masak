<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('serviceBooking.title')"
      :subtitle="serviceItem?.name"
      @back="goBack"
    />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div v-if="isLoadingService" class="space-y-6" aria-busy="true">
        <p class="sr-only">{{ t("serviceBooking.loadingService") }}</p>
        <div class="ui-skeleton h-32" />
        <div class="ui-skeleton h-56" />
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
        :message="t(moduleUnavailableI18nKey('serviceBooking'))"
      />

      <template v-else-if="serviceItem">
        <section
          class="ui-panel space-y-1 p-4"
          data-testid="service-booking-service-summary"
        >
          <h2 class="text-base font-semibold">{{ serviceItem.name }}</h2>
          <p class="text-sm text-ios-secondary">
            {{ serviceTypeLabel(serviceItem.serviceType) }}
            <template v-if="serviceItem.durationMinutes">
              ·
              {{
                tWithParams("serviceBooking.durationMinutes", {
                  minutes: serviceItem.durationMinutes,
                })
              }}
            </template>
          </p>
          <p v-if="serviceItem.description" class="text-sm">
            {{ serviceItem.description }}
          </p>
          <p class="pt-1 text-lg font-semibold tabular-nums">
            {{ servicePriceLabel }}
          </p>
          <p
            v-if="terms"
            data-testid="service-booking-terms"
            class="text-sm text-ios-secondary"
          >
            {{ terms }}
          </p>
        </section>

        <form
          v-if="!booking"
          class="space-y-6"
          novalidate
          @submit.prevent="submit"
        >
          <section class="ui-panel space-y-4 p-4">
            <h2 class="text-base font-semibold">
              {{ t("serviceBooking.when") }}
            </h2>
            <div class="grid">
              <FormField
                id="service-booking-date"
                v-model="bookingDate"
                data-testid="service-booking-date"
                :label="t('serviceBooking.bookingDate')"
                type="date"
                :min="today"
                @change="reload"
              />
            </div>

            <div
              v-if="isLoadingSlots && !slots.length"
              class="ui-skeleton h-24"
            />
            <div v-else class="grid grid-cols-3 gap-2">
              <button
                v-for="slot in slots"
                :key="slot.timeSlot"
                type="button"
                data-testid="service-booking-slot"
                class="flex-col !gap-0 !px-2"
                :class="
                  chosen?.timeSlot === slot.timeSlot
                    ? 'btn-primary'
                    : 'btn-secondary'
                "
                :disabled="!slot.isAvailable"
                :aria-pressed="chosen?.timeSlot === slot.timeSlot"
                @click="selectedTime = slot.timeSlot"
              >
                <span class="text-base tabular-nums">{{ slot.timeSlot }}</span>
                <span class="text-xs font-normal">
                  {{
                    !slot.isAvailable
                      ? t("serviceBooking.slotFull")
                      : slot.remaining === null
                        ? t("serviceBooking.slotAvailable")
                        : tWithParams("serviceBooking.slotRemaining", {
                            count: slot.remaining,
                          })
                  }}
                </span>
              </button>
            </div>
            <p
              v-if="!slots.length && !isLoadingSlots && !errorMessage"
              data-testid="service-booking-empty-slots"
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
              data-testid="service-booking-load-slots"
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
              id="service-booking-name"
              v-model="form.customerName"
              data-testid="service-booking-name"
              :label="t('serviceBooking.name')"
              :error="fieldErrors.name"
              autocomplete="name"
              maxlength="100"
              required
            />
            <FormField
              id="service-booking-phone"
              v-model="form.customerPhone"
              data-testid="service-booking-phone"
              :label="t('serviceBooking.phone')"
              :error="fieldErrors.phone"
              type="tel"
              autocomplete="tel"
              required
            />
            <FormField
              id="service-booking-email"
              v-model="form.customerEmail"
              data-testid="service-booking-email"
              :label="t('serviceBooking.emailOptional')"
              :error="fieldErrors.email"
              type="email"
              autocomplete="email"
            />
            <div class="flex items-center justify-between gap-3">
              <label class="text-sm font-medium" for="service-booking-party">
                {{ t("serviceBooking.partySize") }}
              </label>
              <div class="ui-stepper">
                <button
                  type="button"
                  :aria-label="t('customizationLimits.decrease')"
                  :disabled="form.partySize <= 1"
                  @click="form.partySize -= 1"
                >
                  <MinusIcon aria-hidden="true" />
                </button>
                <input
                  id="service-booking-party"
                  v-model.number="form.partySize"
                  data-testid="service-booking-party-size"
                  type="number"
                  inputmode="numeric"
                  min="1"
                  max="100"
                  class="w-14 !border-0 !bg-transparent !px-0 text-center font-semibold"
                />
                <button
                  type="button"
                  :aria-label="t('customizationLimits.increase')"
                  :disabled="form.partySize >= 100"
                  @click="form.partySize += 1"
                >
                  <PlusIcon aria-hidden="true" />
                </button>
              </div>
            </div>
            <FormField
              id="service-booking-voucher"
              v-model="form.voucherCode"
              data-testid="service-booking-voucher"
              :label="t('serviceBooking.voucherCode')"
              maxlength="64"
              spellcheck="false"
            />
            <FormField
              id="service-booking-requests"
              v-model="form.specialRequests"
              data-testid="service-booking-requests"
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
              data-testid="service-booking-create"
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
          data-testid="service-booking-confirmation"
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
              {{ booking.confirmationCode }}
            </p>
          </div>
          <p class="text-base font-semibold">
            {{
              summaryOf(
                booking.bookingDate,
                booking.bookingTime,
                booking.partySize,
              )
            }}
          </p>
          <p v-if="shop?.address" class="text-sm">
            {{ shop.name }} · {{ shop.address }}
          </p>
          <dl class="space-y-1 text-sm">
            <div
              v-if="booking.paymentRequirement !== 'none'"
              class="flex justify-between gap-3"
            >
              <dt class="text-ios-secondary">
                {{ t("serviceBooking.amountDue") }}
              </dt>
              <dd class="font-semibold tabular-nums">
                {{ formatPrice(booking.amountDueCents / 100) }}
              </dd>
            </div>
            <div>
              <dt class="text-ios-secondary">
                {{ t("serviceBooking.status") }}
              </dt>
              <dd class="font-semibold">
                {{ bookingStatusLabel(booking) }}
              </dd>
            </div>
            <div class="flex justify-between gap-3">
              <dt class="text-ios-secondary">
                {{ t("serviceBooking.paymentStatusLabel") }}
              </dt>
              <dd class="font-semibold">{{ paymentStatusLabel(booking) }}</dd>
            </div>
          </dl>
          <form
            v-if="canPayWithCredits"
            class="space-y-3 border-t border-ios-separator pt-3"
            novalidate
            @submit.prevent="pay"
          >
            <FormField
              id="service-booking-credit-id"
              v-model="creditCardPublicId"
              data-testid="service-booking-credit-id"
              :label="t('serviceBooking.creditCardPlaceholder')"
              spellcheck="false"
              autocomplete="off"
            />
            <FormField
              id="service-booking-credit-pin"
              v-model="creditPin"
              data-testid="service-booking-credit-pin"
              :label="t('serviceBooking.creditPinPlaceholder')"
              type="password"
              inputmode="numeric"
              autocomplete="off"
            />
            <button
              type="submit"
              data-testid="service-booking-pay"
              class="btn-primary btn-lg w-full"
              :disabled="isPaying || !creditCardPublicId.trim()"
            >
              {{ t("serviceBooking.payWithCredits") }}
            </button>
          </form>
          <p
            v-if="errorMessage && messageContext === 'payment'"
            class="ui-field-error"
            role="alert"
          >
            {{ errorMessage }}
          </p>
          <p
            v-if="successMessage && messageContext === 'payment'"
            class="text-sm text-ios-green"
            role="status"
          >
            {{ successMessage }}
          </p>
          <p class="text-sm text-ios-secondary">
            {{ t("serviceBooking.howToCancel") }}
          </p>
          <button
            type="button"
            data-testid="service-booking-new"
            class="btn-secondary w-full"
            @click="booking = null"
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
              id="service-booking-verify-code"
              v-model="verifyCode"
              data-testid="service-booking-verify-code"
              :label="t('serviceBooking.confirmationCode')"
              :placeholder="t('serviceBooking.confirmationCodePlaceholder')"
              spellcheck="false"
            />
            <FormField
              id="service-booking-verify-contact"
              v-model="verifyContact"
              data-testid="service-booking-verify-contact"
              :label="t('serviceBooking.contactPlaceholder')"
            />
            <button
              type="submit"
              data-testid="service-booking-verify"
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
            v-if="verifiedBooking"
            data-testid="service-booking-verified"
            tabindex="-1"
            role="status"
            class="space-y-2 border-t border-ios-separator pt-3 text-sm"
          >
            <p>
              {{ verifiedBooking.serviceNameSnapshot }} ·
              {{ verifiedBooking.bookingDate }}
              {{ verifiedBooking.bookingTime }} ·
              {{ bookingStatusLabel(verifiedBooking) }} ·
              {{ paymentStatusLabel(verifiedBooking) }}
            </p>
            <button
              v-if="
                verifiedBooking.status === 'pending' ||
                verifiedBooking.status === 'confirmed' ||
                refundPending(verifiedBooking)
              "
              type="button"
              data-testid="service-booking-cancel"
              class="btn-ghost text-ios-red -ml-3"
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
  Restaurant,
  RestaurantServiceItem,
} from "@makanmasak/shared-types";
import { useFeatureAvailability } from "@/composables/useFeatureAvailability";
import { restaurantContactApi } from "@/services/restaurantContactApi";
import { menuApi } from "@/services/menuApi";
import { useI18n } from "@/composables/useI18n";
import { useCurrency } from "@/composables/useCurrency";
import { useAppStore } from "@/stores/app";
import {
  serviceBookingsApi,
  type ServiceBooking,
  type ServiceBookingAvailabilitySlot,
  type ServiceBookingStatus,
} from "@/services/serviceBookingsApi";

const props = defineProps<{
  restaurantId: string;
  serviceItemId: number;
}>();

const router = useRouter();
const { t, tWithParams, hasTranslation, currentLanguage } = useI18n();
const appStore = useAppStore();
// A booking link can be opened cold, or after browsing another restaurant, so
// the store's current restaurant is only trusted when it is this one.
const fetchedShop = ref<Restaurant | null>(null);
const shop = computed(() =>
  String(appStore.currentRestaurant?.id ?? "") === props.restaurantId
    ? appStore.currentRestaurant
    : fetchedShop.value,
);
const { formatPrice } = useCurrency(() => shop.value?.settings?.currency);
const { isDisabled } = useFeatureAvailability();
const storedValueCreditsDisabled = computed(() =>
  isDisabled("storedValueCredits"),
);
const canPayWithCredits = computed(
  () =>
    !storedValueCreditsDisabled.value &&
    booking.value?.paymentRequirement !== "pay_at_venue",
);
const serviceItem = ref<RestaurantServiceItem | null>(null);
const slots = ref<ServiceBookingAvailabilitySlot[]>([]);
const booking = ref<ServiceBooking | null>(null);
const verifiedBooking = ref<ServiceBooking | null>(null);
const isLoadingService = ref(true);
const isLoadingSlots = ref(false);
const isCreating = ref(false);
const isPaying = ref(false);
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
// What the diner asked for. It stays through another day, and counts only
// while the times on screen have it open.
const selectedTime = ref("");
const chosen = computed(() =>
  slots.value.find(
    (slot) => slot.isAvailable && slot.timeSlot === selectedTime.value,
  ),
);
const creditCardPublicId = ref("");
const creditPin = ref("");
const verifyCode = ref("");
const verifyContact = ref("");

const form = reactive({
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  partySize: 1,
  voucherCode: "",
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

const servicePriceLabel = computed(() => {
  if (!serviceItem.value) return "";
  if (serviceItem.value.priceLabel) return serviceItem.value.priceLabel;
  if (serviceItem.value.priceCents != null) {
    return formatPrice(serviceItem.value.priceCents / 100);
  }
  return t("serviceBooking.quoteOnSite");
});

const summaryOf = (date: string, time: string, count: number) =>
  tWithParams("serviceBooking.summary", {
    date: formatShopDay(date, currentLanguage?.value ?? "zh-TW"),
    time,
    count,
  });

const summary = computed(() =>
  chosen.value
    ? summaryOf(bookingDate.value, chosen.value.timeSlot, form.partySize)
    : t("serviceBooking.summaryPending"),
);

/** How and when this service is paid for, said before the diner commits. */
const terms = computed(() => {
  const item = serviceItem.value;
  const rule = item?.paymentRequirement;
  if (!rule || rule === "none") return "";
  if (rule === "pay_at_venue" || storedValueCreditsDisabled.value) {
    return t("serviceBooking.venueRule");
  }
  return rule === "deposit"
    ? tWithParams("serviceBooking.depositRule", {
        amount: formatPrice((item.depositAmountCents ?? 0) / 100),
      })
    : t("serviceBooking.prepayRule");
});

async function start() {
  isLoadingService.value = true;
  await Promise.all([loadRestaurant(), loadService()]);
  today.value = shopDay(shop.value?.timezone);
  bookingDate.value ||= today.value;
  isLoadingService.value = false;
  await loadAvailability();
}

onMounted(start);

function reload() {
  messageContext.value = "availability";
  void loadAvailability();
}

async function submit(event: Event) {
  messageContext.value = "create";
  errorMessage.value = "";
  fieldErrors.value = bookingFieldErrors(form, t);
  if (Object.values(fieldErrors.value).some(Boolean)) {
    await focusFirstInvalid(event.currentTarget as HTMLElement);
    return;
  }
  await createBooking();
}

function pay() {
  messageContext.value = "payment";
  void payBooking();
}

function lookUp() {
  messageContext.value = "lookup";
  void verifyBooking();
}

async function cancel() {
  const booked = verifiedBooking.value;
  // Already cancelled: the button only asks for the refund again.
  if (booked && !refundPending(booked) && !(await confirmCancel())) return;
  messageContext.value = "lookup";
  await cancelVerifiedBooking();
}

async function loadService() {
  loadError.value = "";
  try {
    const services = await restaurantContactApi.listServiceItems(
      props.restaurantId,
    );
    serviceItem.value =
      services.find((service) => service.id === props.serviceItemId) ?? null;
    if (!serviceItem.value) {
      loadError.value = t("serviceBooking.notFound");
    } else if (!serviceItem.value.requiresBooking) {
      loadError.value = t("serviceBooking.bookingUnavailable");
    }
  } catch (error) {
    console.error("Load service item failed:", error);
    loadError.value = t("serviceBooking.loadFailed");
  }
}

// Date @change and "check slots" can both fire a load; only the latest one
// may write, or an older date's slots land over the newer ones.
let availabilityRequest = 0;

async function loadAvailability() {
  if (!serviceItem.value || !bookingDate.value) return;
  const request = ++availabilityRequest;
  isLoadingSlots.value = true;
  errorMessage.value = "";
  try {
    const loaded = await serviceBookingsApi.getAvailability({
      serviceItemId: props.serviceItemId,
      date: bookingDate.value,
    });
    if (request !== availabilityRequest) return;
    slots.value = loaded;
    selectedTime.value ||=
      loaded.find((slot) => slot.isAvailable)?.timeSlot ?? "";
  } catch (error) {
    if (request !== availabilityRequest) return;
    if (isModuleNotEnabled(error)) {
      moduleUnavailable.value = true;
      return;
    }
    console.error("Load service booking availability failed:", error);
    slots.value = [];
    errorMessage.value = t("serviceBooking.slotsFailed");
  } finally {
    if (request === availabilityRequest) isLoadingSlots.value = false;
  }
}

function bookingErrorMessage(error: unknown, fallbackKey: string): string {
  const key = `serviceBooking.errors.${(error as { code?: unknown })?.code}`;
  return t(hasTranslation(key) ? key : fallbackKey);
}

async function createBooking() {
  if (!serviceItem.value || !chosen.value || isCreating.value) return;
  isCreating.value = true;
  errorMessage.value = "";
  successMessage.value = "";
  try {
    booking.value = await serviceBookingsApi.createBooking({
      restaurantId: props.restaurantId,
      serviceItemId: props.serviceItemId,
      customerName: form.customerName.trim(),
      customerPhone: form.customerPhone.trim(),
      customerEmail: form.customerEmail.trim() || undefined,
      bookingDate: bookingDate.value,
      bookingTime: chosen.value.timeSlot,
      partySize: form.partySize,
      specialRequests: form.specialRequests.trim() || undefined,
      voucherCode: form.voucherCode.trim() || undefined,
    });
    verifyCode.value = booking.value.confirmationCode;
    verifyContact.value =
      form.customerEmail.trim() || form.customerPhone.trim() || "";
    await loadAvailability();
    await nextTick();
    const confirmation = document.querySelector<HTMLElement>(
      '[data-testid="service-booking-confirmation"]',
    );
    confirmation?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    confirmation?.focus();
  } catch (error) {
    if (isModuleNotEnabled(error)) {
      moduleUnavailable.value = true;
      return;
    }
    console.error("Create service booking failed:", error);
    errorMessage.value = bookingErrorMessage(
      error,
      "serviceBooking.createFailed",
    );
  } finally {
    isCreating.value = false;
  }
}

async function payBooking() {
  if (
    storedValueCreditsDisabled.value ||
    booking.value?.paymentRequirement === "pay_at_venue" ||
    !booking.value
  ) {
    return;
  }
  isPaying.value = true;
  errorMessage.value = "";
  successMessage.value = "";
  try {
    booking.value = await serviceBookingsApi.payWithCredits({
      bookingId: booking.value.id,
      creditCardPublicId: creditCardPublicId.value.trim(),
      pin: creditPin.value.trim() || undefined,
    });
    verifiedBooking.value = booking.value;
    successMessage.value = t("serviceBooking.paySuccess");
  } catch (error) {
    console.error("Pay service booking failed:", error);
    // At payment the voucher was accepted earlier and has stopped being usable.
    errorMessage.value =
      (error as { code?: unknown })?.code === "VOUCHER_NOT_APPLICABLE"
        ? t("serviceBooking.errors.voucherUnavailable")
        : bookingErrorMessage(error, "serviceBooking.payFailed");
  } finally {
    isPaying.value = false;
  }
}

async function verifyBooking() {
  if (!verifyCode.value.trim()) return;
  errorMessage.value = "";
  successMessage.value = "";
  try {
    verifiedBooking.value = await serviceBookingsApi.verify(
      verifyCode.value.trim(),
      contactProofFromInput(),
    );
  } catch (error) {
    console.error("Verify service booking failed:", error);
    errorMessage.value = t("serviceBooking.lookupFailed");
  }
}

/** Cancelled, but returning the credits failed: cancelling again retries it. */
function refundPending(booking: ServiceBooking): boolean {
  return (
    booking.status === "cancelled" &&
    booking.paymentMethod === "credits" &&
    ["paid", "deposit_paid"].includes(booking.paymentStatus)
  );
}

async function cancelVerifiedBooking() {
  if (!verifyCode.value.trim()) return;
  errorMessage.value = "";
  successMessage.value = "";
  try {
    verifiedBooking.value = await serviceBookingsApi.cancelByCode(
      verifyCode.value.trim(),
      contactProofFromInput(),
    );
    if (
      booking.value?.confirmationCode === verifiedBooking.value.confirmationCode
    ) {
      booking.value = verifiedBooking.value;
    }
    successMessage.value = t("serviceBooking.cancelSuccess");
    await loadAvailability();
    await nextTick();
    document
      .querySelector<HTMLElement>('[data-testid="service-booking-verified"]')
      ?.focus();
  } catch (error) {
    console.error("Cancel service booking failed:", error);
    errorMessage.value = bookingErrorMessage(
      error,
      "serviceBooking.cancelFailed",
    );
  }
}

function goBack() {
  router.push({
    name: "ShopMenu",
    params: { restaurantId: props.restaurantId },
    query: { services: "true" },
  });
}

async function loadRestaurant() {
  if (String(appStore.currentRestaurant?.id ?? "") === props.restaurantId) {
    return;
  }
  try {
    fetchedShop.value =
      (await menuApi.getRestaurant(props.restaurantId)) ?? null;
  } catch (error) {
    console.warn("Load restaurant failed:", error);
  }
}

function statusLabel(status: ServiceBookingStatus): string {
  return t(`serviceBooking.bookingStatus.${status}`);
}

function bookingStatusLabel(booking: ServiceBooking): string {
  if (
    (booking.status === "pending" || booking.status === "confirmed") &&
    booking.paymentStatus === "unpaid" &&
    (booking.paymentRequirement === "pay_at_venue" ||
      (storedValueCreditsDisabled.value &&
        (booking.paymentRequirement === "prepay" ||
          booking.paymentRequirement === "deposit")))
  ) {
    return tWithParams("serviceBooking.payAtCounter", {
      amount: formatPrice(booking.amountDueCents / 100),
      code: booking.confirmationCode,
    });
  }

  return statusLabel(booking.status);
}

function paymentStatusLabel(booking: ServiceBooking): string {
  if (booking.paymentRequirement === "none") {
    return t("serviceBooking.paymentStatus.not_required");
  }
  return t(`serviceBooking.paymentStatus.${booking.paymentStatus}`);
}

function contactProofFromInput() {
  const value = verifyContact.value.trim();
  if (!value) return undefined;
  return value.includes("@")
    ? { requireContact: true, customerEmail: value }
    : { requireContact: true, customerPhone: value };
}

function serviceTypeLabel(type: RestaurantServiceItem["serviceType"]): string {
  const key = `serviceBooking.serviceType.${type}`;
  return hasTranslation(key) ? t(key) : type;
}
</script>
