<template>
  <div
    class="customer-shell min-h-screen bg-ios-bg"
    :style="{ '--app-bar': showMarketCart ? '11.5rem' : '8rem' }"
  >
    <AppBar
      wide
      :title="
        restaurant?.name ??
        t(isLoadingRestaurant ? 'common.loading' : 'common.menu')
      "
      :subtitle="fulfillmentLabel"
      back-testid="shop-menu-back"
      @back="goBack"
    >
      <template #actions>
        <LanguageSwitcher compact />
        <button
          v-if="!isDemo"
          type="button"
          data-testid="shop-menu-reservation"
          class="btn-ghost btn-icon"
          :aria-label="t('reservationBooking.title')"
          @click="openReservation"
        >
          <CalendarDaysIcon aria-hidden="true" />
        </button>
        <CartButton :count="shopCartStore.itemCount" @click="showCart = true" />
      </template>

      <CategoryTabs
        v-if="categoryTabs.length > 0"
        :categories="categoryTabs"
        :active-id="activeCategoryId"
        @select="scrollToCategory"
      />
      <div
        v-else-if="isLoading"
        class="ui-skeleton mb-2 h-[50px] w-64 rounded-full"
      />
      <div
        v-if="showMarketCart"
        data-testid="shop-market-cart-summary"
        class="border-t border-ios-separator"
      >
        <button
          type="button"
          class="flex w-full items-center gap-2 py-2 text-left text-sm"
          @click="goToReturnContext"
        >
          {{ t("markets.detail.cartTitle") }}
          <span class="badge tabular-nums">{{ marketCartItemCount }}</span>
          <span class="ml-auto font-semibold tabular-nums">
            {{ formatPrice(marketCartSubtotal) }}
          </span>
          <ChevronRightIcon
            class="h-4 w-4 shrink-0 text-ios-tertiary"
            aria-hidden="true"
          />
        </button>
      </div>
    </AppBar>

    <main
      class="mx-auto max-w-lg px-4 pb-32 pt-4 md:max-w-3xl md:px-6 lg:flex lg:max-w-6xl lg:items-start lg:gap-8 lg:px-8 lg:pb-12 lg:pt-6"
    >
      <MenuSkeleton v-if="isLoading" />

      <div v-else-if="menuError" role="alert" class="ui-empty-state flex-1">
        <ExclamationTriangleIcon aria-hidden="true" />
        <h2>{{ t("shopMenu.loadFailed") }}</h2>
        <p>{{ t("shopMenu.loadFailedDesc") }}</p>
        <button type="button" class="btn-primary mt-2" @click="() => refetch()">
          {{ t("shopMenu.reload") }}
        </button>
      </div>

      <template v-else-if="menuStructure">
        <div class="min-w-0 flex-1 space-y-8">
          <div class="space-y-4">
            <ActiveOrderRow :restaurant-id="restaurantId" />

            <!-- The menu stays readable; only ordering is off. -->
            <section
              v-if="orderingBlockedReason"
              data-testid="shop-ordering-blocked"
              :data-block-reason="orderingBlockedReason"
              class="ui-panel flex gap-3 p-4"
            >
              <ExclamationTriangleIcon
                class="h-5 w-5 shrink-0 text-ios-orange"
                aria-hidden="true"
              />
              <div class="min-w-0">
                <h2 class="text-sm font-semibold">
                  {{ t(BLOCKED_COPY[orderingBlockedReason].title) }}
                </h2>
                <p class="mt-1 text-sm text-ios-secondary">
                  {{ t(BLOCKED_COPY[orderingBlockedReason].description) }}
                </p>
              </div>
            </section>

            <!-- Platform showcase shop: browsable end to end, never ordered from. -->
            <section
              v-if="isDemo"
              data-testid="shop-demo-banner"
              class="ui-panel flex gap-3 p-4"
            >
              <InformationCircleIcon
                class="h-5 w-5 shrink-0 text-primary-600"
                aria-hidden="true"
              />
              <div class="min-w-0">
                <h2 class="text-sm font-semibold">
                  {{ t("demoShop.bannerTitle") }}
                </h2>
                <p class="mt-1 text-sm text-ios-secondary">
                  {{ t("demoShop.bannerBody") }}
                </p>
              </div>
            </section>

            <section
              v-if="cameForMissingServices"
              data-testid="shop-empty-services"
              class="ui-panel flex gap-3 p-4"
            >
              <InformationCircleIcon
                class="h-5 w-5 shrink-0 text-ios-secondary"
                aria-hidden="true"
              />
              <div class="min-w-0">
                <h2 class="text-sm font-semibold">
                  {{ t("shopMenu.noServicesTitle") }}
                </h2>
                <p class="mt-1 text-sm text-ios-secondary">
                  {{ t("shopMenu.noServicesDescription") }}
                </p>
              </div>
            </section>

            <div
              v-if="linkedTargetLabel || returnContext"
              data-testid="shop-menu-entry-context"
              class="flex flex-wrap items-center gap-x-4 text-sm text-ios-secondary"
            >
              <p v-if="linkedTargetLabel" class="min-w-0">
                {{
                  tWithParams("shopMenu.locatedTo", {
                    target: linkedTargetLabel,
                  })
                }}
              </p>
              <button
                v-if="returnContext"
                type="button"
                data-testid="shop-menu-return-context"
                class="ui-link text-left"
                @click="goToReturnContext"
              >
                {{
                  tWithParams("shopMenu.returnTo", {
                    place: returnContext.label,
                  })
                }}
              </button>
            </div>

            <div v-if="hasAvailableCatalogItems" class="relative">
              <MagnifyingGlassIcon
                class="pointer-events-none absolute inset-y-0 left-3.5 my-auto h-4 w-4 text-ios-tertiary"
                aria-hidden="true"
              />
              <input
                v-model="searchQuery"
                type="search"
                class="w-full pl-10"
                :placeholder="t('shopMenu.searchPlaceholder')"
                :aria-label="t('shopMenu.searchPlaceholder')"
              />
            </div>

            <!-- Nothing at all while the shop has no reviews. -->
            <ShopReviewsSection
              :restaurant-id="restaurantId"
              :rating="restaurant?.rating"
              :review-count="restaurant?.reviewCount"
            />
          </div>

          <section v-if="featuredItems.length > 0">
            <h2 class="text-lg font-semibold">
              {{ t("shopMenu.recommended") }}
            </h2>
            <DishList
              data-testid="featured-items"
              class="mt-3"
              featured
              :items="featuredItems"
              :first-position="0"
              :ordering-disabled="orderingBlocked"
              @add-to-cart="handleAddToCart"
              @view-details="handleViewDetails"
            />
          </section>

          <div
            v-if="visibleCategories.length > 0"
            data-testid="shop-dish-items"
            class="space-y-8"
          >
            <section
              v-for="(category, index) in visibleCategories"
              :id="menuCategoryElementId(category.id)"
              :key="category.id"
              class="scroll-mt-[var(--app-bar)]"
            >
              <h2 class="text-lg font-semibold">
                {{ getLocalizedMenuName(category, currentLanguage) }}
              </h2>
              <p
                v-if="category.description"
                class="mt-0.5 text-sm text-ios-secondary"
              >
                {{ category.description }}
              </p>
              <DishList
                class="mt-3"
                :items="getItemsByCategory(category.id)"
                :first-position="
                  index === 0 ? Math.min(featuredItems.length, 1) : undefined
                "
                :ordering-disabled="orderingBlocked"
                @add-to-cart="handleAddToCart"
                @view-details="handleViewDetails"
              />
            </section>
          </div>

          <section
            v-if="filteredProductItems.length > 0"
            data-testid="shop-product-items"
          >
            <h2 class="text-lg font-semibold">
              {{ t("markets.search.resultKind.product") }}
            </h2>
            <DishList
              class="mt-3"
              :items="filteredProductItems"
              :first-position="
                visibleCategories.length || featuredItems.length ? undefined : 0
              "
              :ordering-disabled="orderingBlocked"
              @add-to-cart="handleAddToCart"
              @view-details="handleViewDetails"
            />
          </section>

          <div
            v-if="
              isSearching &&
              visibleCategories.length === 0 &&
              filteredProductItems.length === 0
            "
            class="ui-empty-state"
          >
            <MagnifyingGlassIcon aria-hidden="true" />
            <h2>{{ t("shopMenu.noResults") }}</h2>
            <p>{{ t("shopMenu.tryOtherKeywords") }}</p>
            <button
              type="button"
              class="btn-secondary mt-2"
              @click="searchQuery = ''"
            >
              {{ t("shopMenu.clearSearch") }}
            </button>
          </div>

          <section
            v-if="serviceItems.length > 0"
            :id="SHOP_MENU_SERVICES_ELEMENT_ID"
            data-testid="shop-service-items"
            class="scroll-mt-[var(--app-bar)] space-y-3"
          >
            <h2 class="text-lg font-semibold">
              {{ t("shopMenu.servicesTitle") }}
            </h2>
            <ul class="ui-panel divide-y divide-ios-separator overflow-hidden">
              <li
                v-for="service in serviceItems"
                :id="serviceItemElementId(service.id)"
                :key="service.id"
                class="flex flex-wrap items-center gap-x-4 gap-y-3 p-4"
                :class="{ 'bg-primary-50': linkedServiceId === service.id }"
              >
                <div class="min-w-0 flex-1 basis-56">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 class="font-semibold">{{ service.name }}</h3>
                    <span class="badge">
                      {{
                        t(`serviceBooking.serviceType.${service.serviceType}`)
                      }}
                    </span>
                  </div>
                  <p
                    v-if="service.description"
                    class="mt-1 text-sm text-ios-secondary"
                  >
                    {{ service.description }}
                  </p>
                  <p
                    v-if="servicePriceLabel(service) || service.durationMinutes"
                    class="mt-1.5 flex flex-wrap items-baseline gap-x-3 text-sm"
                  >
                    <span
                      v-if="servicePriceLabel(service)"
                      class="font-semibold tabular-nums"
                    >
                      {{ servicePriceLabel(service) }}
                    </span>
                    <span
                      v-if="service.durationMinutes"
                      class="text-ios-secondary"
                    >
                      {{
                        tWithParams("serviceBooking.durationMinutes", {
                          minutes: service.durationMinutes,
                        })
                      }}
                    </span>
                  </p>
                  <p
                    v-if="service.tags?.length"
                    class="mt-1 text-xs text-ios-secondary"
                  >
                    {{ service.tags.slice(0, 4).join(" · ") }}
                  </p>
                </div>
                <button
                  v-if="service.requiresBooking"
                  type="button"
                  data-testid="shop-service-booking"
                  class="btn-secondary btn-sm"
                  @click="openServiceBooking(service)"
                >
                  {{ t("markets.search.bookDirect") }}
                </button>
                <a
                  v-else-if="safeExternalHref(service.bookingUrl)"
                  :href="safeExternalHref(service.bookingUrl)!"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn-secondary btn-sm"
                >
                  {{ t("markets.search.openBooking") }}
                </a>
              </li>
            </ul>
          </section>

          <div
            v-if="!hasAvailableCatalogItems"
            data-testid="shop-empty-menu"
            class="ui-empty-state"
          >
            <BookOpenIcon aria-hidden="true" />
            <h2>{{ t("shopMenu.noDishesTitle") }}</h2>
            <p>{{ t("shopMenu.noDishesDescription") }}</p>
          </div>

          <section
            v-if="marketMemberships.length > 0"
            data-testid="shop-market-context"
            class="space-y-3"
          >
            <h2 class="text-lg font-semibold">
              {{ t("shopMenu.marketsTitle") }}
            </h2>
            <ul class="ui-panel divide-y divide-ios-separator">
              <li
                v-for="membership in marketMemberships"
                :key="membership.marketId"
              >
                <button
                  type="button"
                  :data-testid="`shop-market-link-${membership.market.slug}`"
                  class="flex w-full items-center gap-3 rounded-2xl p-4 text-left transition-colors hover:bg-gray-500/5 active:bg-gray-500/10"
                  @click="openMarketPage(membership.marketUrl)"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block font-semibold">
                      {{ membership.market.name }}
                    </span>
                    <span
                      class="mt-0.5 flex flex-wrap gap-x-3 text-sm text-ios-secondary"
                    >
                      <span
                        :data-testid="`shop-market-type-${membership.market.slug}`"
                      >
                        {{ t(marketTypeLabelKey(membership.market.type)) }}
                      </span>
                      <span v-if="membership.stallNumber">
                        {{ membership.stallNumber }}
                      </span>
                    </span>
                  </span>
                  <ChevronRightIcon
                    class="h-5 w-5 shrink-0 text-ios-tertiary"
                    aria-hidden="true"
                  />
                </button>
              </li>
            </ul>
          </section>
        </div>

        <DesktopCartPanel
          v-if="isDesktop && !orderingBlocked"
          :items="shopCartStore.items"
          :item-count="shopCartStore.itemCount"
          :subtotal="shopCartStore.subtotal"
          @checkout="showCart = true"
          @remove-item="removeWithUndo(shopCartStore, $event)"
          @update-notes="shopCartStore.updateItemNotes"
          @update-quantity="shopCartStore.updateQuantity"
        />
      </template>
    </main>

    <!-- The cart shows a new dish by itself; this says it to a screen reader. -->
    <p class="sr-only" role="status" data-testid="cart-announcement">
      {{ announcement }}
    </p>

    <CartBar
      v-if="shopCartStore.itemCount > 0"
      :label="t('shopMenu.viewCart')"
      :count="shopCartStore.itemCount"
      :amount="formatPrice(shopCartStore.subtotal)"
      @open="showCart = true"
    />

    <MenuItemModal
      v-if="selectedItem"
      :item="selectedItem"
      :show="showItemModal"
      :ordering-disabled="orderingBlocked"
      @close="showItemModal = false"
      @add-to-cart="handleAddToCart"
    />

    <ShopCartModal
      :show="showCart"
      :restaurant-id="restaurantId"
      :shop-qr-code="shopQrCode"
      :waiting-ticket-id="waitingTicketId"
      :ordering-disabled="orderingBlocked"
      :fulfillment="shopFulfillment"
      :settings="restaurant?.settings"
      :is-demo="isDemo"
      @close="showCart = false"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  BookOpenIcon,
  CalendarDaysIcon,
  ChevronRightIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  MagnifyingGlassIcon,
} from "@heroicons/vue/24/outline";
import { useQuery } from "@tanstack/vue-query";
import { useToast } from "vue-toastification";
import { useI18n } from "@/composables/useI18n";
import { useAppStore } from "@/stores/app";
import { useMarketCartStore } from "@/stores/marketCart";
import { useShopCartStore } from "@/stores/shopCart";
import ActiveOrderRow from "@/components/ActiveOrderRow.vue";
import AppBar from "@/components/AppBar.vue";
import CartBar from "@/components/CartBar.vue";
import CartButton from "@/components/CartButton.vue";
import CategoryTabs from "@/components/CategoryTabs.vue";
import DesktopCartPanel from "@/components/DesktopCartPanel.vue";
import DishList from "@/components/DishList.vue";
import LanguageSwitcher from "@/components/LanguageSwitcher.vue";
import MenuItemModal from "@/components/MenuItemModal.vue";
import MenuSkeleton from "@/components/MenuSkeleton.vue";
import ShopCartModal from "@/components/ShopCartModal.vue";
import { useIsDesktop } from "@/composables/useBreakpoint";
import ShopReviewsSection from "@/components/reviews/ShopReviewsSection.vue";
import { useMenuRealtime } from "@/composables/useMenuRealtime";
import { menuApi } from "@/services/menuApi";
import { discoveryApi } from "@/services/discoveryApi";
import { shopQrApi } from "@/services/shopQrApi";
import { restaurantContactApi } from "@/services/restaurantContactApi";
import { useCartUndo } from "@/composables/useCartUndo";
import { useCurrency } from "@/composables/useCurrency";
import { useCategoryScrollSpy } from "@/composables/useCategoryScrollSpy";
import type {
  MenuItem,
  RestaurantServiceItem,
  SelectedCustomizations,
} from "@makanmasak/shared-types";
import { applyShopMenuSeoMeta } from "@/utils/seoMeta";
import {
  findMenuCategoryByQuery,
  findMenuItemByQuery,
  findServiceItemByQuery,
  menuCategoryElementId,
  menuItemElementId,
  SHOP_MENU_SERVICES_ELEMENT_ID,
  serviceItemElementId,
  shouldOpenServicesSection,
} from "@/utils/shopMenuDeepLink";
import { marketTypeLabelKey } from "@/utils/marketTypes";
import { safeExternalHref } from "@/utils/safeExternalHref";
import {
  getLocalizedMenuName,
  groupMenuItems,
  menuItemMatchesQuery,
} from "@/utils/localized-menu-content";

