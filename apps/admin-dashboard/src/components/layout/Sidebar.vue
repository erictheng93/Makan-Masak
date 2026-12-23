<template>
  <aside
    class="bg-white shrink-0 border-r border-ios-separator transition-[width,transform] duration-300"
    :class="[
      isCollapsed ? 'w-16' : 'w-64',
      isMobile ? 'fixed inset-y-0 left-0 z-40' : '',
      isMobile && isCollapsed ? '-translate-x-full' : 'translate-x-0',
    ]"
  >
    <div class="flex flex-col h-full">
      <!-- Logo -->
      <div class="flex items-center h-16 px-4 border-b border-gray-200">
        <div class="flex items-center space-x-3">
          <div
            class="w-8 h-8 bg-primary-600 rounded-lg flex items-center justify-center"
          >
            <span class="text-white font-bold text-sm">M</span>
          </div>
          <div v-if="!isCollapsed" class="font-semibold text-gray-900">
            MakanMasak
          </div>
        </div>
      </div>

      <!-- Navigation -->
      <nav class="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        <template v-for="item in navigationItems" :key="item.name">
          <div
            v-if="item.showRestaurantSectionLabel && !isCollapsed"
            class="px-3 pt-3 pb-1 text-xs font-medium uppercase tracking-wide text-ios-text/70"
            data-testid="restaurant-section-label"
          >
            {{ t("nav.restaurantManagement") }}
          </div>
          <!-- An unlaunched feature is shown, greyed and inert, rather than
               hidden: hiding it makes the product look smaller than it is,
               while linking to it leads to a screen whose requests the API
               refuses. See composables/useFeatureAvailability.ts. -->
          <span
            v-if="item.feature && isDisabled(item.feature)"
            :data-testid="`nav-item-${item.name}`"
            data-disabled="true"
            :title="t('nav.featureUnavailable')"
            aria-disabled="true"
            class="flex items-center min-h-11 px-3 py-2.5 rounded-xl text-sm font-medium text-ios-text/70 cursor-not-allowed select-none"
          >
            <component :is="item.icon" class="w-5 h-5 flex-shrink-0" />
            <span v-if="!isCollapsed" class="ml-3">{{ item.label }}</span>
            <span v-if="!isCollapsed" class="ml-auto text-xs">{{
              t("nav.featureUnavailable")
            }}</span>
          </span>
          <ModuleGate v-else-if="item.module" :module="item.module">
            <component
              :is="'router-link'"
              :to="item.path"
              :data-testid="`nav-item-${item.name}`"
              class="flex items-center min-h-11 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              :class="[
                isActiveRoute(item.path)
                  ? 'bg-primary-50 text-primary-700 font-semibold'
                  : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900',
              ]"
              @click="emit('navigate')"
              @mouseenter="prefetchRoute(router, item.path)"
              @focus="prefetchRoute(router, item.path)"
            >
              <component :is="item.icon" class="w-5 h-5 flex-shrink-0" />
              <span v-if="!isCollapsed" class="ml-3">{{ item.label }}</span>
            </component>
            <template #fallback><span /></template>
            <template #loading><span /></template>
          </ModuleGate>
          <component
            :is="'router-link'"
            v-else
            :to="item.path"
            :data-testid="`nav-item-${item.name}`"
            class="flex items-center min-h-11 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            :class="[
              isActiveRoute(item.path)
                ? 'bg-primary-50 text-primary-700 font-semibold'
                : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900',
            ]"
            @click="emit('navigate')"
            @mouseenter="prefetchRoute(router, item.path)"
            @focus="prefetchRoute(router, item.path)"
          >
            <component :is="item.icon" class="w-5 h-5 flex-shrink-0" />
            <span v-if="!isCollapsed" class="ml-3">{{ item.label }}</span>
            <span
              v-if="
                item.name === 'platform-onboarding' &&
                submittedApplicationCount > 0
              "
              data-testid="submitted-applications-badge"
              class="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-primary-600 px-1.5 py-0.5 text-xs font-semibold text-white"
              :aria-label="
                t('platformOnboarding.badgeAriaLabel', {
                  count: submittedApplicationCount,
                })
              "
              >{{ submittedApplicationCount }}</span
            >
          </component>
        </template>
        <p
          v-if="needsRestaurantContext && !isCollapsed"
          class="px-3 pt-2 text-xs leading-5 text-gray-500"
          role="status"
          data-testid="restaurant-context-hint"
        >
          {{ t("nav.selectRestaurantFirst") }} ·
          {{ t("nav.restaurantContextHint") }}
        </p>
      </nav>

      <!-- User Info -->
      <div class="px-4 py-4 border-t border-gray-200">
        <div class="flex items-center">
          <div
            class="w-8 h-8 bg-gray-300 rounded-full flex items-center justify-center"
          >
            <User class="w-4 h-4 text-gray-600" />
          </div>
          <div v-if="!isCollapsed" class="ml-3">
            <div class="text-sm font-medium text-gray-900">
              {{ user?.username }}
            </div>
            <div class="text-xs text-gray-500">
              {{ getRoleLabel(user?.role) }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, type Component } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  idlePrefetchPaths,
  prefetchRoute,
  prefetchWhenIdle,
} from "@/utils/prefetchRoutes";
import { useAuthStore } from "@/stores/auth";
import { UserRole } from "@/types";
import { useI18n } from "@/i18n";
import {
  useFeatureAvailability,
  type UnlaunchedFeature,
} from "@/composables/useFeatureAvailability";
import ModuleGate from "@makanmasak/shared/components/ModuleGate.vue";
import type { ModuleKey } from "@makanmasak/shared/types/module-access";
import {
  onboardingApplicationsService,
  ONBOARDING_APPLICATIONS_CHANGED,
  ONBOARDING_POLL_INTERVAL_MS,
} from "@/services/onboardingApplicationsService";
import { createVisibilityAwarePoller } from "@/services/visibilityAwarePoller";
import {
  Home,
  ShoppingCart,
  Menu,
  Users,
  BarChart3,
  Calculator,
  Settings,
  User,
  CreditCard,
  Ticket as TicketIcon,
  Sparkles,
  Armchair,
  Activity,
  Globe,
  MapPinned,
  ReceiptText,
  UserPlus,
  UserRound,
  UsersRound,
  Crown,
  MessageSquare,
  Wallet,
  CalendarCheck,
  CalendarClock,
  CalendarOff,
  Clock,
  Printer,
  Carrot,
  TrendingUp,
  Star,
  Megaphone,
  Layers,
  History,
} from "lucide-vue-next";

