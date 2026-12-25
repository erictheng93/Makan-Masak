<template>
  <div class="space-y-3">
    <div class="flex flex-wrap items-center gap-3">
      <div class="relative min-w-[16rem] flex-1">
        <Search
          class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ios-secondary"
          aria-hidden="true"
        />
        <input
          v-model="searchText"
          type="search"
          class="w-full !pl-9"
          :placeholder="t('filters.searchPlaceholder')"
          :aria-label="t('filters.searchPlaceholder')"
        />
      </div>
      <button
        type="button"
        class="btn-secondary"
        data-testid="filters-more"
        :aria-expanded="showFilters"
        @click="showFilters = !showFilters"
      >
        <SlidersHorizontal class="h-4 w-4" aria-hidden="true" />
        {{
          showFilters
            ? t("filters.collapseFilters")
            : t("filters.expandFilters")
        }}
      </button>
    </div>

    <div class="flex gap-2 overflow-x-auto py-0.5 [&>button]:shrink-0">
      <button
        v-for="pill in pills"
        :key="pill.label"
        type="button"
        :class="pill.active ? 'btn-primary' : 'btn-secondary'"
        :aria-pressed="pill.active"
        @click="pill.toggle()"
      >
        {{ pill.label }}
        <span v-if="pill.count !== undefined" class="tabular-nums">
          {{ pill.count }}
        </span>
      </button>
    </div>

    <p
      v-if="hasActiveFilters"
      class="flex flex-wrap items-center gap-x-3 text-sm text-ios-secondary"
    >
      <span>
        {{ t("filters.matchCount") }} {{ filteredCount }}
        {{ t("filters.matchUnit") }}
      </span>
      <button type="button" class="btn-ghost btn-sm" @click="clearFilters">
        {{ t("common.clearAll") }}
      </button>
    </p>

    <div v-if="showFilters" class="ui-panel space-y-4 p-4">
      <fieldset v-for="group in groups" :key="group.label">
        <legend class="label">{{ group.label }}</legend>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="option in group.options"
            :key="option.label"
            type="button"
            :class="option.active ? 'btn-primary' : 'btn-secondary'"
            :aria-pressed="option.active"
            @click="option.toggle()"
          >
            {{ option.label }}
          </button>
        </div>
      </fieldset>

      <div class="flex flex-wrap gap-4">
        <div v-for="field in waitFields" :key="field.id">
          <label class="label" :for="field.id">{{ field.label }}</label>
          <div class="flex items-center gap-2">
            <input
              :id="field.id"
              :value="filters[field.key] ?? ''"
              type="number"
              min="0"
              class="w-24"
              @input="setWait(field.key, $event)"
            />
            <span class="text-sm text-ios-secondary">
              {{ t("common.minutes") }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { Search, SlidersHorizontal } from "lucide-vue-next";
import { useI18n } from "@/i18n";
import { useOrderManagementStore } from "@/stores/orderManagement";
import type { OrderFilter } from "@/stores/orderManagement";
import { storeToRefs } from "pinia";
import type { KitchenOrder } from "@/types";
import { tableLabel } from "@/utils/table";

interface Props {
  orders: KitchenOrder[];
  filteredCount: number;
}

const props = defineProps<Props>();

const { t } = useI18n();

// The store is the only copy: the filter stays applied while this is unmounted.
const store = useOrderManagementStore();
const { filters, hasActiveFilters } = storeToRefs(store);
const { setFilter, clearFilters } = store;

const showFilters = ref(false);

const searchText = computed({
  get: () => filters.value.searchText ?? "",
  set: (value) => setFilter("searchText", value || undefined),
});

type ListKey =
  | "status"
  | "priority"
  | "tableIds"
  | "orderTypes"
  | "orderSources";

/** One on/off choice inside a list filter. */
const choice = <K extends ListKey>(
  key: K,
  value: NonNullable<OrderFilter[K]>[number],
  label: string,
  count?: number,
) => {
  const list = (filters.value[key] ?? []) as (typeof value)[];
  const active = list.includes(value);
  return {
    label,
    count,
    active,
    toggle: () => {
      const next = active
        ? list.filter((entry) => entry !== value)
        : [...list, value];
      setFilter(key, (next.length ? next : undefined) as OrderFilter[K]);
    },
  };
};

const flag = (key: "hasNotes" | "hasCustomizations", label: string) => ({
  label,
  count: undefined,
  active: filters.value[key] === true,
  toggle: () => setFilter(key, filters.value[key] ? undefined : true),
});

const count = (matches: (order: KitchenOrder) => boolean) =>
  props.orders.filter(matches).length;

const pills = computed(() => [
  {
    label: t("filters.all"),
    count: props.orders.length,
    active: !filters.value.status && !filters.value.priority,
    toggle: () => {
      setFilter("status", undefined);
      setFilter("priority", undefined);
    },
  },
  choice(
    "status",
    "confirmed",
    t("kanban.pendingColumn"),
    count((o) => o.status === "confirmed"),
  ),
  choice(
    "status",
    "preparing",
    t("kanban.preparingColumn"),
    count((o) => o.status === "preparing"),
  ),
  choice(
    "status",
    "ready",
    t("kanban.readyColumn"),
    count((o) => o.status === "ready"),
  ),
  choice(
    "priority",
    "urgent",
    t("filters.urgent"),
    count((o) => o.priority === "urgent"),
  ),
]);

const waitFields = computed(() => [
  {
    id: "filter-min-wait",
    key: "minElapsedTime" as const,
    label: t("filters.minWaitTime"),
  },
  {
    id: "filter-max-wait",
    key: "maxElapsedTime" as const,
    label: t("filters.maxWaitTime"),
  },
]);

const setWait = (key: "minElapsedTime" | "maxElapsedTime", event: Event) => {
  const { value } = event.target as HTMLInputElement;
  setFilter(key, value === "" ? undefined : Number(value));
};

const groups = computed(() => {
  const tables = new Map(
    props.orders.flatMap((o) => {
      const name = tableLabel(o.tableName);
      return o.tableId !== undefined && name !== undefined
        ? [[o.tableId, name] as const]
        : [];
    }),
  );
  return [
    {
      label: t("filters.priority"),
      options: [
        choice("priority", "normal", t("filters.priorityNormal")),
        choice("priority", "high", t("filters.priorityImportant")),
      ],
    },
    {
      label: t("filters.orderType"),
      options: [
        choice("orderTypes", "dine_in", t("orderType.dineIn")),
        choice("orderTypes", "takeaway", t("orderType.takeaway")),
        choice("orderTypes", "delivery", t("orderType.delivery")),
      ],
    },
    {
      label: t("filters.orderSource"),
      options: [
        choice("orderSources", "direct", t("filters.sourceSelf")),
        choice("orderSources", "market_checkout", t("platform.marketCheckout")),
        choice("orderSources", "uber_eats", t("platform.uberEats")),
        choice("orderSources", "foodpanda", t("platform.foodpanda")),
      ],
    },
    {
      label: t("filters.tableNumber"),
      options: [...tables].map(([id, name]) => choice("tableIds", id, name)),
    },
    {
      label: t("filters.otherFilters"),
      options: [
        flag("hasNotes", t("filters.hasOrderNotes")),
        flag("hasCustomizations", t("filters.hasCustomizationReq")),
      ],
    },
  ].filter((group) => group.options.length > 0);
});
</script>
