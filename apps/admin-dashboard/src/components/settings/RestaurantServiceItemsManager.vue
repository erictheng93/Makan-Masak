<template>
  <section class="ui-panel" data-testid="service-manager">
    <div class="p-4 sm:px-6 sm:pt-6">
      <h2 class="text-base font-semibold">
        {{ t("settings.serviceItems.title") }}
      </h2>
      <p class="mt-1 text-sm text-ios-secondary">
        {{ t("settings.serviceItems.subtitle") }}
      </p>
      <div v-if="restaurantId" class="ui-toolbar mt-3">
        <button
          type="button"
          data-testid="service-add"
          class="btn-secondary"
          @click="openCreate"
        >
          {{ t("settings.serviceItems.add") }}
        </button>
        <button
          type="button"
          data-testid="service-import-open"
          class="btn-ghost"
          @click="showImport = true"
        >
          {{ t("settings.serviceItems.importTitle") }}
        </button>
      </div>
    </div>

    <div class="space-y-3 px-4 pb-4 sm:px-6 sm:pb-6">
      <div
        v-if="isMarketServiceGapContext"
        data-testid="market-service-gap-context"
      >
        <p class="text-sm font-semibold text-ios-orange">
          {{ t("settings.serviceItems.gapTitle") }}
        </p>
        <p class="text-sm text-ios-secondary">
          {{ t("settings.serviceItems.gapText", { market: marketName }) }}
        </p>
      </div>

      <p v-if="!restaurantId" class="text-sm text-ios-orange">
        {{ t("settings.serviceItems.selectRestaurant") }}
      </p>

      <p
        v-if="serviceImportResult"
        class="text-sm text-ios-green"
        role="status"
      >
        {{
          t("settings.serviceItems.imported", { count: serviceImportResult })
        }}
      </p>
      <div
        v-if="showMarketServiceGapNextStep"
        data-testid="market-service-gap-next-step"
      >
        <p class="text-sm">
          {{ t("settings.serviceItems.gapNext", { market: marketName }) }}
        </p>
        <button
          type="button"
          data-testid="market-service-gap-return"
          class="btn-secondary btn-sm mt-2"
          @click="returnToMarketReadiness"
        >
          {{ t("settings.serviceItems.gapReturn") }}
        </button>
      </div>

      <p v-if="error && !showForm" class="text-sm text-ios-red" role="alert">
        {{ error }}
      </p>

      <template v-if="restaurantId">
        <div
          v-if="isLoading && services.length === 0"
          class="space-y-3"
          aria-busy="true"
        >
          <div v-for="i in 2" :key="i" class="ui-skeleton h-14" />
        </div>
        <p v-else-if="services.length === 0" class="text-sm text-ios-secondary">
          {{ t("settings.serviceItems.empty") }}
        </p>
        <ul v-else class="divide-y divide-ios-separator">
          <li v-for="service in visibleServices" :key="service.id" class="py-3">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="text-sm font-medium">{{ service.name }}</h3>
              <span class="badge">
                {{ t(`settings.serviceItems.types.${service.serviceType}`) }}
              </span>
              <span v-if="!service.isPublic" class="badge">
                {{ t("settings.serviceItems.hidden") }}
              </span>
              <span v-if="!service.isActive" class="badge badge-danger">
                {{ t("settings.serviceItems.inactive") }}
              </span>
            </div>
            <p
              v-if="service.description"
              class="mt-1 text-sm text-ios-secondary"
            >
              {{ service.description }}
            </p>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-sm">
                {{
                  servicePriceLabel(service) ||
                  t("settings.serviceItems.noPrice")
                }}
                ·
                {{ paymentRequirementLabel(service) }}
              </p>
              <div class="flex gap-1">
                <button
                  type="button"
                  :data-testid="`edit-service-${service.id}`"
                  class="btn-ghost btn-sm"
                  @click="editService(service)"
                >
                  {{ t("common.edit") }}
                </button>
                <button
                  type="button"
                  :data-testid="`delete-service-${service.id}`"
                  class="btn-ghost btn-sm text-ios-red"
                  @click="deleteService(service)"
                >
                  {{ t("common.delete") }}
                </button>
              </div>
            </div>
          </li>
        </ul>
      </template>
    </div>

    <AppDialog
      :open="showForm"
      :title="
        editingServiceId
          ? t('settings.serviceItems.edit')
          : t('settings.serviceItems.add')
      "
      size="lg"
      form
      persistent
      @close="requestCloseForm"
      @submit="saveService"
    >
      <div class="space-y-4">
        <div>
          <label class="label" for="service-name">
            {{ t("settings.serviceItems.name") }}
          </label>
          <input
            id="service-name"
            v-model="form.name"
            data-testid="service-name-input"
            type="text"
            required
            autofocus
            maxlength="100"
            class="w-full"
            :placeholder="t('settings.serviceItems.namePlaceholder')"
          />
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label class="label" for="service-type">
              {{ t("settings.serviceItems.type") }}
            </label>
            <select id="service-type" v-model="form.serviceType" class="w-full">
              <option v-for="type in SERVICE_TYPES" :key="type" :value="type">
                {{ t(`settings.serviceItems.types.${type}`) }}
              </option>
            </select>
          </div>
          <div>
            <label class="label" for="service-sort">
              {{ t("settings.contact.displayOrder") }}
            </label>
            <input
              id="service-sort"
              v-model.number="form.sortOrder"
              type="number"
              min="0"
              max="1000"
              class="w-full"
            />
          </div>
        </div>
        <div>
          <label class="label" for="service-description">
            {{ t("settings.serviceItems.description") }}
          </label>
          <textarea
            id="service-description"
            v-model="form.description"
            data-testid="service-description-input"
            rows="2"
            maxlength="1000"
            class="w-full"
            :placeholder="t('settings.serviceItems.descriptionPlaceholder')"
          />
        </div>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label class="label" for="service-price-input">
              {{ t("settings.serviceItems.price", { symbol: currencySymbol }) }}
            </label>
            <input
              id="service-price-input"
              v-model.number="form.price"
              data-testid="service-price-input"
              type="number"
              min="0"
              :step="inputStep"
              :placeholder="inputPlaceholder"
              class="w-full"
            />
          </div>
          <div>
            <label class="label" for="service-price-label">
              {{ t("settings.serviceItems.priceText") }}
            </label>
            <input
              id="service-price-label"
              v-model="form.priceLabel"
              data-testid="service-price-label-input"
              type="text"
              maxlength="80"
              class="w-full"
              :placeholder="t('settings.serviceItems.priceTextPlaceholder')"
            />
          </div>
          <div>
            <label class="label" for="service-duration">
              {{ t("settings.serviceItems.duration") }}
            </label>
            <input
              id="service-duration"
              v-model.number="form.durationMinutes"
              type="number"
              min="1"
              max="1440"
              class="w-full"
            />
          </div>
          <div>
            <label class="label" for="service-payment">
              {{ t("settings.serviceItems.payment") }}
            </label>
            <select
              id="service-payment"
              v-model="form.paymentRequirement"
              data-testid="service-payment-requirement"
              class="w-full"
            >
              <option v-for="item in PAYMENTS" :key="item" :value="item">
                {{ t(`settings.serviceItems.payments.${item}`) }}
              </option>
            </select>
          </div>
          <div v-if="form.paymentRequirement === 'deposit'">
            <label class="label" for="service-deposit">
              {{
                t("settings.serviceItems.depositAmount", {
                  symbol: currencySymbol,
                })
              }}
            </label>
            <input
              id="service-deposit"
              v-model.number="form.depositAmount"
              data-testid="service-deposit-amount"
              type="number"
              min="0.01"
              :max="form.price"
              :step="inputStep"
              required
              class="w-full"
            />
          </div>
          <div>
            <label class="label" for="service-tags">
              {{ t("settings.serviceItems.tags") }}
            </label>
            <input
              id="service-tags"
              v-model="tagsText"
              type="text"
              class="w-full"
              :placeholder="t('settings.serviceItems.tagsPlaceholder')"
            />
          </div>
        </div>
        <div>
          <label class="label" for="service-booking-url">
            {{ t("settings.serviceItems.bookingUrl") }}
          </label>
          <input
            id="service-booking-url"
            v-model="form.bookingUrl"
            type="url"
            class="w-full"
            placeholder="https://..."
          />
        </div>
        <div class="divide-y divide-ios-separator">
          <SettingSwitch
            v-model="form.requiresBooking"
            :label="t('settings.serviceItems.requiresBooking')"
          />
          <SettingSwitch
            v-model="form.isPublic"
            :label="t('settings.serviceItems.public')"
          />
          <SettingSwitch
            v-model="form.isActive"
            :label="t('settings.serviceItems.active')"
          />
        </div>
        <p v-if="error" class="text-sm text-ios-red" role="alert">
          {{ error }}
        </p>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="requestCloseForm">
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          class="btn-primary"
          :disabled="isSaving || !form.name.trim()"
        >
          {{
            isSaving
              ? t("settings.qrcode.saving")
              : editingServiceId
                ? t("settings.serviceItems.update")
                : t("settings.serviceItems.add")
          }}
        </button>
      </template>
    </AppDialog>

    <AppDialog
      :open="showImport"
      :title="t('settings.serviceItems.importTitle')"
      size="lg"
      persistent
      @close="showImport = false"
    >
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-3">
          <p class="text-sm text-ios-secondary">
            {{ t("settings.serviceItems.importHint") }}
          </p>
          <button
            type="button"
            class="btn-secondary btn-sm shrink-0"
            @click="loadServiceImportExample"
          >
            {{ t("settings.serviceItems.loadExample") }}
          </button>
        </div>
        <textarea
          v-model="serviceImportText"
          rows="7"
          data-testid="service-import-csv"
          :disabled="isImportingServices"
          class="w-full font-mono"
          :aria-label="t('settings.serviceItems.importTitle')"
          placeholder="name,serviceType,description,priceCents,priceLabel,durationMinutes,requiresBooking,bookingUrl,tags,sortOrder,isActive,isPublic"
        />
        <p
          v-for="importError in serviceImportPreview.errors"
          :key="importError"
          class="text-sm text-ios-red"
        >
          {{ importError }}
        </p>
        <p v-if="serviceImportError" class="text-sm text-ios-red" role="alert">
          {{ serviceImportError }}
        </p>
        <p
          v-if="
            !serviceImportPreview.errors.length &&
            serviceImportPreview.items.length
          "
          class="text-sm text-ios-secondary"
        >
          {{
            t("settings.serviceItems.parsed", {
              count: serviceImportPreview.items.length,
            })
          }}
        </p>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="showImport = false">
          {{ t("common.cancel") }}
        </button>
        <button
          type="button"
          data-testid="service-import-submit"
          class="btn-primary"
          :disabled="
            isImportingServices ||
            serviceImportPreview.errors.length > 0 ||
            serviceImportPreview.items.length === 0
          "
          @click="importServices"
        >
          {{
            isImportingServices
              ? t("settings.serviceItems.importing")
              : t("settings.serviceItems.importAction")
          }}
        </button>
      </template>
    </AppDialog>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import Papa from "papaparse";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";
