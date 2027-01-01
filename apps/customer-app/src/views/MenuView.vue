<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      wide
      :title="
        restaurant?.name ??
        t(isLoadingRestaurant ? 'common.loading' : 'common.menu')
      "
      :subtitle="`${t('orderTracking.tableNumber')} ${orderContextLabel}`"
      @back="router.push('/')"
    >
      <template #actions>
        <LanguageSwitcher compact />
        <button
          type="button"
          data-testid="menu-reservation"
          class="btn-ghost btn-icon"
          :aria-label="t('reservationBooking.title')"
          @click="openReservation"
        >
          <CalendarDaysIcon aria-hidden="true" />
        </button>
        <CartButton
          :count="activeCartItemCount"
          @click="router.push(activeCartRoute)"
        />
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
    </AppBar>

    <main
      class="mx-auto max-w-lg px-4 pb-32 pt-4 md:max-w-3xl md:px-6 lg:flex lg:max-w-6xl lg:items-start lg:gap-8 lg:px-8 lg:pb-12 lg:pt-6"
    >
      <MenuSkeleton v-if="isLoading" />

      <div
        v-else-if="tableValidationError || menuError"
        role="alert"
        class="ui-empty-state flex-1"
      >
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

            <div
              v-if="groupOrder.removedFromGroup.value"
              data-testid="group-removed"
              role="status"
              class="ui-panel flex gap-3 p-4"
            >
              <InformationCircleIcon
                class="h-5 w-5 shrink-0 text-ios-secondary"
                aria-hidden="true"
              />
              <div class="min-w-0">
                <h2 class="text-sm font-semibold">
                  {{ t("group.removedTitle") }}
                </h2>
                <p class="mt-1 text-sm text-ios-secondary">
                  {{ t("group.removedDesc") }} {{ t("group.removedMenuHint") }}
                </p>
              </div>
            </div>

            <section data-testid="group-order-entry" class="ui-panel p-4">
              <template v-if="isGroupMode">
                <h2 class="text-sm font-semibold">
                  {{ t("group.orderingInGroup") }}
                </h2>
                <p class="mt-0.5 text-sm text-ios-secondary">
                  {{
                    tWithParams("group.groupCartItemCount", {
                      count: activeCartItemCount,
                    })
                  }}
                </p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <button
                    data-testid="group-cart-link"
                    type="button"
                    class="btn-primary btn-sm"
                    @click="router.push(groupCartRoute)"
                  >
                    {{ t("group.viewSharedCart") }}
                  </button>
                  <button
                    data-testid="group-invite-toggle"
                    type="button"
                    :aria-expanded="showGroupInvite ? 'true' : 'false'"
                    class="btn-secondary btn-sm"
                    @click="showGroupInvite = !showGroupInvite"
                  >
                    {{ t("group.inviteButton") }}
                  </button>
                  <button
                    data-testid="leave-group-mode"
                    type="button"
                    class="btn-ghost btn-sm"
                    @click="leaveGroupMode"
                  >
                    {{ t("group.leaveGroupMode") }}
                  </button>
                </div>

                <InvitePanel
                  v-if="showGroupInvite"
                  ref="invitePanel"
                  class="mt-5 !bg-transparent !p-0 !shadow-none"
                  :share-code="groupOrder.groupOrder.value?.shareCode ?? ''"
                  :share-link="groupOrder.getShareLink()"
                />

                <p
                  v-if="cartStore.itemCount > 0"
                  data-testid="personal-cart-hidden"
                  class="mt-3 text-sm text-ios-secondary"
                >
                  {{
                    tWithParams("group.personalCartHidden", {
                      count: cartStore.itemCount,
                    })
                  }}
                </p>
                <p
                  v-if="isAddingGroupItem"
                  data-testid="group-add-pending"
                  role="status"
                  class="mt-3 text-sm text-ios-secondary"
                >
                  {{
                    tWithParams("group.addingItems", {
                      count: pendingGroupAddCount,
                    })
                  }}
                </p>
              </template>

              <template v-else>
                <div class="flex items-center justify-between gap-4">
                  <div class="min-w-0">
                    <h2 class="text-sm font-semibold">
                      {{ t("group.startFromMenuTitle") }}
                    </h2>
                    <p class="mt-0.5 text-xs text-ios-secondary">
                      {{ t("group.startFromMenuDesc") }}
                    </p>
                  </div>
                  <button
                    data-testid="start-group-order-button"
                    type="button"
                    :aria-expanded="showGroupStartForm ? 'true' : 'false'"
                    class="btn-secondary btn-sm shrink-0"
                    @click="showGroupStartForm = !showGroupStartForm"
                  >
                    {{ t("group.startGroupOrder") }}
                  </button>
                </div>

                <form
                  v-if="showGroupStartForm"
                  data-testid="group-create-form"
                  class="mt-4 space-y-4"
                  @submit.prevent="createGroupOrderFromMenu"
                >
                  <div>
                    <label for="group-host-name" class="label">
                      {{ t("group.hostName") }}
                    </label>
                    <input
                      id="group-host-name"
                      v-model="groupHostName"
                      data-testid="group-host-name-input"
                      class="w-full"
                      autocomplete="name"
                      type="text"
                      :placeholder="t('group.hostNamePlaceholder')"
                      :aria-invalid="groupOrderError ? 'true' : undefined"
                      aria-describedby="group-host-name-error"
                    />
                    <p
                      v-if="groupOrderError"
                      id="group-host-name-error"
                      data-testid="group-order-error"
                      role="alert"
                      class="ui-field-error"
                    >
                      {{ groupOrderError }}
                    </p>
                  </div>
                  <button
                    data-testid="group-create-submit"
                    type="submit"
                    class="btn-primary w-full"
                    :disabled="isCreatingGroupOrder"
                  >
                    {{
                      isCreatingGroupOrder
                        ? t("group.creating")
                        : t("group.createAndOpen")
                    }}
                  </button>
                </form>
              </template>
            </section>

            <div class="relative">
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
              @add-to-cart="handleAddToCart"
              @view-details="handleViewDetails"
            />
          </section>

          <section
            v-for="(category, index) in visibleCategories"
            :id="`category-${category.id}`"
            :key="category.id"
            class="scroll-mt-32"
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
              @add-to-cart="handleAddToCart"
              @view-details="handleViewDetails"
            />
          </section>

          <div v-if="visibleCategories.length === 0" class="ui-empty-state">
            <template v-if="isSearching">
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
            </template>
            <template v-else>
              <BookOpenIcon aria-hidden="true" />
              <h2>{{ t("shopMenu.noDishesTitle") }}</h2>
              <p>{{ t("shopMenu.noDishesDescription") }}</p>
            </template>
          </div>
        </div>

        <DesktopCartPanel
          v-if="isDesktop && !isGroupMode"
          :items="cartStore.items"
          :item-count="cartStore.itemCount"
          :subtotal="cartStore.subtotal"
          @checkout="router.push(cartRoute)"
          @remove-item="removeWithUndo(cartStore, $event)"
          @update-notes="cartStore.updateItemNotes"
          @update-quantity="cartStore.updateQuantity"
        />
      </template>
    </main>

    <!-- The cart shows a new dish by itself; this says it to a screen reader. -->
    <p class="sr-only" role="status" data-testid="cart-announcement">
      {{ announcement }}
    </p>

    <!--
      v-show, not v-if: dropping this node would let the personal-cart bar
      below take its place. Hidden while the invite is on screen so it does
      not sit on the QR code; the group card above it has the same button.
    -->
    <CartBar
      v-if="isGroupMode"
      v-show="!isInviteOnScreen"
      data-testid="group-cart-bar"
      :label="
        isAddingGroupItem
          ? tWithParams('group.addingItems', { count: pendingGroupAddCount })
          : t('group.viewSharedCart')
      "
      :count="activeCartItemCount"
      @open="router.push(groupCartRoute)"
    />
    <CartBar
      v-else-if="cartStore.itemCount > 0"
      :label="t('shopMenu.viewCart')"
      :count="cartStore.itemCount"
      :amount="formatPrice(cartStore.subtotal)"
      @open="router.push(cartRoute)"
    />

    <MenuItemModal
      v-if="selectedItem"
      :item="selectedItem"
      :show="showItemModal"
      @close="showItemModal = false"
      @add-to-cart="handleAddToCart"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from "vue";
