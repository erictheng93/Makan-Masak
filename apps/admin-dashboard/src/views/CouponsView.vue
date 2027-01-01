<template>
  <div v-if="hasCouponsModule" class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("coupons.title") }}</h1>
      <button
        type="button"
        class="btn-primary"
        data-testid="open-create-coupon"
        @click="showCreateModal = true"
      >
        <PlusIcon class="h-4 w-4" aria-hidden="true" />
        {{ t("coupons.create") }}
      </button>
      <p>{{ t("coupons.subtitle") }}</p>
    </header>

    <dl class="ui-stat-strip">
      <div class="ui-stat">
        <dt>{{ t("coupons.stats.total") }}</dt>
        <dd class="ui-stat-value">{{ stats.total }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("coupons.stats.used") }}</dt>
        <dd class="ui-stat-value">{{ stats.totalUsed }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("coupons.stats.active") }}</dt>
        <dd class="ui-stat-value">{{ stats.active }}</dd>
      </div>
      <div class="ui-stat">
        <dt>{{ t("coupons.stats.totalSavings") }}</dt>
        <dd class="ui-stat-value">{{ formatPrice(stats.totalSavings) }}</dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="relative min-w-60 flex-1">
          <MagnifyingGlassIcon
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            v-model="filters.search"
            type="search"
            :placeholder="t('coupons.filters.searchPlaceholder')"
            :aria-label="t('coupons.filters.search')"
            class="w-full pl-10"
          />
        </div>
        <select
          v-model="filters.status"
          :aria-label="t('coupons.filters.status')"
        >
          <option value="">{{ t("coupons.filters.allStatus") }}</option>
          <option
            v-for="status in FILTER_STATUSES"
            :key="status"
            :value="status"
          >
            {{ t(`coupons.filters.${status}`) }}
          </option>
        </select>
        <select
          v-model="filters.discountType"
          :aria-label="t('coupons.filters.discountType')"
        >
          <option value="">{{ t("coupons.filters.allTypes") }}</option>
          <option value="percentage">
            {{ t("coupons.filters.percentage") }}
          </option>
          <option value="fixed">{{ t("coupons.filters.fixed") }}</option>
        </select>
      </div>

      <LoadError
        v-if="loadError"
        :title="t('coupons.messages.fetchFailed')"
        @retry="fetchCoupons"
      />

      <div
        v-else-if="isLoading && !coupons.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-12" />
      </div>

      <div v-else-if="!coupons.length" class="ui-empty-state">
        <TicketIcon aria-hidden="true" />
        <template v-if="hasFilters">
          <h2>{{ t("coupons.empty.filteredTitle") }}</h2>
          <button
            type="button"
            class="btn-secondary mt-2"
            @click="resetFilters"
          >
            {{ t("coupons.filters.reset") }}
          </button>
        </template>
        <template v-else>
          <h2>{{ t("coupons.empty.title") }}</h2>
          <p>{{ t("coupons.empty.description") }}</p>
        </template>
      </div>

      <ul
        v-else-if="compact"
        class="divide-y divide-ios-separator border-t border-ios-separator transition-opacity"
        :class="isLoading && 'opacity-60'"
        :aria-busy="isLoading"
        data-testid="coupon-cards"
      >
        <li
          v-for="coupon in coupons"
          :key="coupon.id"
          class="p-4 text-sm"
          data-testid="coupon-card"
        >
          <div class="flex items-center justify-between gap-3">
            <p class="min-w-0 truncate font-semibold">{{ coupon.name }}</p>
            <span :class="couponStatusBadge(getCouponStatus(coupon))">
              {{ getCouponStatusText(coupon) }}
            </span>
          </div>
          <div class="flex items-baseline justify-between gap-3">
            <p class="min-w-0 truncate text-ios-secondary">{{ coupon.code }}</p>
            <p class="font-semibold tabular-nums">{{ discountText(coupon) }}</p>
          </div>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("coupons.table.usage") }} {{ usageText(coupon) }} ·
            {{ formatDate(coupon.validFrom) }}
            {{
              t("coupons.table.validTo", { date: formatDate(coupon.validTo) })
            }}
          </p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="statsPending === coupon.id"
              :aria-busy="statsPending === coupon.id"
              @click="viewCouponStats(coupon)"
            >
              {{
                statsPending === coupon.id
                  ? t("common.loading")
                  : t("coupons.actions.stats")
              }}
            </button>
            <button
              type="button"
              class="btn-secondary btn-sm"
              @click="editCoupon(coupon)"
            >
              {{ t("coupons.actions.edit") }}
            </button>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :data-testid="`distribute-coupon-card-${coupon.id}`"
              @click="distributeCoupon(coupon)"
            >
              {{ t("coupons.actions.distribute") }}
            </button>
            <button
              type="button"
              class="btn-secondary btn-sm"
              :disabled="rows.isPending(coupon.id)"
              @click="setCouponActive(coupon, !coupon.isActive)"
            >
              {{ toggleText(coupon) }}
            </button>
            <button
              v-if="isAdmin"
              type="button"
              class="btn-secondary btn-sm text-ios-red"
              :disabled="
                rows.isPending(coupon.id) || deleteAction.pending.value
              "
              @click="deleteCoupon(coupon)"
            >
              {{ t("coupons.actions.delete") }}
            </button>
          </div>
        </li>
      </ul>

      <div
        v-else
        class="ui-table-scroll transition-opacity"
        :class="isLoading && 'opacity-60'"
        :aria-busy="isLoading"
      >
        <table>
          <thead>
            <tr>
              <th>{{ t("coupons.table.couponInfo") }}</th>
              <th>{{ t("coupons.table.discount") }}</th>
              <th class="text-end">{{ t("coupons.table.usage") }}</th>
              <th>{{ t("coupons.table.validity") }}</th>
              <th>{{ t("coupons.table.status") }}</th>
              <th>
                <span class="sr-only">{{ t("coupons.table.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="coupon in coupons" :key="coupon.id">
              <td class="max-w-64">
                <p class="font-medium">{{ coupon.name }}</p>
                <p class="text-ios-secondary">{{ coupon.code }}</p>
                <p
                  v-if="coupon.description"
                  class="truncate text-xs text-ios-secondary"
                  :title="coupon.description"
                >
                  {{ coupon.description }}
                </p>
              </td>
              <td class="whitespace-nowrap">
                <p class="font-medium">{{ discountText(coupon) }}</p>
                <p
                  v-if="
                    coupon.discountType === 'percentage' &&
                    coupon.maxDiscountAmount
                  "
                  class="text-xs text-ios-secondary"
                >
                  {{
                    t("coupons.table.maxDiscount", {
                      amount: formatPrice(coupon.maxDiscountAmount),
                    })
                  }}
                </p>
                <p
                  v-if="coupon.minOrderAmount > 0"
                  class="text-xs text-ios-secondary"
                >
                  {{
                    t("coupons.table.minOrder", {
                      amount: formatPrice(coupon.minOrderAmount),
                    })
                  }}
                </p>
              </td>
              <td class="whitespace-nowrap text-end">
                {{ usageText(coupon) }}
              </td>
              <td class="whitespace-nowrap">
                <p>{{ formatDate(coupon.validFrom) }}</p>
                <p class="text-ios-secondary">
                  {{
                    t("coupons.table.validTo", {
                      date: formatDate(coupon.validTo),
                    })
                  }}
                </p>
              </td>
              <td>
                <span :class="couponStatusBadge(getCouponStatus(coupon))">
                  {{ getCouponStatusText(coupon) }}
                </span>
              </td>
              <td>
                <div class="flex items-center justify-end">
                  <button
                    type="button"
                    class="btn-ghost btn-sm"
                    :disabled="statsPending === coupon.id"
                    :aria-busy="statsPending === coupon.id"
                    @click="viewCouponStats(coupon)"
                  >
                    {{
                      statsPending === coupon.id
                        ? t("common.loading")
                        : t("coupons.actions.stats")
                    }}
                  </button>
                  <button
                    type="button"
                    class="btn-ghost btn-sm"
                    @click="editCoupon(coupon)"
                  >
                    {{ t("coupons.actions.edit") }}
                  </button>
                  <button
                    type="button"
                    class="btn-ghost btn-sm"
                    :data-testid="`distribute-coupon-${coupon.id}`"
                    @click="distributeCoupon(coupon)"
                  >
                    {{ t("coupons.actions.distribute") }}
                  </button>
                  <button
                    type="button"
                    class="btn-ghost btn-sm"
                    :disabled="rows.isPending(coupon.id)"
                    @click="setCouponActive(coupon, !coupon.isActive)"
                  >
                    {{ toggleText(coupon) }}
                  </button>
                  <button
                    v-if="isAdmin"
                    type="button"
                    class="btn-ghost btn-sm text-ios-red"
                    :disabled="
                      rows.isPending(coupon.id) || deleteAction.pending.value
                    "
                    @click="deleteCoupon(coupon)"
                  >
                    {{ t("coupons.actions.delete") }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ListPagination
        class="border-t border-ios-separator"
        :page="currentPage"
        :pages="totalPages"
        :total="totalCoupons"
        test-id="coupons"
        @change="currentPage = $event"
      />
    </section>

    <Suspense v-if="showCreateModal">
      <CouponFormModal
        :coupon="editingCoupon || undefined"
        :restaurant-id="
          (editingCoupon
            ? editingCoupon.restaurantId
            : authStore.restaurantId) ?? undefined
        "
        :restaurant-name="authStore.selectedRestaurantName ?? undefined"
        :can-choose-scope="isAdmin"
        :saving="saveAction.pending.value"
        @close="closeModal"
        @save="handleSaveCoupon"
      />
    </Suspense>

    <Suspense v-if="showDistributeModal && distributingCoupon">
      <CouponDistributeModal
        :coupon="distributingCoupon"
        @close="closeDistributeModal"
        @distributed="fetchStats"
      />
    </Suspense>

    <Suspense v-if="showStatsModal && selectedCoupon">
      <CouponStatsModal
        :coupon="selectedCoupon"
        :stats="couponStats"
        @close="showStatsModal = false"
      />
    </Suspense>
  </div>

  <div v-else-if="!moduleAccess.isLoaded" class="ui-page">
    <div
      class="ui-skeleton h-32"
      role="status"
      :aria-label="t('common.loading')"
    />
  </div>

  <div v-else class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("coupons.title") }}</h1>
    </header>
    <section class="ui-panel ui-empty-state">
      <TicketIcon aria-hidden="true" />
      <h2>{{ t("coupons.moduleUnavailable.title") }}</h2>
      <p>{{ t("coupons.moduleUnavailable.description") }}</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from "vue";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import { parseApiError, useAsyncAction } from "@/composables/useAsyncAction";
import { useRowWrites } from "@/composables/useRowWrites";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useUndoToast } from "@/composables/useUndoToast";
import { useCurrency } from "@/composables/useCurrency";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { api } from "@/services/api";
import {
  PlusIcon,
  TicketIcon,
  MagnifyingGlassIcon,
} from "@heroicons/vue/24/outline";
import ListPagination from "@/components/common/ListPagination.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import {
  couponStatusBadge,
  getCouponStatus,
  paidUseCount,
} from "@/utils/couponStatus";

