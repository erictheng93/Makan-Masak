<template>
  <AppDialog
    :open="show"
    :title="t('shopCart.title')"
    data-testid="shop-cart-modal"
    @close="emit('close')"
  >
    <div v-if="shopCartStore.isEmpty" class="ui-empty-state">
      <ShoppingBagIcon aria-hidden="true" />
      <h3>{{ t("shopCart.empty") }}</h3>
      <p>{{ t("shopCart.emptyHint") }}</p>
    </div>

    <!-- Nothing in the order may change while it is being sent. -->
    <fieldset
      v-else
      ref="fields"
      class="min-w-0 space-y-6"
      :disabled="isSubmitting"
    >
      <ul class="-mt-3 divide-y divide-ios-separator">
        <CartItemCard
          v-for="item in shopCartStore.items"
          :key="item.id"
          :item="item"
          @update-quantity="shopCartStore.updateQuantity"
          @update-notes="shopCartStore.updateItemNotes"
          @remove="removeWithUndo(shopCartStore, $event)"
        />
      </ul>

      <div v-if="ways.length">
        <p id="shop-cart-way" class="label">
          {{ t("shopCart.pickupMethod") }}
        </p>
        <div class="ui-tabs" role="group" aria-labelledby="shop-cart-way">
          <button
            v-for="way in ways"
            :key="way.type"
            type="button"
            :aria-pressed="shopCartStore.fulfillmentType === way.type"
            @click="shopCartStore.setFulfillmentType(way.type)"
          >
            {{ t(way.label) }}
          </button>
        </div>
        <p
          v-if="shopCartStore.fulfillmentType === 'takeaway'"
          class="mt-3 flex justify-between gap-3 text-sm"
        >
          <span class="text-ios-secondary">
            {{ t("shopCart.estimatedPickup") }}
          </span>
          <span class="tabular-nums">{{ pickupEstimate }}</span>
        </p>
      </div>

      <div v-if="isDelivery" class="space-y-4">
        <FormField
          id="shop-delivery-address"
          v-model="deliveryAddress"
          :label="t('shopCart.deliveryAddress')"
          :placeholder="t('shopCart.deliveryAddressPlaceholder')"
          :error="addressError"
          multiline
          rows="2"
          maxlength="200"
          autocomplete="street-address"
          required
        />
        <FormField
          id="shop-delivery-phone"
          v-model="deliveryPhone"
          :label="t('shopCart.contactPhone')"
          :placeholder="t('shopCart.contactPhonePlaceholder')"
          :error="phoneError"
          type="tel"
          maxlength="20"
          autocomplete="tel"
          required
        />
        <FormField
          id="shop-delivery-notes"
          v-model="deliveryInstructions"
          :label="t('shopCart.deliveryNotes')"
          :placeholder="t('shopCart.deliveryNotesPlaceholder')"
          maxlength="500"
        />
      </div>

      <CartTotals
        :subtotal="shopCartStore.subtotal"
        :service-charge="serviceCharge"
        :tax="tax"
        :delivery-fee="deliveryFee"
        :discount="0"
        :total="total"
      />
    </fieldset>

    <template v-if="!shopCartStore.isEmpty" #footer>
      <!--
        The showcase shop stops here: the prospect has just walked the whole
        guest flow, so this is where to say what happens in a real shop and
        offer the application form.
      -->
      <section
        v-if="showDemoNotice"
        data-testid="demo-order-notice"
        class="w-full text-center"
        role="status"
      >
        <p class="font-semibold">{{ t("demoShop.noticeTitle") }}</p>
        <p class="mt-1 text-sm text-ios-secondary">
          {{ t("demoShop.noticeBody") }}
        </p>
        <a
          :href="ONBOARDING_URL"
          data-testid="demo-apply-link"
          class="btn-primary btn-lg mt-4 w-full"
        >
          {{ t("demoShop.applyCta") }}
        </a>
        <button
          type="button"
          class="btn-ghost mt-2 w-full"
          @click="showDemoNotice = false"
        >
          {{ t("demoShop.keepBrowsing") }}
        </button>
      </section>

      <div v-else class="w-full space-y-2">
        <p
          v-if="blockedReason"
          id="shop-order-blocked"
          class="text-center text-sm text-ios-orange"
          role="status"
        >
          {{ blockedReason }}
        </p>
        <button
          type="button"
          data-testid="submit-order-btn"
          class="btn-primary btn-lg w-full tabular-nums"
          :disabled="isSubmitting || Boolean(blockedReason)"
          :aria-describedby="blockedReason ? 'shop-order-blocked' : undefined"
          @click="handleCheckout"
        >
          {{
            isSubmitting
              ? t("shopCart.processing")
              : `${t("order.placeOrder")} · ${formatPrice(total)}`
          }}
        </button>
      </div>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { ShoppingBagIcon } from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import CartItemCard from "@/components/CartItemCard.vue";