import {
  BookOpenIcon,
  CalendarDaysIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  MagnifyingGlassIcon,
} from "@heroicons/vue/24/outline";
import { useElementVisibility } from "@vueuse/core";
import { useRouter } from "vue-router";
import { useQuery } from "@tanstack/vue-query";
import { useToast } from "vue-toastification";
import { useI18n } from "@/composables/useI18n";
import { getGroupOrderErrorI18nKey } from "@/utils/group-order-error";
import { useSeatContext } from "@/composables/useSeatContext";
import { useGroupOrder } from "@/composables/useGroupOrder";
import { useAppStore } from "@/stores/app";
import { useCartStore } from "@/stores/cart";
import ActiveOrderRow from "@/components/ActiveOrderRow.vue";
import AppBar from "@/components/AppBar.vue";
import CartBar from "@/components/CartBar.vue";
import CartButton from "@/components/CartButton.vue";
import CategoryTabs from "@/components/CategoryTabs.vue";
import DesktopCartPanel from "@/components/DesktopCartPanel.vue";
import DishList from "@/components/DishList.vue";
import InvitePanel from "@/components/group/InvitePanel.vue";
import LanguageSwitcher from "@/components/LanguageSwitcher.vue";
import MenuItemModal from "@/components/MenuItemModal.vue";
import MenuSkeleton from "@/components/MenuSkeleton.vue";
import { useIsDesktop } from "@/composables/useBreakpoint";
import { useMenuRealtime } from "@/composables/useMenuRealtime";
import { menuApi } from "@/services/menuApi";
import { useCartUndo } from "@/composables/useCartUndo";
import { useCurrency } from "@/composables/useCurrency";
import { useCategoryScrollSpy } from "@/composables/useCategoryScrollSpy";
import type {
  MenuItem,
  SelectedCustomizations,
} from "@makanmasak/shared-types";
import {
  getLocalizedMenuName,
  groupMenuItems,
} from "@/utils/localized-menu-content";
import {
  clearActiveGroupOrder,
  readActiveGroupOrder,
} from "@/utils/groupOrderSession";

