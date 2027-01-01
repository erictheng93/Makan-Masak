<template>
  <div data-testid="pnl-range" class="space-y-6" :aria-busy="isLoading">
    <div class="pnl-noprint ui-toolbar">
      <label class="flex items-center gap-2 text-sm">
        {{ t("dailyPnl.range.from") }}
        <input
          v-model="from"
          type="date"
          :max="today"
          required
          data-testid="pnl-range-from"
        />
      </label>
      <label class="flex items-center gap-2 text-sm">
        {{ t("dailyPnl.range.to") }}
        <input
          v-model="to"
          type="date"
          :max="today"
          required
          data-testid="pnl-range-to"
        />
      </label>
    </div>
    <p
      v-if="clamped"
      role="status"
      data-testid="pnl-range-clamped"
      class="ui-panel p-4 text-sm text-ios-orange"
    >
      {{ t("dailyPnl.range.clamped", { days: PNL_MAX_RANGE_DAYS }) }}
    </p>

    <div
      v-if="range === null && isLoading"
      data-testid="pnl-range-loading"
      class="ui-panel space-y-3 p-4"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 8" :key="n" class="ui-skeleton h-6" />
    </div>
    <div
      v-else-if="invalid"
      role="alert"
      data-testid="pnl-range-error"
      class="ui-panel ui-empty-state"
    >
      <h2>{{ t("dailyPnl.range.invalid") }}</h2>
    </div>
    <LoadError
      v-else-if="range === null"
      data-testid="pnl-range-error"
      class="ui-panel"
      :title="t('dailyPnl.range.loadFailed')"
      @retry="load()"
    />

    <div
      v-else
      class="space-y-6 transition-opacity"
      :class="isLoading && 'opacity-60'"
    >
      <section data-testid="pnl-range-totals" class="ui-panel p-4 sm:p-6">
        <h2 class="text-base font-semibold">
          {{ t("dailyPnl.range.totals") }}
          <span class="text-xs font-normal text-ios-secondary">
            {{ range.from }} – {{ range.to }}
          </span>
        </h2>
        <dl class="mt-2 text-sm">
          <div
            v-for="line in totalLines"
            :key="line.id"
            class="flex justify-between py-1.5"
            :class="
              line.strong && 'border-t border-ios-separator font-semibold'
            "
          >
            <dt>{{ line.label }}</dt>
            <dd
              :data-testid="`pnl-range-total-${line.id}`"
              class="tabular-nums"
            >
              {{ money(line.cents) }}
            </dd>
          </div>
        </dl>
        <div
          data-testid="pnl-range-net"
          :data-status="pnlStatus(range.totals.netProfitCents)"
          class="mt-4 flex items-center justify-between gap-3 border-t-2 border-ios-separator pt-4"
        >
          <span class="flex items-center gap-2 text-base font-semibold">
            {{ t("dailyPnl.range.columns.netProfit") }}
            <span
              :class="PNL_STATUS_BADGE[pnlStatus(range.totals.netProfitCents)]"
            >
              {{ pnlStatusLabel(pnlStatus(range.totals.netProfitCents), t) }}
            </span>
          </span>
          <span
            class="text-3xl font-semibold tabular-nums"
            :class="range.totals.netProfitCents < 0 && 'text-ios-red'"
          >
            {{ money(range.totals.netProfitCents) }}
          </span>
        </div>
      </section>

      <section class="ui-panel">
        <p class="pnl-noprint p-4 pb-0 text-xs text-ios-secondary">
          {{ t("dailyPnl.range.hint") }}
        </p>

        <!-- 手機：一天一格 -->
        <ul v-if="isCompact" class="divide-y divide-ios-separator px-4">
          <li
            v-for="day in range.days"
            :key="day.date"
            :data-testid="`pnl-range-row-${day.date}`"
            class="py-3 text-sm"
            @click="emit('pick', day.date)"
          >
            <div class="flex items-center justify-between gap-3">
              <button
                type="button"
                :data-testid="`pnl-range-pick-${day.date}`"
                class="ui-link"
                @click.stop="emit('pick', day.date)"
              >
                {{ day.date }}
              </button>
              <span
                class="flex items-center gap-2 font-semibold tabular-nums"
                :data-status="pnlStatus(day.netProfitCents)"
                :class="day.netProfitCents < 0 && 'text-ios-red'"
              >
                <span v-if="day.netProfitCents < 0" class="badge badge-danger">
                  {{ t("dailyPnl.net.loss") }}
                </span>
                {{ money(day.netProfitCents) }}
              </span>
            </div>
            <dl class="grid grid-cols-2 gap-x-4 text-xs">
              <div
                v-for="col in detailColumns"
                :key="col.id"
                class="flex justify-between gap-2"
              >
                <dt class="text-ios-secondary">{{ col.label }}</dt>
                <dd class="tabular-nums">{{ cell(day, col.id) }}</dd>
              </div>
            </dl>
          </li>
        </ul>

        <!-- The table scrolls inside this box, so the page itself never does. -->
        <div
          v-else
          class="pnl-table-wrap ui-table-scroll"
          role="region"
          tabindex="0"
          :aria-label="t('dailyPnl.range.tableLabel')"
        >
          <table
            data-testid="pnl-range-table"
            class="pnl-table min-w-[720px] [&_:is(th,td)]:!px-2"
          >
            <thead>
              <tr>
                <th
                  v-for="(col, index) in columns"
                  :key="col.id"
                  scope="col"
                  :class="
                    index === 0 ? 'sticky left-0 z-10 bg-white' : '!text-end'
                  "
                >
                  {{ col.label }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="day in range.days"
                :key="day.date"
                :data-testid="`pnl-range-row-${day.date}`"
                class="cursor-pointer"
                @click="emit('pick', day.date)"
              >
                <th
                  scope="row"
                  class="sticky left-0 z-10 whitespace-nowrap bg-white"
                >
                  <button
                    type="button"
                    :data-testid="`pnl-range-pick-${day.date}`"
                    class="ui-link"
                    @click.stop="emit('pick', day.date)"
                  >
                    {{ day.date }}
                  </button>
                </th>
                <td
                  class="!text-end font-semibold"
                  :data-status="pnlStatus(day.netProfitCents)"
                  :class="day.netProfitCents < 0 && 'text-ios-red'"
                >
                  <!-- The minus sign and 虧 tag mean a loss without colour. -->
                  <span
                    v-if="day.netProfitCents < 0"
                    class="badge badge-danger me-1"
                  >
                    {{ t("dailyPnl.net.loss") }}
                  </span>
                  {{ money(day.netProfitCents) }}
                </td>
                <td
                  v-for="col in detailColumns"
                  :key="col.id"
                  class="!text-end"
                >
                  {{ cell(day, col.id) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useI18n } from "@/i18n";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import {
  PNL_MAX_RANGE_DAYS,
  pnlService,
  type PnlRange,
} from "@/services/pnlService";
import { extractApiErrorCode, markErrorHandled } from "@/utils/errorHandler";
import {
  PNL_STATUS_BADGE,
  pnlStatus,
  pnlStatusLabel,
  formatPnlMoney,
  inclusiveDays,
  shiftDay,
} from "@/utils/pnl";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

const props = defineProps<{
  restaurantId: string;
  today: string;
  /** Bump to refetch (e.g. after the fee rates changed). */
  refreshKey?: number;
}>();
const emit = defineEmits<{
  pick: [date: string];
  /** The range now on screen (null while loading or failed), for export and print. */
  loaded: [range: PnlRange | null];
}>();

const { t } = useI18n();
const isCompact = useIsCompactViewport();

const from = defineModel<string>("from", { required: true });
const to = defineModel<string>("to", { required: true });
const range = ref<PnlRange | null>(null);
const isLoading = ref(false);
const invalid = ref(false);
const clamped = ref(false);

// Export and print are off while the figures shown are being replaced.
watch([range, isLoading], () =>
  emit("loaded", isLoading.value ? null : range.value),
);

const money = (cents: number) =>
  formatPnlMoney(cents, range.value?.currency ?? "TWD");

const columns = computed(() => [
  { id: "date", label: t("dailyPnl.range.columns.date") },
  // Right after the sticky date so it is visible without scrolling.
  { id: "netProfit", label: t("dailyPnl.range.columns.netProfit") },
  { id: "orders", label: t("dailyPnl.range.columns.orders") },
  { id: "netRevenue", label: t("dailyPnl.range.columns.netRevenue") },
  { id: "cogs", label: t("dailyPnl.range.columns.cogs") },
  { id: "grossProfit", label: t("dailyPnl.range.columns.grossProfit") },
  { id: "fees", label: t("dailyPnl.range.columns.fees") },
  { id: "labor", label: t("dailyPnl.range.columns.labor") },
  { id: "expenses", label: t("dailyPnl.range.columns.expenses") },
]);

// Everything after the date and the net result, in column order.
const detailColumns = computed(() => columns.value.slice(2));
const cell = (day: PnlRange["days"][number], id: string) =>
  id === "orders"
    ? day.orderCount
    : money(day[`${id}Cents` as "netRevenueCents"]);

// Same order as the single-day statement.
const totalLines = computed(() => {
  const totals = range.value?.totals;
  if (!totals) return [];
  return [
    {
      id: "netRevenue",
      label: t("dailyPnl.range.columns.netRevenue"),
      cents: totals.netRevenueCents,
      strong: true,
    },
    {
      id: "cogs",
      label: `− ${t("dailyPnl.cogs.title")}`,
      cents: totals.cogsCents,
    },
    {
      id: "grossProfit",
      label: `= ${t("dailyPnl.cogs.grossProfit")}`,
      cents: totals.grossProfitCents,
      strong: true,
    },
    {
      id: "fees",
      label: `− ${t("dailyPnl.range.columns.fees")}`,
      cents: totals.feesCents,
    },
    {
      id: "labor",
      label: `− ${t("dailyPnl.labor.title")}`,
      cents: totals.laborCents,
    },
    {
      id: "expenses",
      label: `− ${t("dailyPnl.expenses.title")}`,
      cents: totals.expensesCents,
    },
  ];
});

let loadToken = 0;
let justClamped = false;

async function load(): Promise<void> {
  const token = ++loadToken;
  invalid.value = false;
  isLoading.value = true;
  try {
    const result = await pnlService.getRange(
      props.restaurantId,
      from.value,
      to.value,
    );
    if (token === loadToken) range.value = result;
  } catch (cause) {
    markErrorHandled(cause);
    if (token === loadToken) {
      range.value = null;
      invalid.value = extractApiErrorCode(cause) === "PNL_RANGE_INVALID";
    }
  } finally {
    if (token === loadToken) isLoading.value = false;
  }
}

watch([from, to], () => {
  if (!from.value || !to.value) return;
  if (to.value > props.today) {
    to.value = props.today;
    return;
  }
  if (justClamped) justClamped = false;
  else clamped.value = false;
  if (from.value > to.value) {
    from.value = to.value;
    return;
  }
  if (inclusiveDays(from.value, to.value) > PNL_MAX_RANGE_DAYS) {
    clamped.value = true;
    justClamped = true; // the re-run triggered by the assignment keeps the note
    from.value = shiftDay(to.value, 1 - PNL_MAX_RANGE_DAYS);
    return;
  }
  void load();
});
watch(
  () => props.refreshKey,
  () => void load(),
);

onMounted(() => void load());
</script>