import CartTotals from "@/components/CartTotals.vue";
import FormField from "@/components/FormField.vue";
import { useShopCartStore } from "@/stores/shopCart";
import { apiClient } from "@/services/api";
import { hasCustomerAccessToken } from "@/services/customerAccessToken";
import { useCartUndo } from "@/composables/useCartUndo";
import { useI18n } from "@/composables/useI18n";
import { useCurrency } from "@/composables/useCurrency";
import { useOrderTotals } from "@/composables/useOrderTotals";
import { WAITING_LIST_LAST_TICKET_KEY } from "@/composables/useWaitingTicket";
import { focusFirstInvalid } from "@/utils/booking-form";
import { getOrderSubmitErrorI18nKey } from "@/utils/order-submit-error";
import {
  quantitiesAfterOrder,
  submitOrderAttempt,
} from "@/utils/order-attempt";
import type { RestaurantSettings } from "@makanmasak/shared-types";

const props = defineProps<{
  show: boolean;
  restaurantId: string;
  /** The scanned sticker's code, when this session started from one. */
  shopQrCode?: string;
  waitingTicketId?: string;
  /**
   * The shop cannot take this order — QR ordering switched off, or the code
   * that got the customer here has been retired. The cart stays readable so
   * an existing basket can be reviewed or cleared; only submitting is off,
   * which is the same answer the order endpoint would give.
   */
  orderingDisabled?: boolean;
  /**
   * The shop's own fulfillment switches, as OrderTypeLandingView reads them
   * (`restaurants.settings.enable*`). Without them this modal offered 外帶 with
   * no guard at all and 外送 behind `deliveryFee >= 0`, which is true for the
   * default fee of 0 -- so a dine-in-only shop showed exactly the two methods
   * it does not run, and never the one it does.
   */
  fulfillment?: {
    dineIn: boolean;
    takeaway: boolean;
    delivery: boolean;
  };
  /** The shop's charges, delivery fee, minimum and pick-up time. */
  settings?: RestaurantSettings;
  /** The onboarding showcase shop; the server refuses its orders. */
  isDemo?: boolean;
}>();

const emit = defineEmits<{
  close: [];
}>();

const router = useRouter();
const toast = useToast();
const { t, tWithParams } = useI18n();
const { formatPrice } = useCurrency();
const shopCartStore = useShopCartStore();
const { removeWithUndo } = useCartUndo();
const isSubmitting = ref(false);
const showDemoNotice = ref(false);
const ONBOARDING_URL =
  import.meta.env.VITE_ONBOARDING_URL ?? "https://onboarding.makanmasak.com";

const WAYS = [
  { type: "dine-in", offer: "dineIn", label: "orderTypeLanding.dineIn" },
  { type: "takeaway", offer: "takeaway", label: "shopCart.takeaway" },
  { type: "delivery", offer: "delivery", label: "shopCart.delivery" },
] as const;