// Props
const props = defineProps<{
  restaurantId: string;
  tableId: number;
}>();

// Composables
const router = useRouter();
const toast = useToast();
const { removeWithUndo } = useCartUndo();
const { t, tWithParams, currentLanguage } = useI18n();
const appStore = useAppStore();
const cartStore = useCartStore();
const isDesktop = useIsDesktop();
const { formatPrice } = useCurrency();
const groupOrder = useGroupOrder({
  restaurantId: props.restaurantId,
  tableId: String(props.tableId),
});

// State
const searchQuery = ref("");
const { activeCategoryId, scrollToCategory } = useCategoryScrollSpy(
  () => visibleCategories.value.map((category) => category.id),
  (id) => `category-${id}`,
);
const selectedItem = ref<MenuItem | null>(null);
const showItemModal = ref(false);
const announcement = ref("");
const hasRedirectedInvalidTable = ref(false);
const showGroupStartForm = ref(false);
const showGroupInvite = ref(false);
const invitePanel = ref<InstanceType<typeof InvitePanel> | null>(null);
const isInviteInView = useElementVisibility(invitePanel);
/** VueUse keeps its last answer once the element is gone. */
const isInviteOnScreen = computed(
  () => showGroupInvite.value && isInviteInView.value,
);
const groupHostName = ref("");
const groupOrderError = ref("");
const isCreatingGroupOrder = ref(false);
const isAddingGroupItem = ref(false);
const pendingGroupAddCount = ref(0);
let groupAddQueue: Promise<void> = Promise.resolve();
/**
 * The pending restore of this table's stored group order. Group mode stays off
 * until loadGroupOrder answers, so an addition made before then has to wait
 * for the answer rather than be routed by it being off.
 */
