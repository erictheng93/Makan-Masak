<template>
  <div class="ui-page">
    <header class="ui-page-heading">
      <h1>{{ t("reviews.title") }}</h1>
      <p>{{ t("reviews.description") }}</p>
    </header>

    <div
      v-if="!restaurantId"
      data-testid="reviews-no-restaurant"
      class="ui-panel ui-empty-state"
    >
      <Store aria-hidden="true" />
      <h2>{{ t("reviews.errors.noRestaurant") }}</h2>
    </div>

    <div
      v-else-if="isInitialLoading"
      class="space-y-6"
      role="status"
      :aria-label="t('common.loading')"
    >
      <div class="ui-skeleton h-40" />
      <div class="ui-skeleton h-64" />
    </div>

    <LoadError
      v-else-if="!summary"
      class="ui-panel"
      :title="t('reviews.errors.loadFailed')"
      @retry="loadAll"
    />

    <!-- A restaurant with no reviews at all gets one card, not a 0.00
         average over five empty bars and a filter bar that can only make
         the page emptier. -->
    <div
      v-else-if="summary.count === 0"
      data-testid="reviews-empty"
      class="ui-panel ui-empty-state"
    >
      <Star aria-hidden="true" />
      <h2>{{ t("reviews.empty.title") }}</h2>
      <p>{{ t("reviews.empty.hint") }}</p>
    </div>

    <template v-else>
      <section
        data-testid="reviews-summary"
        class="ui-panel flex flex-wrap items-start gap-x-10 gap-y-6 p-4 sm:p-6"
      >
        <div>
          <p class="text-xs text-ios-secondary">
            {{ t("reviews.summary.average") }}
          </p>
          <p data-testid="reviews-average" class="ui-stat-value mt-1 !text-4xl">
            {{ averageLabel }}
          </p>
          <div class="mt-2 flex items-center gap-0.5" aria-hidden="true">
            <Star
              v-for="star in 5"
              :key="star"
              class="h-4 w-4"
              :class="starClass(star, summary.average)"
              :fill="
                star <= Math.round(summary.average) ? 'currentColor' : 'none'
              "
            />
          </div>
          <p class="mt-2 text-sm text-ios-secondary">
            {{ t("reviews.summary.count", { count: summary.count }) }}
          </p>
          <span
            data-testid="reviews-unreplied"
            class="badge mt-2"
            :class="
              summary.unrepliedCount > 0 ? 'badge-warning' : 'badge-success'
            "
          >
            {{
              summary.unrepliedCount > 0
                ? t("reviews.summary.unreplied", {
                    count: summary.unrepliedCount,
                  })
                : t("reviews.summary.allReplied")
            }}
          </span>
        </div>

        <div class="min-w-48 flex-1">
          <h2 class="mb-2 text-xs text-ios-secondary">
            {{ t("reviews.summary.distribution") }}
          </h2>
          <div
            v-for="row in distributionRows"
            :key="row.rating"
            :data-testid="`reviews-distribution-${row.rating}`"
            class="mb-1.5 flex items-center gap-2 text-xs last:mb-0"
          >
            <span class="w-12 shrink-0 text-ios-secondary">
              {{ t("reviews.summary.starLabel", { rating: row.rating }) }}
            </span>
            <span class="h-2 flex-1 rounded-full bg-ios-bg">
              <span
                class="block h-2 rounded-full bg-ios-orange"
                :style="{ width: `${row.percent}%` }"
              />
            </span>
            <span class="w-8 shrink-0 text-end font-semibold tabular-nums">
              {{ row.count }}
            </span>
          </div>
        </div>
      </section>

      <section class="ui-panel">
        <div class="space-y-3 p-4">
          <div class="ui-toolbar">
            <div
              class="ui-tabs"
              role="group"
              :aria-label="t('reviews.filters.replied')"
            >
              <button
                v-for="option in REPLIED_OPTIONS"
                :key="option.key"
                type="button"
                :data-testid="`reviews-filter-replied-${option.key}`"
                :aria-pressed="replied === option.value"
                @click="selectReplied(option.value)"
              >
                {{ t(option.labelKey) }}
              </button>
            </div>
            <div
              class="ui-tabs"
              role="group"
              :aria-label="t('reviews.filters.rating')"
            >
              <button
                type="button"
                data-testid="reviews-filter-rating-all"
                :aria-pressed="rating === null"
                @click="selectRating(null)"
              >
                {{ t("reviews.filters.all") }}
              </button>
              <button
                v-for="value in RATINGS"
                :key="value"
                type="button"
                :data-testid="`reviews-filter-rating-${value}`"
                :aria-pressed="rating === value"
                :aria-label="t('reviews.summary.starLabel', { rating: value })"
                @click="selectRating(value)"
              >
                {{ value }}
                <Star class="h-3 w-3" fill="currentColor" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div class="ui-toolbar">
            <label class="flex items-center gap-2 text-sm text-ios-secondary">
              {{ t("reviews.filters.from") }}
              <input
                v-model="fromDate"
                type="date"
                data-testid="reviews-filter-from"
                @change="applyFilters"
              />
            </label>
            <label class="flex items-center gap-2 text-sm text-ios-secondary">
              {{ t("reviews.filters.to") }}
              <input
                v-model="toDate"
                type="date"
                data-testid="reviews-filter-to"
                @change="applyFilters"
              />
            </label>
            <button
              v-if="hasFilters"
              type="button"
              data-testid="reviews-filter-reset"
              class="btn-ghost btn-sm"
              @click="resetFilters"
            >
              {{ t("reviews.filters.reset") }}
            </button>
          </div>
        </div>

        <p
          v-if="isRangeReversed"
          data-testid="reviews-range-invalid"
          class="ui-field-error px-4 pb-3"
          role="alert"
        >
          {{ t("reviews.filters.invalidRange") }}
        </p>

        <LoadError
          v-if="listFailed"
          data-testid="reviews-list-error"
          :title="t('reviews.errors.loadFailed')"
          @retry="loadList"
        />

        <div
          v-else-if="isListLoading && !reviews.length"
          class="space-y-3 p-4 pt-0"
          role="status"
          :aria-label="t('common.loading')"
        >
          <div v-for="n in 3" :key="n" class="ui-skeleton h-24" />
        </div>

        <div
          v-else-if="reviews.length === 0"
          data-testid="reviews-empty-filtered"
          class="ui-empty-state"
        >
          <Star aria-hidden="true" />
          <h2>{{ t("reviews.empty.filteredTitle") }}</h2>
          <p>{{ t("reviews.empty.filteredHint") }}</p>
          <button
            type="button"
            class="btn-secondary mt-2"
            @click="resetFilters"
          >
            {{ t("reviews.filters.reset") }}
          </button>
        </div>

        <ul
          v-else
          class="divide-y divide-ios-separator border-t border-ios-separator transition-opacity"
          :class="isListLoading && 'opacity-60'"
          :aria-busy="isListLoading"
        >
          <li
            v-for="item in reviews"
            :key="item.id"
            data-testid="review-card"
            :data-rating="item.rating"
            :data-replied="item.reply ? 'yes' : 'no'"
            class="p-4"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-0.5">
                  <Star
                    v-for="star in 5"
                    :key="star"
                    class="h-4 w-4"
                    :class="starClass(star, item.rating)"
                    :fill="star <= item.rating ? 'currentColor' : 'none'"
                    aria-hidden="true"
                  />
                  <span class="sr-only">
                    {{
                      t("reviews.summary.starLabel", { rating: item.rating })
                    }}
                  </span>
                </div>
                <p class="mt-1.5 text-sm font-semibold">
                  {{ item.customerName || t("reviews.card.guest") }}
                </p>
                <p class="text-xs text-ios-secondary">
                  {{
                    item.orderNumber
                      ? t("reviews.card.order", {
                          orderNumber: item.orderNumber,
                        })
                      : t("reviews.card.orderUnknown")
                  }}
                </p>
              </div>
              <p
                class="shrink-0 text-xs text-ios-secondary"
                :title="formatDateTime(item.createdAt)"
              >
                {{ formatRelativeTime(item.createdAt) }}
              </p>
            </div>

            <p
              v-if="item.content"
              class="mt-2 whitespace-pre-line text-sm leading-relaxed"
            >
              {{ item.content }}
            </p>
            <p v-else class="mt-2 text-sm text-ios-secondary">
              {{ t("reviews.card.noContent") }}
            </p>

            <div v-if="item.items.length > 0" class="mt-2">
              <p class="text-xs text-ios-secondary">
                {{ t("reviews.card.dishRatings") }}
              </p>
              <div class="mt-1 flex flex-wrap gap-1.5">
                <span
                  v-for="dish in item.items"
                  :key="dish.menuItemId"
                  class="badge"
                >
                  {{ dish.menuItemName || t("reviews.card.dishUnknown") }}
                  <Star
                    class="h-3 w-3 text-ios-orange"
                    fill="currentColor"
                    aria-hidden="true"
                  />
                  {{ dish.rating }}
                </span>
              </div>
            </div>

            <div v-if="item.reply" data-testid="review-reply" class="mt-3 pl-4">
              <p class="text-xs text-ios-secondary">
                <span class="font-semibold">
                  {{ t("reviews.card.replyHeading") }}
                </span>
                <template v-if="item.reply.repliedAt">
                  · {{ formatRelativeTime(item.reply.repliedAt) }}
                </template>
              </p>
              <p class="mt-1 whitespace-pre-line text-sm leading-relaxed">
                {{ item.reply.content }}
              </p>
            </div>

            <!-- A plain div rather than a <form>: the only control is the
                 textarea, where Enter inserts a newline, so a submit event
                 has no way to be raised other than this button. -->
            <div v-else-if="openReplies.has(item.id)" class="mt-3">
              <label :for="`review-reply-${item.id}`" class="label">
                {{ t("reviews.card.replyHeading") }}
              </label>
              <textarea
                :id="`review-reply-${item.id}`"
                v-focus
                :value="drafts[item.id] ?? ''"
                data-testid="review-reply-input"
                rows="3"
                maxlength="1000"
                :placeholder="t('reviews.card.replyPlaceholder')"
                class="w-full"
                @input="onDraftInput(item.id, $event)"
              />
              <div class="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  data-testid="review-reply-cancel"
                  class="btn-secondary btn-sm"
                  @click="openReplies.delete(item.id)"
                >
                  {{ t("common.cancel") }}
                </button>
                <button
                  type="button"
                  data-testid="review-reply-submit"
                  :disabled="!canSubmit(item.id)"
                  class="btn-primary btn-sm"
                  @click="submitReply(item)"
                >
                  {{
                    pendingReplyId === item.id
                      ? t("reviews.card.replySending")
                      : t("reviews.card.replySubmit")
                  }}
                </button>
              </div>
            </div>
            <button
              v-else
              type="button"
              data-testid="review-reply-open"
              class="btn-secondary btn-sm mt-3"
              @click="openReplies.add(item.id)"
            >
              {{ t("reviews.card.replySubmit") }}
            </button>
          </li>
        </ul>

        <ListPagination
          v-if="pagination && !listFailed"
          class="border-t border-ios-separator"
          :page="page"
          :pages="pagination.totalPages"
          :total="pagination.total"
          test-id="reviews"
          @change="goToPage"
        />
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { Star, Store } from "@lucide/vue";
import ListPagination from "@/components/common/ListPagination.vue";
import { useToast } from "vue-toastification";
import { useI18n } from "@/i18n";
import { useDateFormatter } from "@/composables/useDateFormatter";
import { useAuthStore } from "@/stores/auth";
import {
  reviewsService,
  type OwnerReview,
  type ReviewListParams,
  type ReviewPagination,
  type ReviewRating,
  type ReviewSummary,
} from "@/services/reviewsService";
import { extractApiErrorCode, markErrorHandled } from "@/utils/errorHandler";
import LoadError from "@makanmasak/shared/components/LoadError.vue";

