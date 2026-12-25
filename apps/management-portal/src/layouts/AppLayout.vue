<script setup lang="ts">
import { ref, computed } from "vue";
import { RouterLink, useRoute } from "vue-router";
import {
  HomeIcon,
  BuildingStorefrontIcon,
  CloudIcon,
  HeartIcon,
  KeyIcon,
  MapIcon,
  GlobeAltIcon,
  Bars3Icon,
  ArrowLeftOnRectangleIcon,
} from "@heroicons/vue/24/outline";
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import LanguageSwitcher from "@makanmasak/shared/components/LanguageSwitcher.vue";
import ThemeToggle from "@makanmasak/shared/components/ThemeToggle.vue";
import { clearManagementSession } from "@/services/auth";
import { useI18n, type Locale } from "@/i18n";

const { t, locale, switchLocale, supportedLocales } = useI18n();
const route = useRoute();
const sidebarOpen = ref(false);

const logout = () => {
  clearManagementSession();
  window.location.assign("/login");
};

const navigation = computed(() => [
  { name: t("nav.dashboard"), href: "/", icon: HomeIcon },
  { name: t("nav.tenants"), href: "/tenants", icon: BuildingStorefrontIcon },
  { name: t("nav.deployments"), href: "/deployments", icon: CloudIcon },
  { name: t("nav.health"), href: "/health", icon: HeartIcon },
  { name: t("nav.licenses"), href: "/licenses", icon: KeyIcon },
  { name: t("nav.markets"), href: "/markets", icon: MapIcon },
  { name: t("nav.policies"), href: "/policies", icon: GlobeAltIcon },
]);

const isCurrentRoute = (href: string) => {
  if (href === "/") {
    return route.path === "/";
  }
  return route.path.startsWith(href);
};
</script>

<template>
  <div class="min-h-screen bg-ios-bg" @keydown.esc="sidebarOpen = false">
    <div
      v-if="sidebarOpen"
      class="fixed inset-0 z-30 bg-black/45 lg:hidden"
      @click="sidebarOpen = false"
    />

    <aside
      class="fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-white transition-[transform,visibility] duration-200 lg:visible lg:translate-x-0"
      :class="sidebarOpen ? '' : 'invisible -translate-x-full'"
    >
      <div class="flex h-16 shrink-0 items-center gap-3 px-4">
        <BrandMark class="h-9 w-9 shrink-0" />
        <span class="text-[1.0625rem] font-bold leading-tight">
          MakanMasak
          <span class="block text-xs font-medium text-ios-secondary">
            {{ t("layout.managementPortal") }}
          </span>
        </span>
      </div>

      <nav class="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        <RouterLink
          v-for="item in navigation"
          :key="item.name"
          :to="item.href"
          :aria-current="isCurrentRoute(item.href) ? 'page' : undefined"
          class="ui-nav-item"
          @click="sidebarOpen = false"
        >
          <component :is="item.icon" />
          {{ item.name }}
        </RouterLink>
      </nav>

      <div class="px-3 pb-4">
        <div class="flex items-center justify-between">
          <LanguageSwitcher
            :model-value="locale"
            :locales="supportedLocales"
            @update:model-value="switchLocale($event as Locale)"
          />
          <ThemeToggle />
        </div>
        <button type="button" class="ui-nav-item" @click="logout">
          <ArrowLeftOnRectangleIcon />
          {{ t("layout.logout") }}
        </button>
        <p class="px-3 pt-2 text-xs text-ios-secondary">
          {{ t("layout.version", { version: "1.0.0" }) }}
        </p>
      </div>
    </aside>

    <div class="min-w-0 lg:pl-64">
      <div
        class="sticky top-0 z-20 flex items-center gap-1 bg-ios-bg px-2 py-1.5 lg:hidden"
      >
        <button
          type="button"
          class="btn-ghost btn-icon"
          :aria-label="t('layout.managementPortal')"
          :aria-expanded="sidebarOpen"
          @click="sidebarOpen = true"
        >
          <Bars3Icon class="h-6 w-6" />
        </button>
        <span class="font-bold">MakanMasak</span>
      </div>

      <main class="mx-auto min-w-0 max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <slot />
      </main>
    </div>
  </div>
</template>