interface Props {
  isCollapsed: boolean;
  isMobile?: boolean;
}

defineProps<Props>();
const emit = defineEmits<{
  toggle: [];
  navigate: [];
}>();

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const { t } = useI18n();
const { isDisabled } = useFeatureAvailability();

const user = computed(() => authStore.user);
const submittedApplicationCount = ref(0);

async function loadSubmittedApplicationCount() {
  if (!authStore.isAdminRole) return;
  try {
    const result = await onboardingApplicationsService.list({
      status: "submitted",
      limit: 1,
    });
    submittedApplicationCount.value = result.total;
  } catch (error) {
    // The badge is supplementary navigation context. A failed count must not
    // prevent any navigation or expose a management API error in the sidebar.
    console.error(
      "Failed to load submitted onboarding application count:",
      error,
    );
  }
}

// Platform-level routes that don't require restaurant context
const platformItemNames = new Set([
  "platform",
  "platform-markets",
  "platform-market-checkouts",
  "platform-onboarding",
  "monitoring",
  "settings",
  "account-management",
  "subscriptions",
  "feedback",
]);

const needsRestaurantContext = computed(
  () => authStore.isAdminRole && !authStore.hasRestaurantContext,
);

const shouldShowRestaurantSectionLabel = computed(
  () => authStore.isAdminRole && authStore.hasRestaurantContext,
);

