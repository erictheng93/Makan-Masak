<script setup lang="ts">
import { nextTick, ref, watch, computed } from "vue";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useTenantsStore } from "@/stores/tenants";
import {
  ONBOARDING_LOCALES,
  ONBOARDING_LOCALE_NAMES,
  citiesForCountry,
  defaultOnboardingLocale,
  type SupportedCountryCode,
} from "@makanmasak/shared-types";
import type {
  LicenseTier,
  OperatorOnboardingRequest,
  OperatorOnboardingResult,
} from "@/types";
import { useI18n } from "@/i18n";

const { t, locale } = useI18n();

const props = defineProps<{
  show: boolean;
}>();

const emit = defineEmits<{
  close: [];
  success: [];
}>();

const tenantsStore = useTenantsStore();

const emptyForm = () => ({
  businessName: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  countryCode: "TW" as SupportedCountryCode,
  city: "",
  locale: defaultOnboardingLocale("TW"),
  district: "",
  address: "",
  latitude: null as number | null,
  longitude: null as number | null,
  licenseTier: "standard" as LicenseTier,
  approveImmediately: true,
});

// 表單資料
const form = ref(emptyForm());

// 表單錯誤
const errors = ref<Record<string, string>>({});
const submitting = ref(false);
const submitError = ref("");
const result = ref<OperatorOnboardingResult | null>(null);
const copied = ref(false);

const countryOptions: SupportedCountryCode[] = ["TW", "MY"];
const cityOptions = computed(() => citiesForCountry(form.value.countryCode));

watch(
  () => form.value.countryCode,
  () => {
    form.value.city = "";
    form.value.locale = defaultOnboardingLocale(form.value.countryCode);
  },
);

// 方案選項（licenseTier 與入駐申請的 planId 同名）
const planOptions = computed(() =>
  (["standard", "professional", "enterprise"] as const).map((value) => ({
    value,
    label: t(`tenants.createModal.plan.${value}.label`),
    description: t(`tenants.createModal.plan.${value}.description`),
  })),
);

// 重置表單
watch(
  () => props.show,
  (newVal) => {
    if (newVal) {
      form.value = emptyForm();
      errors.value = {};
      submitError.value = "";
      result.value = null;
      copied.value = false;
    }
  },
);

const inRange = (value: number | null, limit: number) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  Math.abs(value) <= limit;

// 驗證表單
const validate = (): boolean => {
  errors.value = {};
  const f = form.value;

  if (!f.businessName.trim()) {
    errors.value.businessName = t(
      "tenants.createModal.validation.businessNameRequired",
    );
  }
  if (!f.contactName.trim()) {
    errors.value.contactName = t(
      "tenants.createModal.validation.contactNameRequired",
    );
  }
  if (!f.contactEmail.trim()) {
    errors.value.contactEmail = t(
      "tenants.createModal.validation.emailRequired",
    );
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contactEmail)) {
    errors.value.contactEmail = t(
      "tenants.createModal.validation.emailInvalid",
    );
  }
  if (!f.contactPhone.trim()) {
    errors.value.contactPhone = t(
      "tenants.createModal.validation.phoneRequired",
    );
  }
  if (!f.city) {
    errors.value.city = t("tenants.createModal.validation.cityRequired");
  }
  if (!inRange(f.latitude, 90) || !inRange(f.longitude, 180)) {
    errors.value.coordinates = t(
      "tenants.createModal.validation.coordinatesInvalid",
    );
  }

  return Object.keys(errors.value).length === 0;
};

const apiErrorMessage = (e: unknown): string | undefined => {
  const apiError = (
    e as { response?: { data?: { error?: { message?: string } | string } } }
  )?.response?.data?.error;
  return typeof apiError === "string" ? apiError : apiError?.message;
};

