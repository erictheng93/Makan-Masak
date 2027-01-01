<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="t('markets.checkout.title')"
      back-testid="market-checkout-back"
      @back="goToMarket"
    />

    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div v-if="isLoading" class="space-y-6" aria-busy="true">
        <p class="sr-only">{{ t("markets.checkout.loadingOrder") }}</p>
        <div class="ui-skeleton h-56" />
        <div class="ui-skeleton h-40" />
      </div>

      <section
        v-else-if="error"
        data-testid="market-checkout-error"
        class="ui-panel ui-empty-state"
        role="alert"
      >
        <ExclamationTriangleIcon aria-hidden="true" />
        <h2 class="text-base font-semibold">
          {{ t("markets.checkout.loadFailedTitle") }}
        </h2>
        <p>{{ error }}</p>
        <button type="button" class="btn-primary" @click="loadCheckout">
          {{ t("markets.checkout.reload") }}
        </button>
      </section>

      <template v-else-if="checkout">
        <section data-testid="market-checkout-summary" class="ui-panel p-4">
          <h2 class="text-xl font-semibold">{{ statusLabel }}</h2>
          <p class="text-sm text-ios-secondary">
            {{ checkout.market.name }} · {{ t("markets.checkout.submittedAt") }}
            {{ formattedCreatedAt }} ·
            {{
              tWithParams("markets.common.stallCount", {
                count: checkout.childOrders.length,
              })
            }}
          </p>

          <dl class="mt-4 space-y-2 text-sm">
            <div class="flex justify-between gap-3">
              <dt class="text-ios-secondary">
                {{ t("markets.checkout.subtotal") }}
              </dt>
              <dd data-testid="market-checkout-subtotal" class="tabular-nums">
                {{ formatPrice(subtotalAmount) }}
              </dd>
            </div>
            <div
              v-if="voucherDiscountCents > 0"
              class="flex justify-between gap-3 text-ios-green-deep"
            >
              <dt>{{ t("markets.checkout.voucherDiscount") }}</dt>
              <dd
                data-testid="market-checkout-voucher-discount"
                class="tabular-nums"
              >
                -{{ formatPrice(voucherDiscountAmount) }}
              </dd>
            </div>
            <div
              class="flex items-baseline justify-between gap-3 text-base font-semibold"
            >
              <dt>{{ t("markets.checkout.amountDue") }}</dt>
              <dd
                data-testid="market-checkout-payable"
                class="text-2xl tabular-nums"
              >
                {{ formatPrice(payableAmount) }}
              </dd>
            </div>
          </dl>

          <div
            v-if="checkout.payment"
            data-testid="market-checkout-payment-summary"
            role="status"
            aria-live="polite"
            class="mt-4 border-t border-ios-separator pt-3 text-sm"
          >
            <div class="flex items-center justify-between gap-3">
              <span :class="paymentBadge(checkout.payment.status)">
                {{ marketPaymentStatusLabel(checkout.payment.status) }}
              </span>
              <span class="tabular-nums">
                {{ formatPrice(checkout.payment.paidAmount) }} /
                {{ formatPrice(checkout.payment.totalAmount) }}
              </span>
            </div>
            <p class="mt-2 text-xs text-ios-secondary">
              {{ paymentProgressLabel }}
            </p>
            <p
              v-if="checkout.payment.status === 'failed'"
              data-testid="market-checkout-payment-retry-hint"
              class="mt-1 text-xs text-ios-red"
            >
              {{ t("markets.checkout.paymentRetryHint") }}
            </p>
            <ul
              v-if="failedChildPayments.length > 0"
              data-testid="market-checkout-payment-failures"
              class="mt-1 space-y-1 text-xs text-ios-red"
            >
              <li v-for="payment in failedChildPayments" :key="payment.orderId">
                {{
                  tWithParams("markets.checkout.childPaymentFailure", {
                    name: payment.restaurantName,
                    reason:
                      payment.errorMessage ||
                      t("markets.checkout.paymentFailed"),
                  })
                }}
              </li>
            </ul>
          </div>

          <div
            v-if="canPayCheckout"
            class="mt-4 border-t border-ios-separator pt-4"
            data-testid="market-checkout-voucher"
          >
            <div
              v-if="checkout.appliedVoucher"
              class="flex items-center justify-between gap-3"
            >
              <div class="min-w-0">
                <p class="text-sm font-semibold">
                  {{ checkout.appliedVoucher.name }}
                </p>
                <p class="text-xs text-ios-secondary">
                  {{ checkout.appliedVoucher.code }}
                  {{
                    tWithParams("markets.checkout.voucherApplied", {
                      amount: formatPrice(voucherDiscountAmount),
                    })
                  }}
                </p>
              </div>
              <button
                type="button"
                data-testid="market-checkout-voucher-remove"
                :data-disabled="marketCheckoutsDisabled ? 'true' : undefined"
                :aria-disabled="marketCheckoutsDisabled ? 'true' : undefined"
                :title="
                  marketCheckoutsDisabled
                    ? t('markets.common.checkoutUnavailable')
                    : undefined
                "
                class="btn-ghost btn-sm shrink-0"
                :disabled="isVoucherRemoving || marketCheckoutsDisabled"
                @click="removeVoucher"
              >
                {{ t("markets.checkout.removeVoucher") }}
              </button>
            </div>
            <form v-else class="flex gap-2" @submit.prevent="applyVoucher">
              <label for="market-voucher-code" class="sr-only">{{
                t("markets.checkout.voucherPlaceholder")
              }}</label>
              <input
                id="market-voucher-code"
                v-model="voucherCode"
                data-testid="market-checkout-voucher-code"
                type="text"
                maxlength="64"
                class="min-w-0 flex-1"
                :placeholder="t('markets.checkout.voucherPlaceholder')"
                :aria-invalid="!!voucherError"
                :aria-describedby="
                  voucherError ? 'market-voucher-error' : undefined
                "
              />
              <button
                type="submit"
                data-testid="market-checkout-voucher-apply"
                :data-disabled="marketCheckoutsDisabled ? 'true' : undefined"
                :aria-disabled="marketCheckoutsDisabled ? 'true' : undefined"
                :title="
                  marketCheckoutsDisabled
                    ? t('markets.common.checkoutUnavailable')
                    : undefined
                "
                class="btn-secondary shrink-0"
                :disabled="
                  isVoucherApplying ||
                  !voucherCode.trim() ||
                  marketCheckoutsDisabled
                "
              >
                {{ t("markets.checkout.applyVoucher") }}
              </button>
            </form>
            <p
              v-if="voucherError"
              id="market-voucher-error"
              data-testid="market-checkout-voucher-error"
              role="alert"
              class="ui-field-error"
            >
              {{ voucherError }}
            </p>
            <p
              v-if="voucherSuccess"
              data-testid="market-checkout-voucher-success"
              role="status"
              class="mt-2 text-xs text-ios-green-deep"
            >
              {{ voucherSuccess }}
            </p>
          </div>

          <!-- Greyed and inert rather than hidden while the API has market
               checkouts switched off: the order on screen is real, so removing
               its payment control would strand the reader with no explanation,
               and pressing it would only collect a refusal. -->
          <button
            v-if="canPayCheckout"
            type="button"
            data-testid="market-checkout-pay"
            :data-disabled="marketCheckoutsDisabled ? 'true' : undefined"
            :aria-disabled="marketCheckoutsDisabled ? 'true' : undefined"
            :title="
              marketCheckoutsDisabled
                ? t('markets.common.checkoutUnavailable')
                : undefined
            "
            class="btn-primary btn-lg mt-4 w-full"
            :disabled="isPaying || marketCheckoutsDisabled"
            @click="payCheckout"
          >
            {{ payButtonLabel }}
          </button>

          <p
            v-if="canPayCheckout && marketCheckoutsDisabled"
            data-testid="market-checkout-unavailable-hint"
            class="mt-2 text-sm text-ios-secondary"
          >
            {{ t("markets.checkout.unavailableHint") }}
          </p>
          <p
            v-if="onlinePaymentUnavailable"
            data-testid="market-checkout-payment-unavailable"
            class="mt-2 text-sm text-ios-secondary"
          >
            {{ t("markets.checkout.unavailableHint") }}
          </p>

          <p
            v-if="paymentError"
            data-testid="market-checkout-payment-error"
            role="alert"
            class="mt-2 text-sm text-ios-red"
          >
            {{ paymentError }}
          </p>
          <p
            v-if="paymentActionMessage"
            data-testid="market-checkout-payment-action"
            role="status"
            class="mt-2 text-sm text-ios-orange"
          >
            {{ paymentActionMessage }}
          </p>
        </section>

        <section class="ui-panel p-4">
          <h2 class="text-base font-semibold">
            {{ t("markets.checkout.stallOrders") }}
          </h2>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("markets.checkout.childOrderNote") }}
          </p>
          <p
            v-if="orderAccessError"
            data-testid="market-checkout-child-access-error"
            role="alert"
            class="ui-field-error"
          >
            {{ orderAccessError }}
          </p>
          <ul class="mt-2 divide-y divide-ios-separator">
            <li
              v-for="order in checkout.childOrders"
              :key="`${order.restaurantId}-${order.orderId}`"
              data-testid="market-checkout-child-order"
              class="py-3"
            >
              <div class="flex items-start justify-between gap-3">
                <h3 class="min-w-0 text-sm font-semibold">
                  {{ order.restaurantName }}
                </h3>
                <p class="shrink-0 text-sm tabular-nums">
                  {{ formatPrice(order.totalAmount) }}
                </p>
              </div>
              <p class="text-xl font-semibold tabular-nums">
                {{
                  tWithParams("markets.checkout.orderNumber", {
                    number: order.orderNumber,
                  })
                }}
              </p>
              <div class="mt-1 flex items-center justify-between gap-3">
                <div class="flex flex-wrap gap-2">
                  <span
                    v-if="order.status"
                    :class="orderStatusBadge(order.status)"
                  >
                    {{ orderStatusLabel(order.status) }}
                  </span>
                  <span
                    v-if="order.paymentStatus"
                    :class="paymentBadge(order.paymentStatus)"
                  >
                    {{ paymentStatusLabel(order.paymentStatus) }}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="market-checkout-child-track"
                  class="btn-ghost btn-sm -mr-3 shrink-0"
                  :disabled="openingOrderId !== null"
                  @click="openChildOrder(order)"
                >
                  {{
                    openingOrderId === order.orderId
                      ? t("common.loading")
                      : t("markets.checkout.viewStallOrder")
                  }}
                </button>
              </div>
            </li>
          </ul>
        </section>

        <button
          type="button"
          data-testid="market-checkout-return"
          class="btn-secondary btn-lg w-full"
          @click="goToMarket"
        >
          {{ t("markets.checkout.back") }}
        </button>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import type { OrderPaymentStatus, OrderStatus } from "@makanmasak/shared-types";
