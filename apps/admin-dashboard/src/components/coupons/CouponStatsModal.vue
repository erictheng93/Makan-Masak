<template>
  <AppDialog
    open
    :title="`${t('couponStats.title')} - ${coupon.name}`"
    size="lg"
    @close="$emit('close')"
  >
    <div class="space-y-6">
      <dl class="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
        <div>
          <dt class="text-ios-secondary">{{ t("couponStats.code") }}</dt>
          <dd class="mt-1 font-medium [overflow-wrap:anywhere]">
            {{ coupon.code }}
          </dd>
        </div>
        <div>
          <dt class="text-ios-secondary">{{ t("couponStats.discount") }}</dt>
          <dd class="mt-1 font-medium">
            <template v-if="coupon.discountType === 'percentage'">
              {{ coupon.discountValue }}%
              <span
                v-if="coupon.maxDiscountAmount"
                class="font-normal text-ios-secondary"
              >
                ({{ t("couponStats.maxDiscount") }}
                {{ formatPrice(coupon.maxDiscountAmount) }})
              </span>
            </template>
            <template v-else>{{ formatPrice(coupon.discountValue) }}</template>
          </dd>
        </div>
        <div>
          <dt class="text-ios-secondary">{{ t("couponStats.statusLabel") }}</dt>
          <dd class="mt-1">
            <span :class="couponStatusBadge(status)">
              {{ t(`coupons.status.${status}`) }}
            </span>
          </dd>
        </div>
        <div>
          <dt class="text-ios-secondary">{{ t("couponStats.start") }}</dt>
          <dd class="mt-1 font-medium">
            {{ formatOptionalDateTime(coupon.validFrom) }}
          </dd>
        </div>
        <div>
          <dt class="text-ios-secondary">{{ t("couponStats.end") }}</dt>
          <dd class="mt-1 font-medium">
            {{ formatOptionalDateTime(coupon.validTo) }}
          </dd>
        </div>
        <div>
          <dt class="text-ios-secondary">{{ t("couponStats.createdAt") }}</dt>
          <dd class="mt-1 font-medium">
            {{ formatOptionalDateTime(coupon.createdAt) }}
          </dd>
        </div>
      </dl>

      <template v-if="stats">
        <section class="border-t border-ios-separator pt-5">
          <h3 class="text-base font-semibold">
            {{ t("couponStats.keyMetrics") }}
          </h3>
          <dl class="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt class="text-xs text-ios-secondary">
                {{ t("couponStats.totalUsed") }}
              </dt>
              <dd class="ui-stat-value">{{ stats.totalUsed || 0 }}</dd>
              <dd v-if="coupon.usageLimit" class="text-xs text-ios-secondary">
                {{ t("couponStats.remaining") }}:
                {{ Math.max(0, coupon.usageLimit - (stats.totalUsed || 0)) }}
              </dd>
            </div>
            <div>
              <dt class="text-xs text-ios-secondary">
                {{ t("couponStats.totalDiscount") }}
              </dt>
              <dd class="ui-stat-value">
                {{ formatPrice(stats.totalDiscount || 0) }}
              </dd>
            </div>
            <div>
              <dt class="text-xs text-ios-secondary">
                {{ t("couponStats.avgDiscount") }}
              </dt>
              <dd class="ui-stat-value">
                {{ formatPrice(stats.avgDiscount || 0) }}
              </dd>
            </div>
            <div>
              <dt class="text-xs text-ios-secondary">
                {{ t("couponStats.usageRate") }}
              </dt>
              <dd class="ui-stat-value">{{ usageRate }}%</dd>
            </div>
          </dl>
          <p v-if="stats.lastUsed" class="mt-3 text-sm text-ios-secondary">
            {{ t("couponStats.lastUsed") }}:
            {{ formatOptionalDateTime(stats.lastUsed) }}
          </p>
        </section>

        <section class="border-t border-ios-separator pt-5">
          <div class="flex items-center justify-between gap-3">
            <div>
              <h3 class="text-base font-semibold">
                {{ t("couponStats.couponEffect") }}
              </h3>
              <p class="text-xs text-ios-secondary">
                {{ t("couponStats.effectDescription") }}
              </p>
            </div>
            <span :class="rating.badge">
              {{ t(`couponStats.rating.${rating.key}`) }}
            </span>
          </div>
          <template v-if="recommendations.length > 0">
            <h4 class="mt-4 text-sm font-semibold">
              {{ t("couponStats.recommendations") }}
            </h4>
            <ul class="mt-1 list-disc space-y-1 pl-5 text-sm">
              <li
                v-for="recommendation in recommendations"
                :key="recommendation"
              >
                {{ recommendation }}
              </li>
            </ul>
          </template>
        </section>
      </template>
      <p v-else class="text-sm text-ios-secondary">
        {{ t("couponStats.rating.noData") }}
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="$emit('close')">
        {{ t("common.close") }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";

const { t } = useI18n();
const { formatPrice } = useCurrency();
const { formatDateTime } = useDateFormatter();

import type { Coupon, CouponDetailStats } from "@makanmasak/shared-types";
import { couponStatusBadge, getCouponStatus } from "@/utils/couponStatus";

interface Props {
  coupon: Coupon;
  stats: CouponDetailStats | null;
}

const props = defineProps<Props>();
defineEmits<{
  close: [];
}>();

// Computed properties
const usageRate = computed(() => {
  if (!props.coupon.usageLimit || !props.stats?.totalUsed) return 0;
  return Math.round((props.stats.totalUsed / props.coupon.usageLimit) * 100);
});

// Utility functions
const formatOptionalDateTime = (dateString: string | undefined) => {
  if (!dateString) return "-";
  return formatDateTime(dateString);
};

const status = computed(() => getCouponStatus(props.coupon));

const performanceScore = computed(() => {
  if (!props.stats?.totalUsed || !props.coupon) return -1;
  const usage = props.stats.totalUsed;
  const avgDiscount = props.stats.avgDiscount || 0;
  let score = 0;

  // Usage frequency score (0-40)
  if (usage >= 50) score += 40;
  else if (usage >= 20) score += 30;
  else if (usage >= 10) score += 20;
  else if (usage >= 5) score += 10;

  // Average discount score (0-30)
  // avgDiscount is already a display-currency amount, not cents.
  if (avgDiscount >= 20) score += 30;
  else if (avgDiscount >= 10) score += 25;
  else if (avgDiscount >= 5) score += 20;
  else if (avgDiscount >= 2) score += 15;

  // Usage rate score (0-30)
  if (props.coupon.usageLimit) {
    const rate = usageRate.value;
    if (rate >= 80) score += 30;
    else if (rate >= 60) score += 25;
    else if (rate >= 40) score += 20;
    else if (rate >= 20) score += 15;
    else if (rate >= 10) score += 10;
  } else {
    score += 20;
  }
  return score;
});

const rating = computed(() => {
  const score = performanceScore.value;
  if (score < 0) return { key: "noData", badge: "badge" };
  if (score >= 70) return { key: "excellent", badge: "badge badge-success" };
  if (score >= 50) return { key: "good", badge: "badge badge-info" };
  if (score >= 30) return { key: "average", badge: "badge badge-warning" };
  return { key: "needsImprovement", badge: "badge badge-danger" };
});

const recommendations = computed(() => {
  if (!props.stats || !props.coupon) return [];

  const result: string[] = [];
  const now = new Date();
  const validTo = new Date(props.coupon.validTo);
  const daysLeft = Math.ceil(
    (validTo.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
  );

  if (props.stats.totalUsed < 5) {
    result.push(t("couponStats.recommend.lowUsage"));
  }

  if (daysLeft < 7 && daysLeft > 0) {
    result.push(t("couponStats.recommend.expiringSoon"));
  }

  if (props.coupon.usageLimit && usageRate.value < 20) {
    result.push(t("couponStats.recommend.lowRate"));
  } else if (props.coupon.usageLimit && usageRate.value > 80) {
    result.push(t("couponStats.recommend.highRate"));
  }

  if (props.stats.avgDiscount < 5) {
    result.push(t("couponStats.recommend.lowDiscount"));
  }

  return result;
});
</script>
