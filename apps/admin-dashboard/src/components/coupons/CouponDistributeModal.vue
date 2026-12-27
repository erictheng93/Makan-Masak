<template>
  <AppDialog
    open
    :title="`${t('couponDistribute.title')} - ${coupon.name}`"
    size="lg"
    form
    persistent
    @close="$emit('close')"
    @submit="submit"
  >
    <div class="space-y-4">
      <div>
        <label class="label" for="distribute-target">
          {{ t("couponDistribute.targetType") }}
        </label>
        <select
          id="distribute-target"
          v-model="form.targetType"
          data-testid="distribute-target-type"
          class="w-full"
          aria-describedby="distribute-target-hint"
        >
          <option value="all">{{ t("couponDistribute.targets.all") }}</option>
          <option value="new_user">
            {{ t("couponDistribute.targets.newUser") }}
          </option>
          <option value="vip">{{ t("couponDistribute.targets.vip") }}</option>
          <option value="user">{{ t("couponDistribute.targets.user") }}</option>
        </select>
        <p id="distribute-target-hint" class="mt-1 text-xs text-ios-secondary">
          {{ t(`couponDistribute.hints.${targetKey(form.targetType)}`) }}
        </p>
      </div>

      <div v-if="form.targetType === 'vip'">
        <label class="label" for="distribute-min">
          {{ t("couponDistribute.minOrders") }}
        </label>
        <input
          id="distribute-min"
          v-model.number="form.minOrders"
          type="number"
          min="1"
          data-testid="distribute-min-orders"
          class="w-full"
        />
      </div>

      <div v-if="form.targetType === 'user'">
        <label class="label" for="distribute-ids">
          {{ t("couponDistribute.customerIds") }}
        </label>
        <textarea
          id="distribute-ids"
          v-model="form.customerIdsRaw"
          rows="3"
          data-testid="distribute-customer-ids"
          class="w-full"
        />
      </div>

      <div>
        <label class="label" for="distribute-notes">
          {{ t("couponDistribute.notes") }}
        </label>
        <input
          id="distribute-notes"
          v-model="form.notes"
          type="text"
          maxlength="500"
          data-testid="distribute-notes"
          class="w-full"
        />
      </div>
    </div>

    <!-- Batches already issued for this coupon -->
    <section class="mt-6 border-t border-ios-separator pt-5">
      <h3 class="text-base font-semibold">
        {{ t("couponDistribute.history") }}
      </h3>
      <div
        v-if="isLoadingHistory && !distributions.length"
        class="ui-skeleton mt-3 h-16"
        role="status"
        :aria-label="t('common.loading')"
        data-testid="distribute-history-loading"
      />
      <p
        v-else-if="distributions.length === 0"
        class="mt-2 text-sm text-ios-secondary"
        data-testid="distribute-history-empty"
      >
        {{ t("couponDistribute.historyEmpty") }}
      </p>
      <div v-else class="ui-table-scroll -mx-4 mt-2">
        <table data-testid="distribute-history">
          <thead>
            <tr>
              <th>{{ t("couponDistribute.colTarget") }}</th>
              <th class="text-end">{{ t("couponDistribute.colIssued") }}</th>
              <th class="text-end">{{ t("couponDistribute.colUsed") }}</th>
              <th>{{ t("couponDistribute.colWhen") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in distributions" :key="row.id">
              <td>
                {{ t(`couponDistribute.targets.${targetKey(row.targetType)}`) }}
              </td>
              <td class="text-end">{{ row.totalDistributed ?? 0 }}</td>
              <td class="text-end">{{ row.totalUsed ?? 0 }}</td>
              <td class="whitespace-nowrap">
                {{ formatDate(row.distributedAt) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <template #footer>
      <button
        type="button"
        class="btn-secondary"
        data-testid="distribute-close"
        @click="$emit('close')"
      >
        {{ t("common.cancel") }}
      </button>
      <button
        type="submit"
        :disabled="!canSubmit || isSubmitting"
        class="btn-primary"
        data-testid="distribute-submit"
      >
        {{
          isSubmitting
            ? t("couponDistribute.submitting")
            : t("couponDistribute.submit")
        }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { api } from "@/services/api";
import { useToast } from "vue-toastification";
import { extractApiErrorCode } from "@/utils/errorHandler";
import type { Coupon } from "@makanmasak/shared-types";

const props = defineProps<{ coupon: Coupon }>();
const emit = defineEmits<{ close: []; distributed: [] }>();

const { t } = useI18n();
const { formatDate } = useDateFormatter();
const toast = useToast();

interface DistributionRow {
  id: number;
  targetType: string | null;
  totalDistributed: number | null;
  totalUsed: number | null;
  distributedAt: string;
}

const distributions = ref<DistributionRow[]>([]);
const isLoadingHistory = ref(true);
const isSubmitting = ref(false);

const form = ref({
  targetType: "all" as "all" | "new_user" | "vip" | "user",
  minOrders: 5,
  customerIdsRaw: "",
  notes: "",
});

const customerIds = computed(() =>
  form.value.customerIdsRaw
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean),
);

// "user" without a list would resolve to an empty audience and report a
// successful distribution to nobody.
const canSubmit = computed(
  () => form.value.targetType !== "user" || customerIds.value.length > 0,
);

/** The API may store a target this build has no label for; fall back rather than render a raw key. */
const targetKey = (value: string | null) => {
  const known = ["all", "new_user", "vip", "user"];
  if (!value || !known.includes(value)) return "all";
  return value === "new_user" ? "newUser" : value;
};

const loadHistory = async () => {
  isLoadingHistory.value = true;
  try {
    const response = await api.get<DistributionRow[]>(
      `/coupons/${props.coupon.id}/distributions`,
    );
    distributions.value = response.data.data ?? [];
  } catch {
    toast.error(t("couponDistribute.historyFailed"));
  } finally {
    isLoadingHistory.value = false;
  }
};

const submit = async () => {
  if (!canSubmit.value || isSubmitting.value) return;
  isSubmitting.value = true;
  try {
    const response = await api.post<{ issued: number; skipped: number }>(
      `/coupons/${props.coupon.id}/distribute`,
      {
        distributionType: "manual",
        targetType: form.value.targetType,
        targetCriteria:
          form.value.targetType === "user"
            ? { customerIds: customerIds.value }
            : form.value.targetType === "vip"
              ? { minOrders: form.value.minOrders }
              : undefined,
        notes: form.value.notes || undefined,
      },
    );
    const data = response.data.data;
    toast.success(
      t("couponDistribute.done", {
        issued: data?.issued ?? 0,
        skipped: data?.skipped ?? 0,
      }),
    );
    emit("distributed");
    await loadHistory();
  } catch (error) {
    if (
      extractApiErrorCode(error) === "COUPON_DISTRIBUTION_TARGET_UNSUPPORTED"
    ) {
      toast.error(t("couponDistribute.targetUnsupported"));
    } else {
      toast.error(t("couponDistribute.failed"));
    }
  } finally {
    isSubmitting.value = false;
  }
};

onMounted(loadHistory);
</script>