import {
  orderApi,
  type MarketCheckoutProviderNextAction,
  type MarketCheckoutSummary,
} from "@/services/orderApi";
import type { ApiException } from "@/services/api";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import { useFeatureAvailability } from "@/composables/useFeatureAvailability";
import {
  activateMarketCheckoutGuestToken,
  getRecentMarketCheckoutPhoneLastDigits,
  recordRecentMarketCheckout,
} from "@/utils/marketCheckouts";
import { hasCustomerAccessToken } from "@/services/customerAccessToken";
import { safeExternalHref } from "@/utils/safeExternalHref";
import AppBar from "@/components/AppBar.vue";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import { ExclamationTriangleIcon } from "@heroicons/vue/24/outline";

const props = defineProps<{
  slug: string;
  checkoutId: string;
}>();

const router = useRouter();
// The checkout's own currency. Only GET sends it at the top level, so it is
// kept here: voucher responses replace `checkout` without it.
const checkoutCurrency = ref<string>();
const { formatPrice } = useCurrency(
  () => checkout.value?.payment?.currency ?? checkoutCurrency.value,
);
const { t, tWithParams, currentLanguage, hasTranslation } = useI18n();
const { isDisabled } = useFeatureAvailability();
const marketCheckoutsDisabled = computed(() => isDisabled("marketCheckouts"));
const checkout = ref<MarketCheckoutSummary | null>(null);
const isLoading = ref(true);
const isPaying = ref(false);
const error = ref<string | null>(null);
const paymentError = ref<string | null>(null);
const onlinePaymentUnavailable = ref(false);
const paymentActionMessage = ref<string | null>(null);
const orderAccessError = ref<string | null>(null);
const openingOrderId = ref<
  MarketCheckoutSummary["childOrders"][number]["orderId"] | null
