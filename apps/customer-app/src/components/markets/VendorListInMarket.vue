<template>
  <section class="space-y-3">
    <h2 class="text-base font-semibold">{{ t("markets.vendors.title") }}</h2>
    <div class="relative">
      <MagnifyingGlassIcon
        class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ios-secondary"
        aria-hidden="true"
      />
      <input
        :value="query"
        type="search"
        class="w-full !pl-10"
        :aria-label="t('markets.vendors.searchPlaceholder')"
        :placeholder="t('markets.vendors.searchPlaceholder')"
        @input="
          $emit('update:query', ($event.target as HTMLInputElement).value)
        "
      />
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <label class="btn-secondary btn-sm">
        <input
          :checked="takeawayOnly"
          type="checkbox"
          @change="
            $emit(
              'update:takeawayOnly',
              ($event.target as HTMLInputElement).checked,
            )
          "
        />
        {{ t("markets.common.takeaway") }}
      </label>
      <label class="btn-secondary btn-sm">
        <input
          :checked="deliveryOnly"
          data-testid="vendor-delivery-filter"
          type="checkbox"
          @change="
            $emit(
              'update:deliveryOnly',
              ($event.target as HTMLInputElement).checked,
            )
          "
        />
        {{ t("markets.common.delivery") }}
      </label>
      <button
        type="button"
        data-testid="vendor-use-location"
        class="btn-secondary btn-sm"
        @click="$emit('useLocation')"
      >
        <MapPinIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("markets.common.nearest") }}
      </button>
    </div>

    <div
      v-if="error"
      role="alert"
      class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
    >
      <p class="text-sm text-ios-red">{{ t(error) }}</p>
      <button type="button" class="btn-secondary" @click="$emit('retry')">
        {{ t("common.retry") }}
      </button>
    </div>
    <!-- The list stays while the next one loads. -->
    <div
      v-if="loading && vendors.length === 0"
      aria-busy="true"
      :aria-label="t('markets.vendors.loading')"
      class="space-y-3"
    >
      <div v-for="n in 3" :key="n" class="ui-skeleton h-32"></div>
    </div>
    <div
      v-else-if="vendors.length === 0 && !error"
      class="ui-panel ui-empty-state"
    >
      <BuildingStorefrontIcon aria-hidden="true" />
      <p>
        {{
          query
            ? tWithParams("markets.vendors.emptyQuery", { query })
            : t("markets.vendors.empty")
        }}
      </p>
      <button
        v-if="query"
        type="button"
        class="btn-secondary mt-2"
        @click="$emit('update:query', '')"
      >
        {{ t("markets.common.clearFilters") }}
      </button>
    </div>
    <ResultList v-else>
      <div
        v-for="vendor in vendors"
        :key="vendor.restaurantId"
        :data-testid="`market-vendor-${vendor.restaurantId}`"
        :data-status="vendor.isOpen ? 'open' : 'closed-today'"
      >
        <RestaurantCard
          :restaurant="vendor"
          :status-label="
            vendor.isOpen ? undefined : t('markets.vendors.notOpenToday')
          "
          @select="selectPrimaryVendorEntry(vendor)"
          @takeaway="vendor.isOpen && $emit('takeaway', vendor)"
        >
          <div class="space-y-1 text-xs text-ios-secondary">
            <p class="flex flex-wrap items-center gap-x-2">
              <span class="text-sm font-semibold text-ios-text">
                {{
                  vendor.stallNumber
                    ? tWithParams("markets.common.stallWithNumber", {
                        number: vendor.stallNumber,
                      })
                    : t("markets.vendors.noStallNumber")
                }}
              </span>
              <span v-if="vendor.locationLabel">{{
                vendor.locationLabel
              }}</span>
              <span v-if="vendor.isPrimary" class="badge">
                {{ t("markets.vendors.primaryVendor") }}
              </span>
            </p>
            <p
              class="flex flex-wrap gap-x-3"
              :data-testid="`vendor-availability-${vendor.restaurantId}`"
            >
              <span>{{
                vendor.availableMenuItemCount > 0
                  ? tWithParams("markets.common.menuItemCount", {
                      count: vendor.availableMenuItemCount,
                    })
                  : t("markets.common.noMenuItems")
              }}</span>
              <span>{{
                vendor.publicServiceItemCount > 0
                  ? tWithParams("markets.common.serviceCount", {
                      count: vendor.publicServiceItemCount,
                    })
                  : t("markets.common.noServices")
              }}</span>
            </p>
            <p
              v-if="vendorMarketHoursLabel(vendor)"
              data-testid="vendor-market-hours"
            >
              {{
                tWithParams("markets.vendors.marketHours", {
                  hours: vendorMarketHoursLabel(vendor),
                })
              }}
            </p>
          </div>
          <template #actions>
            <button
              type="button"
              class="btn-primary btn-sm"
              :data-testid="`open-vendor-menu-${vendor.restaurantId}`"
              :disabled="!vendor.isOpen || vendor.availableMenuItemCount <= 0"
              @click="$emit('selectVendor', vendor)"
            >
              {{ t("markets.common.viewMenu") }}
            </button>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :data-testid="`open-vendor-services-${vendor.restaurantId}`"
              :disabled="!vendor.isOpen || vendor.publicServiceItemCount <= 0"
              @click="$emit('selectServices', vendor)"
            >
              {{ t("markets.common.viewServices") }}
            </button>
            <button
              type="button"
              class="btn-ghost btn-sm"
              @click="$emit('contactVendor', vendor)"
            >
              {{ t("markets.vendors.contactVendor") }}
            </button>
          </template>
        </RestaurantCard>
      </div>
    </ResultList>
    <button
      v-if="hasMore && vendors.length > 0"
      type="button"
      data-testid="vendor-list-load-more"
      class="btn-secondary w-full"
      :disabled="loading"
      @click="$emit('loadMore')"
    >
      {{
        loading
          ? t("markets.common.loading")
          : t("markets.vendors.loadMoreVendors")
      }}
    </button>
  </section>