const navigationItems = computed(() => {
  const items: Array<{
    name: string;
    path: string;
    label: string;
    icon: Component;
    visible: boolean;
    module?: ModuleKey;
    /** Set when this entry leads to a built-but-unlaunched feature. */
    feature?: UnlaunchedFeature;
    section: "platform" | "restaurant";
  }> = [
    // Platform Overview (admin-only, always at top)
    {
      name: "platform",
      path: "/dashboard/platform",
      label: t("nav.platform"),
      icon: Globe,
      visible: authStore.isAdminRole,
      section: "platform",
    },
    {
      name: "platform-markets",
      path: "/dashboard/platform/markets",
      label: t("pages.platformMarkets"),
      icon: MapPinned,
      visible: authStore.isAdminRole,
      section: "platform",
    },
    {
      name: "platform-market-checkouts",
      path: "/dashboard/platform/market-checkouts",
      label: t("pages.platformMarketCheckouts"),
      icon: ReceiptText,
      visible: authStore.isAdminRole,
      section: "platform",
      feature: "marketCheckouts",
    },
    {
      name: "platform-customers",
      path: "/dashboard/platform/customers",
      label: t("nav.platformCustomers"),
      icon: UsersRound,
      visible: authStore.isAdminRole,
      section: "platform",
    },
    {
      name: "platform-onboarding",
      path: "/dashboard/platform/onboarding",
      label: t("pages.platformOnboarding"),
      icon: UserPlus,
      visible: authStore.isAdminRole,
      section: "platform",
    },
    {
      name: "dashboard",
      path: "/dashboard",
      label: t("nav.dashboard"),
      icon: Home,
      visible: true,
      section: "restaurant",
    },
    {
      name: "owner-overview",
      path: "/dashboard/owner-overview",
      label: t("nav.ownerOverview"),
      icon: Crown,
      visible: authStore.canAccessOwnerDashboard,
      section: "restaurant",
    },
    {
      name: "pos",
      path: "/dashboard/pos",
      label: t("nav.pos"),
      icon: CreditCard,
      visible: authStore.hasPermission([
        UserRole.ADMIN,
        UserRole.OWNER,
        UserRole.CASHIER,
      ]),
      section: "restaurant",
    },
    {
      name: "print-agents",
      path: "/dashboard/print-agents",
      label: t("nav.printAgents"),
      icon: Printer,
      visible: authStore.hasPermission([
        UserRole.ADMIN,
        UserRole.OWNER,
        UserRole.CASHIER,
      ]),
      section: "restaurant",
    },
    {
      name: "orders",
      path: "/dashboard/orders",
      label: t("nav.orders"),
      icon: ShoppingCart,
      visible: authStore.canManageOrders,
      section: "restaurant",
    },
    {
      name: "menu",
      path: "/dashboard/menu",
      label: t("nav.menu"),
      icon: Menu,
      visible: authStore.canManageMenu,
      section: "restaurant",
    },
    {
      name: "menu-option-groups",
      path: "/dashboard/menu/option-groups",
      label: t("nav.menuOptionGroups"),
      icon: Menu,
      visible: authStore.canManageMenu,
      section: "restaurant",
    },
    {
      name: "seating",
      path: "/dashboard/seating",
      label: t("nav.seatingManagement"),
      icon: Armchair,
      visible: authStore.hasPermission([
        UserRole.ADMIN,
        UserRole.OWNER,
        UserRole.SERVICE,
        UserRole.CASHIER,
      ]),
      section: "restaurant",
    },
    {
      // Every staff role, not just managers — it only ever shows the signed-in
      // user's own shifts. Gated on the same module as the API (#320).
      name: "my-shifts",
      path: "/dashboard/my-shifts",
      label: t("nav.myShifts"),
      icon: CalendarClock,
      visible: true,
      module: "staff_management",
      section: "restaurant",
    },
    {
      // Same population and the same module as my-shifts: it only ever shows
      // the signed-in user's own leave (#344).
      name: "my-leaves",
      path: "/dashboard/my-leaves",
      label: t("nav.myLeaves"),
      icon: CalendarOff,
      visible: true,
      module: "staff_management",
      section: "restaurant",
    },
    {
      // Same population and the same module as my-shifts: it only ever clocks
      // the signed-in user in and out (#308).
      name: "my-attendance",
      path: "/dashboard/my-attendance",
      label: t("nav.myAttendance"),
      icon: Clock,
      visible: true,
      module: "staff_management",
      section: "restaurant",
    },
    {
      name: "employees",
      path: "/dashboard/employees",
      label: t("nav.employees"),
      icon: Users,
      visible: authStore.canAccessAdminFeatures,
      section: "restaurant",
    },
    {
      // /ingredients/* is gated on "inventory" in app-factory; matching the
      // gate here keeps the entry from advertising a page that 403s.
      name: "ingredients",
      path: "/dashboard/ingredients",
      label: t("nav.ingredients"),
      icon: Carrot,
      visible: authStore.canAccessAdminFeatures,
      module: "inventory",
      section: "restaurant",
    },
    {
      // The forecast page itself is gated per route -- demand is "analytics",
      // the ingredient tab is "inventory" -- so gate the entry on the one the
      // page needs to render at all.
      name: "forecast",
      path: "/dashboard/forecast",
      label: t("nav.forecast"),
      icon: TrendingUp,
      visible: authStore.canAccessAdminFeatures,
      module: "analytics",
      section: "restaurant",
    },
    {
      name: "coupons",
      path: "/dashboard/coupons",
      label: t("nav.coupons"),
      icon: TicketIcon,
      visible: authStore.canAccessAdminFeatures,
      module: "coupons",
      section: "restaurant",
    },
    {
      name: "members",
      path: "/dashboard/members",
      label: t("nav.members"),
      icon: UserRound,
      visible: authStore.canAccessAdminFeatures,
      section: "restaurant",
    },
    {
      // Sits with the customer-facing group (優惠券 → 會員 → 顧客評價) rather
      // than the platform section: these are one shop's own diners, and the
      // page is restaurant-scoped. 意見反饋 is the platform support queue and
      // stays where it is (#266).
      name: "reviews",
      path: "/dashboard/reviews",
      label: t("nav.reviews"),
      icon: Star,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      section: "restaurant",
    },
    {
      // Sits straight after 顧客評價: both are this shop's own diners, one
      // reading what they said and the other saying something to them. No
      // module gate — a broadcast needs followers, not a paid module.
      name: "broadcasts",
      path: "/dashboard/broadcasts",
      label: t("nav.broadcasts"),
      icon: Megaphone,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      section: "restaurant",
    },
    {
      name: "analytics",
      path: "/dashboard/analytics",
      label: t("nav.analytics"),
      icon: BarChart3,
      visible: authStore.canAccessAdminFeatures,
      module: "analytics",
      section: "restaurant",
    },
    {
      name: "daily-pnl",
      path: "/dashboard/daily-pnl",
      label: t("nav.dailyPnl"),
      icon: Calculator,
      visible: authStore.canAccessAdminFeatures,
      module: "analytics",
      section: "restaurant",
    },
    {
      name: "ai-analytics",
      path: "/dashboard/ai-analytics/insights",
      label: t("nav.aiInsights"),
      icon: Sparkles,
      visible: authStore.canAccessAdminFeatures,
      module: "ai_analytics",
      section: "restaurant",
    },
    {
      name: "group-orders",
      path: "/dashboard/group-orders",
      label: t("nav.groupOrders"),
      icon: Users,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      section: "restaurant",
    },
    {
      name: "service-bookings",
      path: "/dashboard/service-bookings",
      label: t("pages.serviceBookings"),
      icon: CalendarCheck,
      visible: authStore.hasPermission([
        UserRole.ADMIN,
        UserRole.OWNER,
        UserRole.SERVICE,
        UserRole.CASHIER,
      ]),
      section: "restaurant",
    },
    {
      name: "account-management",
      path: "/dashboard/account-management",
      label: t("nav.accountManagement"),
      icon: UserPlus,
      visible: authStore.isAdminRole,
      section: "platform",
    },
    {
      name: "subscriptions",
      path: "/dashboard/subscriptions",
      label: t("pages.subscriptions"),
      icon: Layers,
      visible: authStore.isAdminRole,
      section: "platform",
    },
    {
      name: "feedback",
      path: "/dashboard/feedback",
      label: t("nav.feedback"),
      icon: MessageSquare,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      section: "platform",
    },
    {
      name: "monitoring",
      path: "/dashboard/monitoring",
      label: t("nav.monitoring"),
      icon: Activity,
      visible: authStore.canAccessAdminFeatures,
      section: "platform",
    },
    {
      name: "billing",
      path: "/dashboard/billing",
      label: t("nav.billing"),
      icon: Wallet,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      section: "platform",
    },
    {
      name: "audit-log",
      path: "/dashboard/audit-log",
      label: t("nav.auditLog"),
      icon: History,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      section: "restaurant",
    },
    {
      name: "settings",
      path: "/dashboard/settings",
      label: t("nav.settings"),
      icon: Settings,
      visible: authStore.canAccessAdminFeatures,
      section: "platform",
    },
  ];

  let restaurantSectionShown = false;

  return items
    .filter((item) => item.visible)
    .filter(
      (item) =>
        !needsRestaurantContext.value || platformItemNames.has(item.name),
    )
    .map((item) => {
      const showRestaurantSectionLabel =
        shouldShowRestaurantSectionLabel.value &&
        item.section === "restaurant" &&
        !restaurantSectionShown;

      if (showRestaurantSectionLabel) {
        restaurantSectionShown = true;
      }

      return {
        ...item,
        showRestaurantSectionLabel,
      };
    });
});