/**
 * 顧客評價（#286）。
 *
 * 這頁跟 /dashboard/feedback 是兩件事：那是平台自己的客服工單佇列，#266 記過
 * 兩者被混為一談。這裡只處理「顧客對某張訂單的評分與評語」。
 */

const PAGE_SIZE = 20;
const RATINGS: ReviewRating[] = [5, 4, 3, 2, 1];
const REPLIED_OPTIONS = [
  { key: "all", value: null, labelKey: "reviews.filters.all" },
  { key: "no", value: false, labelKey: "reviews.filters.repliedNo" },
  { key: "yes", value: true, labelKey: "reviews.filters.repliedYes" },
] as const;

const { t } = useI18n();
const toast = useToast();
const authStore = useAuthStore();
const { formatDateTime, formatRelativeTime, startOfDay, endOfDay } =
  useDateFormatter();

const restaurantId = computed(() => authStore.restaurantId);

const summary = ref<ReviewSummary | null>(null);
const reviews = ref<OwnerReview[]>([]);
const pagination = ref<ReviewPagination | null>(null);
const page = ref(1);
const rating = ref<ReviewRating | null>(null);
const replied = ref<boolean | null>(null);
const fromDate = ref("");
const toDate = ref("");
const isInitialLoading = ref(false);
const isListLoading = ref(false);
const listFailed = ref(false);
const isRangeReversed = computed(
  () => !!fromDate.value && !!toDate.value && toDate.value < fromDate.value,
);
const pendingReplyId = ref<string | null>(null);
const drafts = reactive<Record<string, string>>({});
const openReplies = reactive(new Set<string>());
const vFocus = { mounted: (el: HTMLElement) => el.focus() };

