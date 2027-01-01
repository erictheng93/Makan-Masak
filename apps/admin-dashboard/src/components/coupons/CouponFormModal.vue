<template>
  <AppDialog
    open
    :title="isEditing ? t('couponForm.editTitle') : t('couponForm.createTitle')"
    size="lg"
    form
    persistent
    @close="requestClose"
    @submit="handleSubmit"
  >
    <div
      class="divide-y divide-ios-separator [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0"
    >
      <section class="grid gap-4 sm:grid-cols-2">
        <h3 class="text-base font-semibold sm:col-span-2">
          {{ t("couponForm.basicInfo") }}
        </h3>
        <fieldset v-if="choosesScope" class="sm:col-span-2">
          <legend class="label">
            {{ t("couponForm.scope") }}
            <span class="text-ios-red" aria-hidden="true">*</span>
          </legend>
          <label
            v-if="restaurantId"
            class="flex min-h-11 items-center gap-3 text-sm"
          >
            <input
              v-model="scope"
              type="radio"
              name="coupon-scope"
              value="shop"
              required
              data-testid="coupon-scope-shop"
            />
            <span class="min-w-0 [overflow-wrap:anywhere]">
              {{
                t("couponForm.scopeShop", {
                  name: restaurantName || restaurantId,
                })
              }}
            </span>
          </label>
          <label class="flex min-h-11 items-center gap-3 text-sm">
            <input
              v-model="scope"
              type="radio"
              name="coupon-scope"
              value="all"
              required
              data-testid="coupon-scope-all"
            />
            {{ t("couponForm.scopeAll") }}
          </label>
        </fieldset>
        <div class="sm:col-span-2">
          <label class="label" for="coupon-name">
            {{ t("couponForm.couponName") }}
            <span class="text-ios-red" aria-hidden="true">*</span>
          </label>
          <input
            id="coupon-name"
            v-model="form.name"
            data-testid="coupon-name"
            type="text"
            required
            autofocus
            class="w-full"
            :placeholder="t('couponForm.couponNamePlaceholder')"
          />
        </div>
        <div>
          <label class="label" for="coupon-code">
            {{ t("couponForm.couponCode") }}
            <span class="text-ios-red" aria-hidden="true">*</span>
          </label>
          <input
            id="coupon-code"
            v-model="form.code"
            data-testid="coupon-code"
            type="text"
            required
            class="w-full uppercase"
            placeholder="NEWUSER10"
            :readonly="isEditing"
            :aria-describedby="isEditing ? 'coupon-code-hint' : undefined"
            @input="form.code = form.code.toUpperCase()"
          />
          <p
            v-if="isEditing"
            id="coupon-code-hint"
            class="mt-1 text-xs text-ios-secondary"
          >
            {{ t("couponForm.codeReadonly") }}
          </p>
        </div>
        <div>
          <label class="label" for="coupon-discount-type">
            {{ t("couponForm.discountType") }}
            <span class="text-ios-red" aria-hidden="true">*</span>
          </label>
          <select
            id="coupon-discount-type"
            v-model="form.discountType"
            data-testid="coupon-discount-type"
            required
            class="w-full"
          >
            <option value="">{{ t("couponForm.selectType") }}</option>
            <option value="percentage">
              {{ t("couponForm.percentageDiscount") }}
            </option>
            <option value="fixed">{{ t("couponForm.fixedDiscount") }}</option>
          </select>
        </div>
        <div class="sm:col-span-2">
          <label class="label" for="coupon-description">
            {{ t("couponForm.descriptionLabel") }}
          </label>
          <textarea
            id="coupon-description"
            v-model="form.description"
            rows="2"
            class="w-full"
            :placeholder="t('couponForm.descriptionPlaceholder')"
          />
        </div>
      </section>

      <section class="grid gap-4 sm:grid-cols-2">
        <h3 class="text-base font-semibold sm:col-span-2">
          {{ t("couponForm.discountSettings") }}
        </h3>
        <div>
          <label class="label" for="coupon-discount-value">
            {{ t("couponForm.discountValue") }} ({{
              form.discountType === "percentage" ? "%" : currencySymbol
            }}) <span class="text-ios-red" aria-hidden="true">*</span>
          </label>
          <input
            id="coupon-discount-value"
            v-model.number="form.discountValue"
            data-testid="coupon-discount-value"
            type="number"
            :step="form.discountType === 'percentage' ? '0.01' : inputStep"
            min="0"
            :max="form.discountType === 'percentage' ? 100 : undefined"
            required
            class="w-full"
            :placeholder="
              form.discountType === 'percentage' ? '10' : amountPlaceholder(5)
            "
          />
        </div>
        <div v-if="form.discountType === 'percentage'">
          <label class="label" for="coupon-max-discount">
            {{ t("couponForm.maxDiscountAmount") }} ({{ currencySymbol }})
          </label>
          <input
            id="coupon-max-discount"
            v-model.number="form.maxDiscountAmount"
            data-testid="coupon-max-discount"
            type="number"
            :step="inputStep"
            min="0"
            class="w-full"
            :placeholder="amountPlaceholder(50)"
            aria-describedby="coupon-max-hint"
          />
          <p id="coupon-max-hint" class="mt-1 text-xs text-ios-secondary">
            {{ t("couponForm.maxDiscountHint") }}
          </p>
        </div>
        <div>
          <label class="label" for="coupon-min-order">
            {{ t("couponForm.minOrderAmount") }} ({{ currencySymbol }})
          </label>
          <input
            id="coupon-min-order"
            v-model.number="form.minOrderAmount"
            data-testid="coupon-min-order"
            type="number"
            :step="inputStep"
            min="0"
            class="w-full"
            :placeholder="inputPlaceholder"
            aria-describedby="coupon-min-hint"
          />
          <p id="coupon-min-hint" class="mt-1 text-xs text-ios-secondary">
            {{ t("couponForm.minOrderHint") }}
          </p>
        </div>
      </section>

      <section class="grid gap-4 sm:grid-cols-2">
        <h3 class="text-base font-semibold sm:col-span-2">
          {{ t("couponForm.usageLimits") }}
        </h3>
        <div>
          <label class="label" for="coupon-usage-limit">
            {{ t("couponForm.totalUsageLimit") }}
          </label>
          <input
            id="coupon-usage-limit"
            v-model.number="form.usageLimit"
            type="number"
            min="1"
            class="w-full"
            :placeholder="t('couponForm.unlimitedPlaceholder')"
          />
        </div>
        <div>
          <label class="label" for="coupon-user-limit">
            {{ t("couponForm.perUserLimit") }}
          </label>
          <input
            id="coupon-user-limit"
            v-model.number="form.usageLimitPerUser"
            type="number"
            min="1"
            class="w-full"
            :placeholder="t('couponForm.unlimitedPlaceholder')"
          />
        </div>
        <fieldset class="sm:col-span-2">
          <legend class="label">
            {{ t("couponForm.incompatibleCoupons") }}
          </legend>
          <p class="text-xs text-ios-secondary">
            {{ t("couponForm.incompatibleHint") }}
          </p>
          <button
            v-if="form.incompatibleCouponIds.length"
            type="button"
            class="btn-ghost btn-sm mt-1"
            data-testid="clear-incompatible-coupons"
            @click="form.incompatibleCouponIds = []"
          >
            {{ t("couponForm.clearIncompatible") }}
          </button>
          <p v-if="optionsError" role="alert" class="ui-field-error">
            {{ t("coupons.messages.fetchFailed") }}
            <button
              type="button"
              class="ui-link"
              @click="loadCouponOptions(optionsPage)"
            >
              {{ t("common.retry") }}
            </button>
          </p>
          <label
            v-for="option in selectableCoupons"
            :key="option.id"
            class="flex min-h-11 items-center gap-3 text-sm"
          >
            <input
              v-model="form.incompatibleCouponIds"
              type="checkbox"
              :value="option.id"
              :data-testid="`incompatible-${option.id}`"
            />
            {{ option.name }} ({{ option.code }})
          </label>
          <ListPagination
            class="!px-0"
            :page="optionsPage"
            :pages="Math.ceil(optionsTotal / 20)"
            :total="optionsTotal"
            @change="loadCouponOptions"
          />
        </fieldset>
      </section>

      <section class="grid gap-4 sm:grid-cols-2">
        <h3 class="text-base font-semibold sm:col-span-2">
          {{ t("couponForm.validitySettings") }}
        </h3>
        <div>
          <label class="label" for="coupon-valid-from">
            {{ t("couponForm.startDate") }}
            <span class="text-ios-red" aria-hidden="true">*</span>
          </label>
          <input
            id="coupon-valid-from"
            v-model="form.validFrom"
            data-testid="coupon-valid-from"
            type="datetime-local"
            required
            class="w-full"
          />
        </div>
        <div>
          <label class="label" for="coupon-valid-to">
            {{ t("couponForm.endDate") }}
            <span class="text-ios-red" aria-hidden="true">*</span>
          </label>
          <input
            id="coupon-valid-to"
            v-model="form.validTo"
            data-testid="coupon-valid-to"
            type="datetime-local"
            required
            class="w-full"
            :aria-invalid="endsBeforeStart"
            :aria-describedby="endsBeforeStart ? 'coupon-end-error' : undefined"
          />
          <p
            v-if="endsBeforeStart"
            id="coupon-end-error"
            class="ui-field-error"
            role="alert"
          >
            {{ t("couponForm.endBeforeStart") }}
          </p>
        </div>
      </section>

      <section>
        <h3 class="text-base font-semibold">
          {{ t("couponForm.statusSettings") }}
        </h3>
        <label class="flex min-h-11 items-center justify-between gap-3 text-sm">
          {{ t("couponForm.enableCoupon") }}
          <input
            v-model="form.isActive"
            type="checkbox"
            role="switch"
            class="ui-switch"
          />
        </label>
        <label class="flex min-h-11 items-center justify-between gap-3 text-sm">
          {{ t("couponForm.visibleToCustomers") }}
          <input
            v-model="form.isVisible"
            type="checkbox"
            role="switch"
            class="ui-switch"
          />
        </label>
        <p class="text-xs text-ios-secondary">
          {{ t("couponForm.statusHint") }}
        </p>
      </section>

      <section
        v-if="form.name && form.discountType && form.discountValue"
        class="text-sm"
      >
        <h3 class="text-base font-semibold">{{ t("couponForm.preview") }}</h3>
        <div class="mt-2 flex items-start justify-between gap-4">
          <div class="min-w-0 [overflow-wrap:anywhere]">
            <p class="font-semibold">{{ form.name }}</p>
            <p class="font-mono text-ios-secondary">
              {{ form.code || "COUPON_CODE" }}
            </p>
            <p v-if="form.description" class="text-xs text-ios-secondary">
              {{ form.description }}
            </p>
          </div>
          <div class="text-end">
            <p class="text-lg font-semibold">
              {{
                form.discountType === "percentage"
                  ? `${form.discountValue}%`
                  : formatPrice(form.discountValue)
              }}
              {{ t("couponForm.discount") }}
            </p>
            <p
              v-if="
                form.discountType === 'percentage' && form.maxDiscountAmount
              "
              class="text-xs text-ios-secondary"
            >
              {{
                t("couponForm.maxDiscount", {
                  amount: formatPrice(form.maxDiscountAmount),
                })
              }}
            </p>
          </div>
        </div>
        <div class="mt-2 space-y-1 text-xs text-ios-secondary">
          <p v-if="form.minOrderAmount > 0">
            {{ t("couponForm.minSpend") }}:
            {{ formatPrice(form.minOrderAmount) }}
          </p>
          <p v-if="form.validFrom && form.validTo">
            {{ t("couponForm.validity") }}: {{ formatDate(form.validFrom) }} -
            {{ formatDate(form.validTo) }}
          </p>
          <p v-if="form.usageLimitPerUser">
            {{
              t("couponForm.perUserLimitPreview", {
                count: form.usageLimitPerUser,
              })
            }}
          </p>
        </div>
      </section>
    </div>

    <template #footer>
      <p
        v-if="!isFormValid"
        id="coupon-submit-hint"
        data-testid="coupon-submit-hint"
        class="w-full text-xs text-ios-secondary sm:me-auto sm:w-auto"
      >
        {{ t("couponForm.requiredHint") }}
      </p>
      <button type="button" class="btn-secondary" @click="requestClose">
        {{ t("common.cancel") }}
      </button>
      <button
        type="submit"
        data-testid="coupon-submit"
        class="btn-primary"
        :disabled="saving || !isFormValid"
        :aria-describedby="isFormValid ? undefined : 'coupon-submit-hint'"
      >
        {{
          saving
            ? t("couponForm.processing")
            : isEditing
              ? t("couponForm.update")
              : t("couponForm.createBtn")
        }}
      </button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { api } from "@/services/api";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { markErrorHandled } from "@/utils/errorHandler";
