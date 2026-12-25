<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useToast } from "vue-toastification";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { marketsApi } from "@/services/api";
import type { CreateMarketRequest, Market } from "@/types";
import { useI18n } from "@/i18n";

const props = defineProps<{ open: boolean; market: Market | null }>();
const emit = defineEmits<{ close: []; saved: [] }>();

const { t, locale } = useI18n();
const toast = useToast();
const { confirm } = useConfirmModal();

const weekdays = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

// 2024-01-01 是星期一
const dayName = (index: number) =>
  new Intl.DateTimeFormat(locale.value, {
    weekday: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2024, 0, 1 + index)));

const MARKET_TYPES = [
  "night_market",
  "commercial_district",
  "food_court",
  "event_venue",
] as const;

type WeekdayKey = (typeof weekdays)[number];
type OpeningHoursDraft = Record<
  WeekdayKey,
  { open: string; close: string; closed: boolean }
>;

function defaultOpeningHours(): OpeningHoursDraft {
  return {
    monday: { open: "17:00", close: "23:00", closed: false },
    tuesday: { open: "17:00", close: "23:00", closed: false },
    wednesday: { open: "17:00", close: "23:00", closed: false },
    thursday: { open: "17:00", close: "23:00", closed: false },
    friday: { open: "17:00", close: "23:30", closed: false },
    saturday: { open: "16:00", close: "23:59", closed: false },
    sunday: { open: "16:00", close: "23:00", closed: false },
  };
}

const emptyForm = (): CreateMarketRequest => ({
  slug: "",
  name: "",
  type: "night_market",
  description: "",
  city: "台中市",
  district: "",
  address: "",
  latitude: 24.1477,
  longitude: 120.6736,
  openingHours: defaultOpeningHours(),
  bannerUrl: "",
  logoUrl: "",
  imageUrls: [],
  tags: [],
  isActive: true,
});

const form = reactive<CreateMarketRequest>(emptyForm());
const openingHoursDraft = reactive<OpeningHoursDraft>(defaultOpeningHours());
const tagsText = ref("");
const imageUrlsText = ref("");
const saving = ref(false);
let pristine = "";

const snapshot = () =>
  JSON.stringify([
    form,
    openingHoursDraft,
    tagsText.value,
    imageUrlsText.value,
  ]);
const title = computed(() =>
  props.market ? t("markets.form.editTitle") : t("markets.create"),
);

function setOpeningHoursDraft(openingHours?: Record<string, unknown> | null) {
  const defaults = defaultOpeningHours();
  for (const day of weekdays) {
    const value = openingHours?.[day] as
      | { open?: unknown; close?: unknown; closed?: unknown }
      | undefined;
    openingHoursDraft[day] = {
      open: typeof value?.open === "string" ? value.open : defaults[day].open,
      close:
        typeof value?.close === "string" ? value.close : defaults[day].close,
      closed:
        typeof value?.closed === "boolean"
          ? value.closed
          : defaults[day].closed,
    };
  }
}