const averageLabel = computed(() => (summary.value?.average ?? 0).toFixed(2));

const hasFilters = computed(
  () =>
    rating.value !== null ||
    replied.value !== null ||
    fromDate.value !== "" ||
    toDate.value !== "",
);

const distributionRows = computed(() => {
  const current = summary.value;
  if (!current) return [];

  // Percentages are of the busiest bucket rather than of the total, so a
  // 90%-five-star restaurant still shows a readable 2-star bar.
  const counts = RATINGS.map((value) => current.distribution[`${value}`] ?? 0);
  const peak = Math.max(...counts, 1);

  return RATINGS.map((value, index) => ({
    rating: value,
    count: counts[index],
    percent: Math.round((counts[index] / peak) * 100),
  }));
});

/**
 * `new Date("2026-09-01")` is parsed as UTC midnight, so west of Greenwich it
 * lands on the previous local day. Building the date from its parts keeps the
 * boundary on the day the owner picked, in their own timezone.
 */
function toDayBoundaryMs(value: string, edge: "start" | "end"): number | null {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;

  const local = new Date(year, month - 1, day);
  return (edge === "start" ? startOfDay(local) : endOfDay(local)).getTime();
}

const listParams = computed<ReviewListParams>(() => {
  const params: ReviewListParams = { page: page.value, limit: PAGE_SIZE };

  if (rating.value !== null) params.rating = rating.value;
  if (replied.value !== null) params.replied = replied.value;

  const from = toDayBoundaryMs(fromDate.value, "start");
  if (from !== null) params.from = from;
  const to = toDayBoundaryMs(toDate.value, "end");
  if (to !== null) params.to = to;

  return params;
});