import SettingSwitch from "@/components/settings/SettingSwitch.vue";
import type {
  RestaurantServiceItem,
  RestaurantServiceType,
  ServiceItemPaymentRequirement,
} from "@makanmasak/shared-types";
import { restaurantServiceItemsService } from "@/services/restaurantServiceItemsService";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useRowWrites } from "@/composables/useRowWrites";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import {
  buildRestaurantServiceItemImportTemplate,
  parseRestaurantServiceItemImport,
} from "@/utils/restaurantServiceItemImport";

const props = defineProps<{
  restaurantId?: string | null;
  isMarketServiceGapContext?: boolean;
  marketGapName?: string;
  marketGapSlug?: string;
  marketGapAreaCity?: string;
  marketGapAreaDistrict?: string;
}>();

/** The booking slots below keep their own copy of this list. */
const emit = defineEmits<{ changed: [] }>();

const router = useRouter();
const toast = useToast();
const { confirm } = useConfirmModal();
const SERVICE_TYPES: RestaurantServiceType[] = [
  "general",
  "booking",
  "pickup",
  "delivery",
  "consultation",
  "rental",
  "activity",
];
const PAYMENTS: ServiceItemPaymentRequirement[] = [
  "pay_at_venue",
  "prepay",
  "deposit",
  "none",
];
const showForm = ref(false);
const showImport = ref(false);
const marketName = computed(
  () => props.marketGapName || t("settings.serviceItems.defaultMarket"),
);
const { t } = useI18n();
const {
  currencySymbol,
  inputStep,
  inputPlaceholder,
  formatCents,
  majorToCents,
  centsToMajor,
} = useCurrency();
const services = ref<RestaurantServiceItem[]>([]);
const rows = useRowWrites<number>();
/** A row being deleted is hidden at once, and comes back if that fails. */
const visibleServices = computed(() =>
  services.value.filter((item) => !rows.isPending(item.id)),
);
const isLoading = ref(false);
const isSaving = ref(false);
const error = ref<string | null>(null);
const editingServiceId = ref<number | null>(null);
const tagsText = ref("");
const serviceImportText = ref("");
const serviceImportError = ref("");
const serviceImportResult = ref<number | null>(null);
const isImportingServices = ref(false);
const hasCompletedMarketServiceGap = ref(false);
const showMarketServiceGapNextStep = computed(
  () => props.isMarketServiceGapContext && hasCompletedMarketServiceGap.value,
);

