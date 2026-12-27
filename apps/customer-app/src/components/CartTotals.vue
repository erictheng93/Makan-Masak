<template>
  <dl class="space-y-2 text-sm">
    <div
      v-for="{ label, amount } in lines"
      :key="label"
      class="flex justify-between gap-3"
      :class="amount < 0 ? 'text-ios-green-deep' : 'text-ios-secondary'"
    >
      <dt>{{ t(label) }}</dt>
      <dd class="tabular-nums">
        {{ amount < 0 ? "−" : "" }}{{ formatPrice(Math.abs(amount)) }}
      </dd>
    </div>
    <div class="flex justify-between gap-3 text-base font-semibold">
      <dt>{{ t("cart.total") }}</dt>
      <dd class="tabular-nums">{{ formatPrice(total) }}</dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";

/** What an order costs, from the food to the amount to pay. */
const props = defineProps<{
  subtotal: number;
  serviceCharge: number;
  tax: number;
  deliveryFee: number;
  discount: number;
  total: number;
}>();

const { t } = useI18n();
const { formatPrice } = useCurrency();

const lines = computed(() => {
  const extras = [
    { label: "cart.serviceCharge", amount: props.serviceCharge },
    { label: "cart.tax", amount: props.tax },
    { label: "shopCart.deliveryFee", amount: props.deliveryFee },
    { label: "cart.discount", amount: -props.discount },
  ].filter(({ amount }) => amount !== 0);
  // With nothing added or taken off, the total already says it.
  return extras.length
    ? [{ label: "cart.subtotal", amount: props.subtotal }, ...extras]
    : [];
});
</script>
