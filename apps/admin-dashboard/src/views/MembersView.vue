<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("pages.members") }}</h1>
      <button
        type="button"
        data-testid="member-export"
        :disabled="exporting || !restaurantId"
        class="btn-secondary"
        @click="exportCsv"
      >
        <ArrowDownTrayIcon class="h-4 w-4" aria-hidden="true" />
        {{ exporting ? t("members.export.busy") : t("members.export.action") }}
      </button>
      <p>{{ t("members.subtitle") }}</p>
    </header>

    <p
      v-if="exportError"
      data-testid="member-export-error"
      class="ui-field-error"
      role="alert"
    >
      {{ exportError }}
    </p>

    <dl class="ui-stat-strip">
      <div v-for="card in statCards" :key="card.key" class="ui-stat">
        <dt>{{ card.label }}</dt>
        <dd class="ui-stat-value">{{ card.value }}</dd>
      </div>
    </dl>

    <section class="ui-panel">
      <div class="ui-toolbar p-4">
        <div class="ui-tabs">
          <button
            v-for="pill in quickFilterPills"
            :key="pill.key"
            type="button"
            :data-testid="`quick-filter-${pill.key}`"
            :data-active="activeQuickFilter === pill.key ? 'true' : 'false'"
            :aria-pressed="activeQuickFilter === pill.key"
            @click="applyQuickFilter(pill.key)"
          >
            {{ pill.label }}
          </button>
        </div>
        <div class="relative min-w-60 flex-1">
          <MagnifyingGlassIcon
            class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
            aria-hidden="true"
          />
          <input
            id="member-search"
            v-model="filters.search"
            type="search"
            :placeholder="t('members.search.placeholder')"
            :aria-label="t('members.search.label')"
            class="w-full pl-10"
            @input="debouncedReload"
          />
        </div>
        <select
          id="member-sort"
          v-model="filters.sort"
          :aria-label="t('members.filters.sort')"
          @change="reload"
        >
          <option v-for="sort in SORTS" :key="sort" :value="sort">
            {{ t(`members.filters.sortOptions.${sort}`) }}
          </option>
        </select>
        <button
          type="button"
          class="btn-secondary"
          data-testid="member-more-filters"
          :aria-expanded="showMoreFilters"
          aria-controls="member-filters"
          @click="showMoreFilters = !showMoreFilters"
        >
          <AdjustmentsHorizontalIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("members.filters.more") }}
          <span v-if="activeFilterCount" class="badge badge-info">
            {{ activeFilterCount }}
          </span>
        </button>
      </div>

      <div
        v-show="showMoreFilters"
        id="member-filters"
        class="grid gap-4 border-t border-ios-separator p-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <div>
          <label class="label" for="member-filter-tag">
            {{ t("members.annotations.tagFilter") }}
          </label>
          <input
            id="member-filter-tag"
            v-model="filters.tag"
            data-testid="member-filter-tag"
            type="text"
            :placeholder="t('members.annotations.tagFilterPlaceholder')"
            class="w-full"
            @change="reload"
          />
        </div>
        <div>
          <label class="label" for="member-min-orders">
            {{ t("members.filters.minOrders") }}
          </label>
          <input
            id="member-min-orders"
            v-model="filters.minOrders"
            type="number"
            min="0"
            step="1"
            class="w-full"
            @change="reload"
          />
        </div>
        <div>
          <label class="label" for="member-min-spent">
            {{ t("members.filters.minSpent") }}
          </label>
          <input
            id="member-min-spent"
            v-model="filters.minSpent"
            type="number"
            min="0"
            step="1"
            class="w-full"
            @change="reload"
          />
        </div>
        <div>
          <label class="label" for="member-last-from">
            {{ t("members.filters.lastOrderFrom") }}
          </label>
          <input
            id="member-last-from"
            v-model="filters.lastOrderFrom"
            type="date"
            class="w-full"
            @change="reload"
          />
        </div>
        <div>
          <label class="label" for="member-last-to">
            {{ t("members.filters.lastOrderTo") }}
          </label>
          <input
            id="member-last-to"
            v-model="filters.lastOrderTo"
            type="date"
            class="w-full"
            @change="reload"
          />
        </div>
        <div>
          <label class="label" for="member-blocked">
            {{ t("members.filters.blocked") }}
          </label>
          <select
            id="member-blocked"
            v-model="filters.blocked"
            class="w-full"
            @change="reload"
          >
            <option value="">
              {{ t("members.filters.blockedOptions.all") }}
            </option>
            <option value="true">
              {{ t("members.filters.blockedOptions.blocked") }}
            </option>
            <option value="false">
              {{ t("members.filters.blockedOptions.active") }}
            </option>
          </select>
        </div>
        <div>
          <button
            type="button"
            data-testid="reset-filters"
            class="btn-secondary"
            @click="resetFilters"
          >
            {{ t("members.filters.reset") }}
          </button>
        </div>
      </div>

      <LoadError
        v-if="loadError"
        data-testid="members-load-error"
        :title="t('members.loadFailed')"
        @retry="load"
      />

      <div
        v-else-if="loading && !members.length"
        class="space-y-3 p-4 pt-0"
        role="status"
        :aria-label="t('common.loading')"
      >
        <div v-for="n in 6" :key="n" class="ui-skeleton h-12" />
      </div>

      <div v-else-if="!members.length" class="ui-empty-state">
        <UsersIcon aria-hidden="true" />
        <template v-if="hasFilters">
          <h2>{{ t("members.empty.filteredTitle") }}</h2>
          <button
            type="button"
            class="btn-secondary mt-2"
            @click="resetFilters"
          >
            {{ t("members.filters.reset") }}
          </button>
        </template>
        <template v-else>
          <h2>{{ t("members.empty.title") }}</h2>
          <p>{{ t("members.empty.description") }}</p>
        </template>
      </div>

      <ul
        v-else-if="isCompact"
        class="divide-y divide-ios-separator border-t border-ios-separator transition-opacity"
        :class="loading && 'opacity-60'"
        :aria-busy="loading"
      >
        <li
          v-for="member in members"
          :key="member.memberId"
          :data-testid="`member-row-${member.memberId}`"
          :data-status="member.status"
          class="p-4 text-sm"
        >
          <div class="flex items-center justify-between gap-3">
            <button
              type="button"
              class="ui-link min-w-0 truncate text-start"
              :data-testid="`member-detail-${member.memberId}`"
              @click="openMember(member)"
            >
              {{ memberName(member) }}
            </button>
            <span :class="statusBadge(member)">{{ statusLabel(member) }}</span>
          </div>
          <div class="flex items-baseline justify-between gap-3">
            <p class="min-w-0 truncate text-ios-secondary">
              {{ member.maskedPhone ?? member.maskedEmail ?? "—" }}
            </p>
            <span class="font-semibold tabular-nums">
              {{ formatCents(member.totalSpentCents) }}
            </span>
          </div>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("members.table.orders") }} {{ member.orderCount }} ·
            {{ t("members.table.lastOrder") }}
            {{ formatRelative(member.lastOrderAt) }}
          </p>
          <p
            v-if="!member.marketingReachable"
            data-testid="marketing-unreachable"
            class="badge badge-warning mt-2"
          >
            {{ t("members.badges.marketingUnreachable") }}
          </p>
        </li>
      </ul>

      <div
        v-else
        class="ui-table-scroll transition-opacity"
        :class="loading && 'opacity-60'"
        :aria-busy="loading"
      >
        <table>
          <thead>
            <tr>
              <th>{{ t("members.table.member") }}</th>
              <th>{{ t("members.table.contact") }}</th>
              <th class="text-end">{{ t("members.table.orders") }}</th>
              <th class="text-end">{{ t("members.table.spent") }}</th>
              <th>{{ t("members.table.lastOrder") }}</th>
              <th>{{ t("members.table.firstOrder") }}</th>
              <th>{{ t("members.table.status") }}</th>
              <th>
                <span class="sr-only">{{ t("members.table.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="member in members"
              :key="member.memberId"
              :data-testid="`member-row-${member.memberId}`"
              :data-status="member.status"
              class="cursor-pointer"
              @click="openMember(member)"
            >
              <td>
                <p class="font-medium">{{ memberName(member) }}</p>
                <p
                  v-if="!member.marketingReachable"
                  data-testid="marketing-unreachable"
                  class="badge badge-warning mt-1"
                >
                  {{ t("members.badges.marketingUnreachable") }}
                </p>
              </td>
              <td class="text-ios-secondary">
                <div>{{ member.maskedPhone ?? "—" }}</div>
                <div>{{ member.maskedEmail ?? "—" }}</div>
              </td>
              <td class="whitespace-nowrap text-end">
                {{ member.orderCount }}
                <span class="block text-xs text-ios-secondary">
                  {{
                    t("members.cancelledCount", {
                      count: member.cancelledOrderCount,
                    })
                  }}
                </span>
              </td>
              <td class="text-end font-medium">
                {{ formatCents(member.totalSpentCents) }}
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ formatRelative(member.lastOrderAt) }}
              </td>
              <td class="whitespace-nowrap text-ios-secondary">
                {{ formatDay(member.firstOrderAt) }}
              </td>
              <td>
                <span :class="statusBadge(member)">
                  {{ statusLabel(member) }}
                </span>
              </td>
              <td class="text-end">
                <button
                  type="button"
                  :data-testid="`member-detail-${member.memberId}`"
                  class="btn-ghost btn-sm"
                  @click.stop="openMember(member)"
                >
                  {{ t("members.actions.detail") }}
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
        test-id="members"
        @change="changePage"
      />
    </section>

    <AppDialog
      :open="selectedMember !== null"
      :title="t('members.detail.title')"
      size="lg"
      persistent
      @close="requestCloseDetail"
    >
      <div
        v-if="selectedMember"
        data-testid="member-detail-panel"
        class="divide-y divide-ios-separator [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0"
      >
        <p
          v-if="detailError"
          data-testid="member-detail-error"
          class="text-sm text-ios-red"
          role="alert"
        >
          {{ detailError }}
        </p>

        <section>
          <div class="flex flex-wrap items-center gap-2">
            <p
              data-testid="member-detail-name"
              class="text-base font-semibold [overflow-wrap:anywhere]"
            >
              {{ memberName(selectedMember) }}
            </p>
            <span :class="statusBadge(selectedMember)">
              {{ statusLabel(selectedMember) }}
            </span>
            <span
              v-if="!selectedMember.marketingReachable"
              class="badge badge-warning"
            >
              {{ t("members.badges.marketingUnreachable") }}
            </span>
          </div>

          <dl class="mt-3 space-y-1 text-sm">
            <div class="flex gap-3">
              <dt class="w-16 shrink-0 text-ios-secondary">
                {{ t("members.reveal.phone") }}
              </dt>
              <dd data-testid="member-phone" class="min-w-0 break-all">
                {{ displayedPhone }}
              </dd>
            </div>
            <div class="flex gap-3">
              <dt class="w-16 shrink-0 text-ios-secondary">
                {{ t("members.reveal.email") }}
              </dt>
              <dd data-testid="member-email" class="min-w-0 break-all">
                {{ displayedEmail }}
              </dd>
            </div>
          </dl>

          <div class="mt-3 flex flex-wrap items-center gap-3">
            <button
              v-if="!isRevealed"
              type="button"
              data-testid="reveal-contact"
              :disabled="revealLoading || selectedMember.status === 'deleted'"
              class="btn-secondary"
              @click="revealContact"
            >
              <EyeIcon class="h-4 w-4" aria-hidden="true" />
              {{
                revealLoading
                  ? t("members.reveal.revealing")
                  : t("members.reveal.action")
              }}
            </button>
            <button
              v-else
              type="button"
              data-testid="mask-contact"
              class="btn-secondary"
              @click="clearReveal"
            >
              <EyeSlashIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("members.reveal.hide") }}
            </button>
            <p
              v-if="isRevealed"
              data-testid="reveal-auto-mask-notice"
              class="text-xs text-ios-secondary"
            >
              {{
                t("members.reveal.autoMaskNotice", {
                  minutes: REVEAL_TTL_MINUTES,
                })
              }}
            </p>
          </div>

          <p
            v-if="revealError"
            data-testid="reveal-error"
            class="ui-field-error"
            role="alert"
          >
            {{ revealError }}
          </p>
        </section>

        <section>
          <h3 class="text-base font-semibold">
            {{ t("members.detail.summary") }}
          </h3>
          <dl class="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div v-for="entry in summaryEntries" :key="entry.key">
              <dt class="text-xs text-ios-secondary">{{ entry.label }}</dt>
              <dd class="mt-0.5 text-sm font-medium tabular-nums">
                {{ entry.value }}
              </dd>
            </div>
          </dl>
        </section>

        <section>
          <h3 class="text-base font-semibold">
            {{ t("members.detail.orders") }}
          </h3>
          <p
            v-if="ordersError"
            data-testid="member-orders-error"
            class="ui-field-error"
            role="alert"
          >
            {{ ordersError }}
          </p>
          <div
            v-else-if="ordersLoading && !memberOrders.length"
            class="mt-3 space-y-2"
            role="status"
            :aria-label="t('common.loading')"
          >
            <div v-for="n in 3" :key="n" class="ui-skeleton h-10" />
          </div>
          <p
            v-else-if="memberOrders.length === 0"
            class="mt-3 text-sm text-ios-secondary"
          >
            {{ t("members.detail.ordersEmpty") }}
          </p>
          <ul v-else class="mt-2 divide-y divide-ios-separator">
            <li
              v-for="order in memberOrders"
              :key="order.orderId"
              :data-testid="`member-order-${order.orderId}`"
              class="flex items-center justify-between gap-3 py-2.5"
            >
              <div class="min-w-0">
                <p class="truncate text-sm font-medium">
                  {{ order.orderNumber }}
                </p>
                <p class="text-xs text-ios-secondary">
                  {{ formatDay(order.createdAt) }}
                </p>
              </div>
              <div class="flex items-center gap-3">
                <span :class="orderStatusBadge(order.status)">
                  {{ orderStatusLabel(order.status) }}
                </span>
                <span class="text-sm font-medium tabular-nums">
                  {{ formatCents(order.totalAmountCents) }}
                </span>
              </div>
            </li>
          </ul>
          <ListPagination
            class="!px-0"
            :page="ordersPage"
            :pages="ordersPagination.pages"
            :total="ordersPagination.total"
            test-id="member-orders"
            @change="changeOrdersPage"
          />
        </section>

        <section>
          <h3 class="text-base font-semibold">
            {{ t("members.annotations.title") }}
          </h3>
          <p class="mt-1 text-xs text-ios-secondary">
            {{ t("members.annotations.description") }}
          </p>

          <label class="label mt-4" for="member-tag-input">
            {{ t("members.annotations.tagsLabel") }}
          </label>
          <div
            class="flex flex-wrap items-center gap-2"
            data-testid="member-tag-list"
          >
            <span v-for="tag in draft.tags" :key="tag" class="badge !pe-0">
              {{ tag }}
              <button
                type="button"
                :data-testid="`member-tag-remove-${tag}`"
                :aria-label="t('members.annotations.tagRemove', { tag })"
                class="btn-ghost btn-icon"
                @click="removeTag(tag)"
              >
                <XMarkIcon class="h-4 w-4" aria-hidden="true" />
              </button>
            </span>
          </div>
          <input
            id="member-tag-input"
            v-model="tagDraft"
            data-testid="member-tag-input"
            type="text"
            :placeholder="t('members.annotations.tagsPlaceholder')"
            class="mt-2 w-full"
            aria-describedby="member-tag-hint"
            @keydown.enter.prevent="addTag"
          />
          <p id="member-tag-hint" class="mt-1 text-xs text-ios-secondary">
            {{ t("members.annotations.tagsHint") }}
          </p>

          <label class="label mt-4" for="member-note-input">
            {{ t("members.annotations.noteLabel") }}
          </label>
          <textarea
            id="member-note-input"
            v-model="draft.note"
            data-testid="member-note-input"
            rows="3"
            :placeholder="t('members.annotations.notePlaceholder')"
            class="w-full"
          ></textarea>

          <div class="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-testid="member-annotations-save"
              :disabled="annotationsSaving"
              class="btn-primary"
              @click="saveAnnotations"
            >
              {{
                annotationsSaving
                  ? t("members.annotations.saving")
                  : t("members.annotations.save")
              }}
            </button>
            <span
              v-if="annotationsSaved"
              data-testid="member-annotations-saved"
              class="text-xs text-ios-green"
              role="status"
            >
              {{ t("members.annotations.saved") }}
            </span>
          </div>
        </section>

        <section>
          <h3 class="text-base font-semibold">
            {{ t("members.block.title") }}
          </h3>
          <p
            data-testid="member-block-explain"
            class="mt-1 text-xs text-ios-secondary"
          >
            {{ t("members.block.explain") }}
          </p>

          <p
            v-if="selectedMember.isBlocked && selectedMember.blockedReason"
            data-testid="member-block-current-reason"
            class="mt-3 text-sm"
          >
            {{
              t("members.block.currentReason", {
                reason: selectedMember.blockedReason,
              })
            }}
          </p>

          <template v-if="!selectedMember.isBlocked">
            <label class="label mt-3" for="member-block-reason">
              {{ t("members.block.reasonLabel") }}
            </label>
            <input
              id="member-block-reason"
              v-model="blockReasonDraft"
              data-testid="member-block-reason"
              type="text"
              :placeholder="t('members.block.reasonPlaceholder')"
              class="w-full"
            />
          </template>

          <button
            type="button"
            data-testid="member-block-toggle"
            :disabled="blockPending || selectedMember.status === 'deleted'"
            class="btn-secondary mt-3"
            :class="{ 'text-ios-red': !selectedMember.isBlocked }"
            @click="toggleBlocked"
          >
            {{ blockButtonLabel }}
          </button>

          <p
            v-if="blockError"
            data-testid="member-block-error"
            class="ui-field-error"
            role="alert"
          >
            {{ blockError }}
          </p>
        </section>
      </div>

      <template #footer>
        <button
          type="button"
          class="btn-secondary"
          data-testid="member-detail-close"
          @click="requestCloseDetail"
        >
          {{ t("members.detail.close") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { toLocalDateStr } from "@/utils/dateUtils";
import { computed, onUnmounted, onMounted, reactive, ref } from "vue";
import {
  AdjustmentsHorizontalIcon,
  ArrowDownTrayIcon,
  EyeIcon,
  EyeSlashIcon,
  MagnifyingGlassIcon,
  UsersIcon,
  XMarkIcon,
} from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { orderStatusBadge } from "@makanmasak/shared/utils/order-status";
import ListPagination from "@/components/common/ListPagination.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import { useI18n } from "@/i18n";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import { markErrorHandled } from "@/utils/errorHandler";
import { useAuthStore } from "@/stores/auth";
import { useCurrency } from "@/composables/useCurrency";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useDateFormatter } from "@/composables/useDateFormatter";
import {
  membersService,
  type MemberContactReveal,
  type MemberListItem,
  type MemberListParams,
  type MemberOrderItem,
  type MemberSort,
  type MemberStats,
  type Pagination,
} from "@/services/membersService";

const PAGE_SIZE = 20;
const ORDERS_PAGE_SIZE = 20;
const FREQUENT_MIN_ORDERS = 5;
/**
 * The "first-time customer" pill. Needs an upper bound, which is why the API
 * gained `maxOrders` -- `minOrders` alone cannot express "exactly one order".
 */
const NEW_MAX_ORDERS = 1;
const DORMANT_DAYS = 30;
/**
 * §9.2: revealed PII is re-masked on a pure client-side timer so a panel left
 * open on a counter screen stops being a standing PII disclosure. Nothing is
 * persisted, so a reload masks it too.
 */
const REVEAL_TTL_MINUTES = 5;
const REVEAL_TTL_MS = REVEAL_TTL_MINUTES * 60 * 1000;

const KNOWN_ORDER_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "delivered",
  "paid",
  "served",
  "completed",
  "cancelled",
] as const;

