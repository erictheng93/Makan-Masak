<template>
  <div class="customer-shell min-h-screen bg-ios-bg">
    <AppBar title="MakanMasak" wide>
      <template #leading>
        <BrandMark class="mr-2 h-9 w-9 shrink-0" />
      </template>
      <template #actions>
        <ThemeToggle />
        <LanguageSwitcher compact />
      </template>
    </AppBar>

    <main
      class="mx-auto w-full max-w-lg space-y-6 px-4 py-6 md:max-w-3xl md:px-6 lg:max-w-6xl lg:px-8"
    >
      <ActiveOrderRow />

      <div
        class="space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-12 lg:space-y-0"
      >
        <section class="lg:py-4">
          <h2 class="text-2xl font-bold lg:text-4xl">{{ t("home.title") }}</h2>
          <p class="mt-2 text-sm text-ios-secondary lg:text-base">
            {{ t("home.subtitle") }}
          </p>
          <div class="mt-6 space-y-3 lg:max-w-sm">
            <button
              type="button"
              data-testid="scan-qr-btn"
              class="btn-primary btn-lg w-full"
              @click="startQRScan"
            >
              <QrCodeIcon class="h-5 w-5" aria-hidden="true" />
              {{ t("home.scanQR") }}
            </button>
            <button
              type="button"
              data-testid="manual-input-btn"
              class="btn-secondary btn-lg w-full"
              @click="showManualInput = true"
            >
              <PencilSquareIcon class="h-5 w-5" aria-hidden="true" />
              {{ t("home.manualInput") }}
            </button>
          </div>
        </section>

        <div class="space-y-6">
          <nav class="ui-panel divide-y divide-ios-separator">
            <router-link
              to="/discover"
              class="flex min-h-14 items-center gap-3 px-4 py-3 text-sm font-semibold"
            >
              <MagnifyingGlassIcon class="h-5 w-5" aria-hidden="true" />
              <span class="flex-1">{{ t("home.discoverFood") }}</span>
              <ChevronRightIcon
                class="h-5 w-5 text-ios-tertiary"
                aria-hidden="true"
              />
            </router-link>
            <router-link
              to="/markets"
              data-testid="market-directory-link"
              class="flex min-h-14 items-center gap-3 px-4 py-3 text-sm font-semibold"
            >
              <MapIcon class="h-5 w-5" aria-hidden="true" />
              <span class="flex-1">{{ t("navigation.markets") }}</span>
              <ChevronRightIcon
                class="h-5 w-5 text-ios-tertiary"
                aria-hidden="true"
              />
            </router-link>
            <!-- Asks for the sign-in itself; the only way there from here. -->
            <router-link
              to="/orders"
              class="flex min-h-14 items-center gap-3 px-4 py-3 text-sm font-semibold"
            >
              <ClipboardDocumentListIcon class="h-5 w-5" aria-hidden="true" />
              <span class="flex-1">{{ t("navigation.myOrders") }}</span>
              <ChevronRightIcon
                class="h-5 w-5 text-ios-tertiary"
                aria-hidden="true"
              />
            </router-link>
          </nav>

          <section v-if="recentRestaurants.length > 0" class="ui-panel">
            <h2 class="px-4 pt-4 text-base font-semibold">
              {{ t("home.recentOrders") }}
            </h2>
            <ul class="divide-y divide-ios-separator">
              <li v-for="restaurant in recentRestaurants" :key="restaurant.id">
                <button
                  type="button"
                  class="flex w-full items-center gap-3 px-4 py-3 text-left"
                  @click="showManualInput = true"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm font-medium">
                      {{ restaurant.name }}
                    </span>
                    <span class="block truncate text-xs text-ios-secondary">
                      {{ restaurant.address }}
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
      </div>

      <section class="space-y-3 pt-4">
        <h2 class="text-base font-semibold">{{ t("home.features.title") }}</h2>
        <ul class="space-y-3 lg:grid lg:grid-cols-3 lg:gap-6 lg:space-y-0">
          <li
            v-for="feature in ['qrOrder', 'realtime', 'payment']"
            :key="feature"
          >
            <h3 class="text-sm font-medium">
              {{ t(`home.features.${feature}`) }}
            </h3>
            <p class="text-sm text-ios-secondary">
              {{ t(`home.features.${feature}Desc`) }}
            </p>
          </li>
        </ul>
      </section>

      <section
        v-if="appStore.isInstallable"
        class="ui-panel flex flex-wrap items-center justify-between gap-3 p-4"
      >
        <div class="min-w-0 flex-1 basis-48">
          <h2 class="text-base font-semibold">{{ t("pwa.installTitle") }}</h2>
          <p class="text-sm text-ios-secondary">
            {{ t("pwa.installDescription") }}
          </p>
        </div>
        <button
          type="button"
          class="btn-secondary"
          @click="appStore.installApp"
        >
          {{ t("pwa.installAction") }}
        </button>
      </section>
    </main>

    <ManualInputModal
      v-model:show="showManualInput"
      @restaurant-selected="handleRestaurantSelected"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useI18n } from "@/composables/useI18n";
import { useAppStore } from "@/stores/app";
import {
  ChevronRightIcon,
  ClipboardDocumentListIcon,
  MagnifyingGlassIcon,
  MapIcon,
  PencilSquareIcon,
  QrCodeIcon,
} from "@heroicons/vue/24/outline";
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import ThemeToggle from "@makanmasak/shared/components/ThemeToggle.vue";
import ActiveOrderRow from "@/components/ActiveOrderRow.vue";
import AppBar from "@/components/AppBar.vue";
import ManualInputModal from "@/components/ManualInputModal.vue";
import LanguageSwitcher from "@/components/LanguageSwitcher.vue";
import type { Restaurant } from "@makanmasak/shared-types";

type RecentRestaurant = Restaurant & { lastVisit: number };

const router = useRouter();
const toast = useToast();
const { t } = useI18n();
const appStore = useAppStore();

const showManualInput = ref(false);
const recentRestaurants = ref<RecentRestaurant[]>([]);

onMounted(() => {
  loadRecentRestaurants();
});

const startQRScan = () => {
  // 檢查設備支援
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast.error(t("toast.cameraNotSupported"));
    return;
  }

  router.push("/scan");
};

const handleRestaurantSelected = ({
  restaurantId,
}: {
  restaurantId: string;
}) => {
  router.push(`/restaurant/${restaurantId}/shop/order-type`);
};

const loadRecentRestaurants = () => {
  try {
    const saved = localStorage.getItem("makanmakan_recent_restaurants");
    if (saved) {
      const parsed = JSON.parse(saved);
      // 只保留最近7天內的記錄
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      recentRestaurants.value = (parsed as RecentRestaurant[])
        .filter((item: RecentRestaurant) => item.lastVisit > sevenDaysAgo)
        .slice(0, 3); // 只顯示最近3家
    }
  } catch (error) {
    console.warn("載入最近使用的餐廳失敗:", error);
  }
};
</script>