// A waiting-list pre-order is always eaten in, so it pins the method.
const ways = computed(() =>
  props.waitingTicketId
    ? []
    : WAYS.filter(({ offer }) => props.fulfillment?.[offer]),
);
const isDelivery = computed(
  () => !props.waitingTicketId && shopCartStore.fulfillmentType === "delivery",
);

// The cart starts on takeaway, which not every shop does.
watch(
  ways,
  (offered) => {
    if (
      offered.length &&
      !offered.some(({ type }) => type === shopCartStore.fulfillmentType)
    ) {
      shopCartStore.setFulfillmentType(offered[0].type);
    }
  },
  { immediate: true },
);

// 15 and 20 are what the settings form shows a shop that never set them.
const pickupEstimate = computed(() => {
  const from = props.settings?.estimatedPrepTimeMin ?? 15;
  const to = props.settings?.estimatedPrepTimeMax ?? 20;
  return tWithParams("shopCart.estimatedTime", {
    minutes: to > from ? `${from}-${to}` : from,
  });
});

const { serviceCharge, tax, deliveryFee, total, minimum, shortfall } =
  useOrderTotals({
    settings: () => props.settings,
    subtotal: () => shopCartStore.subtotal,
    delivery: isDelivery,
  });

const blockedReason = computed(() => {
  if (props.orderingDisabled) return t("shopCart.orderingUnavailable");
  return shortfall.value > 0
    ? tWithParams("cart.minimumOrderShortfall", {
        amount: formatPrice(shortfall.value),
        minimum: formatPrice(minimum.value),
      })
    : "";
});

// This component stays mounted behind the menu, so what was typed stays too.
const deliveryAddress = ref("");
const deliveryPhone = ref("");
const deliveryInstructions = ref("");
const addressError = ref("");
const phoneError = ref("");
watch(deliveryAddress, () => (addressError.value = ""));
watch(deliveryPhone, () => (phoneError.value = ""));

const fields = ref<HTMLElement>();
function deliveryIsComplete() {
  addressError.value = deliveryAddress.value.trim()
    ? ""
    : t("toast.deliveryAddressRequired");
  phoneError.value =
    deliveryPhone.value.replace(/\D/g, "").length < 8
      ? t("toast.invalidPhoneNumber")
      : "";
  if (!addressError.value && !phoneError.value) return true;
  if (fields.value) void focusFirstInvalid(fields.value);
  return false;
}

const getWaitingListCustomerPhone = () => {
  if (!props.waitingTicketId) {
    return undefined;
  }

  try {
    const raw = localStorage.getItem(WAITING_LIST_LAST_TICKET_KEY);
    if (!raw) {
      return undefined;
    }
    const parsed = JSON.parse(raw) as {
      ticketId?: string;
      restaurantId?: string;
      customerPhone?: string;
    };
    if (
      parsed.ticketId === props.waitingTicketId &&
      parsed.restaurantId === props.restaurantId
    ) {
      return parsed.customerPhone;
    }
  } catch {
    return undefined;
  }

  return undefined;
};

