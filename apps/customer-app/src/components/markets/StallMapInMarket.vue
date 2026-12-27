<template>
  <section
    v-if="mappedVendors.length > 0"
    data-testid="stall-map"
    class="ui-panel space-y-4 p-4"
  >
    <div>
      <h2 class="text-base font-semibold">{{ mapTitle }}</h2>
      <p class="text-sm text-ios-secondary">{{ mapDescription }}</p>
      <p class="text-xs text-ios-secondary">
        {{
          tWithParams("markets.common.stallCount", {
            count: mappedVendors.length,
          })
        }}
        ·
        {{
          tWithParams("markets.stallMap.openCount", { count: openVendorCount })
        }}
      </p>
    </div>

    <div
      v-if="positionedVendors.length > 0"
      data-testid="stall-position-map"
      class="relative min-h-[18rem] overflow-hidden rounded-xl bg-ios-bg bg-cover bg-center"
      :aria-label="t('markets.stallMap.positionMapLabel')"
      :style="positionMapStyle"
    >
      <button
        v-for="vendor in positionedVendors"
        :key="vendor.restaurantId"
        type="button"
        class="absolute min-h-[4.5rem] w-32 max-w-[42%] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-2 text-left shadow-card"
        :style="{
          left: `${mapAxis(vendor, 'x')}%`,
          top: `${mapAxis(vendor, 'y')}%`,
        }"
        :data-testid="`stall-position-vendor-${vendor.restaurantId}`"
        :data-status="vendor.isOpen ? 'open' : 'closed-today'"
        :disabled="!vendor.isOpen"
        @click="$emit('selectVendor', vendor)"
      >
        <span class="block truncate text-sm font-semibold">
          {{ vendor.name }}
        </span>
        <span class="block text-xs text-ios-secondary">
          {{
            tWithParams("markets.common.stallWithNumber", {
              number: vendor.stallNumber,
            })
          }}
          · {{ vendor.locationLabel || t("markets.common.unzoned") }}
        </span>
        <span v-if="!vendor.isOpen" class="block text-xs text-ios-secondary">
          {{ t("markets.vendors.notOpenToday") }}
        </span>
      </button>
    </div>

    <div
      v-for="group in groupedVendors"
      :key="group.locationLabel"
      data-testid="stall-map-lane"
    >
      <h3 class="text-sm font-semibold">
        {{ group.locationLabel }}
        <span class="font-normal text-ios-secondary">
          {{
            tWithParams("markets.common.stallCount", {
              count: group.vendors.length,
            })
          }}
        </span>
      </h3>
      <div
        class="divide-y divide-ios-separator sm:grid sm:grid-cols-2 sm:gap-x-4 sm:divide-y-0"
        :aria-label="
          tWithParams('markets.stallMap.laneLabel', {
            zone: group.locationLabel,
          })
        "
      >
        <button
          v-for="vendor in group.vendors"
          :key="vendor.restaurantId"
          type="button"
          class="flex w-full items-start justify-between gap-3 rounded-lg py-2 text-left transition-colors hover:bg-gray-500/5"
          :data-testid="`stall-map-vendor-${vendor.restaurantId}`"
          :data-status="vendor.isOpen ? 'open' : 'closed-today'"
          :disabled="!vendor.isOpen"
          @click="$emit('selectVendor', vendor)"
        >
          <span class="min-w-0">
            <span class="block text-sm font-semibold">{{ vendor.name }}</span>
            <span class="flex flex-wrap gap-x-2 text-xs text-ios-secondary">
              <span>{{
                tWithParams("markets.common.stallWithNumber", {
                  number: vendor.stallNumber,
                })
              }}</span>
              <span v-if="vendor.availableMenuItemCount > 0">{{
                tWithParams("markets.stallMap.menuCount", {
                  count: vendor.availableMenuItemCount,
                })
              }}</span>
              <span v-if="vendor.publicServiceItemCount > 0">{{
                tWithParams("markets.stallMap.serviceCount", {
                  count: vendor.publicServiceItemCount,
                })
              }}</span>
              <span
                v-if="
                  vendor.availableMenuItemCount <= 0 &&
                  vendor.publicServiceItemCount <= 0
                "
                >{{ t("markets.common.dataPending") }}</span
              >
            </span>
          </span>
          <span class="badge" :class="{ 'badge-success': vendor.isOpen }">
            {{
              vendor.isOpen
                ? t("markets.common.openShort")
                : t("markets.vendors.notOpenToday")
            }}
          </span>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { MarketMapLayout, MarketVendor } from "@/services/marketsApi";
import { useI18n } from "@/composables/useI18n";

const props = defineProps<{
  vendors: MarketVendor[];
  layout?: MarketMapLayout | null;
}>();

defineEmits<{
  selectVendor: [vendor: MarketVendor];
}>();

const { t, tWithParams } = useI18n();

const mappedVendors = computed(() =>
  props.vendors
    .filter((vendor) => vendor.stallNumber?.trim())
    .sort((left, right) =>
      String(left.stallNumber).localeCompare(
        String(right.stallNumber),
        "zh-Hant",
        {
          numeric: true,
        },
      ),
    ),
);

const positionedVendors = computed(() =>
  mappedVendors.value.filter(
    (vendor) =>
      vendor.mapPosition &&
      Number.isFinite(vendor.mapPosition.x) &&
      Number.isFinite(vendor.mapPosition.y),
  ),
);

const openVendorCount = computed(
  () => mappedVendors.value.filter((vendor) => vendor.isOpen).length,
);

const mapTitle = computed(
  () => props.layout?.title?.trim() || t("markets.stallMap.defaultTitle"),
);

const mapDescription = computed(
  () =>
    props.layout?.description?.trim() ||
    t("markets.stallMap.defaultDescription"),
);

const positionMapStyle = computed(() => {
  const style: Record<string, string> = {};
  if (props.layout?.imageUrl) {
    style.backgroundImage = `url("${props.layout.imageUrl}")`;
  }
  if (props.layout?.width && props.layout?.height) {
    style.aspectRatio = `${props.layout.width} / ${props.layout.height}`;
  }
  return style;
});

const groupedVendors = computed(() => {
  const groups = new Map<string, MarketVendor[]>();

  for (const vendor of mappedVendors.value.filter(
    (vendor) => !positionedVendors.value.includes(vendor),
  )) {
    const label = vendor.locationLabel?.trim() || t("markets.common.unzoned");
    groups.set(label, [...(groups.get(label) ?? []), vendor]);
  }

  return Array.from(groups.entries()).map(([locationLabel, vendors]) => ({
    locationLabel,
    vendors,
  }));
});

function mapAxis(vendor: MarketVendor, axis: "x" | "y") {
  return vendor.mapPosition?.[axis] ?? 50;
}
</script>