// Props
const props = defineProps<{
  restaurantId: string;
  shopQrCode?: string;
  waitingTicketId?: string;
  linkedItemId?: string | string[] | null;
  linkedCategoryName?: string | string[] | null;
  linkedServiceItemId?: string | string[] | null;
  linkedServices?: string | string[] | null;
  returnPath?: string | null;
  returnLabel?: string | null;
}>();

// Composables
const router = useRouter();
const route = useRoute();
const toast = useToast();
const { removeWithUndo } = useCartUndo();
const { t, tWithParams, currentLanguage } = useI18n();
const appStore = useAppStore();
const marketCartStore = useMarketCartStore();
const shopCartStore = useShopCartStore();
const isDesktop = useIsDesktop();
const { formatPrice } = useCurrency();

// State
const searchQuery = ref("");
const { activeCategoryId, scrollToCategory } = useCategoryScrollSpy(
  () => visibleCategories.value.map((category) => category.id),
  menuCategoryElementId,
);
const selectedItem = ref<MenuItem | null>(null);
const showItemModal = ref(false);
const announcement = ref("");
const showCart = ref(false);
const openedLinkedItemId = ref<number | null>(null);
const openedLinkedCategoryId = ref<number | null>(null);
const openedLinkedServiceItemId = ref<number | null>(null);
const openedServicesSection = ref(false);