const handleCheckout = async () => {
  // The button is disabled in this state; this holds if it is ever submitted
  // another way, and says the same thing the server would.
  if (props.orderingDisabled) {
    toast.error(t("shopCart.orderingUnavailable"));
    return;
  }

  // The API would answer 403 DEMO_RESTAURANT; explain instead of erroring.
  if (props.isDemo) {
    showDemoNotice.value = true;
    return;
  }

  const delivery = {
    address: deliveryAddress.value.trim(),
    phone: deliveryPhone.value.trim(),
    instructions: deliveryInstructions.value.trim(),
  };
  if (isDelivery.value) {
    if (!deliveryIsComplete()) return;
    shopCartStore.setDeliveryInfo(delivery);
  }

  try {
    isSubmitting.value = true;

    // 準備訂單資料
    const waitingListCustomerPhone = getWaitingListCustomerPhone();
    if (props.waitingTicketId && !waitingListCustomerPhone) {
      toast.error(t("waitingList.errors.ticketLoadFailed"));
      return;
    }

    const orderData = {
      restaurantId: props.restaurantId,
      orderType: "shop",
      // Let the server retire this order if the owner has since regenerated
      // their QR code. Omitted entirely when this session did not start from a
      // scan, which the server reads as "nothing to check".
      ...(props.shopQrCode ? { shopQrCode: props.shopQrCode } : {}),
      waitingListId: props.waitingTicketId,
      customerPhone: waitingListCustomerPhone,
      items: shopCartStore.items.map((item) => ({
        menuItemId: item.menuItem.id,
        quantity: item.quantity,
        price: item.price,
        customizations: item.customizations,
        notes: item.notes,
      })),
      customerInfo: {
        orderType: "shop",
      },
      totalAmount: total.value,
      deliveryInfo: {
        // The store and the route query spell it "dine-in"; both order schemas
        // on the server accept only "dine_in", so the hyphenated value made
        // every dine-in shop order come back 400.
        type:
          props.waitingTicketId || shopCartStore.fulfillmentType === "dine-in"
            ? "dine_in"
            : shopCartStore.fulfillmentType,
        ...(isDelivery.value
          ? { ...delivery, deliveryFee: deliveryFee.value }
          : {}),
      },
    };

    // Use guest endpoint if no customer auth token
    const hasCustomerToken = hasCustomerAccessToken();
    const guestOrderData = {
      restaurantId: props.restaurantId,
      guestName: "Guest",
      orderType: "shop" as const,
      ...(props.shopQrCode ? { shopQrCode: props.shopQrCode } : {}),
      waitingListId: props.waitingTicketId,
      customerPhone: waitingListCustomerPhone,
      items: shopCartStore.items.map((item) => ({
        menuItemId: item.menuItem.id,
        quantity: item.quantity,
        customizations: item.customizations,
        notes: item.notes,
      })),
      notes: isDelivery.value ? delivery.instructions : undefined,
      deliveryInfo: orderData.deliveryInfo,
    };

    // The key and body are kept until the outcome is known (utils/order-attempt).
    const { order, earlierItems } = await submitOrderAttempt({
      scope: `shop:${props.restaurantId}`,
      path: hasCustomerToken ? "/orders" : "/guest-orders",
      body: hasCustomerToken ? orderData : guestOrderData,
      send: (path, body) => apiClient.post(path, body),
    });
    const orderId = order.id;

    if (earlierItems) {
      quantitiesAfterOrder(shopCartStore.items, earlierItems).forEach((line) =>
        shopCartStore.updateQuantity(line.id, line.quantity),
      );
    }

    // 清空購物車
    if (!earlierItems || shopCartStore.isEmpty) shopCartStore.clearCart();

    // 顯示成功訊息
    if (!earlierItems) toast.success(t("toast.orderSent"));
    else if (shopCartStore.isEmpty) {
      toast.info(t("orderAttempt.earlierPlaced"));
    } else {
      toast.info(t("orderAttempt.earlierPlacedCartKept"));
    }

    // 關閉彈窗
    emit("close");

    // 導航到訂單追蹤頁面
    router.push({
      name: "ShopOrderTracking",
      params: {
        restaurantId: props.restaurantId,
        orderId,
      },
      // No `phone` here: the ShopOrderTracking route never mapped it to a prop,
      // and the tracking screen reads the pickup number off the order itself
      // (`order.pickupNumber`). A number echoed back from the URL would be
      // whatever the customer last typed, not what the kitchen sees.
      query: {
        type: "shop",
      },
    });
  } catch (error: unknown) {
    // The server's own sentence stays here, where it helps whoever reads the
    // logs, and out of the toast, where it would be untranslated English.
    console.error("結帳失敗:", error);
    toast.error(t(getOrderSubmitErrorI18nKey(error)));
  } finally {
    isSubmitting.value = false;
  }
};
</script>