const SORTS: MemberSort[] = ["recent", "spent", "orders", "name"];

type QuickFilter = "all" | "frequent" | "new" | "dormant" | "blocked";

const { t } = useI18n();
const authStore = useAuthStore();
const { formatPrice } = useCurrency();
const { confirm: confirmModal } = useConfirmModal();
const { formatShortDate, formatRelativeTime } = useDateFormatter();

const members = ref<MemberListItem[]>([]);
const stats = ref<MemberStats>({
  totalMembers: 0,
  newThisMonth: 0,
  repeatRate: 0,
  avgOrderValueCents: 0,
});
const pagination = ref<Pagination>({
  total: 0,
  page: 1,
  limit: PAGE_SIZE,
  pages: 1,
});
const page = ref(1);
const loading = ref(false);
const loadError = ref(false);
const showMoreFilters = ref(false);
const isCompact = useIsCompactViewport();

const filters = reactive({
  search: "",
  sort: "recent" as MemberSort,
  blocked: "" as "" | "true" | "false",
  tag: "",
  // v-model on <input type="number"> applies the .number modifier implicitly,
  // so these arrive as numbers once typed into and as "" while empty.
  minOrders: "" as string | number,
  // Written only by the "first-time customer" pill; the filter fields
  // have no input for it (spec §12.2 does not list one).
  maxOrders: "" as string | number,
  minSpent: "" as string | number,
  lastOrderFrom: "",
  lastOrderTo: "",
});