// Components
import { useAsyncModals } from "@/composables/useAsyncModals";
import { useAuthStore } from "@/stores/auth";
import { useModuleAccessStore } from "@makanmasak/shared/stores/moduleAccess";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { extractApiErrorCode, markErrorHandled } from "@/utils/errorHandler";

const { t } = useI18n();
const { formatPrice } = useCurrency();
const { formatDate } = useDateFormatter();
const authStore = useAuthStore();
const isAdmin = computed(() => authStore.user?.role === 0);

// The sidebar entry is behind <ModuleGate module="coupons">, but the route only
// declared `roles`. A bookmarked /dashboard/coupons therefore rendered the full
// shell on a plan without the module and answered with a generic
// "failed to fetch coupons" toast, which explains nothing.
const moduleAccess = useModuleAccessStore();
const hasCouponsModule = computed(
  () => moduleAccess.effectiveModules?.coupons === true,
);

// 異步加載 Modal 組件
const { CouponFormModal, CouponStatsModal, CouponDistributeModal } =
  useAsyncModals();

// Types
import type {
  Coupon,
  CouponsSummary,
  CouponDetailStats,
} from "@makanmasak/shared-types";

// Reactive state
const showCreateModal = ref(false);
const showStatsModal = ref(false);
const showDistributeModal = ref(false);
const distributingCoupon = ref<Coupon | null>(null);
const editingCoupon = ref<Coupon | null>(null);
const selectedCoupon = ref<Coupon | null>(null);
const couponStats = ref<CouponDetailStats | null>(null);
const currentPage = ref(1);
const pageSize = 20;

