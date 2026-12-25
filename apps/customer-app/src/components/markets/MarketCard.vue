<template>
  <article class="relative flex flex-col gap-3 p-4">
    <img
      v-if="heroImageUrl"
      width="320"
      height="128"
      loading="lazy"
      decoding="async"
      :src="heroImageUrl"
      :alt="market.name"
      class="h-32 w-full rounded-xl object-cover"
      data-testid="market-card-image"
    />
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1 space-y-1.5">
        <h3 class="-my-2.5 font-semibold leading-snug">
          <!-- The whole card opens the market. -->
          <button
            type="button"
            class="min-w-0 text-left after:absolute after:inset-0 after:rounded-2xl hover:after:bg-gray-500/5"
            @click="$emit('select', market)"
          >
            {{ market.name }}
          </button>
        </h3>
        <p class="text-sm text-ios-secondary">
          <span v-if="place">{{ place }}</span>
          <span v-if="market.vendorCount"> · {{ vendorLabel }}</span>
          <span v-if="distanceLabel"> · {{ distanceLabel }}</span>
        </p>
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span data-testid="market-card-type" class="badge">
            {{ typeLabel }}
          </span>
          <span
            v-if="todayStatusLabel"
            class="badge"
            :class="{ 'badge-success': isOpenToday }"
          >
            {{ todayStatusLabel }}
          </span>
          <span v-if="todayHoursLabel" class="text-xs text-ios-secondary">
            {{ todayHoursLabel }}
          </span>
        </p>
        <p
          v-if="market.description"
          class="line-clamp-2 text-sm text-ios-secondary"
        >
          {{ market.description }}
        </p>
        <p
          v-if="catalogCoverage"
          data-testid="market-card-catalog"
          class="flex flex-wrap gap-x-3 text-xs text-ios-secondary"
        >
          <template v-if="hasSearchableCatalog">
            <span>{{
              tWithParams("markets.card.productCount", {
                count: catalogCoverage.searchableProductCount,
              })
            }}</span>
            <span>{{
              tWithParams("markets.card.serviceCount", {
                count: catalogCoverage.publicServiceCount,
              })
            }}</span>
          </template>
          <span v-else>{{ t("markets.card.catalogPending") }}</span>
        </p>
        <p
          v-if="publicReadinessLabel"
          data-testid="market-card-readiness"
          class="text-xs text-ios-secondary"
        >
          {{ publicReadinessLabel }}
        </p>
      </div>
      <ChevronRightIcon
        class="h-5 w-5 shrink-0 self-center text-ios-tertiary"
        aria-hidden="true"
      />
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { ChevronRightIcon } from "@heroicons/vue/24/outline";
import type { MarketListItem } from "@/services/marketsApi";
import { marketTypeLabelKey } from "@/utils/marketTypes";
import { useI18n } from "@/composables/useI18n";

const props = defineProps<{
  market: MarketListItem & { distanceKm?: number };
}>();

defineEmits<{
  select: [market: MarketListItem];
}>();

const { t, tWithParams } = useI18n();

const vendorLabel = computed(() =>
  tWithParams("markets.common.stallCount", {
    count: props.market.vendorCount ?? 0,
  }),
);
const typeLabel = computed(() => t(marketTypeLabelKey(props.market.type)));
const distanceLabel = computed(() =>
  props.market.distanceKm == null
    ? ""
    : tWithParams("markets.card.distance", {
        km: props.market.distanceKm.toFixed(1),
      }),
);
const heroImageUrl = computed(
  () =>
    props.market.bannerUrl ||
    props.market.logoUrl ||
    props.market.imageUrls?.[0] ||
    "",
);
const catalogCoverage = computed(() => props.market.catalogCoverage ?? null);
const hasSearchableCatalog = computed(
  () =>
    (catalogCoverage.value?.searchableProductCount ?? 0) > 0 ||
    (catalogCoverage.value?.publicServiceCount ?? 0) > 0,
);
const publicReadinessLabel = computed(() => {
  const readiness = props.market.publicReadiness;
  if (!readiness || readiness.ready) return "";

  return tWithParams("markets.card.readiness", {
    done: readiness.completedCount,
    total: readiness.totalCount,
  });
});
const place = computed(() =>
  [props.market.city, props.market.district].filter(Boolean).join(" · "),
);

const weekdayKeys = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const todayHours = computed(() => {
  const key = weekdayKeys[new Date().getDay()];
  return props.market.openingHours?.[key] ?? null;
});

const isOpenToday = computed(() => {
  const hours = todayHours.value;
  if (!hours || hours.closed) return false;

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const [openHour, openMinute] = hours.open.split(":").map(Number);
  const [closeHour, closeMinute] = hours.close.split(":").map(Number);
  const openMinutes = openHour * 60 + openMinute;
  const closeMinutes = closeHour * 60 + closeMinute;

  if (closeMinutes < openMinutes) {
    return nowMinutes >= openMinutes || nowMinutes <= closeMinutes;
  }
  return nowMinutes >= openMinutes && nowMinutes <= closeMinutes;
});

const todayStatusLabel = computed(() => {
  const hours = todayHours.value;
  if (!hours) return "";
  if (hours.closed) return t("markets.common.closedToday");
  return isOpenToday.value
    ? t("markets.common.open")
    : t("markets.common.closed");
});

const todayHoursLabel = computed(() => {
  const hours = todayHours.value;
  if (!hours || hours.closed) return "";
  return isOpenToday.value
    ? tWithParams("markets.card.until", { time: hours.close })
    : `${hours.open}-${hours.close}`;
});
</script>