// 初始化店家購物車
const FULFILLMENT_TYPES = ["dine-in", "takeaway", "delivery"] as const;

onMounted(() => {
  shopCartStore.initializeCart(props.restaurantId);
  // The order-type page puts the diner's choice in the URL. A restored cart
  // from an earlier visit must not override it, or a diner who just picked
  // 外帶 sees 內用 on the badge (and the cart) instead.
  const requested = route.query?.fulfillmentType;
  if (
    typeof requested === "string" &&
    (FULFILLMENT_TYPES as readonly string[]).includes(requested) &&
    requested !== shopCartStore.fulfillmentType
  ) {
    shopCartStore.setFulfillmentType(
      requested as (typeof FULFILLMENT_TYPES)[number],
    );
  }
});

// API Queries
const { data: restaurant, isLoading: isLoadingRestaurant } = useQuery({
  queryKey: computed(() => ["restaurant", props.restaurantId]),
  queryFn: () => menuApi.getRestaurant(props.restaurantId),
  staleTime: 5 * 60 * 1000, // 5分鐘
});

// The onboarding page's showcase shop: the server refuses its orders
// (DEMO_RESTAURANT), so say so up front instead of at checkout.
const isDemo = computed(() => restaurant.value?.isDemo === true);

const fulfillmentLabel = computed(() => {
  switch (shopCartStore.fulfillmentType) {
    case "delivery":
      return t("shopCart.delivery");
    case "dine-in":
      return t("orderTypeLanding.dineIn");
    default:
      return t("shopCart.takeaway");
  }
});