const filters = ref({
  search: "",
  status: "",
  discountType: "",
});

const compact = useIsCompactViewport();
const stats = ref<CouponsSummary>({
  total: 0,
  active: 0,
  totalUsed: 0,
  totalSavings: 0,
});

// API calls
const toast = useToast();
const couponsData = ref<{
  data: Coupon[];
  pagination: { total: number };
} | null>(null);
const isLoading = ref(false);
const loadError = ref(false);
const { confirm: confirmModal } = useConfirmModal();
const FILTER_STATUSES = ["active", "expired", "exhausted", "inactive"];

// One status write per coupon; list reads wait for writes so rows stay put.
const rows = useRowWrites<Coupon["id"]>();
let latestFetch = 0;

// Fetch coupons function
const fetchCoupons = async () => {
  const request = ++latestFetch;
  isLoading.value = true;
  loadError.value = false;
  try {
    const params: Record<string, string> = {
      page: currentPage.value.toString(),
      limit: pageSize.toString(),
    };
    if (filters.value.search) params.search = filters.value.search;
    if (filters.value.status) params.status = filters.value.status;
    if (filters.value.discountType)
      params.discountType = filters.value.discountType;

    const response = await rows.read(() => api.get("/coupons", params));
    if (request !== latestFetch) return;
    const body = response.data as {
      success: boolean;
      data: Coupon[];
      pagination: { total: number };
    };
    couponsData.value = {
      data: body.data,
      pagination: body.pagination,
    };
  } catch (error) {
    markErrorHandled(error); // shown by LoadError
    if (request !== latestFetch) return;
    loadError.value = true;
    console.error("Failed to fetch coupons:", error);
  } finally {
    if (request === latestFetch) isLoading.value = false;
  }
};