let groupRestore: Promise<void> = Promise.resolve();

const isValidTableId = computed(
  () => Number.isInteger(props.tableId) && props.tableId > 0,
);

const redirectInvalidTable = () => {
  if (hasRedirectedInvalidTable.value) return;

  hasRedirectedInvalidTable.value = true;
  router.replace({
    name: "Error",
    query: {
      code: "INVALID_TABLE",
      message: t("shopMenu.invalidTable"),
    },
  });
};

const {
  data: tableValidation,
  isLoading: isLoadingTableValidation,
  error: tableValidationError,
} = useQuery({
  queryKey: computed(() => [
    "table-validation",
    props.restaurantId,
    props.tableId,
  ]),
  queryFn: async () => {
    if (!isValidTableId.value) {
      return { isValid: false };
    }
    return menuApi.validateTable(props.restaurantId, props.tableId);
  },
  retry: false,
  // Checked on every visit; long enough to use the answer prefetchMenu asked
  // for while this page was downloading.
  staleTime: 10 * 1000,
});

const isTableValid = computed(() => tableValidation.value?.isValid === true);

// The route carries the numeric table id, but the diner reads the label printed
// on the table ("A1"), and staff route food by that label too. Showing the id
// invites the wrong table being served, so prefer the validated number and only
// fall back to the id before validation resolves.
const tableLabel = computed(
  () => tableValidation.value?.table?.number ?? String(props.tableId),
);

const { seatId, seatLabel, seatQuery } = useSeatContext();

const orderContextLabel = computed(() =>
  seatLabel.value
    ? tWithParams("menu.seatContext", {
        table: tableLabel.value,
        seat: seatLabel.value,
      })
    : tableLabel.value,
);

const cartRoute = computed(() => ({
  name: "Cart",
  params: {
    restaurantId: props.restaurantId,
    tableId: props.tableId,
  },
  query: seatQuery.value,
}));

function openReservation() {
  router.push({
    name: "Reservation",
    params: { restaurantId: props.restaurantId },
  });
}

const groupCartRoute = computed(() => ({
  name: "GroupOrder",
  params: {
    groupOrderId: groupOrder.groupOrder.value?.id ?? "",
  },
}));

const isLoadedGroupForCurrentTable = computed(() => {
  const loaded = groupOrder.groupOrder.value;
  return (
    loaded?.restaurantId === props.restaurantId &&
    loaded?.tableId === String(props.tableId)
  );
});

const isGroupMode = computed(
  () =>
    groupOrder.groupOrder.value?.status === "active" &&
    isLoadedGroupForCurrentTable.value &&
    !!groupOrder.currentMemberId.value,
);

const activeCartRoute = computed(() =>
  isGroupMode.value ? groupCartRoute.value : cartRoute.value,
);

const activeCartItemCount = computed(() => {
  if (!isGroupMode.value) return cartStore.itemCount;
  return (
    groupOrder.groupOrder.value?.cartItems.reduce(
      (count, item) => count + item.quantity,
      0,
    ) ?? 0
  );
});

// API Queries
const { data: restaurant, isLoading: isLoadingRestaurant } = useQuery({
  queryKey: computed(() => ["restaurant", props.restaurantId]),
  queryFn: () => menuApi.getRestaurant(props.restaurantId),
  staleTime: 5 * 60 * 1000, // 5分鐘
});

