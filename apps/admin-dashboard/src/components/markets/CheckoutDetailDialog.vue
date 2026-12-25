<template>
  <AppDialog
    :open="!!checkout && !isConfirming"
    :title="
      checkout
        ? t('platformCheckouts.detail.title', { market: checkout.market.name })
        : ''
    "
    size="xl"
    persistent
    data-testid="checkout-detail"
    @close="emit('close')"
  >
    <div v-if="checkout" class="space-y-6 text-sm">
      <div class="ui-toolbar justify-between">
        <div class="min-w-0">
          <p v-if="checkout.payment" class="text-base font-semibold">
            {{
              t("platformCheckouts.detail.paidOf", {
                paid: cents(checkout.payment.paidAmountCents),
                total: cents(checkout.payment.totalAmountCents),
              })
            }}
            <span v-if="checkout.payment.refundedAmount">
              ·
              {{
                t("platformCheckouts.detail.refunded", {
                  amount: cents(checkout.payment.refundedAmountCents ?? 0),
                })
              }}
            </span>
          </p>
          <p class="break-all text-xs text-ios-secondary">
            {{ checkout.id }} ·
            {{
              t("platformCheckouts.detail.childCount", {
                count: checkout.childOrders.length,
              })
            }}
          </p>
        </div>
        <div class="ui-toolbar">
          <button
            v-if="canReconcile"
            type="button"
            data-testid="reconcile-checkout"
            class="btn-secondary"
            :disabled="isReconciling"
            @click="reconcile"
          >
            {{
              isReconciling
                ? t("platformCheckouts.detail.reconciling")
                : t("platformCheckouts.detail.reconcile")
            }}
          </button>
          <button
            v-if="canRefund"
            type="button"
            data-testid="refund-checkout"
            class="btn-secondary text-ios-red"
            :disabled="isRefunding"
            @click="refund"
          >
            {{
              isRefunding
                ? t("platformCheckouts.detail.refunding")
                : t("platformCheckouts.detail.refund", {
                    amount: cents(refundableCents),
                  })
            }}
          </button>
        </div>
      </div>

      <p v-if="error" role="alert" class="text-ios-red">{{ error }}</p>

      <form
        v-if="unassignedCents > 0"
        data-testid="assign-refund"
        class="space-y-3 border-t border-ios-separator pt-4"
        @submit.prevent="assignRefund"
      >
        <h3 class="text-base font-semibold text-ios-orange">
          {{
            t("platformCheckouts.assign.title", {
              amount: cents(unassignedCents),
            })
          }}
        </h3>
        <p class="text-ios-secondary">
          {{ t("platformCheckouts.assign.hint") }}
        </p>
        <div
          v-for="payment in checkout.payment?.childPayments"
          :key="payment.orderId"
          class="flex flex-wrap items-center gap-x-4 gap-y-2"
        >
          <label
            :for="`assign-${payment.orderId}`"
            class="min-w-44 font-medium"
          >
            {{ payment.restaurantName }} · {{ payment.orderNumber }}
          </label>
          <input
            :id="`assign-${payment.orderId}`"
            v-model.number="shares[String(payment.orderId)]"
            type="number"
            min="0"
            :max="limitCents(payment) / 100"
            step="any"
            placeholder="0"
            class="w-28"
          />
          <span class="text-xs text-ios-secondary">
            {{
              t("platformCheckouts.assign.upTo", {
                amount: cents(limitCents(payment)),
              })
            }}
          </span>
          <label
            v-if="(payment.ownRefundCents ?? 0) > 0"
            class="flex min-h-11 items-center gap-2 text-xs"
          >
            <input
              v-model="alreadyRecorded[String(payment.orderId)]"
              type="checkbox"
            />
            {{
              t("platformCheckouts.assign.already", {
                amount: cents(payment.ownRefundCents ?? 0),
              })
            }}
          </label>
        </div>
        <div class="ui-toolbar">
          <button
            type="submit"
            class="btn-primary"
            :disabled="isAssigning || remainingCents !== 0"
          >
            {{
              isAssigning
                ? t("platformCheckouts.assign.submitting")
                : t("platformCheckouts.assign.submit", {
                    amount: cents(unassignedCents),
                  })
            }}
          </button>
          <span aria-live="polite">
            {{
              t("platformCheckouts.assign.remaining", {
                amount: cents(remainingCents),
              })
            }}
          </span>
        </div>
      </form>

      <section
        v-if="parent"
        data-testid="checkout-parent-payment"
        class="space-y-3 border-t border-ios-separator pt-4"
      >
        <div class="ui-toolbar justify-between">
          <h3 class="text-base font-semibold">
            {{ t("platformCheckouts.parent.title") }}
          </h3>
          <span :class="paymentBadge(parent.status)">
            {{ paymentLabel(parent.status) }}
          </span>
        </div>
        <ul v-if="warnings.length" data-testid="checkout-provider-alerts">
          <li v-for="alert in warnings" :key="alert" class="text-ios-orange">
            {{ alert }}
          </li>
        </ul>
        <p class="break-all text-xs text-ios-secondary">
          {{ parent.paymentId }} · {{ parent.provider }} ·
          {{
            parent.splitMode === "provider_split"
              ? t("platformCheckouts.parent.splitProvider")
              : t("platformCheckouts.parent.splitChild")
          }}
        </p>
        <ul class="space-y-1 break-all text-ios-secondary">
          <li>
            {{
              t("platformCheckouts.parent.collected", {
                amount: cents(parent.paidAmountCents),
              })
            }}
            ·
            {{
              t("platformCheckouts.parent.refunded", {
                amount: cents(parent.refundedAmountCents),
              })
            }}
            ·
            {{
              t("platformCheckouts.parent.children", {
                count: parent.childPaymentIds.length,
              })
            }}
          </li>
          <li v-if="parent.providerTransactionId">
            {{
              t("platformCheckouts.parent.transaction", {
                id: parent.providerTransactionId,
              })
            }}
          </li>
          <li v-if="parent.nextAction" class="text-ios-orange">
            {{
              t("platformCheckouts.parent.nextStep", {
                step: parent.nextAction.type,
              })
            }}
            <template v-if="parent.nextAction.redirectUrl">
              · {{ urlHost(parent.nextAction.redirectUrl) }}
            </template>
          </li>
          <template v-for="event in events" :key="event.label">
            <li>{{ event.label }} {{ event.line }}</li>
            <li v-if="event.summary">
              {{ event.summaryLabel }} {{ event.summary }}
            </li>
          </template>
          <li>
            {{
              t("platformCheckouts.parent.idempotency", {
                key: parent.idempotencyKey,
              })
            }}
          </li>
          <li>
            {{
              t("platformCheckouts.parent.updated", {
                date: date(parent.updatedAt),
              })
            }}
          </li>
        </ul>
      </section>

      <section
        v-if="settlement"
        data-testid="checkout-settlement"
        class="border-t border-ios-separator pt-4"
      >
        <div class="ui-toolbar justify-between">
          <h3 class="text-base font-semibold">
            {{ t("platformCheckouts.settlement.title") }}
          </h3>
          <span class="font-semibold">
            {{
              t("platformCheckouts.settlement.vendorNet", {
                amount: cents(settlement.vendorNetAmountCents),
              })
            }}
          </span>
        </div>
        <p class="mt-1 text-xs text-ios-secondary">
          {{
            t("platformCheckouts.settlement.fee", {
              rate: `${(settlement.platformFeeRateBps / 100).toFixed(2)}%`,
              amount: cents(settlement.platformFeeCents),
            })
          }}
        </p>
        <div class="ui-table-scroll mt-2">
          <table>
            <thead>
              <tr>
                <th>{{ t("platformCheckouts.vendors.stall") }}</th>
                <th>{{ t("platformCheckouts.settlement.order") }}</th>
                <th class="!text-end">
                  {{ t("platformCheckouts.stats.paid") }}
                </th>
                <th class="!text-end">
                  {{ t("platformCheckouts.stats.refunded") }}
                </th>
                <th class="!text-end">
                  {{ t("platformCheckouts.vendors.platformFee") }}
                </th>
                <th class="!text-end">
                  {{ t("platformCheckouts.stats.net") }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in settlement.vendorAllocations"
                :key="`${row.restaurantId}-${row.orderId}`"
              >
                <td class="min-w-36 font-medium">{{ row.restaurantName }}</td>
                <td class="whitespace-nowrap">{{ row.orderNumber }}</td>
                <td class="whitespace-nowrap !text-end">
                  {{ cents(row.grossAmountCents) }}
                </td>
                <td class="whitespace-nowrap !text-end">
                  {{ cents(row.refundedAmountCents) }}
                </td>
                <td class="whitespace-nowrap !text-end">
                  {{ cents(row.platformFeeCents) }}
                </td>
                <td class="whitespace-nowrap !text-end font-semibold">
                  {{ cents(row.netAmountCents) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section
        v-if="checkout.payment?.childPayments.length"
        data-testid="checkout-child-payments"
        class="border-t border-ios-separator pt-4"
      >
        <div class="ui-toolbar justify-between">
          <h3 class="text-base font-semibold">
            {{ t("platformCheckouts.children.title") }}
          </h3>
          <span :class="failedCount > 0 && 'text-ios-red'">
            {{ t("platformCheckouts.children.failed", { count: failedCount }) }}
          </span>
        </div>
        <p class="mt-1 text-xs text-ios-secondary">
          {{ t("platformCheckouts.children.hint") }}
        </p>
        <div class="ui-table-scroll mt-2">
          <table>
            <thead>
              <tr>
                <th>{{ t("platformCheckouts.vendors.stall") }}</th>
                <th>{{ t("platformCheckouts.settlement.order") }}</th>
                <th>{{ t("platformCheckouts.children.status") }}</th>
                <th class="!text-end">
                  {{ t("platformCheckouts.children.amount") }}
                </th>
                <th>{{ t("platformCheckouts.children.paymentId") }}</th>
                <th>{{ t("platformCheckouts.children.error") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="payment in checkout.payment.childPayments"
                :key="`${payment.restaurantId}-${payment.orderId}`"
              >
                <td class="min-w-36 font-medium">
                  {{ payment.restaurantName }}
                </td>
                <td class="whitespace-nowrap">
                  {{ payment.orderNumber }} · #{{ payment.orderId }}
                </td>
                <td>
                  <span :class="paymentBadge(payment.status)">
                    {{ paymentLabel(payment.status) }}
                  </span>
                </td>
                <td class="whitespace-nowrap !text-end">
                  {{ cents(payment.amountCents) }}
                </td>
                <td class="text-xs text-ios-secondary">
                  {{ payment.paymentId || payment.refundId || "-" }}
                </td>
                <td class="min-w-40 text-ios-red">
                  {{ payment.errorMessage || "-" }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="border-t border-ios-separator pt-4">
        <h3 class="text-base font-semibold">
          {{ t("platformCheckouts.orders.title") }}
        </h3>
        <ul class="divide-y divide-ios-separator">
          <li
            v-for="order in checkout.childOrders"
            :key="`${order.restaurantId}-${order.orderId}`"
            class="ui-toolbar justify-between py-3"
          >
            <div class="min-w-0">
              <p class="font-medium">{{ order.restaurantName }}</p>
              <p class="text-xs text-ios-secondary">
                {{ order.orderNumber }} · #{{ order.orderId }}
              </p>
            </div>
            <div class="ui-toolbar">
              <span v-if="order.status" :class="orderStatusBadge(order.status)">
                {{ orderStatusLabel(order.status) }}
              </span>
              <span :class="paymentBadge(order.paymentStatus || 'pending')">
                {{ paymentLabel(order.paymentStatus || "pending") }}
              </span>
              <span class="font-semibold">
                {{
                  cents(
                    order.totalAmountCents ??
                      Math.round(order.totalAmount * 100),
                  )
                }}
              </span>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import { CURRENCY_CONFIGS, normalizeCurrencyCode } from "@makanmasak/utils";
import {
  marketCheckoutsService,
  type MarketCheckoutDetail,
  type MarketCheckoutProviderLastWebhook,
  type MarketCheckoutProviderPayloadSummary,
} from "@/services/marketCheckoutsService";
import { extractApiErrorCode } from "@/utils/errorHandler";
import { useI18n } from "@/i18n";
import { paymentBadge, useCheckoutFormat } from "./checkoutFormat";

const props = defineProps<{ checkout: MarketCheckoutDetail | null }>();
const emit = defineEmits<{
  close: [];
  update: [checkout: MarketCheckoutDetail];
  /** The money on the page behind changed. */
  changed: [];
  busy: [busy: boolean];
}>();

const { t, money, date, paymentLabel } = useCheckoutFormat();
const { locale } = useI18n();
const { confirm } = useConfirmModal();

const isRefunding = ref(false);
// Both dialogs share one z-index and this one is later in <body>, so it would
// cover the question: step aside while it is asked.
const isConfirming = ref(false);
const isReconciling = ref(false);
const isAssigning = ref(false);
const error = ref("");
const shares = ref<Record<string, number | "">>({});
const alreadyRecorded = ref<Record<string, boolean>>({});

watch([isConfirming, isRefunding, isReconciling, isAssigning], (flags) =>
  emit("busy", flags.some(Boolean)),
);
watch(
  () => props.checkout?.id,
  () => {
    shares.value = {};
    alreadyRecorded.value = {};
    error.value = "";
  },
);

const payment = computed(() => props.checkout?.payment);
const parent = computed(() => payment.value?.parentPayment);
const settlement = computed(() => payment.value?.settlement);
const canRefund = computed(
  () =>
    payment.value?.status === "paid" ||
    payment.value?.status === "partial_paid",
);
const refundableCents = computed(
  () =>
    (payment.value?.paidAmountCents ?? 0) -
    (payment.value?.refundedAmountCents ?? 0),
);
const canReconcile = computed(
  () =>
    parent.value?.splitMode === "provider_split" &&
    parent.value.status === "pending",
);
const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "delivered",
  "served",
  "completed",
  "paid",
  "cancelled",
  "refunded",
];
const orderStatusLabel = (status: string) =>
  ORDER_STATUSES.includes(status)
    ? t(`platformCheckouts.orders.status.${status}`)
    : status;
const failedCount = computed(
  () =>
    payment.value?.childPayments.filter((item) => item.status === "failed")
      .length ?? 0,
);

/** The selected checkout's money, in that checkout's currency. */
const cents = (value: number) =>
  money(value, payment.value?.currency ?? props.checkout?.currency);

const warnings = computed(() => {
  const value = parent.value;
  if (!value) return [];
  const keys: string[] = [];
  if (value.splitMode === "provider_split" && value.status === "pending") {
    const updatedAtMs = Date.parse(value.updatedAt);
    if (
      Number.isFinite(updatedAtMs) &&
      Date.now() - updatedAtMs > 30 * 60 * 1000
    ) {
      keys.push("stale");
    }
    if (!value.lastWebhook) keys.push("noWebhook");
  }
  if (value.lastWebhook?.status === "failed") keys.push("webhookFailed");
  if (value.status === "pending" && value.lastWebhook?.status === "paid") {
    keys.push("paidButPending");
  }
  if (value.lastRefund?.status === "pending") keys.push("refundPending");
  if (value.lastRefund?.status === "failed") keys.push("refundFailed");
  return keys.map((key) => t(`platformCheckouts.warnings.${key}`));
});

const events = computed(() => {
  const rows: Array<
    [string, string, MarketCheckoutProviderLastWebhook | undefined]
  > = [
    ["lastWebhook", "webhookSummary", parent.value?.lastWebhook],
    ["lastReconciliation", "querySummary", parent.value?.lastReconciliation],
    ["lastRefund", "refundSummary", parent.value?.lastRefund],
  ];
  return rows.flatMap(([label, summaryLabel, event]) => {
    if (!event) return [];
    const status = paymentLabel(event.status);
    return [
      {
        label: t(`platformCheckouts.parent.${label}`),
        line: [
          event.eventId || "-",
          event.eventType,
          event.reviewReason ? `${status}（${event.reviewReason}）` : status,
          date(event.receivedAt),
        ].join(" · "),
        summaryLabel: t(`platformCheckouts.parent.${summaryLabel}`),
        summary:
          event.payloadSummary && payloadSummaryLine(event.payloadSummary),
      },
    ];
  });
});

function payloadSummaryLine(summary: MarketCheckoutProviderPayloadSummary) {
  const identity = summary.objectId ?? summary.providerTransactionId;
  const amountCents =
    summary.amountReceivedCents ??
    summary.amountCents ??
    summary.amountRefundedCents;
  const amount =
    amountCents === undefined
      ? undefined
      : `${summary.currency ?? ""} ${providerAmount(amountCents, summary.currency)}`.trim();
  return [
    [identity, summary.status, amount].filter(Boolean).join(" · "),
    [summary.failureCode, summary.failureReason].filter(Boolean).join(" · "),
    summary.metadataKeys?.length
      ? `metadata: ${[...summary.metadataKeys].sort().join(", ")}`
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

function providerAmount(value: number, currency?: string) {
  // Plain grouped number, not money — the provider currency is rendered
  // separately by the caller, so this must not carry a currency symbol. The
  // server has already converted the provider's unit to internal cents; the
  // decimals are the currency's own (RM12.50 keeps its sen, NT$ and ₫ have
  // none), and an unknown currency shows two so nothing is rounded away.
  const code = normalizeCurrencyCode(currency);
  const decimals = code ? CURRENCY_CONFIGS[code].decimals : 2;
  return new Intl.NumberFormat(locale.value, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value / 100);
}

function urlHost(value: string) {
  try {
    return new URL(value).host;
  } catch {
    return value;
  }
}

function limitCents(
  item: NonNullable<MarketCheckoutDetail["payment"]>["childPayments"][number],
) {
  return alreadyRecorded.value[String(item.orderId)]
    ? (item.ownRefundCents ?? 0)
    : (item.refundableAmountCents ?? 0);
}

const unassignedCents = computed(
  () => payment.value?.unassignedRefundCents ?? 0,
);
const assignments = computed(() =>
  Object.entries(shares.value)
    .map(([orderId, amount]) => ({
      orderId,
      amountCents: Math.round(Number(amount || 0) * 100),
      alreadyRecorded: alreadyRecorded.value[orderId] === true,
    }))
    .filter((item) => item.amountCents > 0),
);
const remainingCents = computed(
  () =>
    unassignedCents.value -
    assignments.value.reduce((sum, item) => sum + item.amountCents, 0),
);

const message = (failure: unknown, key: string) =>
  failure instanceof Error
    ? failure.message
    : t(`platformCheckouts.errors.${key}`);

async function assignRefund() {
  if (!props.checkout || remainingCents.value !== 0) return;

  isAssigning.value = true;
  error.value = "";
  try {
    emit(
      "update",
      await marketCheckoutsService.assignRefund(
        props.checkout.id,
        assignments.value,
      ),
    );
    shares.value = {};
    alreadyRecorded.value = {};
    emit("changed");
  } catch (assignError) {
    // Either way the amounts on screen are out of date.
    error.value = [
      "MARKET_CHECKOUT_REFUND_CHANGED",
      "MARKET_CHECKOUT_NO_UNASSIGNED_REFUND",
    ].includes(extractApiErrorCode(assignError) ?? "")
      ? t("platformCheckouts.errors.refundChanged")
      : t("platformCheckouts.errors.assign");
  } finally {
    isAssigning.value = false;
  }
}

async function refund() {
  const checkout = props.checkout;
  if (!checkout || !canRefund.value) return;
  isConfirming.value = true;
  const accepted = await confirm({
    type: "danger",
    title: t("platformCheckouts.detail.refundTitle"),
    message: t("platformCheckouts.detail.refundMessage", {
      amount: cents(refundableCents.value),
      market: checkout.market.name,
    }),
    confirmLabel: t("platformCheckouts.detail.refund", {
      amount: cents(refundableCents.value),
    }),
  });
  isConfirming.value = false;
  if (!accepted) return;

  isRefunding.value = true;
  error.value = "";
  try {
    emit(
      "update",
      await marketCheckoutsService.refund(
        checkout.id,
        "admin_market_checkout_refund",
      ),
    );
    emit("changed");
  } catch (refundError) {
    error.value = message(refundError, "refund");
  } finally {
    isRefunding.value = false;
  }
}

async function reconcile() {
  if (!props.checkout || !canReconcile.value) return;

  isReconciling.value = true;
  error.value = "";
  try {
    const checkoutId = props.checkout.id;
    await marketCheckoutsService.reconcile(checkoutId);
    emit("update", await marketCheckoutsService.get(checkoutId));
    emit("changed");
  } catch (reconcileError) {
    error.value = message(reconcileError, "reconcile");
  } finally {
    isReconciling.value = false;
  }
}
</script>