// Computed properties
const coupons = computed(() => couponsData.value?.data || []);
const totalCoupons = computed(() => couponsData.value?.pagination?.total || 0);
const totalPages = computed(() => Math.ceil(totalCoupons.value / pageSize));
const hasFilters = computed(() =>
  Object.values(filters.value).some((value) => value !== ""),
);

const getCouponStatusText = (coupon: Coupon) =>
  t(`coupons.status.${getCouponStatus(coupon)}`);
const discountText = (coupon: Coupon) =>
  coupon.discountType === "percentage"
    ? `${coupon.discountValue}%`
    : formatPrice(coupon.discountValue);
const usageText = (coupon: Coupon) =>
  `${paidUseCount(coupon)} / ${coupon.usageLimit || t("coupons.table.unlimited")}`;
const toggleText = (coupon: Coupon) => {
  if (rows.isPending(coupon.id)) return t("common.saving");
  return coupon.isActive
    ? t("coupons.actions.deactivate")
    : t("coupons.actions.activate");
};

const resetFilters = () => {
  filters.value = {
    search: "",
    status: "",
    discountType: "",
  };
  currentPage.value = 1;
};

const editCoupon = (coupon: Coupon) => {
  editingCoupon.value = coupon ? { ...coupon } : null;
  showCreateModal.value = true;
};