// Same source OrderTypeLandingView gates its three buttons on, so the cart
// cannot offer a method the landing page refused to show.
const shopFulfillment = computed(() => ({
  dineIn: restaurant.value?.settings?.enableDineIn ?? false,
  takeaway: restaurant.value?.settings?.enableTakeaway ?? false,
  delivery: restaurant.value?.settings?.enableDelivery ?? false,
}));

let freshMenuRead = false;
const {
  data: menuStructure,
  isLoading: isLoadingMenu,
  error: menuError,
  refetch,
} = useQuery({
  queryKey: computed(() => ["menu", props.restaurantId] as const),
  queryFn: ({ queryKey }) => {
    const fresh = freshMenuRead;
    freshMenuRead = false;
    return menuApi.getMenu(queryKey[1], undefined, { fresh });
  },
  staleTime: 2 * 60 * 1000, // 2分鐘
  refetchOnWindowFocus: true,
});

useMenuRealtime(
  () => props.restaurantId,
  async () => {
    freshMenuRead = true;
    await refetch({ cancelRefetch: false });
    if (freshMenuRead) await refetch({ cancelRefetch: false });
  },
  () => !isLoadingMenu.value,
);

const { data: serviceItemsData } = useQuery({
  queryKey: ["restaurant-service-items", props.restaurantId],
  queryFn: () => restaurantContactApi.listServiceItems(props.restaurantId),
  staleTime: 5 * 60 * 1000,
});

