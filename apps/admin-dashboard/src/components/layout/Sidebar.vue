<template>
  <aside
    class="flex shrink-0 flex-col bg-white transition-[width,transform,visibility] duration-200"
    :class="[
      isCollapsed ? 'w-[4.25rem]' : 'w-64',
      isMobile ? 'fixed inset-y-0 left-0 z-40' : '',
      isMobile && isCollapsed ? 'invisible -translate-x-full' : '',
    ]"
  >
    <div class="flex h-16 shrink-0 items-center gap-3 px-4">
      <BrandMark class="h-9 w-9 shrink-0" />
      <span v-if="!isCollapsed" class="text-[1.0625rem] font-bold">
        MakanMasak
      </span>
    </div>

    <nav ref="nav" class="flex-1 overflow-y-auto px-3 pb-6">
      <!-- Grouped, with the daily work open: every entry in one list is longer
           than the screen, so what people need most scrolled out of view. -->
      <component
        :is="group.label ? 'details' : 'div'"
        v-for="group in navigationGroups"
        :key="group.id"
        :data-testid="`nav-group-${group.id}`"
        :open="group.label ? isCollapsed || isGroupOpen(group) : undefined"
        class="mt-1"
      >
        <summary
          v-if="group.label"
          class="ui-nav-heading"
          :class="{ 'sr-only': isCollapsed }"
          :data-testid="
            group.id === 'shop' ? 'restaurant-section-label' : undefined
          "
          @click.prevent="toggleGroup(group)"
        >
          {{ group.label }}
          <ChevronDown class="h-4 w-4" />
        </summary>
        <template v-for="item in group.items" :key="item.name">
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
            class="ui-nav-item"
          >
            <component :is="item.icon" />
            <template v-if="!isCollapsed">
              {{ item.label }}
              <span class="ml-auto text-xs">
                {{ t("nav.featureUnavailable") }}
              </span>
            </template>
          </span>
          <router-link
            v-else
            :to="item.path"
            :data-testid="`nav-item-${item.name}`"
            class="ui-nav-item"
            :aria-current="isActiveRoute(item.path) ? 'page' : undefined"
            :aria-label="isCollapsed ? item.label : undefined"
            :title="isCollapsed ? item.label : undefined"
            @click="emit('navigate')"
            @mouseenter="prefetchRoute(router, item.path)"
            @focus="prefetchRoute(router, item.path)"
          >
            <component :is="item.icon" />
            <template v-if="!isCollapsed">{{ item.label }}</template>
            <span
              v-if="
                item.name === 'platform-onboarding' &&
                submittedApplicationCount > 0
              "
              data-testid="submitted-applications-badge"
              class="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-primary-700 px-1.5 text-xs font-semibold leading-5 text-white"
              :aria-label="
                t('platformOnboarding.badgeAriaLabel', {
                  count: submittedApplicationCount,
                })
              "
              >{{ submittedApplicationCount }}</span
            >
          </router-link>
        </template>
      </component>
      <p
        v-if="needsRestaurantContext && !isCollapsed"
        class="px-3 pt-4 text-xs leading-5 text-ios-secondary"
        role="status"
        data-testid="restaurant-context-hint"
      >
        {{ t("nav.selectRestaurantFirst") }} ·
        {{ t("nav.restaurantContextHint") }}
      </p>
    </nav>
  </aside>
</template>

<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type Component,
} from "vue";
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
import BrandMark from "@makanmasak/shared/components/BrandMark.vue";
import { useModuleAccess } from "@makanmasak/shared/composables/useModuleAccess";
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
  ChevronDown,
  ListChecks,
  ShieldCheck,
  SlidersHorizontal,
  Store,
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
const { hasModule, isLoaded: modulesLoaded } = useModuleAccess();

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

type GroupId =
  | "platform"
  | "shop"
  | "operations"
  | "menu"
  | "customers"
  | "reports"
  | "team"
  | "system";

// Platform-level routes that don't require restaurant context
const platformItemNames = new Set([
  "platform",
  "platform-markets",
  "platform-market-checkouts",
  "platform-onboarding",
  "platform-tenants",
  "platform-policies",
  "platform-security",
  "monitoring",
  "settings",
  "account-management",
  "subscriptions",
  "feedback",
]);

