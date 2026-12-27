<template>
  <ul class="divide-y divide-ios-separator">
    <li v-for="{ coupon, saving, usable, picked } in rows" :key="coupon.id">
      <label
        class="flex min-h-12 items-start gap-3 py-3"
        :class="
          usable || picked
            ? 'cursor-pointer'
            : 'cursor-not-allowed text-ios-secondary'
        "
      >
        <input
          type="checkbox"
          class="mt-1"
          :checked="picked"
          :disabled="busy || !(usable || picked)"
          @change="$emit('select-coupon', coupon)"
        />
        <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span class="block font-medium">{{ coupon.name }}</span>
          <span
            class="block text-sm tabular-nums"
            :class="usable ? 'text-ios-green-deep' : 'text-ios-orange'"
          >
            {{
              usable
                ? `${t("cart.potentialSaving")} ${formatPrice(saving)}`
                : `${t("cart.minOrder")} ${formatPrice(coupon.minOrderAmount!)}`
            }}
          </span>
          <span
            v-if="coupon.description"
            class="block text-sm text-ios-secondary"
          >
            {{ coupon.description }}
          </span>
          <span class="block text-sm tabular-nums text-ios-secondary">
            <!-- Breaks between the terms, not inside a date. -->
            <span
              v-for="term in terms(coupon, usable)"
              :key="term"
              class="inline-block after:whitespace-pre after:content-['_·_'] last:after:content-none"
              >{{ term }}</span
            >
          </span>
          <span
            v-if="problem?.code === coupon.code.toUpperCase()"
            class="ui-field-error block"
            role="alert"
          >
            {{ problem.reason }}
          </span>
        </span>
      </label>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { computeDiscountCents } from "@makanmasak/utils";
import { useI18n } from "@/composables/useI18n";
import { useCurrency } from "@/composables/useCurrency";
import { formatDate } from "@/utils/format";
import type { CustomerCoupon } from "@/types/coupon";

/** The coupons a shop offers, the one that saves most on this order first. */
const props = defineProps<{
  coupons: CustomerCoupon[];
  orderAmount: number;
  /** Codes already on the order, in capitals. */
  selected?: string[];
  /** The last choice is still being checked. */
  busy?: boolean;
  /** The last coupon that did not work, and why. */
  problem?: { code: string; reason: string };
}>();

defineEmits<{
  "select-coupon": [coupon: CustomerCoupon];
}>();

const { t } = useI18n();
const { formatPrice, currencyCode } = useCurrency();

const toCents = (amount: number | null | undefined): number | null =>
  amount == null || !Number.isFinite(Number(amount))
    ? null
    : Math.round(Number(amount) * 100);

// Same rule as the server (computeDiscountCents): worked in cents, rounded to
// the restaurant currency's precision, then capped. Working in major units
// here used to show RM2.00 for 10% of RM23.50 while the server gave RM2.35.
const computeSaving = (coupon: CustomerCoupon): number => {
  const isPercentage = coupon.discountType === "percentage";
  const savingCents = computeDiscountCents(
    {
      discountType: coupon.discountType,
      percent: isPercentage ? Number(coupon.discountValue) : null,
      fixedCents: isPercentage ? null : toCents(coupon.discountValue),
      maxDiscountCents: toCents(coupon.maxDiscountAmount),
    },
    toCents(props.orderAmount) ?? 0,
    currencyCode.value,
  );
  return savingCents / 100;
};

const rows = computed(() =>
  props.coupons
    .map((coupon) => ({
      coupon,
      saving: computeSaving(coupon),
      usable: props.orderAmount >= (coupon.minOrderAmount ?? 0),
      picked: props.selected?.includes(coupon.code.toUpperCase()) ?? false,
    }))
    .sort((a, b) => Number(b.usable) - Number(a.usable) || b.saving - a.saving),
);

/** The small print; the minimum is above it while it is not met. */
const terms = (coupon: CustomerCoupon, usable: boolean) => {
  const until = formatDate(coupon.validTo ?? coupon.expiresAt);
  return [
    `${
      coupon.discountType === "percentage"
        ? `${coupon.discountValue}%`
        : formatPrice(coupon.discountValue)
    } ${t("common.off")}`,
    coupon.discountType === "percentage" &&
      coupon.maxDiscountAmount &&
      `${t("cart.maxDiscount")} ${formatPrice(coupon.maxDiscountAmount)}`,
    usable &&
      coupon.minOrderAmount &&
      `${t("cart.minOrder")} ${formatPrice(coupon.minOrderAmount)}`,
    until && `${t("cart.validUntil")} ${until}`,
  ].filter((term): term is string => Boolean(term));
};
</script>