const { data: restaurantMarketsData } = useQuery({
  queryKey: ["restaurant-markets", props.restaurantId],
  queryFn: () => discoveryApi.getRestaurantMarkets(props.restaurantId),
  staleTime: 5 * 60 * 1000,
});

/**
 * This page is not only reached through `OrderTypeLandingView`. Market and
 * discovery vendor links (`openDishVendor`, `openServiceVendor`) and plain
 * bookmarks open it directly, so the entry page's checks do not cover it and
 * the same two questions have to be asked again here.
 *
 * The answer only removes ordering, never the menu: browsing a shop that has
 * paused QR orders is a legitimate thing to do, and a market page that links
 * to a vendor should not turn into a dead end.
 */
const { data: shopQrVerification } = useQuery({
  queryKey: ["shop-qr-verify", props.shopQrCode],
  queryFn: () => shopQrApi.verify(props.shopQrCode as string),
  enabled: Boolean(props.shopQrCode),
  staleTime: 5 * 60 * 1000,
  // A failed request is not a verdict — `shopQrApi.verify` only resolves for a
  // real answer and rethrows the rest, so leaving this undefined on error keeps
  // a flaky network from locking a valid shop out of ordering.
  retry: 1,
});

// Computed
const isLoading = computed(
  () => isLoadingRestaurant.value || isLoadingMenu.value,
);