const selectedMember = ref<MemberListItem | null>(null);
const detailError = ref<string | null>(null);
const memberOrders = ref<MemberOrderItem[]>([]);
const ordersPagination = ref<Pagination>({
  total: 0,
  page: 1,
  limit: ORDERS_PAGE_SIZE,
  pages: 1,
});
const ordersPage = ref(1);
const ordersLoading = ref(false);
const ordersError = ref<string | null>(null);

const exporting = ref(false);
const exportError = ref<string | null>(null);

const revealed = ref<(MemberContactReveal & { memberId: string }) | null>(null);
const revealLoading = ref(false);
const revealError = ref<string | null>(null);

/**
 * A3 annotation draft. Held separately from `selectedMember` so an unsaved
 * edit never leaks into the list rows behind the drawer, and so closing the
 * drawer discards it rather than showing a value the server never received.
 */
const draft = reactive<{ tags: string[]; note: string }>({
  tags: [],
  note: "",
});
const tagDraft = ref("");
const blockReasonDraft = ref("");
const annotationsSaving = ref(false);
const annotationsSaved = ref(false);
const blockPending = ref(false);
const blockError = ref<string | null>(null);
let savedNoticeTimer: ReturnType<typeof setTimeout> | undefined;

let searchTimer: ReturnType<typeof setTimeout> | undefined;
let remaskTimer: ReturnType<typeof setTimeout> | undefined;

