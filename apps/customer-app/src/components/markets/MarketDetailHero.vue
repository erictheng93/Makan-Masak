<template>
  <section class="space-y-2">
    <img
      v-if="market.bannerUrl || market.logoUrl"
      :src="market.bannerUrl || market.logoUrl || ''"
      :alt="market.name"
      width="640"
      height="176"
      fetchpriority="high"
      class="h-40 w-full rounded-2xl object-cover"
    />
    <p class="flex flex-wrap items-center gap-2 text-sm text-ios-secondary">
      <span v-if="today" class="badge" :class="{ 'badge-success': today.open }">
        {{
          today.hours.closed
            ? t("markets.common.closedToday")
            : today.open
              ? t("markets.common.open")
              : t("markets.common.closed")
        }}
      </span>
      <span data-testid="market-detail-type" class="badge">
        {{ typeLabel }}
      </span>
      <span>{{
        tWithParams("markets.common.stallCount", { count: vendorCount })
      }}</span>
    </p>
    <p class="text-sm text-ios-secondary">
      {{ market.address || `${market.city}${market.district}` }}
    </p>

    <details
      v-if="
        openingHoursRows.length ||
        market.description ||
        market.tags?.length ||
        galleryImages.length
      "
      class="group"
    >
      <summary
        class="ui-link flex min-h-11 cursor-pointer list-none items-center gap-1"
      >
        {{ t("markets.hero.about") }}
        <ChevronDownIcon
          class="h-4 w-4 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div class="ui-panel space-y-3 p-4">
        <p v-if="market.description" class="text-sm">
          {{ market.description }}
        </p>
        <p v-if="market.tags?.length" class="text-xs text-ios-secondary">
          {{ market.tags.slice(0, 5).join(" · ") }}
        </p>
        <div v-if="openingHoursRows.length">
          <h2 class="text-sm font-semibold">
            {{ t("markets.hero.openingHours") }}
          </h2>
          <dl class="mt-1 space-y-1 text-sm">
            <div
              v-for="row in openingHoursRows"
              :key="row.key"
              class="flex justify-between gap-3"
            >
              <dt class="text-ios-secondary">{{ row.label }}</dt>
              <dd class="tabular-nums">{{ row.value }}</dd>
            </div>
          </dl>
        </div>
        <div
          v-if="galleryImages.length"
          class="grid grid-cols-3 gap-2"
          :aria-label="t('markets.hero.gallery')"
        >
          <img
            v-for="imageUrl in galleryImages"
            :key="imageUrl"
            :src="imageUrl"
            :alt="tWithParams('markets.hero.galleryAlt', { name: market.name })"
            width="160"
            height="160"
            loading="lazy"
            decoding="async"
            class="aspect-square rounded-xl object-cover"
            data-testid="market-gallery-image"
          />
        </div>
      </div>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { ChevronDownIcon } from "@heroicons/vue/24/outline";
import type { MarketDetail } from "@/services/marketsApi";
import { marketTypeLabelKey } from "@/utils/marketTypes";
import { useI18n } from "@/composables/useI18n";
import { marketToday } from "@/utils/marketHours";

const props = defineProps<{
  market: MarketDetail;
  vendorCount: number;
}>();

const { t, tWithParams } = useI18n();

const weekdayOrder = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

const today = computed(() => marketToday(props.market.openingHours));

const galleryImages = computed(() =>
  (props.market.imageUrls ?? []).filter(Boolean).slice(0, 6),
);

const typeLabel = computed(() => t(marketTypeLabelKey(props.market.type)));

const openingHoursRows = computed(() => {
  const hours = props.market.openingHours;
  if (!hours) return [];

  return weekdayOrder
    .filter((key) => hours[key])
    .map((key) => {
      const value = hours[key];
      return {
        key,
        label: t(`markets.weekday.long.${key}`),
        value: value.closed
          ? t("markets.common.closedShort")
          : `${value.open}-${value.close}`,
      };
    });
});
</script>
