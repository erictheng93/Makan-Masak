<template>
  <div class="space-y-6">
    <div class="ui-toolbar">
      <select
        v-model="selectedRestaurantId"
        class="min-w-0 flex-1 sm:max-w-80"
        :aria-label="t('usage.selectRestaurant')"
        @change="loadUsage"
      >
        <option value="">{{ t("usage.selectRestaurant") }}</option>
        <option
          v-for="sub in subscriptions"
          :key="sub.restaurantId"
          :value="sub.restaurantId"
        >
          {{ sub.restaurantName || sub.restaurantId }} ·
          {{ t(`billing.tier.${sub.planTier}`) }}
        </option>
      </select>
      <button
        type="button"
        class="btn-secondary"
        :disabled="!selectedRestaurantId || isLoading"
        @click="loadUsage"
      >
        <RefreshCw class="h-4 w-4" aria-hidden="true" />
        {{ t("usage.refresh") }}
      </button>
    </div>

    <div v-if="!selectedRestaurantId" class="ui-panel ui-empty-state">
      <Gauge aria-hidden="true" />
      <p>{{ t("usage.emptyPrompt") }}</p>
    </div>

    <div
      v-else-if="isLoading"
      class="space-y-3"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div v-for="n in 4" :key="n" class="ui-skeleton h-16" />
    </div>

    <LoadError
      v-else-if="errorMessage"
      class="ui-panel"
      :title="t('usage.loadError')"
      :hint="errorMessage"
      @retry="loadUsage"
    />

    <template v-else>
      <ul class="ui-panel divide-y divide-ios-separator">
        <li
          v-for="meter in currentMeters"
          :key="meter.meterKey"
          class="px-4 py-3"
        >
          <div class="flex items-baseline justify-between gap-3 text-sm">
            <span class="font-medium">{{ meterLabel(meter.meterKey) }}</span>
            <span
              class="tabular-nums"
              :class="
                (meter.percentage ?? 0) >= 1
                  ? 'font-semibold text-ios-red'
                  : 'text-ios-secondary'
              "
            >
              {{
                meter.hardLimit
                  ? limitLabel(meter)
                  : formatQuantity(meter.meterKey, meter.total)
              }}
            </span>
          </div>
          <div
            v-if="meter.hardLimit"
            class="mt-2 h-1.5 overflow-hidden rounded-full bg-ios-bg"
          >
            <div
              class="h-full rounded-full bg-ios-blue"
              :style="{ width: barWidth(meter.percentage) }"
            />
          </div>
          <p v-else class="mt-1 text-xs text-ios-secondary">
            {{ t("usage.noLimit") }}
          </p>
        </li>
      </ul>

      <section class="ui-panel">
        <div class="ui-toolbar justify-between p-4">
          <h2 class="text-base font-semibold">{{ t("usage.recentEvents") }}</h2>
          <span class="text-xs text-ios-secondary">
            {{ t("usage.eventsCount", { count: eventsTotal }) }}
          </span>
        </div>
        <p
          v-if="events.length === 0"
          class="px-4 pb-4 text-sm text-ios-secondary"
        >
          {{ t("usage.noEvents") }}
        </p>
        <div v-else class="ui-table-scroll">
          <table>
            <thead>
              <tr>
                <th>{{ t("usage.columnTime") }}</th>
                <th>{{ t("usage.columnMeter") }}</th>
                <th class="text-end">{{ t("usage.columnQuantity") }}</th>
                <th>{{ t("usage.columnStatus") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="event in events" :key="event.id">
                <td class="whitespace-nowrap">
                  {{ formatDate(event.occurredAt) }}
                </td>
                <td class="whitespace-nowrap">
                  {{ meterLabel(event.meterKey) }}
                </td>
                <td class="text-end">
                  {{ formatQuantity(event.meterKey, event.quantity) }}
                </td>
                <td>
                  <span
                    :class="[
                      'badge',
                      event.aggregatedAt ? 'badge-success' : 'badge-warning',
                    ]"
                  >
                    {{
                      event.aggregatedAt
                        ? t("usage.statusAggregated")
                        : t("usage.statusPending")
                    }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { markErrorHandled } from "@/utils/errorHandler";
import { ref, watch } from "vue";
import { Gauge, RefreshCw } from "@lucide/vue";
import {
  subscriptionService,
  type MeterKey,
  type Subscription,
  type UsageEvent,
  type UsageMeterProgress,
} from "@/services/subscriptionService";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useI18n } from "@/i18n";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

const { formatShortDateTime } = useDateFormatter();
const { t, locale } = useI18n();

const props = defineProps<{
  subscriptions: Subscription[];
}>();

const selectedRestaurantId = ref("");
const isLoading = ref(false);
const errorMessage = ref<string | null>(null);
const events = ref<UsageEvent[]>([]);
const eventsTotal = ref(0);
const currentMeters = ref<UsageMeterProgress[]>([]);

watch(
  () => props.subscriptions,
  (subscriptions) => {
    if (!selectedRestaurantId.value && subscriptions.length > 0) {
      selectedRestaurantId.value = subscriptions[0].restaurantId;
      loadUsage();
    }
  },
  { immediate: true },
);

async function loadUsage() {
  if (!selectedRestaurantId.value) return;

  isLoading.value = true;
  errorMessage.value = null;
  try {
    const [usage, eventPage] = await Promise.all([
      subscriptionService.getUsage(selectedRestaurantId.value),
      subscriptionService.getUsageEvents(selectedRestaurantId.value, {
        limit: 20,
      }),
    ]);
    currentMeters.value = usage.current.meters;
    events.value = eventPage.events;
    eventsTotal.value = eventPage.total;
  } catch (err: unknown) {
    markErrorHandled(err);
    errorMessage.value = resolveUserFacingError(err, t, {
      fallbackKey: "usage.loadError",
    }).message;
  } finally {
    isLoading.value = false;
  }
}

function meterLabel(meterKey: MeterKey) {
  const labels: Record<MeterKey, string> = {
    "orders.created": t("usage.meters.ordersCreated"),
    "api.requests": t("usage.meters.apiRequests"),
    "print.jobs": t("usage.meters.printJobs"),
    "ai.requests": t("usage.meters.aiRequests"),
    "storage.bytes": t("usage.meters.storageBytes"),
  };
  return labels[meterKey];
}

function formatQuantity(meterKey: MeterKey, value: number) {
  if (meterKey === "storage.bytes") {
    if (value >= 1_000_000_000)
      return `${(value / 1_000_000_000).toFixed(1)} GB`;
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} MB`;
  }
  // Plain grouping in the UI language — this is a usage count, not money, so it
  // must not go through useCurrency()/formatPrice and gain a currency symbol.
  return new Intl.NumberFormat(locale.value).format(value);
}

function limitLabel(meter: UsageMeterProgress) {
  return `${formatQuantity(meter.meterKey, meter.total)} / ${formatQuantity(
    meter.meterKey,
    meter.hardLimit ?? 0,
  )}`;
}

function barWidth(percentage: number | null) {
  if (percentage === null) return "0%";
  return `${Math.min(100, Math.round(percentage * 100))}%`;
}

function formatDate(ms: number) {
  // Local wrapper kept: the composable accepts Date | string, not a number.
  return formatShortDateTime(new Date(ms));
}
</script>
