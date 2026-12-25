<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <div>
        <h1>{{ t("pages.platformMarketCheckouts") }}</h1>
        <p>{{ t("platformCheckouts.subtitle") }}</p>
      </div>
      <button
        type="button"
        class="btn-secondary"
        :disabled="isLoading"
        @click="loadCheckouts()"
      >
        <ArrowPathIcon class="h-4 w-4" aria-hidden="true" />
        {{
          isLoading
            ? t("platformCheckouts.refreshing")
            : t("platformCheckouts.refresh")
        }}
      </button>
    </header>

    <CheckoutProviderStatus v-if="providerStatus" :status="providerStatus" />

    <dl v-if="summary" data-testid="checkout-summary" class="ui-stat-strip">
      <div v-for="stat in stats" :key="stat.key" class="ui-stat">
        <dt>{{ t(`platformCheckouts.stats.${stat.key}`) }}</dt>
        <dd
          v-for="value in stat.values"
          :key="value"
          class="ui-stat-value"
          :class="[
            stat.key === 'problems' && value !== '0' && 'text-ios-red',
            value === t('platformCheckouts.multiCurrency') &&
              '!text-base !text-ios-secondary',
          ]"
        >
          {{ value }}
        </dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div class="ui-toolbar justify-between p-4 pb-0">
        <h2 class="text-base font-semibold">
          {{ t("platformCheckouts.list.title") }}
        </h2>
        <div class="ui-toolbar !gap-1">
          <button
            v-for="item in exports"
            :key="item.testId"
            type="button"
            class="btn-ghost btn-sm"
            :disabled="exporting === item.testId"
            :data-testid="item.testId"
            @click="exportCsv(item)"
          >
            <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
            {{
              exporting === item.testId
                ? t("platformCheckouts.exporting")
                : t(`platformCheckouts.${item.label}`)
            }}
          </button>
        </div>
      </div>

      <form
        class="grid grid-cols-2 items-end gap-3 p-4 md:grid-cols-3 xl:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto]"
        @submit.prevent="loadCheckouts()"
      >
        <div>
          <label class="label" for="checkout-market">
            {{ t("platformCheckouts.filters.marketSlug") }}
          </label>
          <input
            id="checkout-market"
            v-model="marketSlug"
            type="search"
            class="w-full"
            :placeholder="t('platformCheckouts.filters.marketSlugPlaceholder')"
          />
        </div>
        <div>
          <label class="label" for="checkout-payment">
            {{ t("platformCheckouts.filters.paymentStatus") }}
          </label>
          <select id="checkout-payment" v-model="paymentStatus" class="w-full">
            <option value="">
              {{ t("platformCheckouts.filters.allPayments") }}
            </option>
            <option
              v-for="status in PAYMENT_STATUSES"
              :key="status"
              :value="status"
            >
              {{ paymentLabel(status) }}
            </option>
          </select>
        </div>
        <div>
          <label class="label" for="checkout-alert">
            {{ t("platformCheckouts.filters.alert") }}
          </label>
          <select
            id="checkout-alert"
            v-model="operationAlert"
            class="w-full"
            data-testid="market-checkout-operation-alert"
          >
            <option value="">
              {{ t("platformCheckouts.filters.allAlerts") }}
            </option>
            <option v-for="type in ALERT_TYPES" :key="type" :value="type">
              {{ t(`platformCheckouts.alerts.${type}`) }}
            </option>
          </select>
        </div>
        <div>
          <label class="label" for="checkout-from">
            {{ t("platformCheckouts.filters.dateFrom") }}
          </label>
          <input
            id="checkout-from"
            v-model="dateFrom"
            type="date"
            class="w-full"
            data-testid="market-checkout-date-from"
          />
        </div>
        <div>
          <label class="label" for="checkout-to">
            {{ t("platformCheckouts.filters.dateTo") }}
          </label>
          <input
            id="checkout-to"
            v-model="dateTo"
            type="date"
            class="w-full"
            data-testid="market-checkout-date-to"
          />
        </div>
        <button
          type="button"
          data-testid="market-checkout-filter"
          class="btn-primary"
          @click="loadCheckouts()"
        >
          {{ t("platformCheckouts.filters.apply") }}
        </button>
      </form>

      <div v-if="error" role="alert" class="ui-toolbar p-4 text-sm">
        <span class="text-ios-red">{{ error }}</span>
        <button
          type="button"
          class="btn-secondary btn-sm"
          @click="loadCheckouts()"
        >
          {{ t("platformCheckouts.refresh") }}
        </button>
      </div>

      <div v-if="isLoading && !checkouts.length" class="space-y-3 p-4">
        <div v-for="row in 4" :key="row" class="ui-skeleton h-12" />
      </div>
      <div v-else-if="!checkouts.length && !error" class="ui-empty-state">
        <ReceiptPercentIcon aria-hidden="true" />
        <h3>
          {{
            hasFilters
              ? t("platformCheckouts.list.noMatch")
              : t("platformCheckouts.list.empty")
          }}
        </h3>
        <p>
          {{
            hasFilters
              ? t("platformCheckouts.list.noMatchHint")
              : t("platformCheckouts.list.emptyHint")
          }}
        </p>
        <button
          v-if="hasFilters"
          type="button"
          class="btn-secondary"
          @click="clearFilters"
        >
          {{ t("platformCheckouts.filters.clear") }}
        </button>
      </div>
      <ul v-else-if="isCompact" class="divide-y divide-ios-separator">
        <li v-for="checkout in checkouts" :key="checkout.id" class="p-4">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="font-semibold">{{ checkout.market.name }}</p>
              <p class="text-xs text-ios-secondary">
                {{ date(checkout.createdAt) }} ·
                {{
                  t("platformCheckouts.list.stallCount", {
                    count: checkout.childOrderCount,
                  })
                }}
              </p>
            </div>
            <p class="shrink-0 font-semibold">
              {{ money(checkout.subtotal, checkout.currency) }}
            </p>
          </div>
          <div class="ui-toolbar mt-2 justify-between">
            <div class="flex flex-wrap gap-1.5">
              <span :class="paymentBadge(checkout.paymentStatus)">
                {{ paymentLabel(checkout.paymentStatus) }}
              </span>
              <span
                v-if="checkout.operationAlerts?.length"
                data-testid="checkout-operation-alerts"
                class="flex flex-wrap gap-1.5"
              >
                <span
                  v-for="alert in checkout.operationAlerts"
                  :key="alert.type"
                  :class="alertBadge(alert.severity)"
                >
                  {{ t(`platformCheckouts.alerts.${alert.type}`) }}
                </span>
              </span>
            </div>
            <button
              type="button"
              :data-testid="`open-checkout-${checkout.id}`"
              class="btn-secondary btn-sm"
              @click="openCheckout(checkout.id)"
            >
              {{ t("platformCheckouts.list.view") }}
            </button>
          </div>
        </li>
      </ul>
      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("platformCheckouts.list.market") }}</th>
              <th>{{ t("platformCheckouts.list.payment") }}</th>
              <th class="!text-end">
                {{ t("platformCheckouts.list.stalls") }}
              </th>
              <th class="!text-end">
                {{ t("platformCheckouts.list.total") }}
              </th>
              <th>{{ t("platformCheckouts.list.updated") }}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="checkout in checkouts" :key="checkout.id">
              <td>
                <p class="font-medium">{{ checkout.market.name }}</p>
                <p
                  class="max-w-52 truncate text-xs text-ios-secondary"
                  :title="checkout.id"
                >
                  {{ date(checkout.createdAt) }} · {{ checkout.id }}
                </p>
              </td>
              <td>
                <div class="flex flex-wrap gap-1.5">
                  <span :class="paymentBadge(checkout.paymentStatus)">
                    {{ paymentLabel(checkout.paymentStatus) }}
                  </span>
                  <span
                    v-if="checkout.operationAlerts?.length"
                    data-testid="checkout-operation-alerts"
                    class="flex flex-wrap gap-1.5"
                  >
                    <span
                      v-for="alert in checkout.operationAlerts"
                      :key="alert.type"
                      :class="alertBadge(alert.severity)"
                    >
                      {{ t(`platformCheckouts.alerts.${alert.type}`) }}
                    </span>
                  </span>
                </div>
              </td>
              <td class="whitespace-nowrap !text-end">
                {{
                  t("platformCheckouts.list.stallCount", {
                    count: checkout.childOrderCount,
                  })
                }}
              </td>
              <td class="whitespace-nowrap !text-end font-medium">
                {{ money(checkout.subtotal, checkout.currency) }}
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ date(checkout.updatedAt) }}
              </td>
              <td class="!text-end">
                <button
                  type="button"
                  :data-testid="`open-checkout-${checkout.id}`"
                  class="btn-ghost btn-sm"
                  @click="openCheckout(checkout.id)"
                >
                  {{ t("platformCheckouts.list.view") }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section
      v-if="vendorSettlements.length"
      data-testid="vendor-settlements"
      class="ui-panel"
    >
      <h2 class="p-4 text-base font-semibold">
        {{ t("platformCheckouts.vendors.title") }}
      </h2>
      <ul v-if="isCompact" class="divide-y divide-ios-separator">
        <li
          v-for="vendor in vendorSettlements"
          :key="vendor.restaurantId"
          class="px-4 py-3 text-sm"
        >
          <p class="font-medium">{{ vendor.restaurantName }}</p>
          <p class="text-xs text-ios-secondary">
            {{
              t("platformCheckouts.vendors.checkouts", {
                count: vendor.checkoutCount,
              })
            }}
            ·
            {{
              t("platformCheckouts.vendors.problems", {
                failed: vendor.failedPaymentCount,
                refunded: vendor.refundedPaymentCount,
              })
            }}
          </p>
          <dl class="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
            <div
              v-for="column in VENDOR_COLUMNS"
              :key="column.field"
              class="flex justify-between gap-2"
            >
              <dt class="text-ios-secondary">{{ t(column.label) }}</dt>
              <dd>{{ money(vendor[column.field], vendor.currency) }}</dd>
            </div>
          </dl>
        </li>
      </ul>
      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("platformCheckouts.vendors.stall") }}</th>
              <th class="!text-end">
                {{ t("platformCheckouts.vendors.childOrders") }}
              </th>
              <th
                v-for="column in VENDOR_COLUMNS"
                :key="column.field"
                class="!text-end"
              >
                {{ t(column.label) }}
              </th>
              <th>{{ t("platformCheckouts.stats.problems") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="vendor in vendorSettlements" :key="vendor.restaurantId">
              <td class="min-w-40">
                <p class="font-medium">{{ vendor.restaurantName }}</p>
                <p class="text-xs text-ios-secondary">
                  {{
                    t("platformCheckouts.vendors.checkouts", {
                      count: vendor.checkoutCount,
                    })
                  }}
                </p>
              </td>
              <td class="!text-end">{{ vendor.childOrderCount }}</td>
              <td
                v-for="column in VENDOR_COLUMNS"
                :key="column.field"
                class="whitespace-nowrap !text-end"
              >
                {{ money(vendor[column.field], vendor.currency) }}
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{
                  t("platformCheckouts.vendors.problems", {
                    failed: vendor.failedPaymentCount,
                    refunded: vendor.refundedPaymentCount,
                  })
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="summary?.topMarkets.length" class="ui-panel p-4">
      <h2 class="text-base font-semibold">
        {{ t("platformCheckouts.topMarkets") }}
      </h2>
      <ul class="divide-y divide-ios-separator">
        <li
          v-for="market in summary.topMarkets"
          :key="market.slug"
          class="flex items-start justify-between gap-3 py-3 text-sm"
        >
          <div class="min-w-0">
            <p class="font-medium">{{ market.name }}</p>
            <p class="text-xs text-ios-secondary">
              /{{ market.slug }} ·
              {{
                t("platformCheckouts.orderCount", {
                  count: market.checkoutCount,
                })
              }}
              <template v-if="market.currency !== null">
                · {{ t("platformCheckouts.stats.paid") }}
                {{ money(market.paidAmountCents, market.currency) }} ·
                {{ t("platformCheckouts.stats.refunded") }}
                {{ money(market.refundedAmountCents, market.currency) }}
              </template>
            </p>
          </div>
          <p class="shrink-0 font-semibold">
            {{ money(market.subtotalCents, market.currency) }}
          </p>
        </li>
      </ul>
    </section>

    <CheckoutDetailDialog
      :checkout="selectedCheckout"
      @close="selectedCheckout = null"
      @update="selectedCheckout = $event"
      @changed="loadCheckouts({ background: true })"
      @busy="isDetailBusy = $event"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  ReceiptPercentIcon,
} from "@heroicons/vue/24/outline";
import CheckoutDetailDialog from "@/components/markets/CheckoutDetailDialog.vue";
import CheckoutProviderStatus from "@/components/markets/CheckoutProviderStatus.vue";
import {
  PAYMENT_STATUSES,
  paymentBadge,
  useCheckoutFormat,
} from "@/components/markets/checkoutFormat";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import {
  marketCheckoutsService,
  type MarketCheckoutDetail,
  type MarketCheckoutListItem,
  type MarketCheckoutOperationAlertType,
  type MarketCheckoutPaymentProviderStatus,
  type MarketCheckoutPaymentStatus,
  type MarketCheckoutSummary,
  type MarketCheckoutVendorSettlement,
} from "@/services/marketCheckoutsService";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import { toLocalDateStr } from "@/utils/dateUtils";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

const ALERT_TYPES: MarketCheckoutOperationAlertType[] = [
  "provider_pending_stale",
  "provider_webhook_missing",
  "provider_webhook_failed",
  "provider_status_mismatch",
  "provider_refund_pending",
  "provider_refund_failed",
  "provider_amount_mismatch",
  "refund_unassigned",
];
const VENDOR_COLUMNS = [
  { field: "subtotalCents", label: "platformCheckouts.stats.gross" },
  { field: "paidAmountCents", label: "platformCheckouts.stats.paid" },
  { field: "refundedAmountCents", label: "platformCheckouts.stats.refunded" },
  { field: "netPaidAmountCents", label: "platformCheckouts.stats.net" },
  { field: "platformFeeCents", label: "platformCheckouts.vendors.platformFee" },
  { field: "vendorNetAmountCents", label: "platformCheckouts.vendors.payout" },
] as const;

const { t, money, date, paymentLabel } = useCheckoutFormat();
const isCompact = useIsCompactViewport();

const checkouts = ref<MarketCheckoutListItem[]>([]);
const selectedCheckout = ref<MarketCheckoutDetail | null>(null);
const summary = ref<MarketCheckoutSummary | null>(null);
const vendorSettlements = ref<MarketCheckoutVendorSettlement[]>([]);
const providerStatus = ref<MarketCheckoutPaymentProviderStatus | null>(null);
const isLoading = ref(false);
const isDetailBusy = ref(false);
const exporting = ref("");
const error = ref("");
const marketSlug = ref("");
const paymentStatus = ref<MarketCheckoutPaymentStatus | "">("");
const operationAlert = ref<MarketCheckoutOperationAlertType | "">("");
const dateFrom = ref("");
const dateTo = ref("");

const hasFilters = computed(() =>
  Object.values(currentFilters()).some(Boolean),
);

/**
 * A mixed total has no single unit. Each vendor row has one currency, so the
 * rows can be added up per currency; a row without one leaves the total mixed.
 */
function totals(
  total: number,
  field:
    | "subtotalCents"
    | "paidAmountCents"
    | "refundedAmountCents"
    | "netPaidAmountCents",
) {
  const currency = summary.value?.currency;
  const rows = vendorSettlements.value;
  if (currency !== null || !rows.length || rows.some((row) => !row.currency)) {
    return [money(total, currency)];
  }
  const sums = new Map<string, number>();
  for (const row of rows) {
    sums.set(row.currency!, (sums.get(row.currency!) ?? 0) + row[field]);
  }
  return [...sums].map(([code, sum]) => money(sum, code));
}

const stats = computed(() => {
  const data = summary.value;
  if (!data) return [];
  const problems =
    (data.paymentStatusCounts.failed ?? 0) +
    (data.paymentStatusCounts.partial_paid ?? 0);
  return [
    { key: "count", values: [String(data.totalCheckouts)] },
    {
      key: "gross",
      values: totals(data.totalSubtotalCents, "subtotalCents"),
    },
    { key: "paid", values: totals(data.paidAmountCents, "paidAmountCents") },
    {
      key: "refunded",
      values: totals(data.refundedAmountCents, "refundedAmountCents"),
    },
    {
      key: "net",
      values: totals(data.netPaidAmountCents, "netPaidAmountCents"),
    },
    { key: "problems", values: [String(problems)] },
  ];
});

const alertBadge = (severity: "warning" | "critical") =>
  severity === "critical" ? "badge badge-danger" : "badge badge-warning";

/**
 * A background refresh leaves the table in place: it does not swap in the
 * loading placeholder, and a failed tick keeps the rows already shown rather
 * than replacing them with an error the operator did not ask for.
 */
async function loadCheckouts({ background = false } = {}) {
  if (!background) {
    isLoading.value = true;
    error.value = "";
  }
  try {
    const aggregateFilters = currentAggregateFilters();
    const [result, nextSummary, vendorSummary, nextProviderStatus] =
      await Promise.all([
        marketCheckoutsService.list({
          page: 1,
          limit: 20,
          ...currentFilters(),
        }),
        marketCheckoutsService.summary(aggregateFilters),
        marketCheckoutsService.vendors(aggregateFilters),
        marketCheckoutsService.providerStatus(),
      ]);
    checkouts.value = result.checkouts;
    summary.value = nextSummary;
    vendorSettlements.value = vendorSummary.vendors;
    providerStatus.value = nextProviderStatus;
  } catch (loadError) {
    if (background) {
      console.error("Background market checkout refresh failed:", loadError);
      return;
    }
    error.value = resolveUserFacingError(loadError, t, {
      fallbackKey: "platformCheckouts.errors.load",
    }).message;
  } finally {
    if (!background) isLoading.value = false;
  }
}

function clearFilters() {
  marketSlug.value = "";
  paymentStatus.value = "";
  operationAlert.value = "";
  dateFrom.value = "";
  dateTo.value = "";
  void loadCheckouts();
}

// Customers check out and pay while this page is open. Skip a tick while a
// load or an operator action is in flight.
const checkoutsPoller = createVisibilityAwarePoller({
  intervalMs: 60_000,
  onTick: () => {
    if (isLoading.value || isDetailBusy.value) return;
    return loadCheckouts({ background: true });
  },
});

async function openCheckout(id: string) {
  error.value = "";
  try {
    selectedCheckout.value = await marketCheckoutsService.get(id);
  } catch (openError) {
    console.error("Failed to open market checkout:", openError);
    error.value = t("platformCheckouts.errors.open");
  }
}

const exports = [
  {
    testId: "export-checkouts",
    label: "exportCsv",
    file: "market-checkouts",
    failure: "export",
    load: () => marketCheckoutsService.exportCsv(currentFilters()),
  },
  {
    testId: "export-vendor-settlements",
    label: "exportVendors",
    file: "market-checkout-vendors",
    failure: "exportVendors",
    load: () =>
      marketCheckoutsService.exportVendorsCsv(currentAggregateFilters()),
  },
  {
    testId: "export-accounting-ledger",
    label: "exportAccounting",
    file: "market-checkout-accounting",
    failure: "exportAccounting",
    load: () =>
      marketCheckoutsService.exportAccountingCsv(currentAggregateFilters()),
  },
];

async function exportCsv(item: (typeof exports)[number]) {
  exporting.value = item.testId;
  error.value = "";
  try {
    const url = URL.createObjectURL(await item.load());
    const link = document.createElement("a");
    link.href = url;
    link.download = `${item.file}-${toLocalDateStr(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (exportError) {
    error.value = resolveUserFacingError(exportError, t, {
      fallbackKey: `platformCheckouts.errors.${item.failure}`,
    }).message;
  } finally {
    exporting.value = "";
  }
}

function currentFilters() {
  return {
    ...currentAggregateFilters(),
    operationAlert: operationAlert.value,
  };
}

function currentAggregateFilters() {
  return {
    marketSlug: marketSlug.value.trim(),
    paymentStatus: paymentStatus.value,
    dateFrom: dateFrom.value.trim(),
    dateTo: dateTo.value.trim(),
  };
}

onMounted(() => {
  void loadCheckouts();
  checkoutsPoller.start();
});
onBeforeUnmount(() => checkoutsPoller.stop());
</script>
