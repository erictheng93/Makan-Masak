<template>
  <header class="flex shrink-0 items-center gap-1 px-2 pt-2 sm:px-4 sm:pt-3">
    <router-link
      v-if="noSidebar"
      :to="authStore.getDefaultRoute()"
      class="flex min-h-11 items-center gap-3 px-2 font-bold"
    >
      <BrandMark class="h-9 w-9" />
      <span class="sr-only sm:not-sr-only">MakanMasak</span>
    </router-link>
    <button
      v-else
      type="button"
      :aria-label="t('a11y.toggleSidebar')"
      class="btn-ghost btn-icon"
      @click="$emit('toggle-sidebar')"
    >
      <Menu class="h-5 w-5" />
    </button>

    <!-- The page names itself; only a page inside another one needs a trail. -->
    <nav
      v-if="breadcrumbs.length > 1"
      class="hidden items-center gap-1 text-sm text-ios-secondary sm:flex"
    >
      <template v-for="(crumb, index) in breadcrumbs" :key="crumb.path">
        <ChevronRight v-if="index > 0" class="h-4 w-4" />
        <router-link
          v-if="index < breadcrumbs.length - 1"
          :to="crumb.path"
          class="flex min-h-11 items-center hover:text-ios-text"
        >
          {{ crumb.label }}
        </router-link>
        <span v-else class="font-medium text-ios-text">{{ crumb.label }}</span>
      </template>
    </nav>

    <div class="ml-auto flex min-w-0 items-center gap-1">
      <RestaurantSelector />

      <span
        class="mr-2 hidden items-center gap-2 text-sm text-ios-secondary md:flex"
      >
        <span class="h-2 w-2 rounded-full" :class="realtimeStatusClass" />
        {{ realtimeStatusText }}
      </span>

      <button
        type="button"
        :aria-label="t('a11y.notifications')"
        :title="t('a11y.notifications')"
        class="btn-ghost btn-icon relative"
        data-notification-toggle
        @click="$emit('toggle-notifications')"
      >
        <Bell class="h-5 w-5" />
        <span
          v-if="unreadNotifications > 0"
          data-testid="unread-notifications"
          class="absolute right-0.5 top-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-xs font-semibold leading-5 text-white"
        >
          {{ unreadNotifications > 99 ? "99+" : unreadNotifications }}
        </span>
      </button>

      <LanguageSwitcher
        compact
        :model-value="locale"
        :locales="supportedLocales"
        @update:model-value="changeLocale"
      />
      <ThemeToggle />

      <details ref="userMenu" class="relative">
        <summary
          class="btn-ghost list-none px-3 [&::-webkit-details-marker]:hidden"
          :aria-label="t('header.userMenu.label')"
        >
          <CircleUser class="h-6 w-6 text-ios-secondary" />
          <span class="hidden max-w-32 truncate text-ios-text sm:inline">
            {{ user?.username }}
          </span>
        </summary>
        <div class="ui-menu absolute right-0 z-50 mt-1 w-56">
          <div class="px-3 py-2">
            <p class="truncate text-sm font-semibold">{{ user?.username }}</p>
            <p class="text-xs text-ios-secondary">
              {{ getRoleLabel(user?.role) }}
            </p>
          </div>
          <button
            type="button"
            class="ui-menu-item"
            data-testid="header-logout"
            :disabled="loggingOut"
            @click="handleLogout"
          >
            <LogOut />
            {{
              loggingOut ? t("common.processing") : t("header.userMenu.logout")
            }}
          </button>
        </div>
      </details>
    </div>
  </header>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, unref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { currentLoginPath } from "@/utils/loginShop";
import { useNotificationStore } from "@/stores/notification";
import { useRealtimeConnection } from "@/composables/useRealtimeConnection";
import { useI18n, type Locale } from "@/i18n";
import { UserRole } from "@/types";
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import LanguageSwitcher from "@makanmasak/shared/components/LanguageSwitcher.vue";
import ThemeToggle from "@makanmasak/shared/components/ThemeToggle.vue";
import RestaurantSelector from "@/components/layout/RestaurantSelector.vue";
import { Menu, Bell, CircleUser, ChevronRight, LogOut } from "@lucide/vue";

/** The service screen has the header but no sidebar to toggle. */
defineProps<{ noSidebar?: boolean }>();

defineEmits<{
  "toggle-sidebar": [];
  "toggle-notifications": [];
}>();

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const notificationStore = useNotificationStore();
const { status: realtimeConnectionStatus } = useRealtimeConnection();
const { t, locale, supportedLocales, switchLocale } = useI18n();

const userMenu = ref<HTMLDetailsElement>();

const user = computed(() => authStore.user);
const unreadNotifications = computed(() => notificationStore.unreadCount);

const hasRestaurantContext = computed(() => !!unref(authStore.restaurantId));

const realtimeDisplayStatus = computed(() => {
  if (!hasRestaurantContext.value) {
    return "noRestaurant";
  }

  return realtimeConnectionStatus.value;
});

const realtimeStatusText = computed(() =>
  t(`header.realtime.${realtimeDisplayStatus.value}`),
);

const realtimeStatusClass = computed(() => {
  switch (realtimeDisplayStatus.value) {
    case "connected":
      return "bg-ios-green";
    case "connecting":
      return "bg-ios-orange animate-pulse";
    case "reconnecting":
      return "bg-ios-orange animate-pulse";
    case "noRestaurant":
      return "bg-gray-400";
    case "error":
    case "disconnected":
    default:
      return "bg-ios-red";
  }
});

const breadcrumbs = computed(() =>
  // The first matched route is the "/dashboard" shell around every page.
  route.matched.slice(1).flatMap(({ meta, path }) => {
    const titleKey = meta.titleKey as string | undefined;
    return titleKey ? [{ label: t(titleKey), path }] : [];
  }),
);

const changeLocale = (code: string) =>
  switchLocale(code as Locale).catch((error: unknown) =>
    console.error("Failed to switch locale:", error),
  );

const loggingOut = ref(false);

const handleLogout = async () => {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await authStore.logout();
    router.push(currentLoginPath());
  } finally {
    loggingOut.value = false;
  }
};

const getRoleLabel = (role?: UserRole) => {
  const roleLabels = {
    [UserRole.ADMIN]: t("header.roles.admin"),
    [UserRole.OWNER]: t("header.roles.owner"),
    [UserRole.CHEF]: t("header.roles.chef"),
    [UserRole.SERVICE]: t("header.roles.service"),
    [UserRole.CASHIER]: t("header.roles.cashier"),
  };
  return role !== undefined ? roleLabels[role] : "";
};

const closeUserMenu = (event: Event) => {
  const menu = userMenu.value;
  if (!menu?.open) return;
  const escape = event instanceof KeyboardEvent && event.key === "Escape";
  if (escape || !menu.contains(event.target as Node)) menu.open = false;
};

onMounted(() => {
  document.addEventListener("click", closeUserMenu);
  document.addEventListener("keydown", closeUserMenu);
});

onUnmounted(() => {
  document.removeEventListener("click", closeUserMenu);
  document.removeEventListener("keydown", closeUserMenu);
});
</script>
