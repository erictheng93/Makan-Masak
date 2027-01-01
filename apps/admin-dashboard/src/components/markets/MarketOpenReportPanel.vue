<template>
  <section class="ui-panel" aria-labelledby="open-report-title">
    <div class="ui-toolbar justify-between p-4">
      <h2 id="open-report-title" class="text-base font-semibold">
        {{ t("marketOpenReport.title") }}
      </h2>
      <button
        type="button"
        data-testid="open-report-export"
        :disabled="!report"
        class="btn-secondary"
        @click="exportCsv"
      >
        {{ t("marketOpenReport.export") }}
      </button>
    </div>
    <div class="ui-toolbar px-4 pb-4">
      <div class="ui-tabs" role="tablist">
        <button
          v-for="option in views"
          :key="option"
          type="button"
          role="tab"
          :aria-selected="view === option"
          :data-testid="`open-report-view-${option}`"
          @click="view = option"
        >
          {{ t(`marketOpenReport.view.${option}`) }}
        </button>
      </div>
      <label class="flex items-center gap-2 text-sm">
        {{ t("marketOpenReport.from") }}
        <input
          v-model="from"
          type="date"
          data-testid="open-report-from"
          @change="load"
        />
      </label>
      <label class="flex items-center gap-2 text-sm">
        {{ t("marketOpenReport.to") }}
        <input
          v-model="to"
          type="date"
          data-testid="open-report-to"
          @change="load"
        />
      </label>
    </div>

    <p v-if="loadFailed" role="alert" class="px-4 pb-4 text-sm text-ios-red">
      {{ t("marketOpenReport.loadFailed") }}
    </p>
    <p v-if="exportFailed" role="alert" class="px-4 pb-4 text-sm text-ios-red">
      {{ t("marketOpenReport.exportFailed") }}
    </p>

    <div v-if="!report && !loadFailed" class="space-y-3 p-4 pt-0">
      <div v-for="n in 4" :key="n" class="ui-skeleton h-10" />
    </div>
    <div v-else-if="report && report[view].length === 0" class="ui-empty-state">
      <p>{{ t("marketOpenReport.empty") }}</p>
    </div>

    <!-- 手機：一列一格 -->
    <ul
      v-else-if="report && isCompact"
      class="divide-y divide-ios-separator px-4"
    >
      <li
        v-for="row in compactRows"
        :key="row.testid"
        :data-testid="row.testid"
        :data-auto-closed="row.autoClosed"
        class="py-3 text-sm"
      >
        <div class="flex justify-between gap-3 font-semibold">
          <span>{{ row.title }}</span>
          <span class="tabular-nums">{{ row.revenue }}</span>
        </div>
        <dl class="grid grid-cols-2 gap-x-4 text-xs">
          <div
            v-for="[label, value] in row.fields"
            :key="label"
            class="flex justify-between gap-2"
          >
            <dt class="text-ios-secondary">{{ label }}</dt>
            <dd class="text-end tabular-nums">{{ value }}</dd>
          </div>
        </dl>
      </li>
    </ul>

    <div v-else-if="report" class="ui-table-scroll">
      <table v-if="view === 'daily'">
        <thead>
          <tr>
            <th>{{ t("marketOpenReport.col.date") }}</th>
            <th>{{ t("marketOpenReport.col.vendor") }}</th>
            <th>{{ t("marketOpenReport.col.opened") }}</th>
            <th>{{ t("marketOpenReport.col.closed") }}</th>
            <th class="!text-end">{{ t("marketOpenReport.col.hours") }}</th>
            <th>{{ t("marketOpenReport.col.openedBy") }}</th>
            <th class="!text-end">{{ t("marketOpenReport.col.orders") }}</th>
            <th class="!text-end">{{ t("marketOpenReport.col.revenue") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in report.daily"
            :key="`${row.restaurantId}-${row.businessDate}`"
            :data-testid="`open-report-daily-${row.restaurantId}-${row.businessDate}`"
            :data-auto-closed="String(row.autoClosed)"
          >
            <td class="whitespace-nowrap">{{ row.businessDate }}</td>
            <td>{{ vendorLabel(row) }}</td>
            <td class="tabular-nums">
              {{ localTime(row.firstOpenedAtMs, row.offsetMinutes) }}
            </td>
            <td class="tabular-nums">
              {{ localTime(row.lastClosedAtMs, row.offsetMinutes) }}
              <span v-if="row.autoClosed" class="badge ms-1">
                {{ t("marketOpenReport.autoClosed") }}
              </span>
            </td>
            <td class="!text-end tabular-nums">{{ hours(row.openMinutes) }}</td>
            <td>{{ row.openedBy ?? "" }}</td>
            <td class="!text-end tabular-nums">{{ row.orderCount }}</td>
            <td class="!text-end tabular-nums">
              {{ money(row.revenueCents, row.currency) }}
            </td>
          </tr>
        </tbody>
      </table>

      <table v-else>
        <thead>
          <tr>
            <th>{{ t("marketOpenReport.col.vendor") }}</th>
            <th class="!text-end">{{ t("marketOpenReport.col.openDays") }}</th>
            <th class="!text-end">
              {{ t("marketOpenReport.col.attendance") }}
            </th>
            <th class="!text-end">{{ t("marketOpenReport.col.avgHours") }}</th>
            <th class="!text-end">{{ t("marketOpenReport.col.orders") }}</th>
            <th class="!text-end">{{ t("marketOpenReport.col.revenue") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in report.summary"
            :key="row.restaurantId"
            :data-testid="`open-report-summary-${row.restaurantId}`"
          >
            <td>{{ vendorLabel(row) }}</td>
            <td class="!text-end tabular-nums">
              {{ row.openDays }} / {{ row.expectedDays }}
            </td>
            <td class="!text-end tabular-nums">
              {{ percent(row.attendanceRate) }}
            </td>
            <td class="!text-end tabular-nums">
              {{ hours(row.avgOpenMinutes) }}
            </td>
            <td class="!text-end tabular-nums">{{ row.orderCount }}</td>
            <td class="!text-end tabular-nums">
              {{ money(row.revenueCents, row.currency) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { formatCurrency } from "@makanmasak/utils";
import type { CurrencyCode } from "@makanmasak/shared-types";
import { useI18n } from "@/i18n";
import { markErrorHandled } from "@/utils/errorHandler";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import {
  marketsService,
  type MarketOpenReport,
  type MarketOpenReportScope,
} from "@/services/marketsService";

const props = defineProps<{ scope: MarketOpenReportScope }>();

const { t } = useI18n();
const isCompact = useIsCompactViewport();
const views = ["daily", "summary"] as const;
const view = ref<(typeof views)[number]>("daily");
// ponytail: the viewer's local calendar date. It never falls before the stall's
// business date while the viewer is at or ahead of the stall's timezone; a
// viewer far behind it would need the stall's offset from the report first.
function isoDay(offsetDays: number) {
  const day = new Date();
  day.setDate(day.getDate() + offsetDays);
  const month = String(day.getMonth() + 1).padStart(2, "0");
  return `${day.getFullYear()}-${month}-${String(day.getDate()).padStart(2, "0")}`;
}
const from = ref(isoDay(-6));
const to = ref(isoDay(0));
const report = ref<MarketOpenReport | null>(null);
const loadFailed = ref(false);
const exportFailed = ref(false);
let latestLoad = 0;

async function load() {
  const loadId = ++latestLoad;
  report.value = null;
  loadFailed.value = false;
  exportFailed.value = false;
  try {
    const result = await marketsService.getMarketOpenReport(props.scope, {
      from: from.value,
      to: to.value,
    });
    if (loadId === latestLoad) report.value = result;
  } catch (error) {
    markErrorHandled(error); // shown in the panel
    if (loadId === latestLoad) loadFailed.value = true;
  }
}

async function exportCsv() {
  exportFailed.value = false;
  try {
    const blob = await marketsService.exportMarketOpenReportCsv(
      props.scope,
      { from: from.value, to: to.value },
      view.value,
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `market-open-report-${view.value}-${from.value}-${to.value}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    markErrorHandled(error);
    exportFailed.value = true;
  }
}

function vendorLabel(row: { vendorName: string; stallNumber: string | null }) {
  return row.stallNumber
    ? `${row.stallNumber} ${row.vendorName}`
    : row.vendorName;
}

function localTime(ms: number | null, offsetMinutes: number) {
  if (ms === null) return "";
  return new Date(ms + offsetMinutes * 60_000).toISOString().slice(11, 16);
}

function hours(minutes: number) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

function money(cents: number, currency: string) {
  return formatCurrency(cents / 100, currency as CurrencyCode);
}

function percent(rate: number | null) {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

const compactRows = computed(() => {
  const col = (key: string) => t(`marketOpenReport.col.${key}`);
  if (!report.value) return [];
  if (view.value === "daily") {
    return report.value.daily.map((row) => ({
      testid: `open-report-daily-${row.restaurantId}-${row.businessDate}`,
      autoClosed: String(row.autoClosed),
      title: `${row.businessDate} ${vendorLabel(row)}`,
      revenue: money(row.revenueCents, row.currency),
      fields: [
        [col("opened"), localTime(row.firstOpenedAtMs, row.offsetMinutes)],
        [
          col("closed"),
          [
            localTime(row.lastClosedAtMs, row.offsetMinutes),
            row.autoClosed ? t("marketOpenReport.autoClosed") : "",
          ].join(" "),
        ],
        [col("hours"), hours(row.openMinutes)],
        [col("orders"), row.orderCount],
        [col("openedBy"), row.openedBy ?? ""],
      ],
    }));
  }
  return report.value.summary.map((row) => ({
    testid: `open-report-summary-${row.restaurantId}`,
    autoClosed: undefined,
    title: vendorLabel(row),
    revenue: money(row.revenueCents, row.currency),
    fields: [
      [col("openDays"), `${row.openDays} / ${row.expectedDays}`],
      [col("attendance"), percent(row.attendanceRate)],
      [col("avgHours"), hours(row.avgOpenMinutes)],
      [col("orders"), row.orderCount],
    ],
  }));
});

onMounted(load);
// Keyed on the values: parents pass `scope` as an inline object, so a fresh
// object arrives on every parent render and a reference watch would reload.
watch(
  () =>
    [
      props.scope.kind,
      props.scope.marketId,
      props.scope.kind === "owner" ? props.scope.restaurantId : "",
    ].join("|"),
  load,
);
</script>