const submittedCountPoller = createVisibilityAwarePoller({
  intervalMs: ONBOARDING_POLL_INTERVAL_MS,
  onTick: loadSubmittedApplicationCount,
});

onMounted(() => {
  prefetchWhenIdle(
    router,
    idlePrefetchPaths(navigationItems.value.map((item) => item.path)),
  );
  void loadSubmittedApplicationCount();
  if (!authStore.isAdminRole) return;
  submittedCountPoller.start();
  window.addEventListener(
    ONBOARDING_APPLICATIONS_CHANGED,
    loadSubmittedApplicationCount,
  );
});
onBeforeUnmount(() => {
  submittedCountPoller.stop();
  window.removeEventListener(
    ONBOARDING_APPLICATIONS_CHANGED,
    loadSubmittedApplicationCount,
  );
});

const isActiveRoute = (path: string) => {
  if (path === "/dashboard" && route.path === "/dashboard") return true;
  if (path === "/dashboard") return false;
  if (path === "/dashboard/platform") return route.path === path;
  if (!(route.path === path || route.path.startsWith(path + "/"))) {
    return false;
  }
  // /dashboard/menu/option-groups must not also light up /dashboard/menu.
  return !navigationItems.value.some(
    (other) =>
      other.path.length > path.length &&
      (route.path === other.path || route.path.startsWith(other.path + "/")),
  );
};

const getRoleLabel = (role?: UserRole) => {
  const roleKeys: Record<number, string> = {
    [UserRole.ADMIN]: "header.roles.admin",
    [UserRole.OWNER]: "header.roles.owner",
    [UserRole.CHEF]: "header.roles.chef",
    [UserRole.SERVICE]: "header.roles.service",
    [UserRole.CASHIER]: "header.roles.cashier",
  };
  return role !== undefined ? t(roleKeys[role]) : "";
};
</script>
