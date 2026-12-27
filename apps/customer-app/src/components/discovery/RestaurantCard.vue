<template>
  <article class="relative flex flex-col gap-2 p-4">
    <!-- The whole row opens the shop; the other controls lie above it. -->
    <button
      type="button"
      data-testid="restaurant-open"
      class="absolute inset-0 rounded-2xl transition-colors hover:bg-gray-500/5 active:bg-gray-500/10"
      :aria-label="restaurant.name"
      @click="$emit('select', restaurant)"
    />
    <div class="flex items-start gap-3">
      <img
        v-if="restaurant.imageUrl"
        width="64"
        height="64"
        loading="lazy"
        decoding="async"
        :src="restaurant.imageUrl"
        :alt="restaurant.name"
        class="h-16 w-16 shrink-0 rounded-xl object-cover"
      />
      <div class="min-w-0 flex-1">
        <h3 class="font-semibold leading-snug [overflow-wrap:anywhere]">
          {{ restaurant.name }}
        </h3>
        <p v-if="meta" class="text-sm text-ios-secondary">{{ meta }}</p>
        <p class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span v-if="statusLabel" class="badge">{{ statusLabel }}</span>
          <span
            v-else-if="openingHoursStatus === 'unavailable'"
            data-testid="restaurant-hours-unavailable"
            class="badge"
          >
            {{ t("discovery.hoursUnavailable") }}
          </span>
          <span v-else-if="restaurant.isOpen" class="badge badge-success">
            {{ t("discovery.open") }}
          </span>
          <span v-else class="badge">{{ t("discovery.closed") }}</span>
          <span
            v-if="restaurant.rating"
            class="inline-flex items-center gap-1 text-xs tabular-nums text-ios-secondary"
          >
            <StarIcon class="h-4 w-4" aria-hidden="true" />
            {{ restaurant.rating.toFixed(1) }}
          </span>
          <span
            v-if="serviceLabels.length > 0"
            data-testid="restaurant-service-labels"
            class="text-xs text-ios-secondary"
          >
            {{ serviceLabels.join(" · ") }}
          </span>
        </p>
      </div>
      <FollowButton
        target-type="restaurant"
        :target-id="restaurant.restaurantId"
        :name="restaurant.name"
        compact
        class="relative -mr-2 -mt-2"
      />
    </div>
    <slot />
    <RouterLink
      v-if="marketContextUrl"
      :to="marketContextUrl"
      data-testid="restaurant-market-link"
      class="ui-link relative -my-1.5 inline-flex min-h-11 flex-wrap items-center gap-x-1 self-start"
    >
      <span>{{
        tWithParams("discovery.atMarket", {
          name: restaurant.marketVendor?.marketName ?? "",
        })
      }}</span>
      <span v-if="restaurant.marketVendor?.stallNumber">
        ·
        {{
          tWithParams("markets.common.stallWithNumber", {
            number: restaurant.marketVendor.stallNumber,
          })
        }}
      </span>
      <span v-if="restaurant.marketVendor?.locationLabel">
        · {{ restaurant.marketVendor.locationLabel }}
      </span>
    </RouterLink>
    <div class="relative flex flex-wrap items-center gap-2 self-start">
      <slot name="actions" />
      <button
        v-if="canTakeaway"
        type="button"
        data-testid="restaurant-takeaway-button"
        class="btn-secondary btn-sm"
        @click="$emit('takeaway', restaurant)"
      >
        {{ t("discovery.takeawayNow") }}
      </button>
      <button
        type="button"
        data-testid="restaurant-reservation-button"
        class="btn-secondary btn-sm"
        @click="$emit('reserve', restaurant)"
      >
        {{ t("reservationBooking.title") }}
      </button>
      <slot name="actions-end" />
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { RouterLink } from "vue-router";
import { StarIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";
import type { RestaurantListItem } from "@/services/discoveryApi";
import FollowButton from "@/components/follow/FollowButton.vue";

const { t, tWithParams } = useI18n();

const props = defineProps<{
  restaurant: RestaurantListItem;
  /** Says more than open/closed, e.g. a stall that has not opened today. */
  statusLabel?: string;
}>();

defineEmits<{
  select: [restaurant: RestaurantListItem];
  takeaway: [restaurant: RestaurantListItem];
  reserve: [restaurant: RestaurantListItem];
}>();

const canTakeaway = computed(
  () => props.restaurant.isOpen && props.restaurant.supportsTakeaway,
);

const openingHoursStatus = computed(
  () =>
    props.restaurant.openingHoursStatus ??
    (props.restaurant.isOpen ? "open" : "closed"),
);

const serviceLabels = computed(() => {
  const labels: string[] = [];
  if (props.restaurant.supportsTakeaway) {
    labels.push(t("markets.common.takeawayAvailable"));
  }
  if (props.restaurant.supportsDelivery) {
    labels.push(t("markets.common.deliveryAvailable"));
  }
  return labels;
});

const meta = computed(() => {
  const district = props.restaurant.district?.trim();
  // Defend the rendering boundary too: a stale cache or third-party payload
  // must not turn the onboarding subdomain into a customer-facing location.
  const publicDistrict = district?.toLowerCase().startsWith("onboarding-")
    ? undefined
    : district;
  return [
    props.restaurant.city?.trim(),
    publicDistrict,
    typeof props.restaurant.distanceKm === "number"
      ? `${props.restaurant.distanceKm.toFixed(1)} km`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
});

const marketContextUrl = computed(() => {
  const marketVendor = props.restaurant.marketVendor;
  if (!marketVendor?.marketName) return "";
  return (
    marketVendor.marketUrl ||
    (marketVendor.marketSlug ? `/markets/${marketVendor.marketSlug}` : "")
  );
});
</script>