const restaurantId = computed(() =>
  authStore.restaurantId == null ? null : String(authStore.restaurantId),
);

const statCards = computed(() => [
  {
    key: "total",
    label: t("members.stats.total"),
    value: String(stats.value.totalMembers),
  },
  {
    key: "newThisMonth",
    label: t("members.stats.newThisMonth"),
    value: String(stats.value.newThisMonth),
  },
  {
    key: "repeatRate",
    label: t("members.stats.repeatRate"),
    value: `${Math.round(stats.value.repeatRate * 100)}%`,
  },
  {
    key: "avgOrderValue",
    label: t("members.stats.avgOrderValue"),
    value: formatCents(stats.value.avgOrderValueCents),
  },
]);

const quickFilterPills = computed<{ key: QuickFilter; label: string }[]>(() => [
  { key: "all", label: t("members.quickFilters.all") },
  { key: "frequent", label: t("members.quickFilters.frequent") },
  { key: "new", label: t("members.quickFilters.new") },
  { key: "dormant", label: t("members.quickFilters.dormant") },
  { key: "blocked", label: t("members.quickFilters.blocked") },
]);

// Derived rather than stored, so the pills can never disagree with the filter
// fields they write into.
const activeQuickFilter = computed<QuickFilter>(() => {
  if (filters.blocked === "true") return "blocked";
  if (toOptionalNumber(filters.minOrders) === FREQUENT_MIN_ORDERS)
    return "frequent";
  if (toOptionalNumber(filters.maxOrders) === NEW_MAX_ORDERS) return "new";
  if (filters.lastOrderTo && filters.lastOrderTo === dormantCutoff())
    return "dormant";
  return "all";
});

