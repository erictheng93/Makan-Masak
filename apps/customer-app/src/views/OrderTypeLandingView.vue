<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar
      :title="restaurant?.name || t('navigation.orderTypeSelect')"
      @back="goBack"
    />
    <main class="mx-auto w-full max-w-md space-y-6 px-4 py-6">
      <div v-if="isLoading" class="space-y-3" aria-busy="true">
        <div class="ui-skeleton h-6 w-40" />
        <div class="ui-skeleton h-48 w-full" />
      </div>

      <div v-else-if="error" class="ui-empty-state" role="alert">
        <ExclamationCircleIcon aria-hidden="true" />
        <p>{{ error }}</p>
        <button type="button" class="btn-primary" @click="loadEntry">
          {{ t("common.retry") }}
        </button>
      </div>

      <!--
        Terminal state: the server says this entry cannot order. No retry —
        retrying a retired sticker gives the same answer, and offering the
        button reads as "we're having trouble" when the truth is "ask the
        shop for the current code".
      -->
      <section
        v-else-if="blockedReason"
        data-testid="shop-entry-blocked"
        :data-block-reason="blockedReason"
        class="ui-panel p-4"
      >
        <h2 class="text-base font-semibold">
          {{ t(BLOCKED_COPY[blockedReason].title) }}
        </h2>
        <p class="mt-1 text-sm text-ios-secondary">
          {{ t(BLOCKED_COPY[blockedReason].description) }}
        </p>
      </section>

      <template v-else>
        <div
          v-if="restaurant?.logoUrl || restaurantDescription"
          class="flex items-center gap-3"
        >
          <img
            v-if="restaurant?.logoUrl"
            :src="restaurant.logoUrl"
            alt=""
            class="h-14 w-14 shrink-0 rounded-2xl object-cover"
          />
          <p class="text-sm text-ios-secondary">{{ restaurantDescription }}</p>
        </div>

        <section
          v-if="restaurant?.isDemo"
          data-testid="order-type-demo-banner"
          class="rounded-2xl bg-ios-orange-soft px-4 py-3"
        >
          <p class="text-sm font-semibold text-ios-orange-deep">
            {{ t("demoShop.bannerTitle") }}
          </p>
          <p class="mt-1 text-sm text-ios-orange-deep">
            {{ t("demoShop.bannerBody") }}
          </p>
        </section>

        <section
          v-if="!hasFulfillmentMethods"
          data-testid="order-type-empty-state"
          class="ui-panel p-4"
        >
          <h2 class="text-base font-semibold">
            {{ t("orderTypeLanding.noMethodsTitle") }}
          </h2>
          <p class="mt-1 text-sm text-ios-secondary">
            {{ t("orderTypeLanding.noMethodsDescription") }}
          </p>
        </section>

        <section v-else>
          <h2 class="mb-3 text-base font-semibold">
            {{ t("orderTypeLanding.selectMethod") }}
          </h2>
          <div class="ui-panel divide-y divide-ios-separator">
            <button
              v-for="method in methods"
              :key="method.type"
              type="button"
              :data-testid="`order-type-${method.type}`"
              :disabled="!method.enabled"
              class="flex w-full items-center gap-3 p-4 text-left disabled:opacity-50"
              @click="choose(method.type)"
            >
              <component
                :is="method.icon"
                class="h-6 w-6 shrink-0"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-base font-semibold">
                  {{ t(method.title) }}
                </span>
                <span class="block text-sm text-ios-secondary">
                  {{
                    t(
                      method.enabled
                        ? method.description
                        : "orderTypeLanding.methodUnavailable",
                    )
                  }}
                </span>
              </span>
              <ChevronRightIcon
                v-if="method.enabled"
                class="h-5 w-5 shrink-0 text-ios-tertiary"
                aria-hidden="true"
              />
            </button>
          </div>
        </section>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useI18n } from "@/composables/useI18n";
import { useShopCartStore } from "@/stores/shopCart";
import { menuApi } from "@/services/menuApi";
import { shopQrApi } from "@/services/shopQrApi";
import { safeRedirectPath } from "@/utils/login-recovery";
import AppBar from "@/components/AppBar.vue";
import {
  BuildingStorefrontIcon,
  ChevronRightIcon,
  ExclamationCircleIcon,
  ShoppingBagIcon,
  TruckIcon,
} from "@heroicons/vue/24/outline";
import type { Restaurant } from "@makanmasak/shared-types";

type FulfillmentType = "dine-in" | "takeaway" | "delivery";

/**
 * Why the page can refuse to open, in the server's words.
 *
 * `qrRevoked` — the `?qr=` in the URL is not the restaurant's current shop
 * code, so the owner has regenerated the sticker since it was printed or
 * shared. `shopDisabled` — the owner has shop ordering switched off entirely.
 *
 * Both are exactly what `assertShopOrderingEnabled` throws at checkout
 * (`SHOP_QR_REVOKED` / `SHOP_MODE_DISABLED`). Asking here is not a second
 * security boundary — the shop code is public and possession proves nothing —
 * it just moves the refusal to the door, instead of after a full cart.
 */