const defaultForm = () => ({
  name: "",
  description: "",
  serviceType: "general" as RestaurantServiceType,
  /** Major units as typed (NT$350, RM 12.50); sent as cents. */
  price: undefined as number | undefined,
  priceLabel: "",
  durationMinutes: undefined as number | undefined,
  paymentRequirement: "pay_at_venue" as ServiceItemPaymentRequirement,
  depositAmount: undefined as number | undefined,
  requiresBooking: false,
  bookingUrl: "",
  sortOrder: 0,
  isActive: true,
  isPublic: true,
});

const form = reactive(defaultForm());
const serviceImportPreview = computed(() => {
  if (!serviceImportText.value.trim()) {
    return { items: [], errors: [] };
  }

  return parseRestaurantServiceItemImport(serviceImportText.value);
});

async function loadServices() {
  if (!props.restaurantId) return;

  isLoading.value = true;
  error.value = null;
  try {
    const restaurantId = props.restaurantId;
    services.value = await rows.read(() =>
      restaurantServiceItemsService.list(restaurantId),
    );
  } catch (loadError) {
    error.value = resolveUserFacingError(loadError, t, {
      fallbackKey: "settings.serviceItems.loadFailed",
    }).message;
  } finally {
    isLoading.value = false;
  }
}

function resetForm() {
  Object.assign(form, defaultForm());
  tagsText.value = "";
  editingServiceId.value = null;
}