import type { Coupon } from "@makanmasak/shared-types";

const { t } = useI18n();
const {
  formatPrice,
  currencySymbol,
  inputStep,
  inputPlaceholder,
  amountPlaceholder,
} = useCurrency();
const { formatDate } = useDateFormatter();

// Props
interface Props {
  /** The parent's write is in flight (the modal only emits `save`). */
  saving?: boolean;
  restaurantId?: string;
  restaurantName?: string;
  /** Platform admins pick one shop or every shop; the API pins owners to theirs. */
  canChooseScope?: boolean;
  coupon?: Pick<
    Coupon,
    | "id"
    | "code"
    | "name"
    | "description"
    | "discountType"
    | "discountValue"
    | "maxDiscountAmount"
    | "minOrderAmount"
    | "usageLimit"
    | "usageLimitPerUser"
    | "incompatibleCouponIds"
    | "validFrom"
    | "validTo"
    | "isActive"
    | "isVisible"
  >;
}

const props = withDefaults(defineProps<Props>(), {
  coupon: undefined,
});

interface CouponSavePayload {
  /** Left out for a coupon that is valid at every shop. */
  restaurantId?: string;
  name: string;
  code: string;
  description: string;
  discountType: "percentage" | "fixed" | "";
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount: number;
  usageLimit?: number | null;
  usageLimitPerUser?: number | null;
  incompatibleCouponIds: number[];
  validFrom: string;
  validTo: string;
  isActive: boolean;
  isVisible: boolean;
}

