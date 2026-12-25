<template>
  <article
    :id="resolvedAnchorId"
    :data-testid="`menu-item-card-${item.id}`"
    class="relative flex gap-4 p-4"
    :class="{ 'flex-col !gap-3 !p-3': isFeatured }"
  >
    <!-- The whole card opens the dish; only the add button lies above it. -->
    <button
      type="button"
      class="absolute inset-0 rounded-2xl transition-colors hover:bg-gray-500/5 active:bg-gray-500/10"
      :aria-label="name"
      @click="$emit('view-details', item)"
    />

    <div class="min-w-0 flex-1" :class="{ 'order-last': isFeatured }">
      <h3
        class="font-semibold leading-snug [overflow-wrap:anywhere]"
        :class="{ 'line-clamp-2 text-sm': isFeatured }"
      >
        {{ name }}
      </h3>
      <template v-if="!isFeatured">
        <p
          v-if="item.description"
          class="mt-1 line-clamp-2 text-sm text-ios-secondary"
        >
          {{ item.description }}
        </p>
        <DishBadges :item="item" class="mt-2" />
      </template>
      <p class="mt-1.5 flex flex-wrap items-baseline gap-x-3 tabular-nums">
        <span class="font-semibold">{{ formatPrice(item.price) }}</span>
        <span
          v-if="!isFeatured && item.orderCount > 0"
          class="text-xs text-ios-secondary"
        >
          {{
            tWithParams("menuItemCard.orderedCount", { count: item.orderCount })
          }}
        </span>
      </p>
    </div>

    <div
      class="relative flex shrink-0 items-end justify-end"
      :class="{ 'min-w-11': !isFeatured }"
    >
      <img
        v-if="photo.src && !photoFailed"
        v-bind="{ ...photo, ...photoPriority }"
        :alt="name"
        :width="isFeatured ? 144 : 96"
        :height="isFeatured ? 108 : 96"
        decoding="async"
        class="rounded-xl object-cover"
        :class="[
          isFeatured ? 'aspect-[4/3] w-full' : 'h-24 w-24',
          { 'opacity-50': soldOut },
        ]"
        @error="photoFailed = true"
      />
      <div
        v-else-if="isFeatured"
        class="flex aspect-[4/3] w-full items-center justify-center rounded-xl bg-gray-100"
      >
        <PhotoIcon class="h-6 w-6 text-ios-tertiary" aria-hidden="true" />
      </div>

      <span v-if="soldOut" class="badge absolute bottom-1 right-1 bg-white">
        {{
          item.isAvailable
            ? t("menuItemCard.soldOut")
            : t("menuItemCard.unavailable")
        }}
      </span>
      <button
        v-else
        type="button"
        class="btn-primary btn-icon absolute -bottom-1.5 -right-1.5 ring-4 ring-ios-card"
        :data-testid="`menu-item-${hasOptions ? 'customize' : 'add'}-${item.id}`"
        :aria-label="`${hasOptions ? t('menuItemCard.selectSpec') : t('menuItemCard.addToCart')} ${name}`"
        :disabled="orderingDisabled"
        @click="add"
      >
        <PlusIcon aria-hidden="true" />
      </button>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { PhotoIcon, PlusIcon } from "@heroicons/vue/24/outline";
import DishBadges from "@/components/DishBadges.vue";
import { useCurrency } from "@/composables/useCurrency";
import { useI18n } from "@/composables/useI18n";
import { hasDishOptions, isDishSoldOut } from "@/utils/dish";
import { getLocalizedMenuName } from "@/utils/localized-menu-content";
import { menuImageAttrs } from "@/utils/menu-image";
import { menuItemElementId } from "@/utils/shopMenuDeepLink";
import type { MenuItem } from "@makanmasak/shared-types";

const props = defineProps<{
  item: MenuItem;
  /** Upright card of the recommendations row, photo on top. */
  isFeatured?: boolean;
  anchorId?: string | null;
  /** Order of the card on the first screen, from 0. Omit for cards below it. */
  screenPosition?: number;
  /**
   * The channel this card is shown in cannot take orders right now: the shop
   * has QR ordering switched off, or the code that got the customer here has
   * been retired. Distinct from sold out, which is about this one dish.
   */
  orderingDisabled?: boolean;
}>();
const emit = defineEmits<{
  "add-to-cart": [data: { item: MenuItem; quantity: number }];
  "view-details": [item: MenuItem];
}>();

const { t, tWithParams, currentLanguage } = useI18n();
const { formatPrice } = useCurrency();

const photoFailed = ref(false);
const name = computed(() =>
  getLocalizedMenuName(props.item, currentLanguage?.value),
);
const resolvedAnchorId = computed(() =>
  props.anchorId === null
    ? undefined
    : (props.anchorId ?? menuItemElementId(props.item.id)),
);
const soldOut = computed(() => isDishSoldOut(props.item));
const hasOptions = computed(() => hasDishOptions(props.item));

// Keep sizes in px, see menu-image.ts. Featured photos are capped at medium:
// a 3x phone otherwise fetched large (257 KB) for a card that looks the same.
const photo = computed(() =>
  props.isFeatured
    ? menuImageAttrs(
        props.item.imageUrl,
        props.item.imageVariants,
        "(min-width: 1024px) 180px, 144px",
        "medium",
        "medium",
      )
    : menuImageAttrs(
        props.item.imageUrl,
        props.item.imageVariants,
        "96px",
        "thumbnail",
      ),
);

// Images of the first screenful load at once; the rest wait for scrolling.
const EAGER_IMAGES = 4;
const photoPriority = computed(() => ({
  loading:
    (props.screenPosition ?? EAGER_IMAGES) < EAGER_IMAGES
      ? ("eager" as const)
      : ("lazy" as const),
  fetchpriority: props.screenPosition === 0 ? ("high" as const) : undefined,
}));

/** A dish with options is added from its sheet, where they can be chosen. */
function add() {
  if (hasOptions.value) emit("view-details", props.item);
  else emit("add-to-cart", { item: props.item, quantity: 1 });
}
</script>