// The filters behind the "more" button; a quick filter sets some of them too.
const activeFilterCount = computed(
  () =>
    [
      filters.tag.trim(),
      filters.minOrders,
      filters.maxOrders,
      filters.minSpent,
      filters.lastOrderFrom,
      filters.lastOrderTo,
      filters.blocked,
    ].filter((value) => value !== "").length,
);
const hasFilters = computed(
  () => activeFilterCount.value > 0 || filters.search.trim() !== "",
);

const isRevealed = computed(
  () =>
    revealed.value !== null &&
    revealed.value.memberId === selectedMember.value?.memberId,
);

const displayedPhone = computed(() => {
  if (isRevealed.value) {
    return revealed.value?.phone ?? t("members.reveal.none");
  }
  return selectedMember.value?.maskedPhone ?? t("members.reveal.none");
});

const displayedEmail = computed(() => {
  if (isRevealed.value) {
    return revealed.value?.email ?? t("members.reveal.none");
  }
  return selectedMember.value?.maskedEmail ?? t("members.reveal.none");
});

const summaryEntries = computed(() => {
  const member = selectedMember.value;
  if (!member) return [];
  return [
    {
      key: "orderCount",
      label: t("members.detail.orderCount"),
      value: String(member.orderCount),
    },
    {
      key: "cancelledOrders",
      label: t("members.detail.cancelledOrders"),
      value: String(member.cancelledOrderCount),
    },
    {
      key: "totalSpent",
      label: t("members.detail.totalSpent"),
      value: formatCents(member.totalSpentCents),
    },
    {
      key: "avgOrderValue",
      label: t("members.detail.avgOrderValue"),
      value: formatCents(member.avgOrderValueCents),
    },
    {
      key: "firstOrder",
      label: t("members.detail.firstOrder"),
      value: formatDay(member.firstOrderAt),
    },
    {
      key: "lastOrder",
      label: t("members.detail.lastOrder"),
      value: formatDay(member.lastOrderAt),
    },
  ];
});