function parseDelimitedList(value: string) {
  return value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function serializeOpeningHours() {
  return weekdays.reduce<
    Record<string, { open: string; close: string; closed?: boolean }>
  >((hours, day) => {
    const value = openingHoursDraft[day];
    hours[day] = {
      open: value.open,
      close: value.close,
      ...(value.closed ? { closed: true } : {}),
    };
    return hours;
  }, {});
}

function fill(market: Market | null) {
  Object.assign(form, emptyForm());
  if (market) {
    Object.assign(form, {
      slug: market.slug,
      name: market.name,
      type: market.type,
      description: market.description ?? "",
      city: market.city,
      district: market.district,
      address: market.address,
      latitude: market.latitude,
      longitude: market.longitude,
      openingHours: market.openingHours ?? null,
      bannerUrl: market.bannerUrl ?? "",
      logoUrl: market.logoUrl ?? "",
      imageUrls: market.imageUrls ?? [],
      tags: market.tags ?? [],
      isActive: market.isActive,
    });
  }
  tagsText.value = (market?.tags ?? []).join(", ");
  imageUrlsText.value = (market?.imageUrls ?? []).join("\n");
  setOpeningHoursDraft(market?.openingHours ?? null);
  pristine = snapshot();
}

watch(
  () => props.open,
  (open) => open && fill(props.market),
  { immediate: true },
);

async function dismiss() {
  if (saving.value) return;
  if (
    snapshot() !== pristine &&
    !(await confirm({
      type: "warning",
      title: t("markets.discard.title"),
      message: t("markets.discard.message"),
      confirmLabel: t("markets.discard.confirm"),
    }))
  )
    return;
  emit("close");
}

function normalizePayload(): CreateMarketRequest {
  return {
    ...form,
    description: form.description || null,
    bannerUrl: form.bannerUrl || null,
    logoUrl: form.logoUrl || null,
    imageUrls: parseDelimitedList(imageUrlsText.value),
    tags: parseDelimitedList(tagsText.value),
    openingHours: serializeOpeningHours(),
    latitude: Number(form.latitude),
    longitude: Number(form.longitude),
  };
}

async function saveMarket() {
  if (saving.value) return;
  saving.value = true;
  try {
    if (props.market) {
      await marketsApi.update(props.market.id, normalizePayload());
      toast.success(t("markets.toast.updated"));
    } else {
      await marketsApi.create(normalizePayload());
      toast.success(t("markets.toast.created"));
    }
    emit("saved");
  } catch {
    // The API interceptor already reported the failure; keep what was typed.
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="title"
    size="xl"
    form
    persistent
    @close="dismiss"
    @submit="saveMarket"
  >
    <p class="text-sm text-ios-secondary">{{ t("markets.form.publicHint") }}</p>

    <div class="mt-4 grid gap-x-8 gap-y-8 lg:grid-cols-2">
      <div class="min-w-0 space-y-8">
        <section>
          <h3 class="mb-3 text-base font-semibold">
            {{ t("markets.form.basics") }}
          </h3>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="min-w-0">
              <label for="market-name" class="label">
                {{ t("markets.field.name") }}
              </label>
              <input
                id="market-name"
                v-model="form.name"
                required
                autofocus
                class="input"
              />
            </div>
            <div class="min-w-0">
              <label for="market-type" class="label">
                {{ t("markets.field.type") }}
              </label>
              <select id="market-type" v-model="form.type" class="input">
                <option v-for="type in MARKET_TYPES" :key="type" :value="type">
                  {{ t(`markets.type.${type}`) }}
                </option>
              </select>
            </div>
            <div class="min-w-0 sm:col-span-2">
              <label for="market-slug" class="label">
                {{ t("markets.field.slug") }}
              </label>
              <input
                id="market-slug"
                v-model="form.slug"
                required
                class="input"
                autocapitalize="off"
                spellcheck="false"
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                aria-describedby="market-slug-hint"
              />
              <p id="market-slug-hint" class="mt-1 text-xs text-ios-secondary">
                {{ t("markets.field.slugHint") }}
              </p>
            </div>
          </div>
        </section>

        <section>
          <h3 class="mb-3 text-base font-semibold">
            {{ t("markets.form.location") }}
          </h3>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="min-w-0">
              <label for="market-city" class="label">
                {{ t("markets.field.city") }}
              </label>
              <input
                id="market-city"
                v-model="form.city"
                required
                class="input"
              />
            </div>
            <div class="min-w-0">
              <label for="market-district" class="label">
                {{ t("markets.field.district") }}
              </label>
              <input
                id="market-district"
                v-model="form.district"
                required
                class="input"
              />
            </div>
            <div class="min-w-0 sm:col-span-2">
              <label for="market-address" class="label">
                {{ t("markets.field.address") }}
              </label>
              <input
                id="market-address"
                v-model="form.address"
                required
                class="input"
              />
            </div>
            <div class="min-w-0">
              <label for="market-latitude" class="label">
                {{ t("markets.field.latitude") }}
              </label>
              <input
                id="market-latitude"
                v-model.number="form.latitude"
                required
                type="number"
                step="0.000001"
                inputmode="decimal"
                class="input"
              />
            </div>
            <div class="min-w-0">
              <label for="market-longitude" class="label">
                {{ t("markets.field.longitude") }}
              </label>
              <input
                id="market-longitude"
                v-model.number="form.longitude"
                required
                type="number"
                step="0.000001"
                inputmode="decimal"
                class="input"
              />
            </div>
          </div>
        </section>
      </div>

      <div class="min-w-0 space-y-8">
        <fieldset>
          <legend class="mb-1 text-base font-semibold">
            {{ t("markets.form.hours") }}
          </legend>
          <div
            v-for="(day, index) in weekdays"
            :key="day"
            class="grid grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 py-1"
          >
            <span class="text-sm">{{ dayName(index) }}</span>
            <input
              v-model="openingHoursDraft[day].open"
              type="time"
              class="min-w-0 px-2"
              :disabled="openingHoursDraft[day].closed"
              :aria-label="`${dayName(index)} ${t('markets.form.opens')}`"
            />
            <input
              v-model="openingHoursDraft[day].close"
              type="time"
              class="min-w-0 px-2"
              :disabled="openingHoursDraft[day].closed"
              :aria-label="`${dayName(index)} ${t('markets.form.closes')}`"
            />
            <label class="flex min-h-11 items-center gap-1.5 text-sm">
              <input v-model="openingHoursDraft[day].closed" type="checkbox" />
              {{ t("markets.form.closed") }}
            </label>
          </div>
        </fieldset>

        <section class="space-y-4">
          <h3 class="text-base font-semibold">
            {{ t("markets.form.presentation") }}
          </h3>
          <div>
            <label for="market-description" class="label">
              {{ t("markets.field.description") }}
            </label>
            <textarea
              id="market-description"
              v-model="form.description"
              class="input min-h-24"
            />
          </div>
          <div>
            <label for="market-tags" class="label">
              {{ t("markets.field.tags") }}
            </label>
            <input id="market-tags" v-model="tagsText" class="input" />
          </div>
          <div>
            <label for="market-bannerUrl" class="label">
              {{ t("markets.field.bannerUrl") }}
            </label>
            <input
              id="market-bannerUrl"
              v-model="form.bannerUrl"
              inputmode="url"
              class="input"
            />
          </div>
          <div>
            <label for="market-logoUrl" class="label">
              {{ t("markets.field.logoUrl") }}
            </label>
            <input
              id="market-logoUrl"
              v-model="form.logoUrl"
              inputmode="url"
              class="input"
            />
          </div>
          <div>
            <label for="market-imageUrls" class="label">
              {{ t("markets.field.imageUrls") }}
            </label>
            <textarea
              id="market-imageUrls"
              v-model="imageUrlsText"
              class="input min-h-24"
            />
          </div>
        </section>
      </div>
    </div>

    <template #footer>
      <button type="button" class="btn-secondary" @click="dismiss">
        {{ t("common.cancel") }}
      </button>
      <button type="submit" class="btn-primary" :disabled="saving">
        {{ saving ? t("common.saving") : t("markets.form.save") }}
      </button>
    </template>
  </AppDialog>
</template>