// 提交表單
const handleSubmit = async () => {
  if (submitting.value) return;
  if (!validate()) {
    await nextTick();
    document
      .querySelector<HTMLElement>(
        '[data-testid="management-tenant-create-modal"] [aria-invalid="true"]',
      )
      ?.focus();
    return;
  }

  const f = form.value;
  const request: OperatorOnboardingRequest = {
    businessName: f.businessName.trim(),
    contactName: f.contactName.trim(),
    contactEmail: f.contactEmail.trim(),
    contactPhone: f.contactPhone.trim(),
    countryCode: f.countryCode,
    city: f.city,
    district: f.district.trim() || undefined,
    address: f.address.trim() || undefined,
    latitude: f.latitude!,
    longitude: f.longitude!,
    planId: f.licenseTier,
    locale: f.locale,
    approveImmediately: f.approveImmediately,
  };

  submitting.value = true;
  submitError.value = "";
  try {
    result.value = await tenantsStore.createTenant(request);
  } catch (e) {
    console.error("創建租戶失敗:", e);
    submitError.value =
      apiErrorMessage(e) ??
      (e instanceof Error
        ? e.message
        : t("tenants.createModal.error.createFailed"));
  } finally {
    submitting.value = false;
  }
};

const resultTitle = computed(() => {
  if (result.value?.approval)
    return t("tenants.createModal.result.approvedTitle");
  if (result.value?.approvalError) {
    return t("tenants.createModal.result.approvalFailedTitle");
  }
  return t("tenants.createModal.result.filedTitle");
});

const deliveryText = computed(() => {
  const delivery = result.value?.approval?.credentialDelivery;
  if (!delivery) return "";
  const key = {
    sent: "deliverySent",
    pending: "deliveryPending",
    failed: "deliveryFailed",
  }[delivery.status];
  return t(`tenants.createModal.result.${key}`, {
    email: delivery.recipientEmail,
  });
});

const copySetupLink = async () => {
  const link = result.value?.approval?.ownerAccount?.setupPasswordLink;
  if (!link) return;
  await navigator.clipboard.writeText(link);
  copied.value = true;
};

// 只有真的建出租戶才算「創建成功」；未送出或只送出申請時單純關閉
const finish = () => {
  if (submitting.value) return;
  if (result.value?.approval) emit("success");
  else emit("close");
};

// Keep an in-flight request and its one-time setup link until explicit Done.
const invalid = (field: string) => ({
  "aria-invalid": errors.value[field] ? true : undefined,
  "aria-describedby": errors.value[field] ? `tenant-${field}-error` : undefined,
});

// 文字欄位：同一組標記只寫一次
const textFields = computed(() =>
  (
    [
      ["businessName", "business-name", "text", "organization"],
      ["contactName", "contact-name", "text", "off"],
      ["contactEmail", "contact-email", "email", "off"],
      ["contactPhone", "contact-phone", "tel", "off"],
    ] as const
  ).map(([key, testId, type, autocomplete]) => ({
    key,
    testId,
    type,
    autocomplete,
  })),
);

const requestDismiss = () => {
  if (submitting.value || result.value) return;
  emit("close");
};
</script>