const closeModal = () => {
  showCreateModal.value = false;
  editingCoupon.value = null;
};

// Patch the row from what the write returned; the list is only re-read when
// a new coupon's place in it depends on the server (page, filters, order).
const patchCoupon = (id: Coupon["id"], patch: Partial<Coupon>) => {
  if (!couponsData.value) return;
  couponsData.value = {
    ...couponsData.value,
    data: couponsData.value.data.map((c) =>
      c.id === id ? { ...c, ...patch } : c,
    ),
  };
};

// Show a new coupon from the reply when it belongs on the page being read;
// the list is newest first.
const insertCoupon = (coupon: Coupon | undefined) => {
  if (!coupon?.id || !couponsData.value || currentPage.value !== 1) return;
  const { search, status, discountType } = filters.value;
  const needle = search.toLowerCase();
  if (status && status !== getCouponStatus(coupon)) return;
  if (discountType && discountType !== coupon.discountType) return;
  if (
    needle &&
    !coupon.name.toLowerCase().includes(needle) &&
    !coupon.code.toLowerCase().includes(needle)
  )
    return;
  const others = couponsData.value.data.filter((c) => c.id !== coupon.id);
  couponsData.value = {
    data: [coupon, ...others].slice(0, pageSize),
    pagination: { total: couponsData.value.pagination.total + 1 },
  };
};

const undoToast = useUndoToast();

const saveAction = useAsyncAction(
  async (couponData: Record<string, unknown>) => {
    const editing = editingCoupon.value;
    try {
      if (editing) {
        const res = await rows.track(() =>
          api.put<Coupon>(`/coupons/${editing.id}`, couponData),
        );
        const updated = res?.data?.data;
        if (updated?.id === editing.id) patchCoupon(editing.id, updated);
        else void fetchCoupons();
      } else {
        const res = await rows.track(() =>
          api.post<Coupon>("/coupons", couponData),
        );
        insertCoupon(res?.data?.data);
        void fetchCoupons(); // the server settles page and order
      }
    } catch (error) {
      if (extractApiErrorCode(error) !== "COUPON_CODE_EXISTS") throw error;
      toast.error(t("coupons.messages.codeExists"));
      return false;
    }
    void fetchStats(); // summary only; never blocks the row
    return true;
  },
);

const handleSaveCoupon = async (couponData: Record<string, unknown>) => {
  const editing = editingCoupon.value !== null;
  if (!(await saveAction.run(couponData))) return;
  toast.success(
    t(
      editing
        ? "coupons.messages.updateSuccess"
        : "coupons.messages.createSuccess",
    ),
  );
  closeModal();
};

const distributeCoupon = (coupon: Coupon) => {
  distributingCoupon.value = coupon;
  showDistributeModal.value = true;
};

const closeDistributeModal = () => {
  showDistributeModal.value = false;
  distributingCoupon.value = null;
};

const statsPending = ref<Coupon["id"] | null>(null);
const viewCouponStats = async (coupon: Coupon) => {
  try {
    statsPending.value = coupon.id;
    const response = await api.get<{
      coupon: Coupon;
      stats: CouponDetailStats;
    }>(`/coupons/${coupon.id}/stats`);
    selectedCoupon.value = coupon;
    couponStats.value = response.data.data?.stats ?? null;
    showStatsModal.value = true;
  } catch {
    toast.error(t("coupons.messages.statsFailed"));
  } finally {
    statsPending.value = null;
  }
};