const formState = () => JSON.stringify([form, tagsText.value]);
let openedState = "";
const confirmDiscard = useDiscardGuard();
async function requestCloseForm() {
  if (await confirmDiscard(formState() !== openedState)) closeForm();
}

function openCreate() {
  resetForm();
  openedState = formState();
  error.value = null;
  showForm.value = true;
}

function closeForm() {
  showForm.value = false;
  resetForm();
}

function resetServiceImport() {
  serviceImportText.value = "";
  serviceImportError.value = "";
  serviceImportResult.value = null;
}

function servicePayload() {
  const tags = tagsText.value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

  return {
    name: form.name.trim(),
    description: form.description.trim() || null,
    serviceType: form.serviceType,
    priceCents:
      typeof form.price === "number" && Number.isFinite(form.price)
        ? majorToCents(form.price)
        : undefined,
    priceLabel: form.priceLabel.trim() || null,
    durationMinutes:
      typeof form.durationMinutes === "number"
        ? form.durationMinutes
        : undefined,
    paymentRequirement: form.paymentRequirement,
    depositAmountCents:
      form.paymentRequirement === "deposit" &&
      typeof form.depositAmount === "number" &&
      Number.isFinite(form.depositAmount)
        ? majorToCents(form.depositAmount)
        : 0,
    requiresBooking: form.requiresBooking,
    bookingUrl: form.bookingUrl.trim() || null,
    tags,
    keywords: tags.join(" ") || undefined,
    sortOrder: form.sortOrder,
    isActive: form.isActive,
    isPublic: form.isPublic,
  };
}

async function saveService() {
  if (!props.restaurantId || !form.name.trim()) return;

  isSaving.value = true;
  error.value = null;
  try {
    if (editingServiceId.value) {
      await restaurantServiceItemsService.update(
        props.restaurantId,
        editingServiceId.value,
        servicePayload(),
      );
    } else {
      await restaurantServiceItemsService.create(
        props.restaurantId,
        servicePayload(),
      );
    }
    if (props.isMarketServiceGapContext) {
      hasCompletedMarketServiceGap.value = true;
    }
    closeForm();
    emit("changed");
    toast.success(t("settings.savedSuccess"));
    await loadServices();
  } catch (saveError) {
    error.value = resolveUserFacingError(saveError, t, {
      fallbackKey: "settings.serviceItems.saveFailed",
    }).message;
  } finally {
    isSaving.value = false;
  }
}

function loadServiceImportExample() {
  serviceImportError.value = "";
  serviceImportResult.value = null;
  serviceImportText.value = buildRestaurantServiceItemImportTemplate();
}

