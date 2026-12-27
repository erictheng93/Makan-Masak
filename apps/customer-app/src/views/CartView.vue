<template>
  <div class="customer-shell min-h-screen bg-ios-bg" data-testid="cart-page">
    <AppBar :title="t('cart.title')" :subtitle="subtitle" @back="router.back" />

    <main
      class="mx-auto max-w-md px-4 pt-4"
      :style="{ paddingBottom: `${checkoutHeight + 24}px` }"
    >
      <div v-if="cartStore.isEmpty" class="ui-panel ui-empty-state">
        <ShoppingBagIcon aria-hidden="true" />
        <h2>{{ t("cart.empty") }}</h2>
        <p>{{ t("cart.emptyDesc") }}</p>
        <router-link :to="menuRoute" class="btn-primary mt-3">
          {{ t("cart.goToMenu") }}
        </router-link>
      </div>

      <!-- Nothing in the order may change while it is being sent. -->
      <fieldset v-else class="min-w-0 space-y-4" :disabled="isSubmitting">
        <section class="ui-panel divide-y divide-ios-separator px-4">
          <ul class="divide-y divide-ios-separator">
            <CartItemCard
              v-for="item in cartStore.items"
              :key="item.id"
              :item="item"
              @update-quantity="cartStore.updateQuantity"
              @update-notes="cartStore.updateItemNotes"
              @remove="removeWithUndo(cartStore, $event)"
            />
          </ul>
          <router-link
            :to="menuRoute"
            class="flex min-h-14 items-center gap-3 py-3 text-sm font-semibold"
          >
            <PlusIcon class="h-5 w-5" aria-hidden="true" />
            {{ t("cart.continueOrdering") }}
          </router-link>
        </section>

        <section class="ui-panel divide-y divide-ios-separator px-4">
          <div
            v-for="coupon in selectedCouponRows"
            :key="coupon.code"
            data-testid="selected-coupon"
            class="flex min-h-14 items-center justify-between gap-3 py-2"
          >
            <span class="min-w-0 text-sm [overflow-wrap:anywhere]">
              <span class="block font-medium">{{ coupon.name }}</span>
              <span
                v-if="coupon.discountAmount !== undefined"
                class="tabular-nums text-ios-green-deep"
              >
                {{ t("cart.saving") }} {{ formatPrice(coupon.discountAmount) }}
              </span>
            </span>
            <button
              type="button"
              :aria-label="`${t('cart.removeCoupon')} ${coupon.code}`"
              class="btn-ghost btn-sm -mr-3.5 shrink-0"
              @click="removeCoupon(coupon.code)"
            >
              {{ t("cart.remove") }}
            </button>
          </div>
          <button
            type="button"
            data-testid="cart-view-coupons"
            aria-haspopup="dialog"
            class="flex min-h-14 w-full items-center gap-3 py-3 text-left text-sm font-semibold"
            @click="openCoupons"
          >
            <TicketIcon class="h-5 w-5" aria-hidden="true" />
            <span class="flex-1">{{ t("cart.useCoupon") }}</span>
            <ChevronRightIcon
              class="h-5 w-5 text-ios-tertiary"
              aria-hidden="true"
            />
          </button>
          <!-- Only said out loud once it worked: the amounts show that. -->
          <p
            role="status"
            :class="[
              couponValidationMessage && !appliedCoupons.length
                ? 'py-3 text-sm'
                : 'sr-only',
              couponValidationError && 'text-ios-red',
            ]"
          >
            {{ couponValidationMessage }}
          </p>
          <CartTotals
            class="py-4"
            :subtotal="cartStore.subtotal"
            :service-charge="serviceCharge"
            :tax="tax"
            :delivery-fee="0"
            :discount="discount"
            :total="total"
          />
        </section>

        <section class="ui-panel space-y-4 p-4">
          <FormField
            id="order-notes"
            v-model="orderNotes"
            data-testid="order-notes"
            :label="`${t('orderTracking.orderNotes')} (${t('menuItem.optional')})`"
            :placeholder="t('menuItem.notesPlaceholder')"
            multiline
            rows="2"
            maxlength="500"
          />
          <FormField
            id="customer-name"
            v-model="customerInfo.name"
            :label="`${t('order.details.customerName')} (${t('menuItem.optional')})`"
            maxlength="50"
            autocomplete="name"
          />
          <FormField
            id="customer-phone"
            v-model="customerInfo.phone"
            :label="`${t('order.details.phone')} (${t('menuItem.optional')})`"
            type="tel"
            maxlength="20"
            autocomplete="tel"
          />
        </section>
      </fieldset>
    </main>

    <div
      v-if="!cartStore.isEmpty"
      ref="checkoutFooter"
      class="customer-checkout-footer fixed inset-x-0 bottom-0 border-t border-ios-separator bg-ios-card py-4"
    >
      <div class="mx-auto max-w-md space-y-2 px-4 text-center">
        <p
          v-if="blockedReason"
          id="cart-order-blocked"
          class="text-sm text-ios-orange"
          role="status"
        >
          {{ blockedReason }}
        </p>
        <button
          type="button"
          data-testid="submit-order-btn"
          class="btn-primary btn-lg w-full tabular-nums"
          :disabled="!canPlaceOrder"
          :aria-describedby="blockedReason ? 'cart-order-blocked' : undefined"
          @click="handleSubmitOrder"
        >
          {{
            isSubmitting
              ? t("shopCart.processing")
              : `${t("order.placeOrder")} · ${formatPrice(total)}`
          }}
        </button>
        <p class="text-xs text-ios-secondary">
          <!-- These connectives need their own keys. Borrowing the generic
               button labels rendered the consent line as "確認 服務條款 下一步
               隱私權政策" — four unrelated words where a sentence saying what
               the diner is agreeing to should be. -->
          {{ t("cart.legalPrefix") }}
          <router-link to="/terms" class="ui-link text-xs">
            {{ t("terms.title") }}
          </router-link>
          {{ t("cart.legalConjunction") }}
          <router-link to="/privacy" class="ui-link text-xs">
            {{ t("privacy.title") }}
          </router-link>
        </p>
      </div>
    </div>

    <AppDialog
      :open="couponsOpen"
      :title="t('cart.coupons')"
      data-testid="coupon-dialog"
      @close="couponsOpen = false"
    >
      <!-- Takes the focus, so a phone does not raise its keyboard. -->
      <div tabindex="-1" autofocus class="space-y-6 focus:outline-none">
        <div v-if="isLoadingCoupons" class="space-y-3" role="status">
          <span class="sr-only">{{ t("common.loading") }}</span>
          <div v-for="n in 2" :key="n" class="ui-skeleton h-16" />
        </div>
        <div v-else-if="couponsFailed" class="ui-empty-state">
          <h3>{{ t("orderTracking.loadFailed") }}</h3>
          <button
            type="button"
            data-testid="coupons-retry"
            class="btn-secondary mt-2"
            @click="loadAvailableCoupons"
          >
            {{ t("common.retry") }}
          </button>
        </div>
        <CouponRecommendation
          v-else-if="availableCoupons.length"
          class="-mt-3"
          :coupons="availableCoupons"
          :order-amount="cartStore.subtotal"
          :selected="selectedCodes"
          :busy="isValidatingCoupon"
          :problem="couponProblem"
          @select-coupon="toggleCoupon"
        />
        <p v-else class="text-sm text-ios-secondary">
          {{ t("cart.noCouponsAvailable") }}
        </p>

        <form novalidate @submit.prevent="applyCouponCode">
          <label class="label" for="coupon-code">
            {{ t("cart.couponCode") }}
          </label>
          <div class="flex gap-2">
            <input
              id="coupon-code"
              v-model="couponCode"
              data-testid="coupon-code"
              type="text"
              class="min-w-0 flex-1"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              :placeholder="t('cart.couponPlaceholder')"
              :readonly="isValidatingCoupon"
              :aria-invalid="codeProblem ? 'true' : undefined"
              :aria-describedby="codeProblem ? 'coupon-code-error' : undefined"
            />
            <button
              type="submit"
              data-testid="coupon-apply"
              class="btn-secondary shrink-0"
              :disabled="!couponCode.trim() || isValidatingCoupon"
            >
              {{ t("cart.applyCoupon") }}
            </button>
          </div>
          <p
            v-if="codeProblem"
            id="coupon-code-error"
            class="ui-field-error"
            role="alert"
          >
            {{ codeProblem }}
          </p>
        </form>
      </div>

      <template #footer>
        <button
          type="button"
          data-testid="coupons-done"
          class="btn-primary"
          @click="couponsOpen = false"
        >
          {{ t("cart.done") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from "vue";
import { until, useElementSize } from "@vueuse/core";
import { useRouter } from "vue-router";
import { useQuery, useMutation } from "@tanstack/vue-query";
import { useToast } from "vue-toastification";
import {
  ChevronRightIcon,
  PlusIcon,
  ShoppingBagIcon,
  TicketIcon,
} from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import { useCartUndo } from "@/composables/useCartUndo";
import { useI18n } from "@/composables/useI18n";
import { useOrderTotals } from "@/composables/useOrderTotals";
import { useSeatContext } from "@/composables/useSeatContext";
import { useCartStore } from "@/stores/cart";
import AppBar from "@/components/AppBar.vue";
import CartItemCard from "@/components/CartItemCard.vue";
import CartTotals from "@/components/CartTotals.vue";
import FormField from "@/components/FormField.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import CouponRecommendation from "@/components/CouponRecommendation.vue";
import { orderApi } from "@/services/orderApi";
import { apiClient } from "@/services/api";
import { hasCustomerAccessToken } from "@/services/customerAccessToken";
import type { CreateGuestOrderRequest } from "@/services/orderApi";
import menuApi from "@/services/menuApi";
import { useCurrency } from "@/composables/useCurrency";
import { getOrderSubmitErrorI18nKey } from "@/utils/order-submit-error";
import {
  quantitiesAfterOrder,
  submitOrderAttempt,
  type OrderPath,
} from "@/utils/order-attempt";
import {
  isModuleNotEnabled,
  moduleUnavailableI18nKey,
} from "@/utils/module-unavailable";
import type {
  AppliedCoupon,
  CreateOrderRequest,
} from "@makanmasak/shared-types";
import type { CouponValidationResult, CustomerCoupon } from "@/types/coupon";

// Props
const props = defineProps<{
  restaurantId: string;
  tableId: number;
}>();

// Composables
const router = useRouter();
const toast = useToast();
const { t, tWithParams } = useI18n();
const { removeWithUndo } = useCartUndo();
const cartStore = useCartStore();
const { formatPrice } = useCurrency();

const { seatId, seatLabel, seatQuery } = useSeatContext();

// Staff route food by the label printed on the table, not by the row id, so the
// cart header must agree with the menu header and with the physical table.
const tableLabel = computed(
  () => tableValidation.value?.table?.number ?? String(props.tableId),
);

const orderContextLabel = computed(() =>
  seatLabel.value
    ? tWithParams("menu.seatContext", {
        table: tableLabel.value,
        seat: seatLabel.value,
      })
    : tableLabel.value,
);

const subtitle = computed(() =>
  [
    restaurant.value?.name,
    `${t("order.details.table")} ${orderContextLabel.value}`,
  ]
    .filter(Boolean)
    .join(" · "),
);

const menuRoute = computed(() => ({
  name: "RestaurantMenu",
  params: {
    restaurantId: props.restaurantId,
    tableId: props.tableId,
  },
  query: seatQuery.value,
}));

// State
const orderNotes = ref("");
const customerInfo = ref({
  name: "",
  phone: "",
});
const { confirm } = useConfirmModal();
const isSubmitting = ref(false);

// 優惠券相關狀態
const couponCode = ref("");
const selectedCodes = ref<string[]>([]);
const appliedCoupons = ref<AppliedCoupon[]>([]);
const couponPreviewValid = ref(true);
const selectedCouponRows = computed(() =>
  couponPreviewValid.value && selectedCodes.value.length
    ? appliedCoupons.value
    : selectedCodes.value.map((code) => ({
        code,
        name: code,
        discountAmount: undefined,
      })),
);
let couponPreviewRequest = 0;
const isValidatingCoupon = ref(false);
const couponValidationMessage = ref("");
const couponValidationError = ref(false);
const couponDiscountAmount = ref(0);

// 可用優惠券列表相關狀態
const checkoutFooter = ref<HTMLElement | null>(null);
const { height: checkoutHeight } = useElementSize(checkoutFooter, undefined, {
  box: "border-box",
});
const couponsOpen = ref(false);
const isLoadingCoupons = ref(false);
const couponsFailed = ref(false);
const availableCoupons = ref<CustomerCoupon[]>([]);
/** The last coupon picked or typed in the dialog that did not work, and why. */
const couponProblem = ref<{ code: string; reason: string }>();
const typedCode = computed(() => couponCode.value.trim().toUpperCase());
const codeProblem = computed(() =>
  couponProblem.value?.code === typedCode.value
    ? couponProblem.value.reason
    : "",
);

// API Queries
const { data: restaurant } = useQuery({
  queryKey: ["restaurant", props.restaurantId],
  queryFn: () => menuApi.getRestaurant(props.restaurantId),
  staleTime: 5 * 60 * 1000,
});

// Same query key MenuView uses, so arriving from the menu reads its cache and
// costs no extra request. Needed because the route only carries the numeric
// table id and the header must show the label printed on the table (#f7e47cc
// fixed this on the menu screen but not here, so a diner at "A1" watched the
// header flip to "桌號 2" the moment they opened the cart).
const { data: tableValidation } = useQuery({
  queryKey: ["table-validation", props.restaurantId, props.tableId],
  queryFn: () => menuApi.validateTable(props.restaurantId, props.tableId),
  enabled: computed(() => Number.isFinite(Number(props.tableId))),
  staleTime: 5 * 60 * 1000,
});

const getOrderSubmitErrorMessage = (error: unknown) => {
  return t(getOrderSubmitErrorI18nKey(error));
};

// 提交訂單。冪等鍵與原始內容存在 localStorage（utils/order-attempt），
// 重新整理或逾時後重送仍是同一筆訂單。登入走 /orders，訪客走 /guest-orders。
const { mutate: submitCart } = useMutation({
  mutationFn: ({
    path,
    body,
  }: {
    path: OrderPath;
    body: CreateOrderRequest | CreateGuestOrderRequest;
  }) =>
    submitOrderAttempt({
      scope: `${props.restaurantId}:${props.tableId}:${seatId.value ?? ""}`,
      path,
      body,
      send: (target, payload) =>
        target === "/orders"
          ? orderApi.createOrder(payload)
          : orderApi.createGuestOrder(payload),
    }),
  onSuccess: ({ order, earlierItems }) => {
    const rest = earlierItems
      ? quantitiesAfterOrder(cartStore.items, earlierItems)
      : [];
    rest.forEach((line) => cartStore.updateQuantity(line.id, line.quantity));
    if (!earlierItems) {
      cartStore.clearCart();
      toast.success(t("toast.orderSubmitSuccess"));
    } else if (cartStore.isEmpty) {
      cartStore.clearCart();
      toast.info(t("orderAttempt.earlierPlaced"));
    } else {
      toast.info(t("orderAttempt.earlierPlacedCartKept"));
    }
    isSubmitting.value = false;
    router.push(
      `/restaurant/${props.restaurantId}/table/${props.tableId}/order/${order.id}`,
    );
  },
  onError: (error: unknown) => {
    toast.error(getOrderSubmitErrorMessage(error));
    isSubmitting.value = false;
  },
});

const { serviceCharge, tax, discount, total, minimum, shortfall } =
  useOrderTotals({
    settings: () => restaurant.value?.settings,
    subtotal: () => cartStore.subtotal,
    discount: couponDiscountAmount,
  });

const blockedReason = computed(() => {
  if (shortfall.value > 0) {
    return tWithParams("cart.minimumOrderShortfall", {
      amount: formatPrice(shortfall.value),
      minimum: formatPrice(minimum.value),
    });
  }
  return couponPreviewValid.value || isValidatingCoupon.value
    ? ""
    : t("cart.couponBlocked");
});

const canPlaceOrder = computed(() => {
  return (
    !cartStore.isEmpty &&
    shortfall.value === 0 &&
    !isSubmitting.value &&
    couponPreviewValid.value &&
    !isValidatingCoupon.value
  );
});

// 初始化購物車
onMounted(() => {
  cartStore.initializeCart(props.restaurantId, props.tableId, seatId.value);

  // 如果購物車為空，重定向到菜單頁面
  if (cartStore.isEmpty) {
    router.replace(menuRoute.value);
  }
});

// Methods
const handleSubmitOrder = async () => {
  if (!canPlaceOrder.value) return;
  // 驗證必要資訊
  if (cartStore.isEmpty) {
    toast.warning(t("toast.cartCannotBeEmpty"));
    return;
  }

  const confirmed = await confirm({
    type: "warning",
    title: t("order.placeOrder"),
    message: tWithParams("cart.confirmOrderMessage", {
      amount: formatPrice(total.value),
    }),
    confirmLabel: t("order.placeOrder"),
  });
  if (confirmed) await submitOrder();
};

// Client-side coupon code validation
const validateCouponCode = (
  code: string,
): { isValid: boolean; error?: string } => {
  if (!code || typeof code !== "string") {
    return { isValid: false, error: t("toast.couponCodeRequired") };
  }

  const trimmedCode = code.trim();

  if (trimmedCode.length === 0) {
    return { isValid: false, error: t("toast.couponCodeRequired") };
  }

  if (trimmedCode.length > 50) {
    return { isValid: false, error: t("toast.couponCodeTooLong") };
  }

  // Allow alphanumeric characters, hyphens, and underscores only
  if (!/^[A-Za-z0-9\-_]+$/.test(trimmedCode)) {
    return {
      isValid: false,
      error: t("toast.couponCodeInvalidChars"),
    };
  }

  return { isValid: true };
};

/** Keeps a code only if it works with the others on the order. */
const addCoupon = async (code: string) => {
  couponProblem.value = undefined;
  selectedCodes.value = [...selectedCodes.value, code];
  await until(isValidatingCoupon).toBe(false);
  if (couponPreviewValid.value && selectedCodes.value.includes(code)) {
    return true;
  }
  const reason = couponValidationMessage.value;
  removeCoupon(code);
  if (couponsOpen.value) couponProblem.value = { code, reason };
  else toast.error(reason);
  return false;
};

const applyCouponCode = async () => {
  const code = typedCode.value;
  const { error } = validateCouponCode(code);
  if (error) {
    couponProblem.value = { code, reason: error };
    return;
  }
  if (selectedCodes.value.includes(code) || (await addCoupon(code))) {
    couponCode.value = "";
    couponsOpen.value = false;
  }
};

const toggleCoupon = (coupon: CustomerCoupon) => {
  const code = coupon.code.trim().toUpperCase();
  if (selectedCodes.value.includes(code)) removeCoupon(code);
  else void addCoupon(code);
};

const removeCoupon = (code: string) => {
  if (isSubmitting.value) return;
  selectedCodes.value = selectedCodes.value.filter(
    (selected) => selected !== code,
  );
};

// Invalidate synchronously, including while a confirmation dialog is open.
// Only the latest response may publish a discount or unlock checkout.
watch(
  () =>
    JSON.stringify({
      codes: selectedCodes.value,
      restaurantId: props.restaurantId,
      orderAmount: cartStore.subtotal,
      menuItems: cartStore.items.map((item) => ({
        menuItemId: item.menuItem.id,
        quantity: item.quantity,
      })),
    }),
  async (context) => {
    const request = ++couponPreviewRequest;
    appliedCoupons.value = [];
    couponDiscountAmount.value = 0;
    couponValidationMessage.value = "";
    couponValidationError.value = false;
    couponPreviewValid.value = selectedCodes.value.length === 0;
    isValidatingCoupon.value = !couponPreviewValid.value;
    if (couponPreviewValid.value) return;

    try {
      const result = await apiClient.post<CouponValidationResult>(
        "/coupons/validate",
        JSON.parse(context),
      );
      if (request !== couponPreviewRequest) return;
      if (
        result.valid &&
        result.appliedCoupons?.length === selectedCodes.value.length
      ) {
        appliedCoupons.value = result.appliedCoupons;
        couponDiscountAmount.value = result.discountAmount ?? 0;
        couponPreviewValid.value = true;
        couponValidationMessage.value = tWithParams("toast.couponApplied", {
          amount: formatPrice(couponDiscountAmount.value),
        });
      } else {
        couponValidationMessage.value = result.error || t("toast.couponFailed");
        couponValidationError.value = true;
      }
    } catch (error) {
      if (request !== couponPreviewRequest) return;
      if (isModuleNotEnabled(error)) {
        // The shop does not take coupons: drop the entry so checkout is not
        // held behind a validation that can never pass. Clearing the codes
        // re-runs this watcher, which resets the message, so set it after.
        selectedCodes.value = [];
        couponValidationMessage.value = t(moduleUnavailableI18nKey("coupon"));
        couponValidationError.value = false;
        return;
      }
      couponValidationMessage.value = t("toast.couponValidationError");
      couponValidationError.value = true;
    } finally {
      if (request === couponPreviewRequest) isValidatingCoupon.value = false;
    }
  },
  { flush: "sync" },
);

// 可用優惠券相關方法
const openCoupons = () => {
  couponProblem.value = undefined;
  couponsOpen.value = true;
  if (!availableCoupons.value.length) void loadAvailableCoupons();
};

const loadAvailableCoupons = async () => {
  if (isLoadingCoupons.value) return;

  isLoadingCoupons.value = true;
  couponsFailed.value = false;
  try {
    availableCoupons.value = await apiClient.get<CustomerCoupon[]>(
      `/coupons/available/${props.restaurantId}`,
    );
  } catch (error) {
    console.error("Error loading available coupons:", error);
    // A shop that takes no coupons has none to offer; asking again is no use.
    couponsFailed.value = !isModuleNotEnabled(error);
  } finally {
    isLoadingCoupons.value = false;
  }
};

const submitOrder = async () => {
  if (!canPlaceOrder.value) return;
  try {
    isSubmitting.value = true;

    const isAuthenticated = hasCustomerAccessToken();
    const isDineIn = !!props.tableId;
    // The signed QR SignedOrderEntryView stored when the diner scanned in.
    let scannedQr: string | undefined;
    try {
      scannedQr =
        localStorage.getItem(
          `makanmakan_table_qr:${props.restaurantId}:${props.tableId}`,
        ) ?? undefined;
    } catch {
      scannedQr = undefined;
    }

    if (!isAuthenticated && isDineIn) {
      // 訪客內用點餐 — 使用 guest-orders API（不需要登入）
      const guestOrderData: CreateGuestOrderRequest = {
        restaurantId: props.restaurantId,
        guestName: customerInfo.value.name.trim() || "Guest",
        // The cart collects 聯絡電話 on the guest path too, and the
        // guest-orders schema has always accepted it, but this payload used to
        // drop it -- so a guest order reached D1 with a name and no way to
        // reach the diner.
        customerPhone: customerInfo.value.phone.trim() || undefined,
        orderType: seatId.value ? "seat" : "table",
        tableId: props.tableId,
        seatId: seatId.value ?? undefined,
        qrCode: scannedQr,
        items: cartStore.items.map((item) => ({
          menuItemId: item.menuItem.id,
          quantity: item.quantity,
          customizations: item.customizations,
          notes: item.notes,
        })),
        notes: orderNotes.value.trim() || undefined,
        couponCodes: selectedCodes.value.length
          ? [...selectedCodes.value]
          : undefined,
      };

      submitCart({ path: "/guest-orders", body: guestOrderData });
    } else {
      // 已登入用戶 — 使用一般 orders API
      const orderData: CreateOrderRequest = {
        restaurantId: props.restaurantId,
        tableId: props.tableId,
        seatId: props.tableId ? (seatId.value ?? undefined) : undefined,
        qrCode: props.tableId ? scannedQr : undefined,
        customerName: customerInfo.value.name.trim() || undefined,
        customerPhone: customerInfo.value.phone.trim() || undefined,
        items: cartStore.items.map((item) => ({
          menuItemId: item.menuItem.id,
          quantity: item.quantity,
          customizations: item.customizations,
          notes: item.notes,
        })),
        notes: orderNotes.value.trim() || undefined,
        couponCodes: selectedCodes.value.length
          ? [...selectedCodes.value]
          : undefined,
      };

      submitCart({ path: "/orders", body: orderData });
    }
  } catch (error) {
    console.error("submitOrder failed:", error);
    toast.error(t("toast.orderSubmitFailed"));
    isSubmitting.value = false;
  }
};

// 保存顧客資訊到 localStorage
const saveCustomerInfo = () => {
  try {
    localStorage.setItem(
      "makanmakan_customer_info",
      JSON.stringify(customerInfo.value),
    );
  } catch (error) {
    console.warn("保存顧客資訊失敗:", error);
  }
};

// 恢復顧客資訊
const restoreCustomerInfo = () => {
  try {
    const saved = localStorage.getItem("makanmakan_customer_info");
    if (saved) {
      const parsed = JSON.parse(saved);
      customerInfo.value = {
        name: parsed.name || "",
        phone: parsed.phone || "",
      };
    }
  } catch (error) {
    console.warn("恢復顧客資訊失敗:", error);
  }
};

// 監聽顧客資訊變化並保存
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function flushCustomerInfo() {
  if (saveTimer === undefined) return;
  clearTimeout(saveTimer);
  saveTimer = undefined;
  saveCustomerInfo();
}
watch(
  () => [customerInfo.value.name, customerInfo.value.phone],
  () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushCustomerInfo, 250);
  },
);
onBeforeUnmount(() => {
  window.removeEventListener("pagehide", flushCustomerInfo);
  flushCustomerInfo();
});

// 組件掛載時恢復顧客資訊
onMounted(() => {
  restoreCustomerInfo();
  window.addEventListener("pagehide", flushCustomerInfo);
});
</script>