type BlockedReason = "qrRevoked" | "shopDisabled";

/**
 * Spelled out rather than built as `orderTypeLanding.${reason}Title`, so the
 * keys stay greppable from the locale files, and so adding a reason without
 * adding its copy is a compile error rather than a blank panel.
 */
const BLOCKED_COPY: Record<
  BlockedReason,
  { title: string; description: string }
> = {
  qrRevoked: {
    title: "orderTypeLanding.qrRevokedTitle",
    description: "orderTypeLanding.qrRevokedDescription",
  },
  shopDisabled: {
    title: "orderTypeLanding.shopDisabledTitle",
    description: "orderTypeLanding.shopDisabledDescription",
  },
};
type RestaurantWithPlaceholderFlag = Restaurant & {
  isPlaceholderDescription?: boolean;
};

const ONBOARDING_PLACEHOLDER_DESCRIPTION_PREFIX =
  "Provisioned from onboarding application ";

const props = defineProps<{ restaurantId: string }>();

const router = useRouter();
const route = useRoute();
const { t } = useI18n();
const shopCartStore = useShopCartStore();

const restaurant = ref<RestaurantWithPlaceholderFlag | null>(null);
const isLoading = ref(true);
const error = ref<string | null>(null);
const blockedReason = ref<BlockedReason | null>(null);

const scannedQrCode = computed(() => {
  const qr = route.query.qr;
  const value = Array.isArray(qr) ? qr[0] : qr;
  return typeof value === "string" && value.length > 0 ? value : null;
});

const methods = computed(() => {
  const settings = restaurant.value?.settings;
  return [
    {
      type: "dine-in" as const,
      icon: BuildingStorefrontIcon,
      title: "orderTypeLanding.dineIn",
      description: "orderTypeLanding.dineInDesc",
      enabled: !!settings?.enableDineIn,
    },
    {
      type: "takeaway" as const,
      icon: ShoppingBagIcon,
      title: "orderTypeLanding.takeaway",
      description: "orderTypeLanding.takeawayDesc",
      enabled: !!settings?.enableTakeaway,
    },
    {
      type: "delivery" as const,
      icon: TruckIcon,
      title: "orderTypeLanding.delivery",
      description: "orderTypeLanding.deliveryDesc",
      enabled: !!settings?.enableDelivery,
    },
  ];
});

const hasFulfillmentMethods = computed(() =>
  methods.value.some((method) => method.enabled),
);

const restaurantDescription = computed(() => {
  if (restaurant.value?.isPlaceholderDescription) {
    return "";
  }

  const description = restaurant.value?.description?.trim() ?? "";
  if (description.startsWith(ONBOARDING_PLACEHOLDER_DESCRIPTION_PREFIX)) {
    return "";
  }
  return description;
});

/**
 * Load the page from what the server says, not from the route.
 *
 * `restaurantId` arriving in the path is not permission to order: it is public,
 * and so is the `?qr=` beside it. The two questions that actually decide
 * whether this entry can order — is the shop channel open, and is this the
 * current sticker — are the server's to answer, so both are asked before any
 * fulfillment button is offered.
 *
 * The two requests are independent, so they run together; a scan should not pay
 * for the verification serially.
 */
async function loadEntry() {
  isLoading.value = true;
  error.value = null;
  blockedReason.value = null;
  try {
    const qrCode = scannedQrCode.value;
    const [res, verification] = await Promise.all([
      menuApi.getRestaurant(props.restaurantId),
      qrCode ? shopQrApi.verify(qrCode) : Promise.resolve(null),
    ]);

    restaurant.value = res;

    // Checked first: a switched-off shop fails every verification, and telling
    // that diner "the shop changed its sticker" sends them, and then the owner,
    // after a reprint when the fix is the shop-mode switch. Also carries the
    // entries that arrive with no code at all (a bookmarked link, the
    // recent-restaurants picker).
    if (!res.enableShopMode) {
      blockedReason.value = "shopDisabled";
      return;
    }

    // Either the code is not the shop's current sticker, or it verified against
    // a different restaurant than the path claims — trusting one half without
    // the other is how a mismatched pair walks in.
    if (
      verification &&
      (!verification.valid || verification.restaurantId !== props.restaurantId)
    ) {
      blockedReason.value = "qrRevoked";
      return;
    }
  } catch {
    error.value = t("toast.restaurantLoadFailed");
  } finally {
    isLoading.value = false;
  }
}

function choose(type: FulfillmentType) {
  shopCartStore.setFulfillmentType(type);
  if (type === "delivery" && restaurant.value?.settings?.deliveryFee) {
    shopCartStore.setDeliveryFee(restaurant.value.settings.deliveryFee);
  }

  // 取餐識別用訂單編號，不再攔一個末三碼頁面。
  router.push({
    name: "ShopMenu",
    params: { restaurantId: props.restaurantId },
    query: { ...route.query, fulfillmentType: type },
  });
}

function goBack() {
  const returnPath = route.query.returnPath;
  router.push(
    safeRedirectPath(typeof returnPath === "string" ? returnPath : "") || "/",
  );
}

onMounted(loadEntry);
</script>