// Emits
const emit = defineEmits<{
  close: [];
  save: [couponData: CouponSavePayload];
}>();

// Reactive state
const form = ref({
  name: "",
  code: "",
  description: "",
  discountType: "" as "percentage" | "fixed" | "",
  discountValue: 0,
  maxDiscountAmount: null as number | null,
  minOrderAmount: 0,
  usageLimit: null as number | null,
  usageLimitPerUser: null as number | null,
  incompatibleCouponIds: [] as number[],
  validFrom: "",
  validTo: "",
  isActive: true,
  isVisible: true,
});

const scope = ref<"shop" | "all" | "">(
  props.restaurantId ? "shop" : props.coupon ? "all" : "",
);
const couponOptions = ref<Coupon[]>([]);
const optionsPage = ref(1);
const optionsTotal = ref(0);
const optionsLoading = ref(false);
const optionsError = ref(false);
const loadCouponOptions = async (page = 1) => {
  const requestedScope = scope.value;
  optionsLoading.value = true;
  optionsError.value = false;
  try {
    const response = await api.get<Coupon[]>("/coupons", {
      page: String(page),
      limit: "20",
      ...(requestedScope === "all"
        ? { scope: "platform" }
        : props.restaurantId
          ? { restaurantId: props.restaurantId }
          : {}),
    });
    // The admin switched scope while this page was loading.
    if (requestedScope !== scope.value) return;
    if (!Array.isArray(response.data.data) || !response.data.pagination) {
      throw new Error("Invalid coupon list response");
    }
    couponOptions.value = response.data.data.filter(
      (coupon) => coupon.id !== props.coupon?.id,
    );
    optionsTotal.value = response.data.pagination.total;
    optionsPage.value = page;
  } catch (error) {
    markErrorHandled(error);
    if (requestedScope === scope.value) optionsError.value = true;
  } finally {
    optionsLoading.value = false;
  }
};

