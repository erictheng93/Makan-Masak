<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useToast } from "vue-toastification";
import {
  MapIcon,
  PlusIcon,
  PencilSquareIcon,
  TrashIcon,
} from "@heroicons/vue/24/outline";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import MarketFormDialog from "@/components/markets/MarketFormDialog.vue";
import MarketVendorsDialog from "@/components/markets/MarketVendorsDialog.vue";
import { marketsApi } from "@/services/api";
import type { Market, MarketJoinRequest } from "@/types";
import { useI18n } from "@/i18n";

const { t } = useI18n();
const toast = useToast();
const { confirm } = useConfirmModal();
const markets = ref<Market[]>([]);
const joinRequests = ref<MarketJoinRequest[]>([]);
const loading = ref(false);
const loadFailed = ref(false);
const loadingJoinRequests = ref(false);
const joinFailed = ref(false);
const reviewingRequestId = ref<number | null>(null);
const cityFilter = ref("台中市");
const districtFilter = ref("");
const formOpen = ref(false);
const editing = ref<Market | null>(null);
const vendorMarket = ref<Market | null>(null);
const requestStallNumber = ref<Record<number, string>>({});
const requestIsPrimary = ref<Record<number, boolean>>({});

function openForm(market: Market | null) {
  editing.value = market;
  formOpen.value = true;
}

async function loadMarkets() {
  loading.value = true;
  loadFailed.value = false;
  try {
    const response = await marketsApi.list({
      city: cityFilter.value || undefined,
      district: districtFilter.value || undefined,
      limit: 50,
    });
    markets.value = response.markets;
  } catch {
    loadFailed.value = true;
  } finally {
    loading.value = false;
  }
}

async function loadJoinRequests() {
  loadingJoinRequests.value = true;
  joinFailed.value = false;
  try {
    joinRequests.value = await marketsApi.listJoinRequests({
      status: "pending",
    });
  } catch {
    joinFailed.value = true;
  } finally {
    loadingJoinRequests.value = false;
  }
}

async function onSaved() {
  formOpen.value = false;
  await loadMarkets();
}

async function deleteMarket(market: Market) {
  const confirmed = await confirm({
    title: t("markets.delete.title", { name: market.name }),
    message: t("markets.delete.message"),
    confirmLabel: t("markets.delete.confirm"),
  });
  if (!confirmed) return;
  await marketsApi.delete(market.id);
  toast.success(t("markets.toast.deleted"));
  await loadMarkets();
}

async function approveJoinRequest(request: MarketJoinRequest) {
  reviewingRequestId.value = request.id;
  try {
    await marketsApi.approveJoinRequest(request.id, {
      stallNumber: requestStallNumber.value[request.id]?.trim() || null,
      isPrimary: requestIsPrimary.value[request.id] ?? false,
    });
    toast.success(t("markets.toast.requestApproved"));
    delete requestStallNumber.value[request.id];
    delete requestIsPrimary.value[request.id];
    await Promise.all([loadMarkets(), loadJoinRequests()]);
  } finally {
    reviewingRequestId.value = null;
  }
}

async function rejectJoinRequest(request: MarketJoinRequest) {
  reviewingRequestId.value = request.id;
  try {
    await marketsApi.rejectJoinRequest(request.id);
    toast.success(t("markets.toast.requestRejected"));
    delete requestStallNumber.value[request.id];
    delete requestIsPrimary.value[request.id];
    await loadJoinRequests();
  } finally {
    reviewingRequestId.value = null;
  }
}

onMounted(() => Promise.all([loadMarkets(), loadJoinRequests()]));
</script>

