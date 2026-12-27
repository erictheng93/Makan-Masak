<template>
  <div
    v-if="loading"
    class="space-y-2 px-4 pb-4"
    role="status"
    :aria-label="t('common.loading')"
  >
    <div v-for="n in 5" :key="n" class="ui-skeleton h-11" />
  </div>

  <div v-else-if="!items.length" class="ui-empty-state">
    <Package aria-hidden="true" />
    <p>{{ t("charts.topMenuItems.noData") }}</p>
  </div>

  <div v-else class="px-4 pb-4">
    <ol class="divide-y divide-ios-separator">
      <li v-for="(item, index) in items.slice(0, 5)" :key="item.id">
        <button
          type="button"
          class="flex w-full items-center gap-3 py-2 text-start text-sm"
          @click="$emit('itemClick', item)"
        >
          <span class="w-4 shrink-0 tabular-nums text-ios-secondary">
            {{ index + 1 }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium">{{ item.name }}</span>
            <span class="block text-xs text-ios-secondary">
              {{ t("charts.topMenuItems.sold", { count: item.quantity }) }}
            </span>
            <span class="mt-1 block h-1 rounded-full bg-ios-bg">
              <span
                class="block h-1 rounded-full bg-primary-600"
                :style="{ width: `${(item.quantity / maxQuantity) * 100}%` }"
              />
            </span>
          </span>
          <span class="shrink-0 font-semibold tabular-nums">
            {{ formatPrice(item.revenue) }}
          </span>
        </button>
      </li>
    </ol>
    <p
      class="flex justify-between gap-3 border-t border-ios-separator pt-3 text-xs text-ios-secondary"
    >
      <span>{{ t("charts.topMenuItems.totalLabel") }}</span>
      <span class="tabular-nums">
        {{
          t("charts.topMenuItems.totalValue", {
            quantity: totalQuantity,
            revenue: formatPrice(totalRevenue),
          })
        }}
      </span>
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { Package } from "lucide-vue-next";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";

const { t } = useI18n();
const { formatPrice } = useCurrency();

interface TopMenuItem {
  id: string;
  name: string;
  quantity: number;
  revenue: number;
}

const props = withDefaults(
  defineProps<{ items: TopMenuItem[]; loading?: boolean }>(),
  { loading: false },
);

defineEmits<{ itemClick: [item: TopMenuItem] }>();

const totalQuantity = computed(() =>
  props.items.reduce((sum, item) => sum + item.quantity, 0),
);
const totalRevenue = computed(() =>
  props.items.reduce((sum, item) => sum + item.revenue, 0),
);
const maxQuantity = computed(() =>
  Math.max(1, ...props.items.map((item) => item.quantity)),
);
</script>
