<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("pages.platformCustomers") }}</h1>
      <p>{{ t("platformCustomers.subtitle") }}</p>
    </header>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="relative min-w-60 flex-1">
          <MagnifyingGlassIcon
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            id="platform-customer-search"
            v-model="filters.search"
            type="search"
            :placeholder="t('platformCustomers.search.placeholder')"
            :aria-label="t('platformCustomers.search.label')"
            class="w-full pl-10"
            @input="debouncedReload"
          />
        </div>
        <select
          id="platform-customer-status"
          v-model="filters.status"
          :aria-label="t('platformCustomers.filters.status')"
          @change="reload"
        >
          <option value="">
            {{ t("platformCustomers.filters.statusOptions.all") }}
          </option>
          <option value="active">
            {{ t("platformCustomers.filters.statusOptions.active") }}
          </option>
          <option value="deleted">
            {{ t("platformCustomers.filters.statusOptions.deleted") }}
          </option>
        </select>
        <select
          id="platform-customer-sort"
          v-model="filters.sort"
          :aria-label="t('platformCustomers.filters.sort')"
          @change="reload"
        >
          <option v-for="sort in SORTS" :key="sort" :value="sort">
            {{ t(`platformCustomers.filters.sortOptions.${sort}`) }}
          </option>
        </select>
      </div>

      <div
        v-if="loadError"
        class="ui-empty-state"
        role="alert"
        data-testid="platform-customers-load-error"
      >
        <ExclamationTriangleIcon aria-hidden="true" />
        <h2>{{ t("platformCustomers.loadFailed") }}</h2>
        <button type="button" class="btn-secondary mt-2" @click="load">
          {{ t("common.retry") }}
        </button>
      </div>

      <div
        v-else-if="loading && !customers.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-12" />
      </div>

      <div v-else-if="!customers.length" class="ui-empty-state">
        <UsersIcon aria-hidden="true" />
        <template v-if="filters.search || filters.status">
          <h2>{{ t("platformCustomers.empty.filteredTitle") }}</h2>
          <button
            type="button"
            class="btn-secondary mt-2"
            @click="resetFilters"
          >
            {{ t("platformCustomers.filters.reset") }}
          </button>
        </template>
        <template v-else>
          <h2>{{ t("platformCustomers.empty.title") }}</h2>
          <p>{{ t("platformCustomers.empty.description") }}</p>
        </template>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="customer in customers"
          :key="customer.customerId"
          :data-testid="`platform-customer-row-${customer.customerId}`"
          :data-status="customer.status"
          class="p-4 text-sm"
        >
          <div class="flex items-center justify-between gap-3">
            <button
              type="button"
              class="ui-link min-w-0 truncate text-start"
              @click="openCustomer(customer)"
            >
              {{ customerName(customer) }}
            </button>
            <span :class="statusBadge(customer)">
              {{ t(`platformCustomers.status.${customer.status}`) }}
            </span>
          </div>
          <div class="flex items-baseline justify-between gap-3">
            <p class="min-w-0 truncate text-ios-secondary">
              {{ customer.maskedPhone ?? customer.maskedEmail ?? "—" }}
            </p>
            <span class="font-semibold tabular-nums">
              {{ formatMoneyByCurrency(customer.totalSpentByCurrency) }}
            </span>
          </div>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("platformCustomers.table.restaurants") }}
            <span data-testid="platform-customer-restaurant-count">{{
              customer.restaurantCount
            }}</span>
            · {{ t("platformCustomers.table.orders") }}
            {{ customer.orderCount }} ·
            {{ t("platformCustomers.table.lastOrder") }}
            {{ lastOrderText(customer) }}
          </p>
        </li>
      </ul>

      <div v-else class="ui-table-scroll">
        <table>
          <thead>
            <tr>
              <th>{{ t("platformCustomers.table.customer") }}</th>
              <th>{{ t("platformCustomers.table.contact") }}</th>
              <th class="text-end">
                {{ t("platformCustomers.table.restaurants") }}
              </th>
              <th class="text-end">
                {{ t("platformCustomers.table.orders") }}
              </th>
              <th class="text-end">{{ t("platformCustomers.table.spent") }}</th>
              <th>{{ t("platformCustomers.table.lastOrder") }}</th>
              <th>{{ t("platformCustomers.table.status") }}</th>
              <th>
                <span class="sr-only">{{
                  t("platformCustomers.table.actions")
                }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="customer in customers"
              :key="customer.customerId"
              :data-testid="`platform-customer-row-${customer.customerId}`"
              :data-status="customer.status"
              class="cursor-pointer"
              @click="openCustomer(customer)"
            >
              <td class="font-medium">{{ customerName(customer) }}</td>
              <td class="text-ios-secondary">
                <div>{{ customer.maskedPhone ?? "—" }}</div>
                <div>{{ customer.maskedEmail ?? "—" }}</div>
              </td>
              <td
                class="text-end"
                data-testid="platform-customer-restaurant-count"
              >
                {{ customer.restaurantCount }}
              </td>
              <td class="text-end">{{ customer.orderCount }}</td>
              <td class="text-end font-medium">
                {{ formatMoneyByCurrency(customer.totalSpentByCurrency) }}
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ lastOrderText(customer) }}
              </td>
              <td>
                <span :class="statusBadge(customer)">
                  {{ t(`platformCustomers.status.${customer.status}`) }}
                </span>
              </td>
              <td class="text-end">
                <button
                  type="button"
                  class="btn-ghost btn-sm"
                  @click.stop="openCustomer(customer)"
                >
                  {{ t("platformCustomers.actions.detail") }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <ListPagination
        class="border-t border-ios-separator"
        :page="page"
        :pages="pagination.pages"
        :total="pagination.total"
        test-id="platform-customers"
        @change="changePage"
      />
    </section>

    <AppDialog
      :open="selected !== null"
      :title="t('platformCustomers.detail.title')"
      size="lg"
      @close="closeDetail"
    >
      <div
        v-if="selected"
        data-testid="platform-customer-detail-panel"
        class="divide-y divide-ios-separator [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0"
      >
        <section>
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-base font-semibold [overflow-wrap:anywhere]">
              {{ customerName(selected) }}
            </p>
            <span :class="statusBadge(selected)">
              {{ t(`platformCustomers.status.${selected.status}`) }}
            </span>
          </div>

          <dl class="mt-3 space-y-1 text-sm">
            <div class="flex gap-3">
              <dt class="w-16 shrink-0 text-ios-secondary">
                {{ t("platformCustomers.reveal.phone") }}
              </dt>
              <dd
                class="min-w-0 break-all"
                data-testid="platform-customer-phone"
              >
                {{
                  revealed?.customerId === selected.customerId
                    ? (revealed.phone ?? t("platformCustomers.reveal.none"))
                    : (selected.maskedPhone ?? "—")
                }}
              </dd>
            </div>
            <div class="flex gap-3">
              <dt class="w-16 shrink-0 text-ios-secondary">
                {{ t("platformCustomers.reveal.email") }}
              </dt>
              <dd
                class="min-w-0 break-all"
                data-testid="platform-customer-email"
              >
                {{
                  revealed?.customerId === selected.customerId
                    ? (revealed.email ?? t("platformCustomers.reveal.none"))
                    : (selected.maskedEmail ?? "—")
                }}
              </dd>
            </div>
          </dl>

          <div v-if="selected.status !== 'deleted'" class="mt-3">
            <button
              v-if="revealed?.customerId !== selected.customerId"
              type="button"
              data-testid="platform-customer-reveal"
              :disabled="revealLoading"
              class="btn-secondary"
              @click="revealContact"
            >
              <EyeIcon class="h-4 w-4" aria-hidden="true" />
              {{
                revealLoading
                  ? t("platformCustomers.reveal.revealing")
                  : t("platformCustomers.reveal.action")
              }}
            </button>
            <div v-else class="flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="platform-customer-hide"
                class="btn-secondary"
                @click="clearReveal"
              >
                <EyeSlashIcon class="h-4 w-4" aria-hidden="true" />
                {{ t("platformCustomers.reveal.hide") }}
              </button>
              <p class="text-xs text-ios-secondary">
                {{
                  t("platformCustomers.reveal.autoMaskNotice", {
                    minutes: REVEAL_TTL_MINUTES,
                  })
                }}
              </p>
            </div>
            <p
              v-if="revealError"
              data-testid="platform-customer-reveal-error"
              class="ui-field-error"
              role="alert"
            >
              {{ revealError }}
            </p>
          </div>
        </section>

        <section>
          <h3 class="text-base font-semibold">
            {{ t("platformCustomers.detail.perRestaurant") }}
          </h3>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("platformCustomers.detail.perRestaurantHint") }}
          </p>
          <div
            v-if="slicesLoading"
            class="mt-3 space-y-2"
            role="status"
            :aria-label="t('common.loading')"
          >
            <div v-for="n in 2" :key="n" class="ui-skeleton h-10" />
          </div>
          <p v-else-if="slicesError" class="ui-field-error" role="alert">
            {{ slicesError }}
          </p>
          <p
            v-else-if="slices.length === 0"
            class="mt-3 text-sm text-ios-secondary"
          >
            {{ t("platformCustomers.detail.perRestaurantEmpty") }}
          </p>
          <ul v-else class="mt-2 divide-y divide-ios-separator">
            <li
              v-for="slice in slices"
              :key="slice.restaurantId"
              :data-testid="`platform-customer-slice-${slice.restaurantId}`"
              class="flex items-center justify-between gap-3 py-2.5"
            >
              <div class="min-w-0">
                <p class="text-sm font-medium">
                  {{
                    slice.restaurantName ??
                    t("platformCustomers.detail.unknownRestaurant")
                  }}
                </p>
                <p class="text-xs text-ios-secondary">
                  {{
                    t("platformCustomers.detail.sliceOrders", {
                      count: slice.orderCount,
                      cancelled: slice.cancelledOrderCount,
                    })
                  }}
                </p>
              </div>
              <p class="text-sm font-medium tabular-nums">
                {{ formatCents(slice.totalSpentCents, slice.currency) }}
              </p>
            </li>
          </ul>
        </section>
      </div>

      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          data-testid="platform-customer-detail-close"
          @click="closeDetail"
        >
          {{ t("platformCustomers.detail.close") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
/**
 * Platform customer directory (role 0) — spec §7.2 / §12.3, issue #299 A4.
 *
 * The cross-shop view of a person, which no tenant-scoped page may show. It
 * deliberately does NOT surface a shop's own tags, notes or block markers:
 * those are one tenant's private opinion of a customer, and the API does not
 * return them here.
 *
 * `PlatformCustomerMergesView` and the "start a merge" action from §12.3 are
 * stage D4, not this one — they need the merge engine that does not exist yet.
 */
import { computed, onMounted, onUnmounted, reactive, ref } from "vue";
import {
  ExclamationTriangleIcon,
  EyeIcon,
  EyeSlashIcon,
  MagnifyingGlassIcon,
  UsersIcon,
} from "@heroicons/vue/24/outline";
import { useI18n } from "@/i18n";
import { formatCurrency } from "@makanmasak/utils";
import type { CurrencyCode } from "@makanmasak/shared-types";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useDateFormatter } from "@/composables/useDateFormatter";
import {
  platformCustomersService,
  type Pagination,
  type PlatformCustomerContactReveal,
  type PlatformCustomerListItem,
  type PlatformCustomerListParams,
  type PlatformCustomerRestaurantSlice,
  type PlatformCustomerSort,
} from "@/services/platformCustomersService";

const PAGE_SIZE = 20;
const SORTS: PlatformCustomerSort[] = [
  "recent",
  "orders",
  "restaurants",
  "name",
];
/**
 * Same policy as the tenant page (§9.2): a revealed value is re-masked on a
 * pure client-side timer so a panel left open stops being a standing
 * disclosure. Nothing is persisted, so a reload masks it too.
 */
const REVEAL_TTL_MINUTES = 5;
const REVEAL_TTL_MS = REVEAL_TTL_MINUTES * 60 * 1000;

const { t } = useI18n();
const { confirm: confirmModal } = useConfirmModal();
const { formatRelativeTime } = useDateFormatter();

const customers = ref<PlatformCustomerListItem[]>([]);
const pagination = ref<Pagination>({
  total: 0,
  page: 1,
  limit: PAGE_SIZE,
  pages: 1,
});
const page = ref(1);
const loading = ref(false);
const loadError = ref(false);
const isCompact = useIsCompactViewport();

const filters = reactive({
  search: "",
  status: "" as "" | "active" | "deleted",
  sort: "recent" as PlatformCustomerSort,
});

const selected = ref<PlatformCustomerListItem | null>(null);
const slices = ref<PlatformCustomerRestaurantSlice[]>([]);
const slicesLoading = ref(false);
const slicesError = ref<string | null>(null);

const revealed = ref<PlatformCustomerContactReveal | null>(null);
const revealLoading = ref(false);
const revealError = ref<string | null>(null);

let searchTimer: ReturnType<typeof setTimeout> | undefined;
let remaskTimer: ReturnType<typeof setTimeout> | undefined;

function formatCents(cents: number, currency: CurrencyCode): string {
  return formatCurrency(cents / 100, currency);
}

function formatMoneyByCurrency(
  amounts: ReadonlyArray<{ currency: CurrencyCode; amountCents: number }>,
): string {
  if (amounts.length === 0) return "—";
  return amounts
    .map((amount) => formatCents(amount.amountCents, amount.currency))
    .join(" · ");
}

/** The API sends null for a deleted customer; the copy is the client's. */
function customerName(customer: PlatformCustomerListItem): string {
  if (customer.status === "deleted")
    return t("platformCustomers.deletedCustomer");
  return customer.displayName?.trim() || t("platformCustomers.unnamedCustomer");
}

function statusBadge(customer: PlatformCustomerListItem): string {
  return customer.status === "deleted" ? "badge" : "badge badge-success";
}

function lastOrderText(customer: PlatformCustomerListItem): string {
  return customer.lastOrderAt ? formatRelativeTime(customer.lastOrderAt) : "—";
}

function buildListParams(): PlatformCustomerListParams {
  return {
    page: page.value,
    limit: PAGE_SIZE,
    search: filters.search.trim() || undefined,
    status: filters.status === "" ? undefined : filters.status,
    sort: filters.sort,
  };
}

// A slow older search must not overwrite a newer one.
let latestLoad = 0;
async function load(): Promise<void> {
  const request = ++latestLoad;
  loading.value = true;
  loadError.value = false;
  try {
    const result = await platformCustomersService.list(buildListParams());
    if (request !== latestLoad) return;
    customers.value = result.data;
    pagination.value = result.pagination;
  } catch {
    if (request === latestLoad) loadError.value = true;
  } finally {
    if (request === latestLoad) loading.value = false;
  }
}

function reload(): void {
  page.value = 1;
  void load();
}

function debouncedReload(): void {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(reload, 300);
}

function resetFilters(): void {
  filters.search = "";
  filters.status = "";
  filters.sort = "recent";
  reload();
}

function changePage(nextPage: number): void {
  if (nextPage < 1 || nextPage > pagination.value.pages) return;
  page.value = nextPage;
  void load();
}

async function openCustomer(customer: PlatformCustomerListItem): Promise<void> {
  clearReveal();
  selected.value = customer;
  slices.value = [];
  slicesError.value = null;
  slicesLoading.value = true;
  try {
    const rows = await platformCustomersService.listRestaurants(
      customer.customerId,
    );
    if (selected.value?.customerId !== customer.customerId) return;
    slices.value = rows;
  } catch {
    if (selected.value?.customerId !== customer.customerId) return;
    slicesError.value = t("platformCustomers.detail.perRestaurantFailed");
  } finally {
    slicesLoading.value = false;
  }
}

function closeDetail(): void {
  clearReveal();
  selected.value = null;
  slices.value = [];
  slicesError.value = null;
}

function clearReveal(): void {
  clearTimeout(remaskTimer);
  remaskTimer = undefined;
  revealed.value = null;
  revealError.value = null;
}

/**
 * The confirm modal is the gate, and it says out loud that the access is
 * recorded. Never call this on panel open or hover: it writes an audit row and
 * spends a per-account rate-limit budget shared with the tenant reveal.
 */
async function revealContact(): Promise<void> {
  const customer = selected.value;
  if (!customer || customer.status === "deleted") return;

  const confirmed = await confirmModal({
    type: "warning",
    title: t("platformCustomers.reveal.confirmTitle"),
    message: t("platformCustomers.reveal.confirmMessage"),
    confirmLabel: t("platformCustomers.reveal.confirmLabel"),
  });
  if (!confirmed) return;

  revealError.value = null;
  revealLoading.value = true;
  try {
    const result = await platformCustomersService.revealContact(
      customer.customerId,
    );
    if (selected.value?.customerId !== customer.customerId) return;
    revealed.value = {
      customerId: customer.customerId,
      phone: result?.phone ?? null,
      email: result?.email ?? null,
      revealedAt: result?.revealedAt ?? Date.now(),
    };
    clearTimeout(remaskTimer);
    remaskTimer = setTimeout(() => {
      revealed.value = null;
      remaskTimer = undefined;
    }, REVEAL_TTL_MS);
  } catch (error) {
    if (selected.value?.customerId !== customer.customerId) return;
    revealError.value = revealErrorMessage(error);
  } finally {
    revealLoading.value = false;
  }
}

function revealErrorMessage(error: unknown): string {
  const status = (error as { response?: { status?: number } })?.response
    ?.status;
  if (status === 404) return t("platformCustomers.reveal.errors.notFound");
  if (status === 403) return t("platformCustomers.reveal.errors.forbidden");
  if (status === 429) return t("platformCustomers.reveal.errors.rateLimited");
  return t("platformCustomers.reveal.errors.failed");
}

onMounted(() => {
  void load();
});

onUnmounted(() => {
  clearTimeout(searchTimer);
  clearTimeout(remaskTimer);
});
</script>
