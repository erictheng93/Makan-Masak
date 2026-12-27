<template>
  <section v-if="hasReviews" data-testid="shop-reviews" class="ui-panel p-4">
    <div class="flex items-center justify-between gap-3">
      <div
        data-testid="shop-reviews-summary"
        class="flex flex-wrap items-center gap-x-2 text-sm"
      >
        <StarRating :rating="rating ?? 0" size-class="w-4 h-4" />
        <span class="font-semibold">{{ ratingLabel }}</span>
        <span class="text-ios-secondary">
          {{ tWithParams("review.shopReviewCount", { count: reviewCount }) }}
        </span>
      </div>
      <button
        type="button"
        data-testid="shop-reviews-toggle"
        class="btn-secondary btn-sm shrink-0"
        :aria-expanded="isOpen ? 'true' : 'false'"
        @click="toggle"
      >
        {{ isOpen ? t("review.hide") : t("review.viewAll") }}
      </button>
    </div>

    <div v-if="isOpen" class="mt-3 text-sm">
      <ul
        v-if="reviews.length > 0"
        data-testid="shop-reviews-list"
        class="divide-y divide-ios-separator border-t border-ios-separator"
      >
        <li
          v-for="item in reviews"
          :key="item.id"
          :data-testid="`shop-review-${item.id}`"
          class="py-3"
        >
          <div class="flex items-center justify-between gap-3">
            <span class="font-medium">
              {{ item.authorName || t("review.anonymous") }}
            </span>
            <span class="shrink-0 text-xs text-ios-secondary">
              {{ formatDate(item.createdAt) }}
            </span>
          </div>
          <StarRating
            class="mt-1"
            :rating="item.rating"
            size-class="w-3.5 h-3.5"
          />
          <p v-if="item.content" class="mt-1 whitespace-pre-line">
            {{ item.content }}
          </p>
          <p
            v-if="item.reply"
            class="mt-2 whitespace-pre-line pl-4 text-ios-secondary"
          >
            <span class="font-semibold">{{ t("review.replyLabel") }}</span>
            {{ item.reply.content }}
          </p>
        </li>
      </ul>

      <div
        v-if="loadFailed"
        data-testid="shop-reviews-error"
        role="alert"
        class="flex items-center justify-between gap-3 text-ios-secondary"
      >
        {{ t("review.loadFailed") }}
        <button
          type="button"
          data-testid="shop-reviews-retry"
          class="btn-secondary btn-sm shrink-0"
          @click="loadPage(page + 1)"
        >
          {{ t("common.retry") }}
        </button>
      </div>

      <p
        v-else-if="reviews.length === 0"
        :data-testid="isLoading ? undefined : 'shop-reviews-empty'"
        role="status"
        class="text-ios-secondary"
      >
        {{ isLoading ? t("review.loading") : t("review.empty") }}
      </p>

      <button
        v-else-if="hasMore"
        type="button"
        data-testid="shop-reviews-load-more"
        :disabled="isLoading"
        class="btn-secondary w-full"
        @click="loadPage(page + 1)"
      >
        {{ isLoading ? t("review.loading") : t("review.loadMore") }}
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "@/composables/useI18n";
import { formatDate } from "@/utils/format";
import { orderApi, type PublicReview } from "@/services/orderApi";
import StarRating from "./StarRating.vue";

/**
 * The shop's public rating, plus the review list behind it (#286).
 *
 * The aggregate comes from the restaurant payload the page already loaded;
 * only opening the list costs a request, and it is paged rather than loaded
 * whole — a busy stall's reviews are not something a menu page should carry.
 */
const props = withDefaults(
  defineProps<{
    restaurantId: string;
    rating?: number | null;
    reviewCount?: number | null;
  }>(),
  { rating: 0, reviewCount: 0 },
);

const { t, tWithParams } = useI18n();

const PAGE_SIZE = 10;

const isOpen = ref(false);
const isLoading = ref(false);
const loadFailed = ref(false);
const reviews = ref<PublicReview[]>([]);
const page = ref(0);
const totalPages = ref(0);

const hasReviews = computed(() => (props.reviewCount ?? 0) > 0);
const hasMore = computed(() => page.value < totalPages.value);

/** One decimal, so a 4.6 average does not render as "4.6000000000000005". */
const ratingLabel = computed(() => (props.rating ?? 0).toFixed(1));

async function loadPage(next: number) {
  if (isLoading.value) return;

  isLoading.value = true;
  loadFailed.value = false;
  try {
    const result = await orderApi.getRestaurantReviews(props.restaurantId, {
      page: next,
      limit: PAGE_SIZE,
    });
    // Appended, not replaced: "載入更多" must not swap the page underneath
    // someone who is still reading it.
    reviews.value =
      next === 1 ? result.reviews : [...reviews.value, ...result.reviews];
    page.value = next;
    totalPages.value = result.pagination.totalPages;
  } catch (error: unknown) {
    console.error("載入店家評價失敗:", error);
    loadFailed.value = true;
  } finally {
    isLoading.value = false;
  }
}

function toggle() {
  isOpen.value = !isOpen.value;
  if (isOpen.value && reviews.value.length === 0 && !isLoading.value) {
    void loadPage(1);
  }
}
</script>
