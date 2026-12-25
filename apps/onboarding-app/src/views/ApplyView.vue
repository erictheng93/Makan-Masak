<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useOnboardingStore } from "@/stores/onboarding";
import { onboardingApi, type MarketOption } from "@/services/api";
import { ArrowPathIcon, MapPinIcon } from "@heroicons/vue/24/outline";
import {
  SUPPORTED_COUNTRIES,
  LEGACY_CITY_ALIASES,
  citiesForCountry,
  normalizeCountryCode,
  selectableCitiesForCountry,
  type SupportedCountryCode,
} from "@makanmasak/shared-types";
import { useI18n } from "@/i18n";
import { isValidEmail } from "@/utils/email";

const { t, locale } = useI18n();
const router = useRouter();
const toast = useToast();
const store = useOnboardingStore();

// An unfinished draft wins over the last submitted application.
const persistedApplication = store.draft ?? store.application;
const initialCountry = normalizeCountryCode(persistedApplication?.countryCode);
// A saved 台中市 (legacy spelling) is shown as 臺中市, the one the dropdown offers.
const persistedCity =
  typeof persistedApplication?.city === "string"
    ? persistedApplication.city
    : "";
const initialCity =
  initialCountry && citiesForCountry(initialCountry).includes(persistedCity)
    ? (LEGACY_CITY_ALIASES[persistedCity] ?? persistedCity)
    : "";

const form = ref({
  businessName: persistedApplication?.businessName ?? "",
  contactName: persistedApplication?.contactName ?? "",
  contactEmail: persistedApplication?.contactEmail ?? "",
  contactPhone: persistedApplication?.contactPhone ?? "",
  address: persistedApplication?.address ?? "",
  district: persistedApplication?.district ?? "",
  countryCode: (initialCountry ?? "") as SupportedCountryCode | "",
  city: initialCity,
  marketId:
    initialCity && typeof persistedApplication?.marketId === "string"
      ? persistedApplication.marketId
      : "",
  stallNumber:
    initialCity && typeof persistedApplication?.stallNumber === "string"
      ? persistedApplication.stallNumber
      : "",
  latitude: persistedApplication?.latitude ?? (null as number | null),
  longitude: persistedApplication?.longitude ?? (null as number | null),
  // Self-service shops start on the trial; the page offers no plan choice, and
  // the platform moves a shop onto a paid tier after it has been activated.
  planId: "trial" as const,
});

watch(
  form,
  (value) => {
    const { planId: _plan, ...draft } = value;
    store.saveDraft(draft);
  },
  { deep: true },
);

const errors = ref<Record<string, string>>({});
const formEl = ref<HTMLFormElement | null>(null);

// A field's error describes its old value; drop it as soon as the field changes.
for (const key of Object.keys(form.value)) {
  watch(
    () => (form.value as Record<string, unknown>)[key],
    () => {
      delete errors.value[key];
    },
  );
}
const isLocating = ref(false);
// 座標欄位平常收著；定位失敗或送出時缺座標才打開
const manualCoordinates = ref(false);
const markets = ref<MarketOption[]>([]);
const isLoadingMarkets = ref(false);
const marketError = ref(false);
let marketRequestId = 0;

const cityOptions = computed(() => {
  const country = normalizeCountryCode(form.value.countryCode);
  return country ? selectableCitiesForCountry(country) : [];
});

// Never submit an invisible market ID restored from a draft.
const marketUnresolved = computed(
  () =>
    Boolean(form.value.marketId) &&
    (isLoadingMarkets.value || marketError.value),
);

const loadMarkets = async () => {
  const requestId = ++marketRequestId;
  const { countryCode: country, city } = form.value;
  markets.value = [];
  marketError.value = false;
  isLoadingMarkets.value = Boolean(city && country);
  if (!city || !country) return;

  try {
    const result = await onboardingApi.getMarkets({ country, city });
    if (
      requestId !== marketRequestId ||
      form.value.countryCode !== country ||
      form.value.city !== city
    ) {
      return;
    }

    markets.value = result;
    if (
      form.value.marketId &&
      !result.some((market) => market.id === form.value.marketId)
    ) {
      form.value.marketId = "";
      form.value.stallNumber = "";
    }
  } catch {
    if (requestId === marketRequestId) {
      marketError.value = true;
    }
  } finally {
    if (requestId === marketRequestId) {
      isLoadingMarkets.value = false;
    }
  }
};

watch(
  () => form.value.countryCode,
  () => {
    form.value.city = "";
  },
);

watch(
  () => form.value.city,
  () => {
    form.value.marketId = "";
    form.value.stallNumber = "";
    void loadMarkets();
  },
);

watch(
  () => form.value.marketId,
  (marketId) => {
    if (!marketId) {
      form.value.stallNumber = "";
    }
  },
);