function formatCents(cents: number | null | undefined): string {
  return formatPrice((cents ?? 0) / 100);
}

function formatDay(value: string | null): string {
  return value ? formatShortDate(value) : "—";
}

function formatRelative(value: string | null): string {
  return value ? formatRelativeTime(value) : "—";
}

function orderStatusLabel(status: string): string {
  // Only literal, known statuses go through t(); anything else is echoed so an
  // unmapped status never renders as a raw translation key.
  return (KNOWN_ORDER_STATUSES as readonly string[]).includes(status)
    ? t(`orders.status.${status}`)
    : status;
}

function memberName(member: MemberListItem): string {
  if (member.status === "deleted") return t("members.deletedCustomer");
  const name = member.displayName?.trim();
  return name ? name : t("members.unnamedCustomer");
}

function statusLabel(member: MemberListItem): string {
  if (member.status === "deleted") return t("members.status.deleted");
  if (member.isBlocked) return t("members.status.blocked");
  return t("members.status.active");
}

function statusBadge(member: MemberListItem): string {
  return member.isBlocked && member.status !== "deleted"
    ? "badge badge-danger"
    : "badge";
}

function dormantCutoff(): string {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - DORMANT_DAYS);
  const month = String(cutoff.getMonth() + 1).padStart(2, "0");
  const day = String(cutoff.getDate()).padStart(2, "0");
  return `${cutoff.getFullYear()}-${month}-${day}`;
}

