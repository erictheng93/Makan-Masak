<template>
  <article class="relative flex flex-col gap-2 p-4">
    <!-- The whole row opens the dish; the other controls lie above it. -->
    <button
      type="button"
      data-testid="dish-result-open-menu"
      class="absolute inset-0 rounded-2xl transition-colors hover:bg-gray-500/5 active:bg-gray-500/10"
      :aria-label="`${dish.dishName} ${openActionLabel}`"
      @click="$emit('select', dish)"
    />
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <h3 class="font-semibold leading-snug [overflow-wrap:anywhere]">
          {{ dish.dishName }}
        </h3>
        <p class="text-sm text-ios-secondary">{{ meta }}</p>
        <p class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span
            data-testid="dish-result-price"
            class="font-semibold tabular-nums"
          >
            {{ productPriceLabel }}
          </span>
          <span
            v-if="resultTypeLabel"
            data-testid="dish-result-type"
            class="badge"
          >
            {{ resultTypeLabel }}
          </span>
          <span
            v-if="openingHoursStatus === 'unavailable'"
            data-testid="dish-hours-unavailable"
            class="badge"
          >
            {{ t("discovery.hoursUnavailable") }}
          </span>
          <span v-else-if="dish.isOpen" class="badge badge-success">
            {{ t("discovery.open") }}
          </span>
          <span v-else class="badge">{{ t("discovery.closed") }}</span>
          <span
            v-if="serviceLabels.length > 0"
            data-testid="dish-service-labels"
            class="text-xs text-ios-secondary"
          >
            {{ serviceLabels.join(" · ") }}
          </span>
        </p>
        <p v-if="dish.tags.length > 0" class="mt-1 text-xs text-ios-secondary">
          {{ dish.tags.slice(0, 3).join(" · ") }}
        </p>
      </div>
      <ChevronRightIcon
        class="h-5 w-5 shrink-0 self-center text-ios-tertiary"
        aria-hidden="true"
      />
    </div>
    <RouterLink
      v-if="marketContextUrl && !hideMarket"
      :to="marketContextUrl"
      data-testid="dish-market-link"
      class="ui-link relative inline-flex min-h-11 flex-wrap items-center gap-x-1 self-start"
    >
      <span>{{
        tWithParams("discovery.atMarket", {
          name: dish.marketVendor?.marketName ?? "",
        })
      }}</span>
      <span v-if="dish.marketVendor?.stallNumber">
        ·
        {{
          tWithParams("markets.common.stallWithNumber", {
            number: dish.marketVendor.stallNumber,
          })
        }}
      </span>
      <span v-if="dish.marketVendor?.locationLabel">
        · {{ dish.marketVendor.locationLabel }}
      </span>
    </RouterLink>
    <button
      v-if="canTakeaway"
      type="button"
      data-testid="dish-takeaway-button"
      class="btn-secondary btn-sm relative self-start"
      @click="$emit('takeaway', dish)"
    >
      {{ t("discovery.takeawayNow") }}
    </button>
  </article>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";
import { ChevronRightIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";
import { useCurrency } from "@/composables/useCurrency";
import type { DishSearchResult } from "@/services/discoveryApi";

const { t, tWithParams } = useI18n();

const props = defineProps<{
  dish: DishSearchResult;
  /** The page is already about that market. */
  hideMarket?: boolean;
}>();

// Search results span restaurants, so the card prices in the dish's own
// currency rather than in the last-visited shop's.
const { formatPrice } = useCurrency(() => props.dish.currency);

defineEmits<{
  select: [dish: DishSearchResult];
  takeaway: [dish: DishSearchResult];
}>();

const canTakeaway = computed(
  () => props.dish.isOpen && props.dish.supportsTakeaway,
);

const openingHoursStatus = computed(
  () =>
    props.dish.openingHoursStatus ?? (props.dish.isOpen ? "open" : "closed"),
);

const serviceLabels = computed(() => {
  const labels: string[] = [];
  if (props.dish.supportsTakeaway) {
    labels.push(t("markets.common.takeawayAvailable"));
  }
  if (props.dish.supportsDelivery) {
    labels.push(t("markets.common.deliveryAvailable"));
  }
  return labels;
});

const resultTypeLabel = computed(() => {
  const type = props.dish.resultType;
  return type ? t(`markets.search.resultKind.${type}`) : "";
});

const openActionLabel = computed(() =>
  props.dish.resultType === "product"
    ? t("discovery.viewProduct")
    : t("markets.common.viewMenu"),
);

const productPriceLabel = computed(
  () => props.dish.priceLabel || formatPrice(props.dish.price),
);

const meta = computed(() => {
  const district = props.dish.district?.trim();
  const stall = props.dish.marketVendor?.stallNumber;
  return [
    props.dish.restaurantName,
    district?.toLowerCase().startsWith("onboarding-") ? "" : district,
    stall
      ? tWithParams("markets.common.stallWithNumber", { number: stall })
      : "",
    typeof props.dish.distanceKm === "number"
      ? `${props.dish.distanceKm.toFixed(1)} km`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
});

const marketContextUrl = computed(() => {
  const marketVendor = props.dish.marketVendor;
  if (!marketVendor?.marketName) return "";
  return (
    marketVendor.marketUrl ||
    (marketVendor.marketSlug ? `/markets/${marketVendor.marketSlug}` : "")
  );
});
</script>