// Optimistic and reversible, so no confirmation: flip at once, flip back on
// failure, offer Undo on success.
const setCouponActive = (coupon: Coupon, isActive: boolean) =>
  rows.run(coupon.id, async () => {
    const find = () => couponsData.value?.data.find((c) => c.id === coupon.id);
    const before = find()?.isActive ?? !isActive;
    patchCoupon(coupon.id, { isActive });
    try {
      const res = await rows.track(() =>
        isActive
          ? api.put<Coupon>(`/coupons/${coupon.id}`, { isActive: true })
          : api.post<Coupon>(`/coupons/${coupon.id}/deactivate`),
      );
      const updated = res?.data?.data;
      if (updated?.id === coupon.id) patchCoupon(coupon.id, updated);
    } catch (error) {
      if (find()?.isActive === isActive) {
        patchCoupon(coupon.id, { isActive: before });
      }
      markErrorHandled(error);
      toast.error(parseApiError(error).message ?? t("errors.saveFailed"));
      return;
    }
    void fetchStats();
    undoToast(
      t(
        isActive
          ? "coupons.messages.activateSuccess"
          : "coupons.messages.deactivateSuccess",
      ),
      () => void setCouponActive(coupon, !isActive),
    );
  });

const deleteAction = useAsyncAction(
  async (id: Coupon["id"]) => {
    await rows.track(() => api.delete(`/coupons/${id}`));
    if (couponsData.value) {
      const data = couponsData.value.data.filter((c) => c.id !== id);
      const total = Math.max(0, couponsData.value.pagination.total - 1);
      couponsData.value = { data, pagination: { total } };
      // Other pages exist: pull the next rows up behind the ones shown.
      const lastPage = Math.max(1, Math.ceil(total / pageSize));
      if (currentPage.value > lastPage) currentPage.value = lastPage;
      else if (data.length === 0 || total > data.length) void fetchCoupons();
    }
    void fetchStats();
    return true;
  },
  {
    success: t("coupons.messages.deleteSuccess"),
    fallbackError: t("coupons.messages.deleteFailed"),
  },
);

const deleteCoupon = async (coupon: Coupon) => {
  const confirmed = await confirmModal({
    type: "danger",
    title: t("coupons.messages.deleteConfirmTitle"),
    message: t("coupons.messages.deleteConfirm", { name: coupon.name }),
    confirmLabel: t("common.delete"),
  });
  if (confirmed) await deleteAction.run(coupon.id);
};

// Initialize data and watchers.
// main.ts kicks the module fetch off, so `isLoaded` is usually still false at
// mount; requesting the list before it answers is what produced the misleading
// "failed to fetch coupons" toast on a plan without the module. The watcher
// lives inside onMounted because an immediate one would run during setup,
// before these fetchers are initialised.
let initialFetchStarted = false;
onMounted(() => {
  watch(
    () => moduleAccess.isLoaded && hasCouponsModule.value,
    (ready) => {
      if (!ready || initialFetchStarted) return;
      initialFetchStarted = true;
      fetchCoupons();
      fetchStats();
    },
    { immediate: true },
  );
});

// Instant fetch for page changes and dropdown filter changes
watch(
  [currentPage, () => filters.value.status, () => filters.value.discountType],
  ([, status, discountType], [, previousStatus, previousDiscountType]) => {
    if (status !== previousStatus || discountType !== previousDiscountType) {
      if (currentPage.value !== 1) {
        currentPage.value = 1;
        return;
      }
    }
    void fetchCoupons();
  },
);

// Debounced fetch for search input (avoid firing on every keystroke)
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => filters.value.search,
  () => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      if (currentPage.value !== 1) {
        currentPage.value = 1;
      } else {
        void fetchCoupons();
      }
    }, 300);
  },
);
onUnmounted(() => {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
});

// Fetch summary stats from server
const fetchStats = async () => {
  try {
    const response = await api.get<CouponsSummary>("/coupons/stats/summary");
    if (response.data.data) {
      stats.value = response.data.data;
    }
  } catch {
    // Stats are non-critical — silently fall back to zeros
  }
};
</script>