<template>
  <div class="ui-page" data-testid="management-markets-page">
    <header class="ui-page-heading">
      <h1>{{ t("nav.markets") }}</h1>
      <button
        type="button"
        class="btn-primary"
        data-testid="management-market-create"
        @click="openForm(null)"
      >
        <PlusIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("markets.create") }}
      </button>
      <p>{{ t("markets.subtitle") }}</p>
    </header>

    <section v-if="joinRequests.length || joinFailed" class="ui-panel">
      <h2 class="p-4 text-base font-semibold">
        {{ t("markets.requests.title") }}
      </h2>
      <div
        v-if="joinFailed"
        class="flex flex-wrap items-center justify-between gap-3 px-4 pb-4"
        role="alert"
      >
        <p class="text-sm">{{ t("common.loadFailed") }}</p>
        <button type="button" class="btn-secondary" @click="loadJoinRequests">
          {{ t("common.retry") }}
        </button>
      </div>
      <ul class="divide-y divide-ios-separator border-t border-ios-separator">
        <li
          v-for="request in joinRequests"
          :key="request.id"
          class="space-y-3 p-4"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <h3 class="text-sm font-semibold">
                {{ request.restaurant.name }}
              </h3>
              <p class="text-xs text-ios-secondary">
                {{ request.market.name }} · {{ request.market.city }}
                {{ request.market.district }}
              </p>
            </div>
            <span class="badge badge-warning">
              {{ t("markets.requests.pending") }}
            </span>
          </div>
          <p v-if="request.message" class="text-sm">{{ request.message }}</p>
          <div class="flex flex-wrap items-center gap-3">
            <input
              v-model="requestStallNumber[request.id]"
              class="w-32"
              :placeholder="t('markets.stallNumber')"
              :aria-label="t('markets.stallNumber')"
              :disabled="reviewingRequestId === request.id"
            />
            <label class="flex min-h-11 items-center gap-2 text-sm">
              <input
                v-model="requestIsPrimary[request.id]"
                type="checkbox"
                :disabled="reviewingRequestId === request.id"
              />
              {{ t("markets.primary") }}
            </label>
            <div class="ml-auto flex gap-2">
              <button
                type="button"
                class="btn-ghost text-ios-red"
                :disabled="reviewingRequestId === request.id"
                @click="rejectJoinRequest(request)"
              >
                {{ t("markets.requests.reject") }}
              </button>
              <button
                type="button"
                class="btn-secondary"
                :disabled="reviewingRequestId === request.id"
                @click="approveJoinRequest(request)"
              >
                {{
                  reviewingRequestId === request.id
                    ? t("common.processing")
                    : t("markets.requests.approve")
                }}
              </button>
            </div>
          </div>
        </li>
      </ul>
    </section>

    <section class="ui-panel">
      <form class="ui-toolbar p-4" @submit.prevent="loadMarkets">
        <input
          v-model="cityFilter"
          type="search"
          class="min-w-0 flex-1"
          :placeholder="t('markets.field.city')"
          :aria-label="t('markets.field.city')"
        />
        <input
          v-model="districtFilter"
          type="search"
          class="min-w-0 flex-1"
          :placeholder="t('markets.field.district')"
          :aria-label="t('markets.field.district')"
        />
        <button type="submit" class="btn-secondary" :disabled="loading">
          {{ t("markets.applyFilters") }}
        </button>
      </form>

      <div
        v-if="loading && !markets.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 4" :key="n" class="ui-skeleton h-14" />
      </div>
      <div v-else-if="loadFailed" class="ui-empty-state" role="alert">
        <h2>{{ t("common.loadFailed") }}</h2>
        <button type="button" class="btn-secondary mt-2" @click="loadMarkets">
          {{ t("common.retry") }}
        </button>
      </div>
      <div v-else-if="!markets.length" class="ui-empty-state">
        <MapIcon aria-hidden="true" />
        <h2>{{ t("markets.empty.title") }}</h2>
        <p>{{ t("markets.empty.hint") }}</p>
        <button
          v-if="cityFilter || districtFilter"
          type="button"
          class="btn-secondary mt-2"
          @click="
            cityFilter = districtFilter = '';
            loadMarkets();
          "
        >
          {{ t("common.clearFilters") }}
        </button>
      </div>
      <ul
        v-else
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="market in markets"
          :key="market.id"
          class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3"
        >
          <div class="min-w-0">
            <p class="text-sm font-medium">{{ market.name }}</p>
            <p class="text-xs text-ios-secondary">
              {{ t(`markets.type.${market.type}`) }} · {{ market.city }}
              {{ market.district }} · /{{ market.slug }}
            </p>
          </div>
          <div class="ml-auto flex items-center gap-1">
            <button
              type="button"
              class="btn-secondary btn-sm"
              :data-testid="`management-market-vendors-${market.id}`"
              @click="vendorMarket = market"
            >
              {{ t("markets.vendors.manage") }}
            </button>
            <button
              type="button"
              class="btn-ghost btn-icon"
              :data-testid="`management-market-edit-${market.id}`"
              :aria-label="t('markets.edit', { name: market.name })"
              :title="t('markets.edit', { name: market.name })"
              @click="openForm(market)"
            >
              <PencilSquareIcon class="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="btn-ghost btn-icon text-ios-red"
              :data-testid="`management-market-delete-${market.id}`"
              :aria-label="t('markets.delete.title', { name: market.name })"
              :title="t('markets.delete.title', { name: market.name })"
              @click="deleteMarket(market)"
            >
              <TrashIcon class="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </li>
      </ul>
    </section>

    <MarketFormDialog
      :open="formOpen"
      :market="editing"
      @close="formOpen = false"
      @saved="onSaved"
    />
    <MarketVendorsDialog
      :market="vendorMarket"
      @close="vendorMarket = null"
      @changed="loadMarkets"
    />
  </div>
</template>