let freshMenuRead = false;
const {
  data: menuStructure,
  isLoading: isLoadingMenu,
  error: menuError,
  refetch,
} = useQuery({
  queryKey: computed(
    () => ["menu", props.restaurantId, props.tableId] as const,
  ),
  queryFn: ({ queryKey }) => {
    const fresh = freshMenuRead;
    freshMenuRead = false;
    return menuApi.getMenu(queryKey[1], queryKey[2], { fresh });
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

// Computed
const isLoading = computed(
  () =>
    isLoadingTableValidation.value ||
    isLoadingRestaurant.value ||
    isLoadingMenu.value,
);
const categories = computed(() => menuStructure.value?.categories || []);
const menuItems = computed(() => menuStructure.value?.menuItems || []);

const isSearching = computed(() => searchQuery.value.trim() !== "");
/** Not while searching: the results come first then. */
const featuredItems = computed(() =>
  isSearching.value
    ? []
    : menuItems.value.filter(
        (item: MenuItem) => item.isFeatured && item.isAvailable,
      ),
);

/** Categories with something to show, for the tabs and the sections alike. */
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
const itemsByCategory = computed(() =>
  groupMenuItems(menuItems.value, searchQuery.value),
);
const getItemsByCategory = (categoryId: number) => {
  return itemsByCategory.value.get(categoryId) ?? [];
};

async function createGroupOrderFromMenu(): Promise<void> {
  if (isCreatingGroupOrder.value) return;
  const hostName = groupHostName.value.trim();
  if (!hostName) {
    groupOrderError.value = t("group.hostNameRequired");
    return;
  }

  isCreatingGroupOrder.value = true;
  groupOrderError.value = "";

  try {
    const groupOrderId = await groupOrder.createGroupOrder({
      hostName,
      tableId: String(props.tableId),
    });

    if (!groupOrderId) {
      // createGroupOrder catches its own failure into the composable's error
      // ref, which holds a translation key rather than a message.
      groupOrderError.value = t(groupOrder.error.value ?? "group.createFailed");
      return;
    }

    // Stay on the menu in group mode so the table starts ordering right away;
    // the invite opens once because nobody else is in the group yet.
    showGroupStartForm.value = false;
    showGroupInvite.value = true;
    void connectActiveGroupOrder(groupOrderId);
  } catch (error) {
    groupOrderError.value = t(
      getGroupOrderErrorI18nKey(error, "group.createFailed"),
    );
  } finally {
    isCreatingGroupOrder.value = false;
  }
}

async function restoreActiveGroupOrder(): Promise<void> {
  if (!isValidTableId.value) return;

  const activeGroupOrder = readActiveGroupOrder(
    props.restaurantId,
    String(props.tableId),
  );
  if (!activeGroupOrder) return;

  try {
    await groupOrder.loadGroupOrder(activeGroupOrder.groupOrderId);
    const loaded = groupOrder.groupOrder.value;
    if (
      loaded?.restaurantId !== props.restaurantId ||
      loaded?.tableId !== String(props.tableId) ||
      loaded?.status !== "active"
    ) {
      clearLoadedGroupMode();
      return;
    }
    // Reopen the invite after a reload while the host is still alone; once
    // someone has joined, it stays behind the 邀請 button.
    showGroupInvite.value =
      groupOrder.isHost.value && (loaded.members?.length ?? 0) <= 1;
    void connectActiveGroupOrder(activeGroupOrder.groupOrderId);
  } catch {
    clearLoadedGroupMode();
  }
}

const handleAddToCart = async (data: {
  item: MenuItem;
  quantity: number;
  customizations?: SelectedCustomizations;
  notes?: string;
}) => {
  // Returning from the shared cart remounts this view with group mode off
  // until the stored group has loaded. Deciding before then put the item in
  // the personal cart, which group mode hides, so it never reached the group.
  await groupRestore;

  if (isGroupMode.value) {
    enqueueGroupCartAddition(data);
    return;
  }

  cartStore.addItem(data.item, data.quantity, data.customizations, data.notes);
  announcement.value = `${tWithParams("toast.itemAdded", {
    name: getLocalizedMenuName(data.item, currentLanguage?.value),
    quantity: data.quantity,
  })} · ${t("cart.title")} (${cartStore.itemCount})`;

  showItemModal.value = false;
};

function clearLoadedGroupMode(): void {
  groupOrder.disconnectRealtime();
  clearActiveGroupOrder(props.restaurantId, String(props.tableId));
  groupOrder.groupOrder.value = null;
  groupOrder.currentMemberId.value = "";
  groupOrderError.value = "";
}

function leaveGroupMode(): void {
  clearLoadedGroupMode();
  showGroupStartForm.value = false;
  showGroupInvite.value = false;
}

async function connectActiveGroupOrder(groupOrderId: string): Promise<void> {
  if (!import.meta.env.VITE_REALTIME_URL) return;

  try {
    await groupOrder.connectToGroupOrder(groupOrderId);
  } catch {
    // The menu remains usable without realtime; the shared cart page can still
    // recover the session and show connection-specific errors.
  }
}

function enqueueGroupCartAddition(data: {
  item: MenuItem;
  quantity: number;
  customizations?: SelectedCustomizations;
  notes?: string;
}): void {
  const groupOrderId = groupOrder.groupOrder.value?.id;
  if (!groupOrderId) return;

  pendingGroupAddCount.value += 1;
  isAddingGroupItem.value = true;

  const operation = groupAddQueue
    .catch(() => undefined)
    .then(() => addGroupCartItem(groupOrderId, data))
    .finally(() => {
      pendingGroupAddCount.value = Math.max(0, pendingGroupAddCount.value - 1);
      isAddingGroupItem.value = pendingGroupAddCount.value > 0;
    });

  groupAddQueue = operation.catch(() => undefined);
}

async function addGroupCartItem(
  groupOrderId: string,
  data: {
    item: MenuItem;
    quantity: number;
    customizations?: SelectedCustomizations;
    notes?: string;
  },
): Promise<void> {
  groupOrderError.value = "";
  if (!isCurrentGroupMode(groupOrderId)) return;

  try {
    await groupOrder.addToCart({
      menuItemId: String(data.item.id),
      menuItemName: getLocalizedMenuName(data.item, currentLanguage.value),
      menuItemPrice: data.item.price,
      quantity: data.quantity,
      options: data.customizations,
      notes: data.notes,
    });
  } catch (error) {
    groupOrderError.value = t(
      getGroupOrderErrorI18nKey(error, "group.addItemFailed"),
    );
    toast.error(groupOrderError.value);
    throw error;
  }
  if (!isCurrentGroupMode(groupOrderId)) return;

  toast.success(
    tWithParams("group.itemAdded", {
      name: getLocalizedMenuName(data.item, currentLanguage?.value),
      quantity: data.quantity,
    }),
  );
}

function isCurrentGroupMode(groupOrderId: string): boolean {
  return isGroupMode.value && groupOrder.groupOrder.value?.id === groupOrderId;
}

const handleViewDetails = (item: MenuItem) => {
  selectedItem.value = item;
  showItemModal.value = true;
};

onMounted(() => {
  // 設定餐廳上下文
  if (restaurant.value) {
    appStore.setRestaurantContext(restaurant.value, props.tableId);
  }
});

onUnmounted(() => {
  groupOrder.disconnectRealtime();
});

// 監聽餐廳資料變化
watch(restaurant, (newRestaurant) => {
  if (newRestaurant) {
    appStore.setRestaurantContext(newRestaurant, props.tableId);
  }
});

watch(
  [tableValidation, tableValidationError],
  ([validation, validationError]) => {
    if (validationError || validation?.isValid === false) {
      redirectInvalidTable();
    }
  },
  { immediate: true },
);

watch(
  [isTableValid, seatId],
  ([valid, currentSeatId]) => {
    if (valid) {
      cartStore.initializeCart(
        props.restaurantId,
        props.tableId,
        currentSeatId,
      );
    }
  },
  { immediate: true },
);

// Restoring only compares the loaded group to this table, so it need not wait
// for validation (the menu is shown only once that resolves); and it runs once,
// not again on every seat change.
watch(
  isValidTableId,
  (valid) => {
    if (valid) groupRestore = restoreActiveGroupOrder();
  },
  { immediate: true },
);
</script>