const starClass = (star: number, value: number) =>
  star <= Math.round(value) ? "text-ios-orange" : "text-ios-tertiary";

function canSubmit(reviewId: string): boolean {
  return (
    pendingReplyId.value === null && (drafts[reviewId] ?? "").trim().length > 0
  );
}

function onDraftInput(reviewId: string, event: Event): void {
  drafts[reviewId] = (event.target as HTMLTextAreaElement).value;
}

/**
 * One toast per failure, with the code-specific copy when the server sent a
 * code. `fallback` is passed already translated so every key stays a literal
 * the i18n parity scan can see.
 */
function reportError(cause: unknown, fallback: string): void {
  switch (extractApiErrorCode(cause)) {
    case "FORBIDDEN":
      toast.error(t("reviews.errors.forbidden"));
      return;
    case "REVIEW_NOT_FOUND":
      toast.error(t("reviews.errors.notFound"));
      return;
    default:
      toast.error(fallback);
  }
}

function applyList(result: {
  reviews: OwnerReview[];
  pagination: ReviewPagination;
}): void {
  reviews.value = result.reviews;
  pagination.value = result.pagination;
}

async function loadAll(): Promise<void> {
  const id = restaurantId.value;
  if (!id) return;

  isInitialLoading.value = true;
  try {
    // One round trip's worth of latency, and one catch — so a tenancy refusal
    // that fails both calls still produces a single toast.
    const [summaryResult, listResult] = await Promise.all([
      reviewsService.getSummary(id),
      reviewsService.list(id, listParams.value),
    ]);
    summary.value = summaryResult;
    applyList(listResult);
  } catch (cause) {
    reportError(cause, t("reviews.errors.loadFailed"));
  } finally {
    isInitialLoading.value = false;
  }
}