function toOptionalNumber(value: string | number): number | undefined {
  if (typeof value === "string" && value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function buildListParams(): MemberListParams {
  const minOrders = toOptionalNumber(filters.minOrders);
  const maxOrders = toOptionalNumber(filters.maxOrders);
  const minSpent = toOptionalNumber(filters.minSpent);
  return {
    page: page.value,
    limit: PAGE_SIZE,
    search: filters.search.trim() || undefined,
    // Exact match server-side; a partial tag would turn the list into an
    // enumeration tool the same way a partial phone search would.
    tag: filters.tag.trim() || undefined,
    sort: filters.sort,
    minOrders: minOrders === undefined ? undefined : Math.floor(minOrders),
    maxOrders: maxOrders === undefined ? undefined : Math.floor(maxOrders),
    // The filter is entered in major currency units; the API speaks cents.
    minSpentCents:
      minSpent === undefined ? undefined : Math.round(minSpent * 100),
    lastOrderFrom: filters.lastOrderFrom || undefined,
    lastOrderTo: filters.lastOrderTo || undefined,
    blocked: filters.blocked === "" ? undefined : filters.blocked,
  };
}

// A slow older search must not overwrite a newer one.
let latestLoad = 0;
async function load(): Promise<void> {
  const id = restaurantId.value;
  if (!id) return;
  const request = ++latestLoad;
  loading.value = true;
  loadError.value = false;
  try {
    const [list, memberStats] = await Promise.all([
      membersService.list(id, buildListParams()),
      membersService.stats(id),
    ]);
    if (request !== latestLoad) return;
    members.value = list.data;
    pagination.value = list.pagination;
    stats.value = memberStats;
  } catch (error) {
    markErrorHandled(error);
    if (request === latestLoad) loadError.value = true;
  } finally {
    if (request === latestLoad) loading.value = false;
  }
}

function reload(): void {
  page.value = 1;
  void load();
}

/**
 * §7.1 export. Exports what the operator is looking at, not the whole
 * directory: the same filters the list is showing, minus paging, which the
 * API rejects outright.
 *
 * The server writes an audit row for this, so it is bound to a click and
 * nothing else -- never a watcher, never a retry.
 */
async function exportCsv(): Promise<void> {
  const id = restaurantId.value;
  if (!id || exporting.value) return;
  exporting.value = true;
  exportError.value = null;
  try {
    const { page: _page, limit: _limit, ...filterParams } = buildListParams();
    const blob = await membersService.exportCsv(id, filterParams);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `members-${toLocalDateStr(new Date())}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    markErrorHandled(error);
    exportError.value = t("members.export.failed");
  } finally {
    exporting.value = false;
  }
}

function debouncedReload(): void {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(reload, 300);
}

function applyQuickFilter(kind: QuickFilter): void {
  filters.minOrders = "";
  filters.maxOrders = "";
  filters.blocked = "";
  filters.lastOrderTo = "";
  if (kind === "frequent") filters.minOrders = FREQUENT_MIN_ORDERS;
  if (kind === "new") filters.maxOrders = NEW_MAX_ORDERS;
  if (kind === "blocked") filters.blocked = "true";
  if (kind === "dormant") filters.lastOrderTo = dormantCutoff();
  reload();
}

function resetFilters(): void {
  filters.search = "";
  filters.sort = "recent";
  filters.blocked = "";
  filters.tag = "";
  filters.minOrders = "";
  filters.maxOrders = "";
  filters.minSpent = "";
  filters.lastOrderFrom = "";
  filters.lastOrderTo = "";
  reload();
}

function changePage(nextPage: number): void {
  if (nextPage < 1 || nextPage > pagination.value.pages) return;
  page.value = nextPage;
  void load();
}

async function openMember(member: MemberListItem): Promise<void> {
  clearReveal();
  selectedMember.value = member;
  resetAnnotationDraft(member);
  detailError.value = null;
  ordersPage.value = 1;
  await Promise.all([
    loadMemberDetail(member.memberId),
    loadMemberOrders(member.memberId),
  ]);
}

const discard = useDiscardGuard();
/** Close asked for by the owner: typed notes and tags are not dropped silently. */
async function requestCloseDetail(): Promise<void> {
  const member = selectedMember.value;
  const dirty =
    !!member &&
    (draft.note !== (member.note ?? "") ||
      JSON.stringify(draft.tags) !== JSON.stringify(member.tags ?? []) ||
      tagDraft.value.trim() !== "" ||
      blockReasonDraft.value.trim() !== "");
  if (await discard(dirty)) closeDetail();
}

function closeDetail(): void {
  clearReveal();
  selectedMember.value = null;
  // Drop the unsaved draft with the drawer: reopening must show what the
  // server holds, never a half-typed edit from a previous member.
  resetAnnotationDraft(null);
  memberOrders.value = [];
  detailError.value = null;
  ordersError.value = null;
}

async function loadMemberDetail(memberId: string): Promise<void> {
  const id = restaurantId.value;
  if (!id) return;
  try {
    const detail = await membersService.get(id, memberId);
    if (selectedMember.value?.memberId !== memberId) return;
    selectedMember.value = detail;
    // The list projection and the detail projection can differ; the draft has
    // to follow the authoritative one.
    resetAnnotationDraft(detail);
  } catch (error) {
    if (selectedMember.value?.memberId !== memberId) return;
    markErrorHandled(error);
    detailError.value = t("members.detail.loadFailed");
  }
}

async function loadMemberOrders(memberId: string): Promise<void> {
  const id = restaurantId.value;
  if (!id) return;
  ordersLoading.value = true;
  ordersError.value = null;
  try {
    const result = await membersService.listOrders(id, memberId, {
      page: ordersPage.value,
      limit: ORDERS_PAGE_SIZE,
    });
    if (selectedMember.value?.memberId !== memberId) return;
    memberOrders.value = result.data;
    ordersPagination.value = result.pagination;
  } catch (error) {
    if (selectedMember.value?.memberId !== memberId) return;
    markErrorHandled(error);
    memberOrders.value = [];
    ordersError.value = t("members.detail.ordersLoadFailed");
  } finally {
    ordersLoading.value = false;
  }
}

function changeOrdersPage(nextPage: number): void {
  const member = selectedMember.value;
  if (!member) return;
  if (nextPage < 1 || nextPage > ordersPagination.value.pages) return;
  ordersPage.value = nextPage;
  void loadMemberOrders(member.memberId);
}

function apiErrorStatus(error: unknown): number | undefined {
  const response = (error as { response?: { status?: unknown } })?.response;
  return typeof response?.status === "number" ? response.status : undefined;
}

function apiErrorCode(error: unknown): string | undefined {
  const payload = (
    error as {
      response?: { data?: { error?: { code?: unknown } } };
    }
  )?.response?.data?.error;
  return typeof payload?.code === "string" ? payload.code : undefined;
}

function revealErrorMessage(error: unknown): string {
  const code = apiErrorCode(error);
  const status = apiErrorStatus(error);
  if (code === "MEMBER_NOT_FOUND" || status === 404) {
    return t("members.reveal.errors.notFound");
  }
  if (code === "PII_REVEAL_RATE_LIMITED" || status === 429) {
    return t("members.reveal.errors.rateLimited");
  }
  // MEMBER_DELETED is the API's code for a soft-deleted customer, whose full
  // contact details are withheld outright (spec §9.4).
  if (
    code === "MEMBER_DELETED" ||
    code === "MEMBER_ACCESS_DENIED" ||
    code === "FORBIDDEN" ||
    status === 403
  ) {
    return t("members.reveal.errors.forbidden");
  }
  return t("members.reveal.errors.failed");
}

/**
 * A2 PII reveal. Deliberate action only — a confirm modal that states the
 * access is audited, then one POST. The full values live in `revealed`, which
 * is never merged back into `members`, so leaving the panel loses them.
 */
async function revealContact(): Promise<void> {
  const member = selectedMember.value;
  const id = restaurantId.value;
  if (!member || !id || member.status === "deleted") return;

  const confirmed = await confirmModal({
    type: "warning",
    title: t("members.reveal.confirmTitle"),
    message: t("members.reveal.confirmMessage"),
    confirmLabel: t("members.reveal.confirmLabel"),
  });
  if (!confirmed) return;

  revealError.value = null;
  revealLoading.value = true;
  try {
    const result = await membersService.revealContact(id, member.memberId);
    if (selectedMember.value?.memberId !== member.memberId) return;
    revealed.value = {
      memberId: member.memberId,
      phone: result?.phone ?? null,
      email: result?.email ?? null,
      revealedAt: result?.revealedAt ?? Date.now(),
    };
    scheduleRemask();
  } catch (error) {
    if (selectedMember.value?.memberId !== member.memberId) return;
    markErrorHandled(error);
    revealError.value = revealErrorMessage(error);
  } finally {
    revealLoading.value = false;
  }
}

function scheduleRemask(): void {
  clearTimeout(remaskTimer);
  remaskTimer = setTimeout(() => {
    revealed.value = null;
    remaskTimer = undefined;
  }, REVEAL_TTL_MS);
}

function clearReveal(): void {
  clearTimeout(remaskTimer);
  remaskTimer = undefined;
  revealed.value = null;
  revealError.value = null;
}

const blockButtonLabel = computed(() => {
  if (blockPending.value) return t("members.block.blocking");
  return selectedMember.value?.isBlocked
    ? t("members.block.unblockAction")
    : t("members.block.blockAction");
});

/** Reset the drafts to whatever the server currently holds for this member. */
function resetAnnotationDraft(member: MemberListItem | null): void {
  draft.tags = member?.tags ? [...member.tags] : [];
  draft.note = member?.note ?? "";
  tagDraft.value = "";
  blockReasonDraft.value = "";
  annotationsSaved.value = false;
  blockError.value = null;
}

function addTag(): void {
  const tag = tagDraft.value.trim();
  tagDraft.value = "";
  // Deduplicate here rather than letting the API reject the whole PATCH: a
  // repeated tag is a slip, not an error worth failing the save over.
  if (!tag || draft.tags.includes(tag)) return;
  draft.tags.push(tag);
}

function removeTag(tag: string): void {
  draft.tags = draft.tags.filter((entry) => entry !== tag);
}

function annotationErrorMessage(error: unknown): string {
  const status = (error as { response?: { status?: number } })?.response
    ?.status;
  const code = (
    error as { response?: { data?: { error?: { code?: string } } } }
  )?.response?.data?.error?.code;
  if (code === "MEMBER_NOT_FOUND" || status === 404) {
    return t("members.block.errors.notFound");
  }
  if (status === 400) return t("members.block.errors.invalid");
  return t("members.block.errors.failed");
}

/**
 * `tags` replaces the whole list server-side, so the full intended array goes
 * out every time. An empty note is sent as null rather than "" so the column
 * ends up genuinely cleared instead of holding an empty string.
 */
async function saveAnnotations(): Promise<void> {
  const id = restaurantId.value;
  const member = selectedMember.value;
  if (!id || !member) return;
  annotationsSaving.value = true;
  annotationsSaved.value = false;
  blockError.value = null;
  addTag(); // a tag typed but not yet entered is part of the save
  const sent = JSON.stringify(draft);
  const stillOpen = () => selectedMember.value?.memberId === member.memberId;
  try {
    const updated = await membersService.update(id, member.memberId, {
      tags: draft.tags.length > 0 ? [...draft.tags] : null,
      note: draft.note.trim() ? draft.note.trim() : null,
    });
    applyUpdatedMember(updated);
    if (!stillOpen()) return;
    // Typing done while the save was in flight stays in the draft.
    if (JSON.stringify(draft) === sent) resetAnnotationDraft(updated);
    annotationsSaved.value = true;
    clearTimeout(savedNoticeTimer);
    savedNoticeTimer = setTimeout(() => {
      annotationsSaved.value = false;
      savedNoticeTimer = undefined;
    }, 4000);
  } catch (error) {
    if (stillOpen()) {
      markErrorHandled(error);
      blockError.value = annotationErrorMessage(error);
    }
  } finally {
    annotationsSaving.value = false;
  }
}

async function toggleBlocked(): Promise<void> {
  const id = restaurantId.value;
  const member = selectedMember.value;
  if (!id || !member) return;
  const nextBlocked = !member.isBlocked;
  const name = memberName(member);
  const confirmed = await confirmModal({
    title: t("members.block.title"),
    message: nextBlocked
      ? t("members.block.confirmBlock", { name })
      : t("members.block.confirmUnblock", { name }),
    confirmLabel: nextBlocked
      ? t("members.block.blockAction")
      : t("members.block.unblockAction"),
    type: "danger",
  });
  if (!confirmed) return;

  blockPending.value = true;
  blockError.value = null;
  try {
    const updated = await membersService.update(id, member.memberId, {
      isBlocked: nextBlocked,
      // Only meaningful when blocking; the API clears it on an unblock anyway.
      ...(nextBlocked && blockReasonDraft.value.trim()
        ? { blockedReason: blockReasonDraft.value.trim() }
        : {}),
    });
    // The annotation draft is left alone: blocking saved none of it.
    applyUpdatedMember(updated);
    if (selectedMember.value?.memberId === member.memberId) {
      blockReasonDraft.value = "";
    }
  } catch (error) {
    if (selectedMember.value?.memberId === member.memberId) {
      markErrorHandled(error);
      blockError.value = annotationErrorMessage(error);
    }
  } finally {
    blockPending.value = false;
  }
}

/** Keep the drawer and the row behind it in step with what the server saved. */
function applyUpdatedMember(updated: MemberListItem): void {
  // Never reopen a closed drawer, or swap it back to the member just left.
  if (selectedMember.value?.memberId === updated.memberId) {
    selectedMember.value = updated;
  }
  const index = members.value.findIndex(
    (row) => row.memberId === updated.memberId,
  );
  if (index !== -1) members.value[index] = updated;
}

onMounted(() => void load());
onUnmounted(() => {
  clearTimeout(savedNoticeTimer);
  clearTimeout(searchTimer);
  clearReveal();
});
</script>