/**
 * Why ordering is off, or null when it is on. Mirrors `OrderTypeLandingView`'s
 * `BlockedReason`, and like it defers to the server on both questions rather
 * than inferring anything from the route.
 *
 * Undecided while the restaurant is still loading: assuming "blocked" would
 * flash a warning at every visitor, and assuming "fine" would let a tap land
 * in the window before the answer arrives. `isLoading` already hides the menu
 * until then, so neither happens.
 */
const orderingBlockedReason = computed<"qrRevoked" | "shopDisabled" | null>(
  () => {
    if (!restaurant.value) return null;

    const verification = shopQrVerification.value;
    if (
      verification &&
      (!verification.valid || verification.restaurantId !== props.restaurantId)
    ) {
      return "qrRevoked";
    }

    return restaurant.value.enableShopMode ? null : "shopDisabled";
  },
);

const orderingBlocked = computed(() => orderingBlockedReason.value !== null);

/**
 * Spelled out rather than interpolated, so the keys stay greppable from the
 * locale files and a new reason without copy fails to compile.
 */
const BLOCKED_COPY: Record<
  "qrRevoked" | "shopDisabled",
  { title: string; description: string }
> = {
  qrRevoked: {
    title: "shopMenu.qrRevokedTitle",
    description: "shopMenu.qrRevokedDescription",
  },
  shopDisabled: {
    title: "shopMenu.shopDisabledTitle",
    description: "shopMenu.shopDisabledDescription",
  },
};

const categories = computed(() => menuStructure.value?.categories || []);
const menuItems = computed(() => menuStructure.value?.menuItems || []);

const serviceItems = computed(() => serviceItemsData.value || []);
const cameForMissingServices = computed(
  () =>
    (linkedServicesSection.value || !!props.linkedServiceItemId) &&
    serviceItemsData.value?.length === 0,
);
const isProductCatalogItem = (item: MenuItem) => item.catalogType === "product";
const isDishMenuItem = (item: MenuItem) =>
  !item.catalogType || item.catalogType === "menu_item";