// A slow older filter must not overwrite a newer one.
let latestList = 0;
async function loadList(): Promise<void> {
  const id = restaurantId.value;
  if (!id) return;

  const request = ++latestList;
  isListLoading.value = true;
  listFailed.value = false;
  try {
    const result = await reviewsService.list(id, listParams.value);
    if (request === latestList) applyList(result);
  } catch (cause) {
    if (request !== latestList) {
      markErrorHandled(cause);
      return;
    }
    listFailed.value = true;
    reportError(cause, t("reviews.errors.loadFailed"));
  } finally {
    if (request === latestList) isListLoading.value = false;
  }
}

function applyFilters(): void {
  page.value = 1;
  void loadList();
}

function selectRating(value: ReviewRating | null): void {
  rating.value = value;
  applyFilters();
}

function selectReplied(value: boolean | null): void {
  replied.value = value;
  applyFilters();
}

function resetFilters(): void {
  rating.value = null;
  replied.value = null;
  fromDate.value = "";
  toDate.value = "";
  applyFilters();
}

function goToPage(next: number): void {
  page.value = next;
  void loadList();
}

async function submitReply(item: OwnerReview): Promise<void> {
  const id = restaurantId.value;
  const content = (drafts[item.id] ?? "").trim();
  if (!id || !content || pendingReplyId.value !== null) return;

  pendingReplyId.value = item.id;
  try {
    const updated = await reviewsService.reply(id, item.id, content);

    // Swap the one row the server sent back. Re-reading the page would scroll
    // the owner away from the card they just answered, and would renumber the
    // list under them when the unreplied filter is on.
    const index = reviews.value.findIndex((row) => row.id === updated.id);
    if (index >= 0) reviews.value[index] = updated;
    delete drafts[item.id];

    if (summary.value && summary.value.unrepliedCount > 0) {
      summary.value.unrepliedCount -= 1;
    }
    toast.success(t("reviews.messages.replied"));
  } catch (cause) {
    reportError(cause, t("reviews.errors.replyFailed"));
  } finally {
    pendingReplyId.value = null;
  }
}

onMounted(loadAll);
</script>