>(null);
const voucherCode = ref("");
const voucherError = ref<string | null>(null);
const voucherSuccess = ref<string | null>(null);
const isVoucherApplying = ref(false);
const isVoucherRemoving = ref(false);

const statusLabel = computed(() => {
  if (checkout.value?.status === "submitted") {
    return t("markets.checkout.statusSubmitted");
  }
  return t("markets.checkout.statusProcessing");
});

const formattedCreatedAt = computed(() => {
  if (!checkout.value?.createdAt) return "-";
  const date = new Date(checkout.value.createdAt);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat(currentLanguage.value, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
});

const failedChildPayments = computed(() => {
  return (
    checkout.value?.payment?.childPayments.filter(
      (payment) => payment.status === "failed",
    ) ?? []
  );
});

const paymentProgressLabel = computed(() => {
  const payment = checkout.value?.payment;
  if (!payment) return "";
  const paidCount = payment.childPayments.filter(
    (child) => child.status === "paid",
  ).length;
  const totalCount = checkout.value?.childOrders.length ?? 0;
  return tWithParams("markets.checkout.paymentProgress", {
    paid: paidCount,
    total: totalCount,
  });
});

function paymentBadge(status: string | number) {
  const name = PAYMENT_STATUS_KEYS[String(status)] ?? String(status);
  if (name === "paid") return "badge badge-success";
  if (name === "failed") return "badge badge-danger";
  return "badge badge-warning";
}

const canPayCheckout = computed(() => {
  return (
    !onlinePaymentUnavailable.value &&
    (!checkout.value?.payment || checkout.value.payment.status !== "paid")
  );
});

const voucherDiscountCents = computed(() => {
  return checkout.value?.appliedVoucher?.discountCents ?? 0;
});

const voucherDiscountAmount = computed(() => voucherDiscountCents.value / 100);

// Every API source of a checkout (create, read, voucher, the account list)
// sends `subtotal` in cents, beside totalAmountCents and discountCents;
// formatPrice takes major units. Rendering it directly showed a NT$110
// checkout as NT$11,000 and subtracted a voucher in dollars from cents.
const subtotalAmount = computed(() => (checkout.value?.subtotal ?? 0) / 100);

const payableAmount = computed(() => {
  if (checkout.value?.payment?.totalAmount != null) {
    return checkout.value.payment.totalAmount;
  }
  return Math.max(0, subtotalAmount.value - voucherDiscountAmount.value);
});

const payButtonLabel = computed(() => {
  if (marketCheckoutsDisabled.value) {
    return t("markets.common.checkoutUnavailable");
  }
  if (isPaying.value) return t("markets.checkout.payProcessing");
  if (checkout.value?.payment?.status === "partial_paid") {
    return t("markets.checkout.payRetryUnpaid");
  }
  if (checkout.value?.payment?.status === "failed") {
    return t("markets.checkout.payAgain");
  }
  return t("markets.checkout.payCombined");
});

async function loadCheckout() {
  isLoading.value = true;
  error.value = null;
  try {
    checkout.value = await orderApi.getMarketCheckout(props.checkoutId);
    checkoutCurrency.value = checkout.value.currency;
    recordRecentMarketCheckout(checkout.value);
  } catch (loadError) {
    console.error("Failed to load market checkout:", loadError);
    error.value = t("markets.checkout.loadFailed");
  } finally {
    isLoading.value = false;
  }
}

async function payCheckout() {
  if (marketCheckoutsDisabled.value) return;

  paymentError.value = null;
  paymentActionMessage.value = null;
  isPaying.value = true;
  try {
    // No currency/country: the vendors' restaurants decide it on the server,
    // and a hard-coded TWD here was rejected for every MYR / VND market.
    const result = await orderApi.payMarketCheckout(props.checkoutId, {
      method: "market_online",
    });
    checkout.value = result.checkout;
    recordRecentMarketCheckout(result.checkout);
    handleProviderNextAction(
      result.payment.parentPayment?.nextAction ??
        result.checkout.payment?.parentPayment?.nextAction,
    );
  } catch (payError) {
    console.error("Failed to pay market checkout:", payError);
    if (
      (payError as { code?: unknown })?.code ===
      "MARKET_CHECKOUT_PAYMENT_NOT_CONFIGURED"
    ) {
      onlinePaymentUnavailable.value = true;
      return;
    }
    const key = `markets.checkout.payError.${(payError as { code?: unknown })?.code}`;
    paymentError.value = t(
      hasTranslation(key) ? key : "markets.checkout.payFailed",
    );
  } finally {
    isPaying.value = false;
  }
}

async function applyVoucher() {
  if (marketCheckoutsDisabled.value) return;
  if (!voucherCode.value.trim()) return;
  voucherError.value = null;
  voucherSuccess.value = null;
  isVoucherApplying.value = true;
  try {
    const result = await orderApi.applyMarketCheckoutVoucher(
      props.checkoutId,
      voucherCode.value.trim(),
    );
    checkout.value = result.checkout;
    recordRecentMarketCheckout(result.checkout);
    voucherCode.value = "";
    voucherSuccess.value = t("markets.checkout.voucherApplySuccess");
  } catch (error) {
    console.error("Failed to apply market checkout voucher:", error);
    voucherError.value = voucherErrorMessage(error);
  } finally {
    isVoucherApplying.value = false;
  }
}

async function removeVoucher() {
  if (marketCheckoutsDisabled.value) return;

  voucherError.value = null;
  voucherSuccess.value = null;
  isVoucherRemoving.value = true;
  try {
    const result = await orderApi.removeMarketCheckoutVoucher(props.checkoutId);
    checkout.value = result.checkout;
    recordRecentMarketCheckout(result.checkout);
    voucherSuccess.value = t("markets.checkout.voucherRemoveSuccess");
  } catch (error) {
    console.error("Failed to remove market checkout voucher:", error);
    voucherError.value =
      (error as { code?: unknown })?.code === "MARKET_CHECKOUT_ALREADY_PAID"
        ? voucherErrorMessage(error)
        : t("markets.checkout.voucherRemoveFailed");
  } finally {
    isVoucherRemoving.value = false;
  }
}

function handleProviderNextAction(
  nextAction: MarketCheckoutProviderNextAction | undefined,
) {
  if (!nextAction) return;

  if (nextAction.type === "redirect" && nextAction.redirectUrl) {
    const redirectUrl = safeExternalHref(nextAction.redirectUrl);
    if (!redirectUrl) {
      paymentActionMessage.value = t("markets.checkout.payLinkInvalid");
      return;
    }
    paymentActionMessage.value = t("markets.checkout.payRedirecting");
    window.open(redirectUrl, "_self");
    return;
  }

  if (nextAction.type === "client_secret") {
    paymentActionMessage.value = t("markets.checkout.payAwaitingElement");
    return;
  }

  paymentActionMessage.value = t("markets.checkout.payAwaitingSdk");
}

async function openChildOrder(
  order: MarketCheckoutSummary["childOrders"][number],
) {
  if (openingOrderId.value !== null) return;
  openingOrderId.value = order.orderId;
  try {
    await recoverAndOpenOrder(order);
  } finally {
    openingOrderId.value = null;
  }
}

async function recoverAndOpenOrder(
  order: MarketCheckoutSummary["childOrders"][number],
) {
  orderAccessError.value = null;
  if (!activateMarketCheckoutGuestToken(props.checkoutId, order.orderId)) {
    // Two ways to prove this checkout is yours, tried in that order. A signed-in
    // shopper who placed it needs no phone digits — the server matches the
    // account against the checkout — which is what makes a new device work at
    // all. The digits remain the only route for anonymous shoppers, and for an
    // account opening a checkout it does not own (placed while signed out, or
    // predating checkout ownership).
    const phoneLastDigits = getRecentMarketCheckoutPhoneLastDigits(
      props.checkoutId,
    );
    const attempts: Array<{ phoneLastDigits?: string }> = [];
    if (hasCustomerAccessToken()) attempts.push({});
    if (phoneLastDigits) attempts.push({ phoneLastDigits });

    if (attempts.length === 0) {
      orderAccessError.value = t("markets.checkout.childOrderAccessFailed");
      return;
    }

    let recovered = false;
    for (const attempt of attempts) {
      try {
        await orderApi.recoverMarketCheckoutGuestToken(props.checkoutId, {
          orderId: order.orderId,
          ...attempt,
        });
        recovered = true;
        break;
      } catch (recoverError) {
        console.error(
          "Failed to recover market checkout guest token:",
          recoverError,
        );
      }
    }

    if (!recovered) {
      orderAccessError.value = t("markets.checkout.childOrderAccessFailed");
      return;
    }
  }

  await router.push({
    name: "ShopOrderTracking",
    params: {
      restaurantId: order.restaurantId,
      orderId: String(order.orderId),
    },
  });
}

function goToMarket() {
  router.push(`/markets/${props.slug}`);
}

function orderStatusLabel(status: OrderStatus) {
  const key = `markets.checkout.orderStatus.${status}`;
  return hasTranslation(key) ? t(key) : String(status);
}

// The API still returns both the legacy numeric codes and the named ones.
const PAYMENT_STATUS_KEYS: Record<string, string> = {
  "0": "pending",
  "1": "paid",
  "2": "failed",
  pending: "pending",
  processing: "processing",
  completed: "paid",
  paid: "paid",
  failed: "failed",
  refunded: "refunded",
  partial_refund: "partial_refund",
};

function paymentStatusLabel(status: OrderPaymentStatus) {
  const name = PAYMENT_STATUS_KEYS[String(status)];
  return name ? t(`markets.checkout.paymentStatus.${name}`) : String(status);
}

function marketPaymentStatusLabel(
  status:
    | "pending"
    | "partial_paid"
    | "paid"
    | "failed"
    | "refunded"
    | "partial_refunded",
) {
  return t(`markets.checkout.marketPaymentStatus.${status}`);
}

function voucherErrorMessage(error: unknown): string {
  const apiError = error as Partial<ApiException>;
  const code = typeof apiError.code === "string" ? apiError.code : "";
  const key = `markets.checkout.voucherError.${code}`;
  return hasTranslation(key)
    ? t(key)
    : t("markets.checkout.voucherError.default");
}

onMounted(loadCheckout);
</script>