// Computed
const isEditing = computed(() => !!props.coupon);
const choosesScope = computed(() => props.canChooseScope && !isEditing.value);

// The API only accepts exclusions between coupons of the same scope.
const selectableCoupons = computed(() =>
  choosesScope.value
    ? couponOptions.value.filter(
        (coupon) => !coupon.restaurantId === (scope.value === "all"),
      )
    : couponOptions.value,
);

const isFormValid = computed(() => {
  return (
    form.value.name &&
    form.value.code &&
    form.value.discountType &&
    form.value.discountValue > 0 &&
    form.value.validFrom &&
    form.value.validTo &&
    !endsBeforeStart.value &&
    (!choosesScope.value || scope.value)
  );
});

const endsBeforeStart = computed(
  () =>
    !!form.value.validFrom &&
    !!form.value.validTo &&
    new Date(form.value.validFrom) >= new Date(form.value.validTo),
);

// Methods
// Convert a Date to local datetime-local input format (YYYY-MM-DDTHH:mm)
const toLocalDatetimeString = (date: Date): string => {
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const resetForm = () => {
  if (props.coupon) {
    // 編輯模式：填入現有資料
    form.value = {
      name: props.coupon.name,
      code: props.coupon.code,
      description: props.coupon.description || "",
      discountType: props.coupon.discountType,
      discountValue: props.coupon.discountValue,
      maxDiscountAmount: props.coupon.maxDiscountAmount ?? null,
      minOrderAmount: props.coupon.minOrderAmount || 0,
      usageLimit: props.coupon.usageLimit ?? null,
      usageLimitPerUser: props.coupon.usageLimitPerUser ?? null,
      incompatibleCouponIds: [...(props.coupon.incompatibleCouponIds ?? [])],
      validFrom: toLocalDatetimeString(new Date(props.coupon.validFrom)),
      validTo: toLocalDatetimeString(new Date(props.coupon.validTo)),
      isActive: props.coupon.isActive,
      isVisible: props.coupon.isVisible,
    };
  } else {
    // 新建模式：設定預設值
    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    form.value = {
      name: "",
      code: "",
      description: "",
      discountType: "",
      discountValue: 0,
      maxDiscountAmount: null,
      minOrderAmount: 0,
      usageLimit: null,
      usageLimitPerUser: null,
      incompatibleCouponIds: [],
      validFrom: toLocalDatetimeString(now),
      validTo: toLocalDatetimeString(nextMonth),
      isActive: true,
      isVisible: true,
    };
  }
};

// What the form held when it opened, to tell whether anything was typed.
let opened = "";
const snapshot = () => JSON.stringify([form.value, scope.value]);
const discard = useDiscardGuard();
const requestClose = async () => {
  if (await discard(snapshot() !== opened)) emit("close");
};

const handleSubmit = () => {
  if (!isFormValid.value || props.saving) return;

  const submitData = {
    ...form.value,
    ...(choosesScope.value && scope.value === "shop"
      ? { restaurantId: props.restaurantId }
      : {}),
    validFrom: new Date(form.value.validFrom).toISOString(), // Full ISO 8601 with Z
    validTo: new Date(form.value.validTo).toISOString(),
    // Null is intentional: it clears a previously configured cap.
    maxDiscountAmount:
      typeof form.value.maxDiscountAmount === "number"
        ? form.value.maxDiscountAmount
        : null,
    usageLimit:
      typeof form.value.usageLimit === "number" ? form.value.usageLimit : null,
    usageLimitPerUser:
      typeof form.value.usageLimitPerUser === "number"
        ? form.value.usageLimitPerUser
        : null,
  };

  emit("save", submitData);
};

// Watchers
watch(scope, () => {
  form.value.incompatibleCouponIds = [];
  void loadCouponOptions();
});
watch(
  () => form.value.discountType,
  (newType) => {
    if (newType !== "percentage") {
      form.value.maxDiscountAmount = null;
    }
  },
);

// Initialize
onMounted(() => {
  resetForm();
  opened = snapshot();
  void loadCouponOptions();
});
</script>