async function importServices() {
  if (!props.restaurantId) return;

  const parsed = serviceImportPreview.value;
  if (!parsed.items.length || parsed.errors.length) {
    serviceImportError.value =
      parsed.errors[0] ?? t("settings.serviceItems.importInvalid");
    return;
  }

  isImportingServices.value = true;
  serviceImportError.value = "";
  serviceImportResult.value = null;
  const text = serviceImportText.value;
  let created = 0;
  try {
    for (const item of parsed.items) {
      await restaurantServiceItemsService.create(props.restaurantId, item);
      created++;
    }
    serviceImportResult.value = parsed.items.length;
    hasCompletedMarketServiceGap.value = true;
    serviceImportText.value = "";
    showImport.value = false;
  } catch (importError) {
    if (created) serviceImportText.value = withoutRows(text, created);
    serviceImportError.value = resolveUserFacingError(importError, t, {
      fallbackKey: "settings.serviceItems.importFailed",
    }).message;
  } finally {
    isImportingServices.value = false;
  }
  emit("changed");
  await loadServices();
}

/** The CSV without its first `count` data rows, so a retry cannot repeat them. */
function withoutRows(text: string, count: number) {
  const [header, ...data] = Papa.parse<string[]>(text, {
    skipEmptyLines: "greedy",
  }).data;
  return Papa.unparse([header, ...data.slice(count)], { newline: "\n" });
}

function returnToMarketReadiness() {
  router.push({
    name: "PlatformMarkets",
    query: {
      ...(props.marketGapSlug ? { marketSlug: props.marketGapSlug } : {}),
      ...(props.marketGapAreaCity ? { areaCity: props.marketGapAreaCity } : {}),
      ...(props.marketGapAreaDistrict
        ? { areaDistrict: props.marketGapAreaDistrict }
        : {}),
    },
  });
}

function editService(service: RestaurantServiceItem) {
  error.value = null;
  showForm.value = true;
  editingServiceId.value = service.id;
  form.name = service.name;
  form.description = service.description ?? "";
  form.serviceType = service.serviceType;
  form.price =
    typeof service.priceCents === "number"
      ? centsToMajor(service.priceCents)
      : undefined;
  form.priceLabel = service.priceLabel ?? "";
  form.durationMinutes = service.durationMinutes ?? undefined;
  form.paymentRequirement = service.paymentRequirement ?? "pay_at_venue";
  form.depositAmount =
    service.paymentRequirement === "deposit"
      ? centsToMajor(service.depositAmountCents ?? 0)
      : undefined;
  form.requiresBooking = service.requiresBooking;
  form.bookingUrl = service.bookingUrl ?? "";
  form.sortOrder = service.sortOrder;
  form.isActive = service.isActive;
  form.isPublic = service.isPublic;
  tagsText.value = service.tags?.join(", ") ?? "";
  openedState = formState();
}

async function deleteService(service: RestaurantServiceItem) {
  if (!props.restaurantId) return;
  const confirmed = await confirm({
    type: "danger",
    title: t("settings.serviceItems.deleteTitle"),
    message: t("settings.serviceItems.deleteMessage", { name: service.name }),
    confirmLabel: t("common.delete"),
  });
  if (!confirmed) return;

  error.value = null;
  const restaurantId = props.restaurantId;
  await rows.run(service.id, async () => {
    try {
      await rows.track(() =>
        restaurantServiceItemsService.remove(restaurantId, service.id),
      );
      services.value = services.value.filter((item) => item.id !== service.id);
      emit("changed");
      toast.success(t("settings.serviceItems.deleted"));
    } catch (deleteError) {
      error.value = resolveUserFacingError(deleteError, t, {
        fallbackKey: "settings.serviceItems.deleteFailed",
      }).message;
    }
  });
}

function paymentRequirementLabel(service: RestaurantServiceItem) {
  const requirement = service.paymentRequirement ?? "pay_at_venue";
  if (requirement === "deposit") {
    return t("settings.serviceItems.depositOf", {
      amount: formatCents(service.depositAmountCents ?? 0),
    });
  }
  return t(`settings.serviceItems.payments.${requirement}`);
}

function servicePriceLabel(service: RestaurantServiceItem) {
  if (service.priceLabel) return service.priceLabel;
  if (typeof service.priceCents === "number") {
    return formatCents(service.priceCents);
  }
  return "";
}

onMounted(loadServices);

watch(
  () => props.restaurantId,
  () => {
    resetForm();
    resetServiceImport();
    hasCompletedMarketServiceGap.value = false;
    loadServices();
  },
);
</script>