const needsRestaurantContext = computed(
  () => authStore.isAdminRole && !authStore.hasRestaurantContext,
);

interface NavigationItem {
  name: string;
  path: string;
  label: string;
  icon: Component;
  visible: boolean;
  module?: ModuleKey;
  /** Set when this entry leads to a built-but-unlaunched feature. */
  feature?: UnlaunchedFeature;
  group: GroupId;
}

const navigationItems = computed(() => {
  const items: NavigationItem[] = [
    // Platform Overview (admin-only, always at top)
    {
      name: "platform",
      path: "/dashboard/platform",
      label: t("nav.platform"),
      icon: Globe,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "platform-markets",
      path: "/dashboard/platform/markets",
      label: t("pages.platformMarkets"),
      icon: MapPinned,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "platform-market-checkouts",
      path: "/dashboard/platform/market-checkouts",
      label: t("pages.platformMarketCheckouts"),
      icon: ReceiptText,
      visible: authStore.isAdminRole,
      group: "platform",
      feature: "marketCheckouts",
    },
    {
      name: "platform-customers",
      path: "/dashboard/platform/customers",
      label: t("nav.platformCustomers"),
      icon: UsersRound,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "platform-onboarding",
      path: "/dashboard/platform/onboarding",
      label: t("pages.platformOnboarding"),
      icon: UserPlus,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "platform-tenants",
      path: "/dashboard/platform/tenants",
      label: t("pages.platformTenants"),
      icon: Store,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "platform-policies",
      path: "/dashboard/platform/policies",
      label: t("pages.platformPolicies"),
      icon: SlidersHorizontal,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "platform-security",
      path: "/dashboard/platform/security",
      label: t("pages.platformSecurity"),
      icon: ShieldCheck,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "dashboard",
      path: "/dashboard",
      label: t("nav.dashboard"),
      icon: Home,
      visible: true,
      group: "shop",
    },
    {
      name: "owner-overview",
      path: "/dashboard/owner-overview",
      label: t("nav.ownerOverview"),
      icon: Crown,
      visible: authStore.canAccessOwnerDashboard,
      group: "shop",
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
      group: "operations",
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
      group: "system",
    },
    {
      name: "orders",
      path: "/dashboard/orders",
      label: t("nav.orders"),
      icon: ShoppingCart,
      visible: authStore.canManageOrders,
      group: "operations",
    },
    {
      name: "menu",
      path: "/dashboard/menu",
      label: t("nav.menu"),
      icon: Menu,
      visible: authStore.canManageMenu,
      group: "menu",
    },
    {
      name: "menu-option-groups",
      path: "/dashboard/menu/option-groups",
      label: t("nav.menuOptionGroups"),
      icon: ListChecks,
      visible: authStore.canManageMenu,
      group: "menu",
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
      group: "operations",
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
      group: "team",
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
      group: "team",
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
      group: "team",
    },
    {
      name: "employees",
      path: "/dashboard/employees",
      label: t("nav.employees"),
      icon: Users,
      visible: authStore.canAccessAdminFeatures,
      group: "team",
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
      group: "menu",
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
      group: "menu",
    },
    {
      name: "coupons",
      path: "/dashboard/coupons",
      label: t("nav.coupons"),
      icon: TicketIcon,
      visible: authStore.canAccessAdminFeatures,
      module: "coupons",
      group: "customers",
    },
    {
      name: "members",
      path: "/dashboard/members",
      label: t("nav.members"),
      icon: UserRound,
      visible: authStore.canAccessAdminFeatures,
      group: "customers",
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
      group: "customers",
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
      group: "customers",
    },
    {
      name: "analytics",
      path: "/dashboard/analytics",
      label: t("nav.analytics"),
      icon: BarChart3,
      visible: authStore.canAccessAdminFeatures,
      module: "analytics",
      group: "reports",
    },
    {
      name: "daily-pnl",
      path: "/dashboard/daily-pnl",
      label: t("nav.dailyPnl"),
      icon: Calculator,
      visible: authStore.canAccessAdminFeatures,
      module: "analytics",
      group: "reports",
    },
    {
      name: "ai-analytics",
      path: "/dashboard/ai-analytics/insights",
      label: t("nav.aiInsights"),
      icon: Sparkles,
      visible: authStore.canAccessAdminFeatures,
      module: "ai_analytics",
      group: "reports",
    },
    {
      name: "group-orders",
      path: "/dashboard/group-orders",
      label: t("nav.groupOrders"),
      icon: Users,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      group: "operations",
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
      group: "operations",
    },
    {
      name: "account-management",
      path: "/dashboard/account-management",
      label: t("nav.accountManagement"),
      icon: UserPlus,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "subscriptions",
      path: "/dashboard/subscriptions",
      label: t("pages.subscriptions"),
      icon: Layers,
      visible: authStore.isAdminRole,
      group: "platform",
    },
    {
      name: "feedback",
      path: "/dashboard/feedback",
      label: t("nav.feedback"),
      icon: MessageSquare,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      group: "system",
    },
    {
      name: "monitoring",
      path: "/dashboard/monitoring",
      label: t("nav.monitoring"),
      icon: Activity,
      visible: authStore.canAccessAdminFeatures,
      group: "system",
    },
    {
      name: "billing",
      path: "/dashboard/billing",
      label: t("nav.billing"),
      icon: Wallet,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      group: "system",
    },
    {
      name: "audit-log",
      path: "/dashboard/audit-log",
      label: t("nav.auditLog"),
      icon: History,
      visible: authStore.hasPermission([UserRole.ADMIN, UserRole.OWNER]),
      group: "system",
    },
    {
      name: "settings",
      path: "/dashboard/settings",
      label: t("nav.settings"),
      icon: Settings,
      visible: authStore.canAccessAdminFeatures,
      group: "system",
    },
  ];

  return items
    .filter((item) => item.visible)
    .filter(
      (item) => !item.module || (modulesLoaded.value && hasModule(item.module)),
    )
    .filter(
      (item) =>
        !needsRestaurantContext.value || platformItemNames.has(item.name),
    );
});