const hasAvailableCatalogItems = computed(() =>
  menuItems.value.some((item: MenuItem) => item.isAvailable),
);
const visibleCategories = computed(() =>
  categories.value.filter(
    (category) => getItemsByCategory(category.id).length > 0,
  ),
);
const categoryTabs = computed(() =>
  visibleCategories.value.map((category) => ({
    id: category.id,
    label: getLocalizedMenuName(category, currentLanguage?.value),
  })),
);
const marketMemberships = computed(
  () => restaurantMarketsData.value?.memberships ?? [],
);
const linkedMenuItem = computed(() =>
  findMenuItemByQuery(menuItems.value, props.linkedItemId),
);
const linkedService = computed(() =>
  findServiceItemByQuery(serviceItems.value, props.linkedServiceItemId),
);
const linkedServiceId = computed(() => linkedService.value?.id ?? null);
const linkedServicesSection = computed(() =>
  shouldOpenServicesSection(props.linkedServices),
);
const returnContext = computed(() => {
  const path = props.returnPath?.trim();
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;

  const label = props.returnLabel?.trim() || t("shopMenu.previousPage");
  return { path, label };
});
const marketEntryContext = computed(() => {
  const context = returnContext.value;
  if (!context) return null;

  const match = context.path.match(/^\/markets\/([^/?#]+)/);
  if (!match) return null;

  const marketSlug = decodeURIComponent(match[1]);
  const membership = marketMemberships.value.find(
    (entry) => entry.market.slug === marketSlug,
  );

  return {
    slug: marketSlug,
    name: membership?.market.name ?? (props.returnLabel?.trim() || marketSlug),
  };
});
const currentMarketCart = computed(() =>
  marketEntryContext.value
    ? marketCartStore.cartForMarket(marketEntryContext.value.slug)
    : null,
);
const marketCartItemCount = computed(() =>
  currentMarketCart.value
    ? marketCartStore.itemCountForCart(currentMarketCart.value)
    : 0,
);
const showMarketCart = computed(() => marketCartItemCount.value > 0);
const marketCartSubtotal = computed(() =>
  currentMarketCart.value
    ? marketCartStore.subtotalForCart(currentMarketCart.value)
    : 0,
);
const linkedTargetLabel = computed(() => {
  // The name was already localised here; the "服務／商品／餐點：" prefix was not,
  // so an English visitor got the mixed string "餐點：Hainanese Chicken Rice".
  // Each locale owns the whole label, punctuation included — a shared
  // "{kind}：{name}" template would impose the CJK colon on every language.
  if (linkedService.value) {
    return tWithParams("shopMenu.targetService", {
      name: linkedService.value.name,
    });
  }
  if (linkedMenuItem.value) {
    const name = getLocalizedMenuName(
      linkedMenuItem.value,
      currentLanguage?.value,
    );
    return isProductCatalogItem(linkedMenuItem.value)
      ? tWithParams("shopMenu.targetProduct", { name })
      : tWithParams("shopMenu.targetDish", { name });
  }
  return "";
});

const isSearching = computed(() => searchQuery.value.trim() !== "");
/** Not while searching: the results come first then. */
const featuredItems = computed(() =>
  isSearching.value
    ? []
    : menuItems.value.filter(
        (item: MenuItem) =>
          isDishMenuItem(item) && item.isFeatured && item.isAvailable,
      ),
);

const productItems = computed(() =>
  menuItems.value
    .filter((item: MenuItem) => isProductCatalogItem(item) && item.isAvailable)
    .sort((a: MenuItem, b: MenuItem) => a.sortOrder - b.sortOrder),
);

const filteredProductItems = computed(() => {
  if (!isSearching.value) return productItems.value;

  const query = searchQuery.value.toLowerCase().trim();
  return productItems.value.filter((item: MenuItem) =>
    menuItemMatchesQuery(item, query),
  );
});

const itemsByCategory = computed(() =>
  groupMenuItems(menuItems.value, searchQuery.value, isDishMenuItem),
);
const getItemsByCategory = (categoryId: number) => {
  return itemsByCategory.value.get(categoryId) ?? [];
};

const servicePriceLabel = (service: RestaurantServiceItem) => {
  if (service.priceLabel) return service.priceLabel;
  if (typeof service.priceCents === "number") {
    return formatPrice(service.priceCents / 100);
  }
  return "";
};

const goToReturnContext = () => {
  if (!returnContext.value) return;
  router.push(returnContext.value.path);
};

const currentShopPath = () => {
  const path = route.fullPath || route.path;
  if (!path || !path.startsWith("/") || path.startsWith("//")) {
    return `/restaurant/${props.restaurantId}/shop/menu`;
  }
  return path;
};

const openMarketPage = (marketUrl: string) => {
  const url = new URL(marketUrl, "https://makan.local");
  url.searchParams.set("returnPath", currentShopPath());
  url.searchParams.set(
    "returnLabel",
    restaurant.value?.name ?? t("shopMenu.shop"),
  );

  router.push(`${url.pathname}${url.search}${url.hash}`);
};

const openServiceBooking = (service: RestaurantServiceItem) => {
  router.push({
    name: "ServiceBooking",
    params: {
      restaurantId: props.restaurantId,
      serviceItemId: String(service.id),
    },
  });
};

const openReservation = () => {
  router.push({
    name: "Reservation",
    params: { restaurantId: props.restaurantId },
  });
};

const goBack = () => {
  if (returnContext.value) {
    goToReturnContext();
    return;
  }
  router.back();
};

const handleAddToCart = (data: {
  item: MenuItem;
  quantity: number;
  customizations?: SelectedCustomizations;
  notes?: string;
}) => {
  // Every add, from a card or from the dish sheet, arrives here, which
  // is why the check lives at this one point rather than at each button. The
  // buttons are disabled too; this is what holds if one is ever missed.
  const blocked = orderingBlockedReason.value;
  if (blocked) {
    toast.error(t(BLOCKED_COPY[blocked].title));
    return;
  }

  shopCartStore.addItem(
    data.item,
    data.quantity,
    data.customizations,
    data.notes,
  );

  if (marketEntryContext.value) {
    marketCartStore.addItem({
      marketSlug: marketEntryContext.value.slug,
      marketName: marketEntryContext.value.name,
      restaurantId: props.restaurantId,
      restaurantName: restaurant.value?.name ?? t("shopMenu.shop"),
      currency: (
        restaurant.value?.settings as { currency?: string } | undefined
      )?.currency,
      item: data.item,
      quantity: data.quantity,
      customizations: data.customizations,
      notes: data.notes,
    });
  }

  announcement.value = `${tWithParams("toast.itemAdded", {
    name: getLocalizedMenuName(data.item, currentLanguage?.value),
    quantity: data.quantity,
  })} · ${t("cart.title")} (${shopCartStore.itemCount})`;

  showItemModal.value = false;
};

const handleViewDetails = (item: MenuItem) => {
  selectedItem.value = item;
  showItemModal.value = true;
};

const scrollToLinkedCategory = async () => {
  const category = findMenuCategoryByQuery(
    categories.value,
    props.linkedCategoryName,
  );
  if (!category || openedLinkedCategoryId.value === category.id) return;

  openedLinkedCategoryId.value = category.id;
  await nextTick();
  scrollToCategory(category.id);
};

const openLinkedMenuItem = async () => {
  const item = linkedMenuItem.value;
  if (!item) {
    await scrollToLinkedCategory();
    return;
  }
  if (openedLinkedItemId.value === item.id) return;

  openedLinkedItemId.value = item.id;
  openedLinkedCategoryId.value = item.categoryId;
  activeCategoryId.value = item.categoryId;
  await nextTick();

  document.getElementById(menuItemElementId(item.id))?.scrollIntoView({
    behavior: "smooth",
    block: "center",
  });
  handleViewDetails(item);
};

const scrollToLinkedServiceItem = async () => {
  const service = linkedService.value;
  if (!service || openedLinkedServiceItemId.value === service.id) return;

  await nextTick();

  const element = document.getElementById(serviceItemElementId(service.id));
  if (!element) return;

  openedLinkedServiceItemId.value = service.id;
  element.scrollIntoView({
    behavior: "smooth",
    block: "center",
  });
};

const scrollToLinkedServicesSection = async () => {
  if (
    !linkedServicesSection.value ||
    linkedService.value ||
    openedServicesSection.value ||
    serviceItems.value.length === 0
  ) {
    return;
  }

  await nextTick();

  const element = document.getElementById(SHOP_MENU_SERVICES_ELEMENT_ID);
  if (!element) return;

  openedServicesSection.value = true;
  element.scrollIntoView({
    behavior: "smooth",
    block: "start",
  });
};

onMounted(() => {
  // 設定餐廳上下文（店家模式）
  if (restaurant.value) {
    appStore.setRestaurantContext(restaurant.value, 0); // 0 表示店家模式無桌號
  }
});

// 監聽餐廳資料變化
watch(restaurant, (newRestaurant) => {
  if (newRestaurant) {
    appStore.setRestaurantContext(newRestaurant, 0);
  }
});

watch(
  [restaurant, menuStructure],
  ([newRestaurant, newMenuStructure]) => {
    if (!newRestaurant || !newMenuStructure) return;

    applyShopMenuSeoMeta({
      restaurant: newRestaurant,
      categories: newMenuStructure.categories,
      menuItems: newMenuStructure.menuItems,
      path: route.path,
    });
  },
  { immediate: true },
);

// Nothing to scroll to until the page is drawn, whichever answer comes first.
watch(
  [
    isLoading,
    menuStructure,
    () => props.linkedItemId,
    () => props.linkedCategoryName,
  ],
  () => {
    if (!isLoading.value) openLinkedMenuItem();
  },
  { immediate: true },
);

watch(
  [
    isLoading,
    serviceItems,
    () => props.linkedServiceItemId,
    () => props.linkedServices,
  ],
  () => {
    if (isLoading.value) return;
    scrollToLinkedServiceItem();
    scrollToLinkedServicesSection();
  },
  { immediate: true },
);
</script>
