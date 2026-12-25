<template>
  <form
    data-testid="order-review-form"
    class="space-y-5"
    @submit.prevent="handleSubmit"
  >
    <h2 class="text-base font-semibold">{{ t("review.formTitle") }}</h2>

    <!-- 整體評分 -->
    <fieldset>
      <legend class="text-sm text-ios-secondary">
        {{ t("review.ratingLabel") }}
      </legend>
      <div class="flex items-center">
        <label v-for="star in STAR_VALUES" :key="star" class="cursor-pointer">
          <input
            type="radio"
            :name="`review-${orderId}`"
            :value="star"
            :checked="rating === star"
            :data-testid="`order-review-star-${star}`"
            :aria-label="tWithParams('review.starLabel', { count: star })"
            class="peer sr-only"
            @click="rating = star"
          />
          <span
            class="flex h-11 w-11 items-center justify-center rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-primary-600"
          >
            <StarIcon
              class="h-8 w-8"
              :class="
                star <= rating
                  ? 'fill-current text-ios-orange'
                  : 'text-ios-secondary'
              "
              aria-hidden="true"
            />
          </span>
        </label>
        <span v-if="rating === 0" class="ml-2 text-sm text-ios-secondary">
          {{ t("review.ratingHint") }}
        </span>
      </div>
    </fieldset>

    <!-- 文字評語 -->
    <div>
      <label class="label" for="order-review-content">
        {{ t("review.contentLabel") }}
      </label>
      <textarea
        id="order-review-content"
        v-model="content"
        data-testid="order-review-content"
        rows="3"
        :maxlength="CONTENT_MAX_LENGTH"
        :placeholder="t('review.contentPlaceholder')"
        class="w-full"
      />
      <p class="text-end text-xs text-ios-secondary">
        {{
          tWithParams("review.contentCounter", {
            current: content.length,
            max: CONTENT_MAX_LENGTH,
          })
        }}
      </p>
    </div>

    <!-- 單品評分 -->
    <div v-if="dishes.length > 0">
      <p class="text-sm font-medium">{{ t("review.itemsHeading") }}</p>
      <fieldset
        v-for="dish in dishes"
        :key="dish.menuItemId"
        class="border-b border-ios-separator py-2 last:border-b-0"
      >
        <legend class="sr-only">{{ dish.name }}</legend>
        <p class="truncate text-sm" aria-hidden="true">{{ dish.name }}</p>
        <!-- Clicking the chosen star again clears that dish. -->
        <div class="flex items-center">
          <label v-for="star in STAR_VALUES" :key="star" class="cursor-pointer">
            <input
              type="radio"
              :name="`review-${orderId}-${dish.menuItemId}`"
              :value="star"
              :checked="itemRatings[dish.menuItemId] === star"
              :data-testid="`order-review-item-${dish.menuItemId}-star-${star}`"
              :aria-label="tWithParams('review.starLabel', { count: star })"
              class="peer sr-only"
              @click="setItemRating(dish.menuItemId, star)"
            />
            <span
              class="flex h-11 w-11 items-center justify-center rounded-full peer-focus-visible:ring-2 peer-focus-visible:ring-primary-600"
            >
              <StarIcon
                class="h-6 w-6"
                :class="
                  star <= (itemRatings[dish.menuItemId] ?? 0)
                    ? 'fill-current text-ios-orange'
                    : 'text-ios-secondary'
                "
                aria-hidden="true"
              />
            </span>
          </label>
        </div>
      </fieldset>
    </div>

    <p
      v-if="errorMessage"
      data-testid="order-review-error"
      role="alert"
      class="text-sm text-ios-red"
    >
      {{ errorMessage }}
    </p>

    <div class="flex items-center gap-3">
      <button
        type="submit"
        data-testid="order-review-submit"
        :disabled="!canSubmit"
        class="btn-primary btn-lg flex-1"
        @click.prevent="handleSubmit"
      >
        {{ isSubmitting ? t("review.submitting") : t("review.submit") }}
      </button>
      <button
        type="button"
        data-testid="order-review-cancel"
        class="btn-ghost btn-lg"
        @click="emit('cancel')"
      >
        {{ t("review.cancel") }}
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { useToast } from "vue-toastification";
import { StarIcon } from "@heroicons/vue/24/outline";
import { useI18n } from "@/composables/useI18n";
import { orderApi, type OrderReview } from "@/services/orderApi";
import { isRecord } from "@/utils/unknown";
import { resolveUserFacingError } from "@makanmasak/shared/utils/user-facing-error";

/** Mirrors `REVIEW_CONTENT_MAX_LENGTH` in the API's review validation. */
const CONTENT_MAX_LENGTH = 1000;
const STAR_VALUES = [1, 2, 3, 4, 5] as const;

const props = defineProps<{
  orderId: string;
  /** One entry per distinct dish; see `OrderReviewSection`. */
  dishes: Array<{ menuItemId: number; name: string }>;
}>();

const emit = defineEmits<{
  submitted: [review: OrderReview];
  "not-reviewable": [];
  cancel: [];
}>();

const { t, tWithParams } = useI18n();
const toast = useToast();

const rating = ref(0);
const content = ref("");
const itemRatings = reactive<Record<number, number>>({});
const isSubmitting = ref(false);
const errorMessage = ref("");

const canSubmit = computed(() => rating.value > 0 && !isSubmitting.value);

/** Tapping the star already selected clears that dish's rating again. */
function setItemRating(menuItemId: number, star: number) {
  if (itemRatings[menuItemId] === star) {
    delete itemRatings[menuItemId];
    return;
  }
  itemRatings[menuItemId] = star;
}

/**
 * Reached from the button's click and from the form's native submit. The
 * guard below is what makes that safe: `isSubmitting` flips before the first
 * await, so the second call of a doubled event returns immediately.
 */
async function handleSubmit() {
  if (!canSubmit.value) return;

  isSubmitting.value = true;
  errorMessage.value = "";

  try {
    const review = await orderApi.submitOrderReview(props.orderId, {
      rating: rating.value,
      content: content.value,
      items: Object.entries(itemRatings).map(([menuItemId, itemRating]) => ({
        menuItemId: Number(menuItemId),
        rating: itemRating,
      })),
    });
    toast.success(t("review.success"));
    emit("submitted", review);
  } catch (error: unknown) {
    await handleSubmitError(error);
  } finally {
    isSubmitting.value = false;
  }
}

async function handleSubmitError(error: unknown) {
  const code = isRecord(error) ? error.code : undefined;

  // The order moved on (or never qualified). Nothing the diner can retry, so
  // the section retires the whole affordance rather than showing a red box.
  if (code === "ORDER_NOT_REVIEWABLE") {
    emit("not-reviewable");
    return;
  }

  // A duplicate means there is already a review to read — a second tab, or a
  // retry after a response went missing. Show it instead of the conflict.
  if (code === "REVIEW_ALREADY_EXISTS") {
    const existing = await orderApi
      .getOrderReview(props.orderId)
      .catch(() => null);
    if (existing) {
      emit("submitted", existing);
      return;
    }
    errorMessage.value = t("review.alreadyReviewed");
    return;
  }

  console.error("提交評價失敗:", error);
  errorMessage.value = resolveUserFacingError(error, t, {
    codeKeys: {
      REVIEW_ITEM_NOT_IN_ORDER: "review.itemNotInOrder",
      REVIEW_ITEM_DUPLICATE: "review.itemDuplicate",
    },
    fallbackKey: "review.submitFailed",
  }).message;
}
</script>