const navigationGroups = computed(() => {
  const labels: Record<GroupId, string> = {
    platform: t("nav.groups.platform"),
    // Admins look at someone else's shop, so theirs is named.
    shop: authStore.isAdminRole ? t("nav.restaurantManagement") : "",
    operations: t("nav.groups.operations"),
    menu: t("nav.groups.menu"),
    customers: t("nav.groups.customers"),
    reports: t("nav.groups.reports"),
    team: t("nav.groups.team"),
    system: t("nav.groups.system"),
  };
  return (Object.keys(labels) as GroupId[])
    .map((id) => ({
      id,
      label: labels[id],
      items: navigationItems.value.filter((item) => item.group === id),
    }))
    .filter(({ items }) => items.length > 0);
});

const OPEN_GROUPS_KEY = "admin_nav_open_groups";

function savedOpenGroups(): string[] {
  const daily = ["platform", "shop", "operations", "menu"];
  try {
    return JSON.parse(localStorage.getItem(OPEN_GROUPS_KEY) ?? "null") ?? daily;
  } catch {
    // Blocked storage or an unreadable value: fall back to the daily groups.
    return daily;
  }
}

const openGroups = ref(savedOpenGroups());
const isGroupOpen = ({ id }: { id: GroupId }) => openGroups.value.includes(id);

function toggleGroup(group: { id: GroupId }) {
  openGroups.value = isGroupOpen(group)
    ? openGroups.value.filter((id) => id !== group.id)
    : [...openGroups.value, group.id];
  try {
    localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(openGroups.value));
  } catch {
    // Storage can be blocked; the choice then lasts until the page reloads.
  }
}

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

const nav = ref<HTMLElement>();

// Wherever a page was opened from, its entry is open and in view.
watch(
  () => [route.path, navigationItems.value.length],
  async () => {
    const active = navigationItems.value.find(({ path }) =>
      isActiveRoute(path),
    );
    if (active && !openGroups.value.includes(active.group))
      openGroups.value = [...openGroups.value, active.group];
    await nextTick();
    nav.value
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView?.({ block: "nearest" });
  },
  { immediate: true },
);
</script>