void loadMarkets();

const parseCoordinate = (value: number | string | null): number | null => {
  if (value === null || value === "") {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

// Server error codes an applicant can act on. Anything else falls back to
// the generic message: the server's own text is English.
const submitErrorKeys: Record<string, string> = {
  RATE_LIMITED: "apply.submitErrors.rateLimited",
  VALIDATION_ERROR: "apply.submitErrors.validation",
  CITY_NOT_IN_COUNTRY: "apply.submitErrors.cityNotInCountry",
  MARKET_NOT_FOUND: "apply.submitErrors.marketNotInCity",
  MARKET_NOT_IN_CITY: "apply.submitErrors.marketNotInCity",
  TIMEOUT: "apply.submitErrors.network",
  NETWORK_ERROR: "apply.submitErrors.network",
};

const submitErrorMessage = computed(() => {
  const code = store.apiErrorCode;
  if (!code) return "";
  return t(submitErrorKeys[code] ?? "apply.toast.submitFailureFallback");
});

const validate = (): boolean => {
  errors.value = {};

  if (!form.value.businessName.trim()) {
    errors.value.businessName = t("apply.validation.businessNameRequired");
  } else if (form.value.businessName.trim().length < 2) {
    errors.value.businessName = t("apply.validation.tooShort");
  }

  if (!form.value.contactName.trim()) {
    errors.value.contactName = t("apply.validation.contactNameRequired");
  } else if (form.value.contactName.trim().length < 2) {
    errors.value.contactName = t("apply.validation.tooShort");
  }

  if (!form.value.contactEmail.trim()) {
    errors.value.contactEmail = t("apply.validation.emailRequired");
  } else if (!isValidEmail(form.value.contactEmail)) {
    errors.value.contactEmail = t("apply.validation.emailInvalid");
  }

  const phone = form.value.contactPhone.trim();
  if (!phone) {
    errors.value.contactPhone = t("apply.validation.phoneRequired");
  } else if (phone.length < 8 || phone.length > 20) {
    errors.value.contactPhone = t("apply.validation.phoneInvalid");
  }

  if (form.value.address.trim().length < 3) {
    errors.value.address = t("apply.validation.addressRequired");
  }

  if (!normalizeCountryCode(form.value.countryCode)) {
    errors.value.countryCode = t("apply.validation.countryRequired");
  }

  if (!form.value.district.trim()) {
    errors.value.district = t("apply.validation.districtRequired");
  }

  if (!form.value.city.trim()) {
    errors.value.city = t("apply.validation.cityRequired");
  }

  const latitude = parseCoordinate(form.value.latitude);
  const longitude = parseCoordinate(form.value.longitude);

  if (latitude === null) {
    errors.value.latitude = t("apply.validation.latitudeRequired");
  } else if (latitude < -90 || latitude > 90) {
    errors.value.latitude = t("apply.validation.latitudeInvalid");
  }

  if (longitude === null) {
    errors.value.longitude = t("apply.validation.longitudeRequired");
  } else if (longitude < -180 || longitude > 180) {
    errors.value.longitude = t("apply.validation.longitudeInvalid");
  }

  if (errors.value.latitude || errors.value.longitude) {
    manualCoordinates.value = true;
  }

  return Object.keys(errors.value).length === 0;
};

const handleSubmit = async () => {
  if (store.isLoading || marketUnresolved.value) return;
  if (!validate()) {
    await nextTick();
    formEl.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }

  store.clearError();
  const latitude = parseCoordinate(form.value.latitude);
  const longitude = parseCoordinate(form.value.longitude);
  const countryCode = normalizeCountryCode(form.value.countryCode);

  if (latitude === null || longitude === null || !countryCode) return;

  const marketId = form.value.marketId.trim();
  const stallNumber = form.value.stallNumber.trim();

  const success = await store.submitApplication({
    businessName: form.value.businessName.trim(),
    contactName: form.value.contactName.trim(),
    contactEmail: form.value.contactEmail.trim(),
    contactPhone: form.value.contactPhone.trim(),
    address: form.value.address,
    district: form.value.district,
    city: form.value.city,
    countryCode,
    ...(marketId ? { marketId } : {}),
    ...(marketId && stallNumber ? { stallNumber } : {}),
    latitude,
    longitude,
    planId: form.value.planId,
    // Every onboarding UI locale is one the server writes emails in.
    locale: locale.value,
  });

  if (success) {
    toast.success(t("apply.toast.submitSuccess"));
    // The secret is only in hand when the server has email off (dev/CI).
    router.push({
      path: "/success",
      hash: store.applicationSecret
        ? `#${encodeURIComponent(store.applicationSecret)}`
        : "",
    });
  } else {
    toast.error(submitErrorMessage.value);
  }
};

const hasCoordinates = computed(
  () =>
    parseCoordinate(form.value.latitude) !== null &&
    parseCoordinate(form.value.longitude) !== null,
);

/** 欄位共用的無障礙屬性；`key` 是 form / errors 的鍵。 */
const invalid = (key: string) => ({
  "aria-invalid": errors.value[key] ? ("true" as const) : undefined,
  "aria-describedby": errors.value[key] ? `onboarding-${key}-error` : undefined,
});

const CONTACT_FIELDS = [
  ["businessName", "business-name", "text", "organization", 100],
  ["contactName", "contact-name", "text", "name", 100],
  ["contactEmail", "contact-email", "email", "email", 254],
  ["contactPhone", "contact-phone", "tel", "tel", 20],
] as const;

const useCurrentLocation = () => {
  if (!navigator.geolocation) {
    toast.error(t("apply.form.location.unsupported"));
    manualCoordinates.value = true;
    return;
  }

  isLocating.value = true;
  navigator.geolocation.getCurrentPosition(
    (position) => {
      form.value.latitude = Number(position.coords.latitude.toFixed(6));
      form.value.longitude = Number(position.coords.longitude.toFixed(6));
      errors.value.latitude = "";
      errors.value.longitude = "";
      isLocating.value = false;
    },
    () => {
      toast.error(t("apply.form.location.failure"));
      manualCoordinates.value = true;
      isLocating.value = false;
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
  );
};
</script>

<template>
  <div class="ui-page mx-auto max-w-2xl">
    <header class="ui-page-heading">
      <h1>{{ t("apply.title") }}</h1>
      <p>{{ t("apply.hint") }}</p>
    </header>

    <form
      ref="formEl"
      class="ui-panel grid gap-4 p-4 sm:grid-cols-2 sm:p-6"
      novalidate
      @submit.prevent="handleSubmit"
    >
      <div
        v-for="[key, id, type, autocomplete, maxlength] in CONTACT_FIELDS"
        :key="key"
      >
        <label :for="`onboarding-${id}`" class="label">
          {{ t(`apply.form.${key}.label`) }}
        </label>
        <input
          :id="`onboarding-${id}`"
          v-model="form[key]"
          :data-testid="`onboarding-${id}`"
          :type="type"
          :autocomplete="autocomplete"
          :maxlength="maxlength"
          class="input"
          v-bind="invalid(key)"
          :placeholder="t(`apply.form.${key}.placeholder`)"
        />
        <p
          v-if="errors[key]"
          :id="`onboarding-${key}-error`"
          class="ui-field-error"
        >
          {{ errors[key] }}
        </p>
      </div>

      <div class="mt-4 sm:col-span-2">
        <label for="onboarding-address" class="label">
          {{ t("apply.form.address.label") }}
        </label>
        <input
          id="onboarding-address"
          v-model="form.address"
          data-testid="onboarding-address"
          type="text"
          autocomplete="street-address"
          maxlength="200"
          class="input"
          v-bind="invalid('address')"
          :placeholder="t('apply.form.address.placeholder')"
        />
        <p
          v-if="errors.address"
          id="onboarding-address-error"
          class="ui-field-error"
        >
          {{ errors.address }}
        </p>
      </div>

      <div>
        <label for="onboarding-country" class="label">
          {{ t("apply.form.country.label") }}
        </label>
        <select
          id="onboarding-country"
          v-model="form.countryCode"
          data-testid="onboarding-country"
          autocomplete="country"
          class="input"
          v-bind="invalid('countryCode')"
        >
          <option value="">{{ t("apply.form.country.placeholder") }}</option>
          <option v-for="code in SUPPORTED_COUNTRIES" :key="code" :value="code">
            {{ t(`apply.form.country.options.${code}`) }}
          </option>
        </select>
        <p
          v-if="errors.countryCode"
          id="onboarding-countryCode-error"
          class="ui-field-error"
        >
          {{ errors.countryCode }}
        </p>
      </div>
      <div>
        <label for="onboarding-city" class="label">
          {{ t("apply.form.city.label") }}
        </label>
        <select
          id="onboarding-city"
          v-model="form.city"
          data-testid="onboarding-city"
          autocomplete="address-level1"
          class="input"
          v-bind="invalid('city')"
          :disabled="!form.countryCode"
        >
          <option value="">{{ t("apply.form.city.placeholder") }}</option>
          <option v-for="city in cityOptions" :key="city" :value="city">
            {{ city }}
          </option>
        </select>
        <p v-if="errors.city" id="onboarding-city-error" class="ui-field-error">
          {{ errors.city }}
        </p>
      </div>

      <div>
        <label for="onboarding-district" class="label">
          {{ t("apply.form.district.label") }}
        </label>
        <input
          id="onboarding-district"
          v-model="form.district"
          data-testid="onboarding-district"
          type="text"
          autocomplete="address-level2"
          maxlength="100"
          class="input"
          v-bind="invalid('district')"
          :placeholder="t('apply.form.district.placeholder')"
        />
        <p
          v-if="errors.district"
          id="onboarding-district-error"
          class="ui-field-error"
        >
          {{ errors.district }}
        </p>
      </div>
      <div
        v-if="isLoadingMarkets"
        class="ui-skeleton h-11 self-end"
        role="status"
        :aria-label="t('common.loading')"
      />
      <div v-else-if="markets.length || marketError">
        <label for="onboarding-market" class="label">
          {{ t("apply.form.market.label") }}
        </label>
        <select
          id="onboarding-market"
          v-model="form.marketId"
          data-testid="onboarding-market"
          class="input"
          :aria-describedby="
            marketError ? 'onboarding-market-error' : undefined
          "
        >
          <option value="">{{ t("apply.form.market.independent") }}</option>
          <option v-for="market in markets" :key="market.id" :value="market.id">
            {{ market.name }}
          </option>
        </select>
        <p
          v-if="marketError"
          id="onboarding-market-error"
          role="alert"
          class="ui-field-error"
        >
          {{ t("apply.form.market.fetchError") }}
          <button type="button" class="ui-link" @click="loadMarkets">
            {{ t("apply.form.market.retry") }}
          </button>
        </p>
      </div>

      <div v-if="form.marketId" class="sm:col-span-2">
        <label for="onboarding-stall-number" class="label">
          {{ t("apply.form.stallNumber.label") }}
        </label>
        <input
          id="onboarding-stall-number"
          v-model="form.stallNumber"
          data-testid="onboarding-stall-number"
          type="text"
          maxlength="32"
          class="input"
          :placeholder="t('apply.form.stallNumber.placeholder')"
        />
      </div>

      <fieldset class="mt-4 min-w-0 sm:col-span-2">
        <legend class="label">{{ t("apply.form.location.label") }}</legend>
        <p class="text-xs text-ios-secondary">
          {{ t("apply.form.location.help") }}
        </p>
        <div class="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            class="btn-secondary"
            :disabled="isLocating"
            @click="useCurrentLocation"
          >
            <ArrowPathIcon
              v-if="isLocating"
              class="h-4 w-4 animate-spin"
              aria-hidden="true"
            />
            <MapPinIcon v-else class="h-4 w-4" aria-hidden="true" />
            {{
              isLocating
                ? t("apply.form.location.locating")
                : t("apply.form.location.useCurrent")
            }}
          </button>
          <p
            v-if="hasCoordinates"
            class="text-sm tabular-nums text-ios-green"
            role="status"
          >
            {{ form.latitude }}, {{ form.longitude }}
          </p>
        </div>
        <details
          class="mt-2"
          :open="manualCoordinates"
          @toggle="
            manualCoordinates = ($event.target as HTMLDetailsElement).open
          "
        >
          <summary
            class="ui-link flex min-h-11 cursor-pointer items-center"
            data-testid="onboarding-coordinates-toggle"
          >
            {{ t("apply.form.location.manual") }}
          </summary>
          <div class="grid gap-4 sm:grid-cols-2">
            <div
              v-for="[key, limit] in [
                ['latitude', 90],
                ['longitude', 180],
              ] as const"
              :key="key"
            >
              <label :for="`onboarding-${key}`" class="label">
                {{ t(`apply.form.location.${key}Placeholder`) }}
              </label>
              <input
                :id="`onboarding-${key}`"
                v-model.number="form[key]"
                :data-testid="`onboarding-${key}`"
                type="number"
                inputmode="decimal"
                step="0.000001"
                :min="-limit"
                :max="limit"
                class="input"
                v-bind="invalid(key)"
              />
              <p
                v-if="errors[key]"
                :id="`onboarding-${key}-error`"
                class="ui-field-error"
              >
                {{ errors[key] }}
              </p>
            </div>
          </div>
        </details>
      </fieldset>

      <p
        v-if="submitErrorMessage"
        role="alert"
        class="text-sm text-ios-red sm:col-span-2"
      >
        {{ submitErrorMessage }}
      </p>

      <div
        class="flex justify-between gap-3 border-t border-ios-separator pt-4 sm:col-span-2"
      >
        <button type="button" class="btn-secondary" @click="router.push('/')">
          {{ t("common.back") }}
        </button>
        <button
          type="submit"
          data-testid="onboarding-submit"
          class="btn-primary"
          :disabled="store.isLoading || marketUnresolved"
        >
          <ArrowPathIcon
            v-if="store.isLoading"
            class="h-4 w-4 animate-spin"
            aria-hidden="true"
          />
          {{
            store.isLoading
              ? t("apply.form.submitting")
              : t("apply.form.submit")
          }}
        </button>
      </div>
    </form>
  </div>
</template>