<template>
  <AppDialog
    :open="show"
    :title="t('tenants.create')"
    size="lg"
    form
    persistent
    data-testid="management-tenant-create-modal"
    @close="requestDismiss"
    @submit="handleSubmit"
  >
    <div
      v-if="result"
      data-testid="management-tenant-create-result"
      :data-status="
        result.approval
          ? 'approved'
          : result.approvalError
            ? 'approval-failed'
            : 'filed'
      "
      class="space-y-4"
    >
      <h3 class="text-base font-semibold">{{ resultTitle }}</h3>
      <div
        v-if="result.approvalError"
        data-testid="management-tenant-approval-error"
        class="text-sm text-ios-red"
        role="alert"
      >
        {{ result.approvalError.message }}
        <span class="block text-xs">{{ result.approvalError.code }}</span>
      </div>
      <template v-if="result.approval?.ownerAccount">
        <div>
          <p class="label">{{ t("tenants.createModal.result.username") }}</p>
          <p class="text-sm">{{ result.approval.ownerAccount.username }}</p>
        </div>
        <div>
          <label class="label" for="tenant-setup-link">
            {{ t("tenants.createModal.result.setupLink") }}
          </label>
          <div class="flex items-center gap-2">
            <input
              id="tenant-setup-link"
              data-testid="management-tenant-setup-link"
              type="text"
              readonly
              class="input min-w-0"
              :value="result.approval.ownerAccount.setupPasswordLink"
            />
            <button
              type="button"
              class="btn-secondary shrink-0"
              @click="copySetupLink"
            >
              {{
                copied
                  ? t("tenants.createModal.result.copied")
                  : t("tenants.createModal.result.copy")
              }}
            </button>
          </div>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("tenants.createModal.result.setupLinkExpires") }}:
            {{
              new Date(
                result.approval.ownerAccount.setupPasswordExpiresAt,
              ).toLocaleString(locale)
            }}
          </p>
        </div>
      </template>
      <div v-if="deliveryText">
        <p class="label">{{ t("tenants.createModal.result.delivery") }}</p>
        <p
          data-testid="management-tenant-credential-delivery"
          :data-status="result.approval?.credentialDelivery?.status"
          class="text-sm"
          :class="
            result.approval?.credentialDelivery?.status === 'failed' &&
            'text-ios-red'
          "
        >
          {{ deliveryText }}
        </p>
      </div>
    </div>

    <div v-else class="grid gap-4 sm:grid-cols-2">
      <div v-for="field in textFields" :key="field.key">
        <label class="label" :for="`tenant-${field.key}`">
          {{ t(`tenants.createModal.field.${field.key}`) }}
        </label>
        <input
          :id="`tenant-${field.key}`"
          v-model="form[field.key]"
          :data-testid="`management-tenant-${field.testId}`"
          :type="field.type"
          :autocomplete="field.autocomplete"
          class="input"
          v-bind="invalid(field.key)"
          :placeholder="t(`tenants.createModal.field.${field.key}Placeholder`)"
        />
        <p
          v-if="errors[field.key]"
          :id="`tenant-${field.key}-error`"
          class="ui-field-error"
        >
          {{ errors[field.key] }}
        </p>
      </div>

      <div>
        <label class="label" for="tenant-country">
          {{ t("tenants.createModal.field.country") }}
        </label>
        <select
          id="tenant-country"
          v-model="form.countryCode"
          data-testid="management-tenant-country"
          class="input"
        >
          <option v-for="code in countryOptions" :key="code" :value="code">
            {{ t(`tenants.createModal.country.${code}`) }}
          </option>
        </select>
      </div>
      <div>
        <label class="label" for="tenant-city">
          {{ t("tenants.createModal.field.city") }}
        </label>
        <select
          id="tenant-city"
          v-model="form.city"
          data-testid="management-tenant-city"
          class="input"
          v-bind="invalid('city')"
        >
          <option value="" disabled>
            {{ t("tenants.createModal.field.cityPlaceholder") }}
          </option>
          <option v-for="city in cityOptions" :key="city" :value="city">
            {{ city }}
          </option>
        </select>
        <p v-if="errors.city" id="tenant-city-error" class="ui-field-error">
          {{ errors.city }}
        </p>
      </div>
      <div>
        <label class="label" for="tenant-district">
          {{ t("tenants.createModal.field.district") }}
          <span class="font-normal text-ios-secondary">
            {{ t("common.optional") }}
          </span>
        </label>
        <input
          id="tenant-district"
          v-model="form.district"
          data-testid="management-tenant-district"
          type="text"
          class="input"
        />
      </div>
      <div>
        <label class="label" for="tenant-address">
          {{ t("tenants.createModal.field.address") }}
          <span class="font-normal text-ios-secondary">
            {{ t("common.optional") }}
          </span>
        </label>
        <input
          id="tenant-address"
          v-model="form.address"
          data-testid="management-tenant-address"
          type="text"
          class="input"
        />
      </div>
      <div>
        <label class="label" for="tenant-latitude">
          {{ t("tenants.createModal.field.latitude") }}
        </label>
        <input
          id="tenant-latitude"
          v-model.number="form.latitude"
          data-testid="management-tenant-latitude"
          type="number"
          step="any"
          inputmode="decimal"
          class="input"
          v-bind="invalid('coordinates')"
        />
      </div>
      <div>
        <label class="label" for="tenant-longitude">
          {{ t("tenants.createModal.field.longitude") }}
        </label>
        <input
          id="tenant-longitude"
          v-model.number="form.longitude"
          data-testid="management-tenant-longitude"
          type="number"
          step="any"
          inputmode="decimal"
          class="input"
          v-bind="invalid('coordinates')"
        />
      </div>
      <p
        v-if="errors.coordinates"
        id="tenant-coordinates-error"
        class="ui-field-error -mt-3 sm:col-span-2"
      >
        {{ errors.coordinates }}
      </p>
      <p v-else class="-mt-3 text-xs text-ios-secondary sm:col-span-2">
        {{ t("tenants.createModal.field.coordinatesHint") }}
      </p>
      <div>
        <label class="label" for="management-tenant-email-language">
          {{ t("tenants.createModal.field.emailLanguage") }}
        </label>
        <select
          id="management-tenant-email-language"
          v-model="form.locale"
          data-testid="management-tenant-email-language"
          class="input"
        >
          <option v-for="code in ONBOARDING_LOCALES" :key="code" :value="code">
            {{ ONBOARDING_LOCALE_NAMES[code] }}
          </option>
        </select>
      </div>

      <fieldset class="sm:col-span-2">
        <legend class="label">
          {{ t("tenants.createModal.field.selectPlan") }}
        </legend>
        <div class="divide-y divide-ios-separator">
          <label
            v-for="plan in planOptions"
            :key="plan.value"
            class="flex cursor-pointer items-center gap-3 py-2"
          >
            <input
              v-model="form.licenseTier"
              :data-testid="`management-tenant-license-${plan.value}`"
              type="radio"
              :value="plan.value"
            />
            <span>
              <span class="block text-sm font-medium">{{ plan.label }}</span>
              <span class="block text-xs text-ios-secondary">
                {{ plan.description }}
              </span>
            </span>
          </label>
        </div>
      </fieldset>

      <label
        class="flex cursor-pointer items-center justify-between gap-4 sm:col-span-2"
      >
        <span>
          <span class="block text-sm font-medium">
            {{ t("tenants.createModal.field.approveImmediately") }}
          </span>
          <span class="block text-xs text-ios-secondary">
            {{ t("tenants.createModal.field.approveImmediatelyHint") }}
          </span>
        </span>
        <input
          v-model="form.approveImmediately"
          data-testid="management-tenant-approve-immediately"
          type="checkbox"
          role="switch"
          class="ui-switch shrink-0"
        />
      </label>
    </div>

    <p v-if="submitError" class="mt-4 text-sm text-ios-red" role="alert">
      {{ submitError }}
    </p>

    <template #footer>
      <button
        v-if="result"
        type="button"
        data-testid="management-tenant-create-done"
        class="btn-primary"
        @click="finish"
      >
        {{ t("tenants.createModal.result.done") }}
      </button>
      <template v-else>
        <button
          type="button"
          data-testid="management-tenant-create-cancel"
          class="btn-secondary"
          :disabled="submitting"
          @click="requestDismiss"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="management-tenant-create-submit"
          class="btn-primary"
          :disabled="submitting"
        >
          {{
            submitting
              ? t("tenants.createModal.creating")
              : t("tenants.createModal.submit")
          }}
        </button>
      </template>
    </template>
  </AppDialog>
</template>
