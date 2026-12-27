<template>
  <!-- No box of its own: the button joins the caller's row, the words go under it. -->
  <div class="contents">
    <button
      type="button"
      data-testid="discovery-filter-toggle"
      class="btn-secondary shrink-0"
      aria-haspopup="dialog"
      @click="open"
    >
      <AdjustmentsHorizontalIcon class="h-4 w-4" aria-hidden="true" />
      {{ t("discovery.filters") }}
      <span v-if="active.length" class="tabular-nums"
        >({{ active.length }})</span
      >
    </button>

    <ul v-if="active.length" class="order-last flex w-full flex-wrap gap-2">
      <li v-for="item in active" :key="item.key">
        <button
          type="button"
          class="btn-secondary btn-sm"
          :data-testid="`discovery-active-${item.key}`"
          :aria-label="
            tWithParams('discovery.removeFilter', { name: item.label })
          "
          @click="remove(item.key)"
        >
          {{ item.label }}
          <XMarkIcon class="h-4 w-4" aria-hidden="true" />
        </button>
      </li>
    </ul>

    <AppDialog
      :open="isOpen"
      :title="t('discovery.filters')"
      size="sm"
      form
      @close="isOpen = false"
      @submit="apply"
    >
      <div class="space-y-4">
        <div class="flex flex-wrap gap-2">
          <button
            v-for="key in TOGGLES"
            :key="key"
            type="button"
            class="btn-secondary"
            :aria-pressed="Boolean(draft[key])"
            @click="draft[key] = draft[key] ? undefined : true"
          >
            {{ t(`discovery.${key}`) }}
          </button>
        </div>
        <div v-if="cities.length > 0">
          <label class="label" for="discovery-city">{{
            t("discovery.city")
          }}</label>
          <select
            id="discovery-city"
            :value="draft.city || ''"
            data-testid="discovery-city-select"
            class="w-full"
            @change="onCityChange"
          >
            <option value="">{{ t("discovery.allCities") }}</option>
            <option v-for="city in cities" :key="city" :value="city">
              {{ city }}
            </option>
          </select>
        </div>
        <div v-if="districts.length > 0">
          <label class="label" for="discovery-district">{{
            t("discovery.district")
          }}</label>
          <select
            id="discovery-district"
            :value="draft.district || ''"
            class="w-full"
            @change="pick('district', $event)"
          >
            <option value="">{{ t("discovery.allDistricts") }}</option>
            <option v-for="d in districts" :key="d" :value="d">{{ d }}</option>
          </select>
        </div>
        <div v-if="categories.length > 0">
          <label class="label" for="discovery-category">{{
            t("discovery.category")
          }}</label>
          <select
            id="discovery-category"
            :value="draft.categoryName || ''"
            data-testid="discovery-category-select"
            class="w-full"
            @change="pick('categoryName', $event)"
          >
            <option value="">{{ t("discovery.allCategories") }}</option>
            <option
              v-for="category in categories"
              :key="category"
              :value="category"
            >
              {{ category }}
            </option>
          </select>
        </div>
        <div v-if="serviceTypes.length > 0">
          <label class="label" for="discovery-service-type">{{
            t("discovery.serviceType")
          }}</label>
          <select
            id="discovery-service-type"
            :value="draft.serviceType || ''"
            data-testid="discovery-service-type-select"
            class="w-full"
            @change="pick('serviceType', $event)"
          >
            <option value="">{{ t("markets.search.allServices") }}</option>
            <option
              v-for="facet in serviceTypes"
              :key="facet.serviceType"
              :value="facet.serviceType"
            >
              {{ t(`markets.serviceType.${facet.serviceType}`) }} ({{
                facet.count
              }})
            </option>
          </select>
        </div>
      </div>
      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          data-testid="discovery-filter-reset"
          @click="reset"
        >
          {{ t("markets.common.clearFilters") }}
        </button>
        <button type="submit" class="btn-primary">
          {{ t("common.apply") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import {
  AdjustmentsHorizontalIcon,
  XMarkIcon,
} from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useI18n } from "@/composables/useI18n";
import type { SearchFilters, ServiceTypeFacet } from "@/services/discoveryApi";

const { t, tWithParams } = useI18n();

const props = defineProps<{
  filters: SearchFilters;
  areas: { city: string; districts: string[] }[];
  categories: string[];
  serviceTypes: ServiceTypeFacet[];
}>();

const emit = defineEmits<{
  "update:filters": [filters: SearchFilters];
}>();

const TOGGLES = ["openNow", "takeaway", "delivery"] as const;
const KEYS = [
  ...TOGGLES,
  "city",
  "district",
  "categoryName",
  "serviceType",
] as const;
type Key = (typeof KEYS)[number];

const isOpen = ref(false);
const draft = ref<SearchFilters>({});

const cities = computed(() => props.areas.map((area) => area.city));
// Those of the city chosen here, which may not be applied yet.
const districts = computed(() => {
  const { city } = draft.value;
  const areas = city
    ? props.areas.filter((area) => area.city === city)
    : props.areas;
  return [...new Set(areas.flatMap((area) => area.districts))].sort(
    (left, right) => left.localeCompare(right, "zh-Hant"),
  );
});

const active = computed(() =>
  KEYS.filter((key) => props.filters[key]).map((key) => ({
    key,
    label:
      key === "openNow" || key === "takeaway" || key === "delivery"
        ? t(`discovery.${key}`)
        : key === "serviceType"
          ? t(`markets.serviceType.${props.filters[key]}`)
          : String(props.filters[key]),
  })),
);

function open() {
  draft.value = { ...props.filters };
  isOpen.value = true;
}

function apply() {
  isOpen.value = false;
  emit("update:filters", draft.value);
}

// A removed filter stays as a key set to undefined: the store merges.
function remove(key: Key) {
  emit("update:filters", { ...props.filters, [key]: undefined });
}

function reset() {
  for (const key of KEYS) {
    if (draft.value[key]) draft.value[key] = undefined;
  }
}

function onCityChange(event: Event) {
  pick("city", event);
  draft.value.district = undefined;
}

function pick(
  key: "city" | "district" | "categoryName" | "serviceType",
  event: Event,
) {
  const { value } = event.target as HTMLSelectElement;
  draft.value = { ...draft.value, [key]: value || undefined };
}
</script>
