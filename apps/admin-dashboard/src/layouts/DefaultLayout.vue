<template>
  <div class="admin-shell flex bg-ios-bg">
    <!-- Mobile overlay backdrop -->
    <Transition name="fade">
      <div
        v-if="isMobile && !isSidebarCollapsed"
        class="fixed inset-0 z-30 bg-black/45"
        @click="isSidebarCollapsed = true"
      />
    </Transition>

    <Sidebar
      :is-collapsed="isSidebarCollapsed"
      :is-mobile="isMobile"
      @toggle="toggleSidebar"
      @navigate="onSidebarNavigate"
    />

    <div class="min-w-0 flex-1 flex flex-col overflow-hidden">
      <Header
        @toggle-sidebar="toggleSidebar"
        @toggle-notifications="showNotifications = !showNotifications"
      />

      <RestaurantContextBanner />
      <TrialExpiredBanner />
      <QuotaBanner />
      <TrialExpiredModal />

      <!-- relative: off-screen text inside must not lengthen the document. -->
      <main class="admin-content relative flex-1 overflow-y-auto">
        <router-view />
      </main>
    </div>

    <NotificationPanel
      v-if="showNotifications"
      @close="showNotifications = false"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from "vue";
import Sidebar from "@/components/layout/Sidebar.vue";
import Header from "@/components/layout/Header.vue";
import NotificationPanel from "@/components/layout/NotificationPanel.vue";
import RestaurantContextBanner from "@/components/layout/RestaurantContextBanner.vue";
import QuotaBanner from "@/components/layout/QuotaBanner.vue";
import TrialExpiredBanner from "@/components/layout/TrialExpiredBanner.vue";
import TrialExpiredModal from "@/components/layout/TrialExpiredModal.vue";
import { useRealtimeConnection } from "@/composables/useRealtimeConnection";
import { useAuthStore } from "@/stores/auth";
import { useRestaurantCurrency } from "@/composables/useRestaurantCurrency";

const MOBILE_BREAKPOINT = 1024;
const isMobile = ref(false);
const SIDEBAR_COLLAPSED_KEY = "admin_nav_collapsed";

/** The desktop choice; phones always start with the drawer closed. */
function savedCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

const isSidebarCollapsed = ref(savedCollapsed());
const showNotifications = ref(false);

const { connect, disconnect } = useRealtimeConnection();
const authStore = useAuthStore();
useRestaurantCurrency();

function checkMobile() {
  const wasMobile = isMobile.value;
  isMobile.value = window.innerWidth < MOBILE_BREAKPOINT;
  if (isMobile.value && !wasMobile) {
    isSidebarCollapsed.value = true;
  } else if (!isMobile.value && wasMobile) {
    isSidebarCollapsed.value = savedCollapsed();
  }
}

/** What opened the drawer, to hand the focus back to. */
let drawerOpener: HTMLElement | null = null;

const toggleSidebar = () => {
  isSidebarCollapsed.value = !isSidebarCollapsed.value;
  if (isMobile.value) {
    if (!isSidebarCollapsed.value) {
      drawerOpener = document.activeElement as HTMLElement | null;
    }
    return;
  }
  try {
    localStorage.setItem(
      SIDEBAR_COLLAPSED_KEY,
      isSidebarCollapsed.value ? "1" : "0",
    );
  } catch {
    // Storage can be blocked; the choice then lasts until the page reloads.
  }
};

const closeDrawerOnEscape = (event: KeyboardEvent) => {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  if (!isMobile.value || isSidebarCollapsed.value) return;
  isSidebarCollapsed.value = true;
  drawerOpener?.focus();
};

const onSidebarNavigate = () => {
  if (isMobile.value) {
    isSidebarCollapsed.value = true;
  }
};

onMounted(() => {
  checkMobile();
  window.addEventListener("resize", checkMobile);
  window.addEventListener("keydown", closeDrawerOnEscape);
});

// Reactively connect/disconnect realtime WebSocket based on restaurant context
watch(
  () => authStore.restaurantId,
  (newId, oldId) => {
    if (oldId) disconnect();
    if (newId) connect();
  },
  { immediate: true },
);

onUnmounted(() => {
  window.removeEventListener("resize", checkMobile);
  window.removeEventListener("keydown", closeDrawerOnEscape);
  disconnect();
});
</script>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