</template>

<script setup lang="ts">
import {
  BuildingStorefrontIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
} from "@heroicons/vue/24/outline";
import ResultList from "@/components/discovery/ResultList.vue";
import RestaurantCard from "@/components/discovery/RestaurantCard.vue";
import type { MarketVendor } from "@/services/marketsApi";
import { useI18n } from "@/composables/useI18n";

const { t, tWithParams } = useI18n();

defineProps<{
  vendors: MarketVendor[];
  loading: boolean;
  error?: string;
  query: string;
  takeawayOnly: boolean;
  deliveryOnly: boolean;
  hasMore?: boolean;
}>();

const emit = defineEmits<{
  "update:query": [query: string];
  "update:takeawayOnly": [value: boolean];
  "update:deliveryOnly": [value: boolean];
  selectVendor: [vendor: MarketVendor];
  selectServices: [vendor: MarketVendor];
  takeaway: [vendor: MarketVendor];
  contactVendor: [vendor: MarketVendor];
  useLocation: [];
  loadMore: [];
  retry: [];
}>();

function vendorMarketHoursLabel(vendor: MarketVendor) {
  if (!vendor.marketHours) return "";

  const rows = Object.entries(vendor.marketHours)
    .filter(([, hours]) => hours && !hours.closed && hours.open && hours.close)
    .map(
      ([day, hours]) =>
        `${t(`markets.weekday.short.${day}`)} ${hours.open}-${hours.close}`,
    );

  return rows.slice(0, 2).join(t("format.listSeparator"));
}

function selectPrimaryVendorEntry(vendor: MarketVendor) {
  if (!vendor.isOpen) return;
  if (vendor.availableMenuItemCount > 0) {
    emit("selectVendor", vendor);
    return;
  }

  if (vendor.publicServiceItemCount > 0) {
    emit("selectServices", vendor);
  }
}
</script>
