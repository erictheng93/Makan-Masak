// @vitest-environment jsdom

import { mount } from "@vue/test-utils";
import { reactive, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Sidebar from "./Sidebar.vue";
import enUS from "@/i18n/locales/en-US";
import { onboardingApplicationsService } from "@/services/onboardingApplicationsService";

vi.mock("@/services/onboardingApplicationsService", () => ({
  onboardingApplicationsService: { list: vi.fn() },
  ONBOARDING_APPLICATIONS_CHANGED: "onboarding-applications:changed",
  ONBOARDING_POLL_INTERVAL_MS: 60_000,
}));

const english = vi.hoisted(() => ({ value: false }));

const routeState = reactive({
  path: "/dashboard/platform",
});

const authState = reactive({
  user: { username: "admin", role: 0 },
  isAdminRole: true,
  hasRestaurantContext: false,
  canAccessOwnerDashboard: true,
  canManageOrders: true,
  canManageMenu: true,
  canAccessAdminFeatures: true,
});

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    get user() {
      return authState.user;
    },
    get isAdminRole() {
      return authState.isAdminRole;
    },
    get hasRestaurantContext() {
      return authState.hasRestaurantContext;
    },
    get canAccessOwnerDashboard() {
      return authState.canAccessOwnerDashboard;
    },
    get canManageOrders() {
      return authState.canManageOrders;
    },
    get canManageMenu() {
      return authState.canManageMenu;
    },
    get canAccessAdminFeatures() {
      return authState.canAccessAdminFeatures;
    },
    hasPermission: vi.fn(() => true),
  }),
}));

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string) =>
      english.value
        ? ((key
            .split(".")
            .reduce<unknown>(
              (node, part) => (node as Record<string, unknown>)?.[part],
              enUS,
            ) as string) ?? key)
        : key,
    locale: ref("zh-TW"),
  }),
}));

const disabledFeatures = reactive({ value: new Set<string>() });

vi.mock("@/composables/useFeatureAvailability", () => ({
  useFeatureAvailability: () => ({
    isDisabled: (feature: string) => disabledFeatures.value.has(feature),
  }),
}));

vi.mock("vue-router", () => ({
  useRoute: () => routeState,
  useRouter: () => ({ resolve: () => ({ matched: [] }) }),
  RouterLink: {
    props: ["to"],
    template: "<a><slot /></a>",
  },
}));

const lockedModules = reactive({ value: new Set<string>() });

vi.mock("@makanmasak/shared/composables/useModuleAccess", () => ({
  useModuleAccess: () => ({
    hasModule: (module: string) => !lockedModules.value.has(module),
    isLoaded: ref(true),
  }),
}));

describe("Sidebar", () => {
  beforeEach(() => {
    localStorage.clear();
    lockedModules.value = new Set();
    english.value = false;
    routeState.path = "/dashboard/platform";
    authState.user = { username: "admin", role: 0 };
    authState.isAdminRole = true;
    authState.hasRestaurantContext = false;
    authState.canAccessOwnerDashboard = true;
    authState.canManageOrders = true;
    authState.canManageMenu = true;
    authState.canAccessAdminFeatures = true;
    disabledFeatures.value = new Set();
    vi.mocked(onboardingApplicationsService.list).mockResolvedValue({
      applications: [],
      total: 0,
      page: 1,
      limit: 1,
    });
  });

  function mountSidebar() {
    return mount(Sidebar, {
      props: {
        isCollapsed: false,
      },
      global: {
        stubs: {
          "router-link": {
            props: ["to"],
            template: "<a><slot /></a>",
          },
        },
      },
    });
  }

  it("hides restaurant navigation for admins without restaurant context", () => {
    const wrapper = mountSidebar();

    expect(wrapper.find('[data-testid="nav-item-platform"]').exists()).toBe(
      true,
    );
    expect(
      wrapper.find('[data-testid="restaurant-context-hint"]').exists(),
    ).toBe(true);
    expect(wrapper.find('[data-testid="nav-item-dashboard"]').exists()).toBe(
      false,
    );
    expect(
      wrapper.find('[data-testid="nav-item-owner-overview"]').exists(),
    ).toBe(false);
    expect(wrapper.find('[data-testid="nav-item-pos"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="nav-item-orders"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="nav-item-menu"]').exists()).toBe(false);
  });

  it("offers subscription management to platform admins only", () => {
    // No restaurant context: the entry must survive the platform-only filter.
    expect(
      mountSidebar().find('[data-testid="nav-item-subscriptions"]').exists(),
    ).toBe(true);

    authState.isAdminRole = false;
    expect(
      mountSidebar().find('[data-testid="nav-item-subscriptions"]').exists(),
    ).toBe(false);
  });

  it("shows the submitted application total on the platform onboarding entry", async () => {
    vi.mocked(onboardingApplicationsService.list).mockResolvedValue({
      applications: [],
      total: 3,
      page: 1,
      limit: 1,
    });

    const wrapper = mountSidebar();
    await vi.dynamicImportSettled();

    expect(onboardingApplicationsService.list).toHaveBeenCalledWith({
      status: "submitted",
      limit: 1,
    });
    expect(
      wrapper.get('[data-testid="submitted-applications-badge"]').text(),
    ).toBe("3");
  });

  it("recounts the badge without a page reload", async () => {
    vi.useFakeTimers();
    try {
      const listMock = vi.mocked(onboardingApplicationsService.list);
      const result = (total: number) => ({
        applications: [],
        total,
        page: 1,
        limit: 1,
      });
      listMock.mockResolvedValue(result(1));
      const wrapper = mountSidebar();
      await vi.dynamicImportSettled();
      const badge = () =>
        wrapper.find('[data-testid="submitted-applications-badge"]');
      expect(badge().text()).toBe("1");

      // An approve/reject elsewhere in the app announces the change.
      listMock.mockResolvedValue(result(0));
      window.dispatchEvent(new Event("onboarding-applications:changed"));
      await vi.dynamicImportSettled();
      expect(badge().exists()).toBe(false);

      // A new application arriving from the onboarding app is picked up by polling.
      listMock.mockResolvedValue(result(2));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(badge().text()).toBe("2");

      wrapper.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows restaurant navigation under a shop section after selection", () => {
    authState.hasRestaurantContext = true;

    const wrapper = mountSidebar();
    const sectionLabel = wrapper.find(
      '[data-testid="restaurant-section-label"]',
    );
    const dashboardItem = wrapper.find('[data-testid="nav-item-dashboard"]');

    expect(sectionLabel.exists()).toBe(true);
    expect(dashboardItem.exists()).toBe(true);
    expect(
      sectionLabel.element.compareDocumentPosition(dashboardItem.element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      wrapper.find('[data-testid="nav-item-owner-overview"]').exists(),
    ).toBe(true);
    expect(wrapper.find('[data-testid="nav-item-pos"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="nav-item-print-agents"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="nav-item-orders"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="nav-item-menu"]').exists()).toBe(true);
    expect(
      wrapper.find('[data-testid="restaurant-context-hint"]').exists(),
    ).toBe(false);
  });

  it("does not show an orphan shop section for non-admin users", () => {
    authState.user = { username: "owner", role: 1 };
    authState.isAdminRole = false;
    authState.hasRestaurantContext = true;

    const wrapper = mountSidebar();

    expect(wrapper.find('[data-testid="nav-item-platform"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="nav-item-dashboard"]').exists()).toBe(
      true,
    );
    expect(
      wrapper.find('[data-testid="restaurant-section-label"]').exists(),
    ).toBe(false);
    expect(
      wrapper.find('[data-testid="restaurant-context-hint"]').exists(),
    ).toBe(false);
  });

  // Hiding an unlaunched feature makes the product look smaller than it is;
  // linking to it leads to a screen the API refuses. Greyed and inert is the
  // honest middle.
  it("renders an unlaunched feature as inert rather than hiding or linking it", () => {
    disabledFeatures.value = new Set(["marketCheckouts"]);

    const wrapper = mountSidebar();
    const entry = wrapper.find(
      '[data-testid="nav-item-platform-market-checkouts"]',
    );

    expect(entry.exists()).toBe(true);
    expect(entry.attributes("data-disabled")).toBe("true");
    expect(entry.attributes("aria-disabled")).toBe("true");
    // A span, not a router-link -- there is nothing to navigate to.
    expect(entry.element.tagName).toBe("SPAN");
    expect(entry.text()).toContain("nav.featureUnavailable");
  });

  it("links the same entry normally once the feature is on", () => {
    const wrapper = mountSidebar();
    const entry = wrapper.find(
      '[data-testid="nav-item-platform-market-checkouts"]',
    );

    expect(entry.exists()).toBe(true);
    expect(entry.attributes("data-disabled")).toBeUndefined();
    expect(entry.element.tagName).not.toBe("SPAN");
  });

  // #320: the swap entry is the one restaurant item a cashier or service crew
  // must see. Every other one here is gated on canAccessAdminFeatures, so a
  // future "tidy up the sidebar" pass would fold this in by reflex.
  it("shows my-shifts to staff who cannot access admin features", () => {
    authState.user = { username: "cashier", role: 4 };
    authState.isAdminRole = false;
    authState.hasRestaurantContext = true;
    authState.canAccessAdminFeatures = false;
    authState.canManageMenu = false;

    const wrapper = mountSidebar();

    expect(wrapper.find('[data-testid="nav-item-my-shifts"]').exists()).toBe(
      true,
    );
    // #344: same reasoning, and the reason leave self-service was invisible
    // for so long -- /employees/leaves is the only other leave entry and it is
    // behind canAccessAdminFeatures.
    expect(wrapper.find('[data-testid="nav-item-my-leaves"]').exists()).toBe(
      true,
    );
    // #308: the clock panel's only other mount point is
    // /employees/attendance, which is behind canAccessAdminFeatures -- so
    // without this entry the people who actually work the shifts cannot
    // clock in.
    expect(
      wrapper.find('[data-testid="nav-item-my-attendance"]').exists(),
    ).toBe(true);
    expect(wrapper.find('[data-testid="nav-item-employees"]').exists()).toBe(
      false,
    );
  });

  it("lists 日帳損益表 in the shop section for owners", () => {
    authState.hasRestaurantContext = true;

    const wrapper = mountSidebar();

    expect(wrapper.find('[data-testid="nav-item-daily-pnl"]').exists()).toBe(
      true,
    );
  });

  it("puts 推播訊息 in the shop section right after 顧客評價", () => {
    authState.hasRestaurantContext = true;

    const wrapper = mountSidebar();
    const reviews = wrapper.find('[data-testid="nav-item-reviews"]');
    const broadcasts = wrapper.find('[data-testid="nav-item-broadcasts"]');

    expect(reviews.exists()).toBe(true);
    expect(broadcasts.exists()).toBe(true);
    // Reading what diners said and saying something back to them belong next
    // to each other; the order is the only thing that makes that legible.
    expect(
      reviews.element.compareDocumentPosition(broadcasts.element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // No ModuleGate wrapper and no unlaunched-feature greying: a broadcast
    // needs followers, not a paid module.
    expect(broadcasts.attributes("data-disabled")).toBeUndefined();
    expect(broadcasts.attributes("href")).toBeUndefined();
  });

  const isOpen = (wrapper: ReturnType<typeof mountSidebar>, group: string) =>
    (
      wrapper.get(`[data-testid="nav-group-${group}"]`)
        .element as HTMLDetailsElement
    ).open;

  it("opens the daily groups and the group of the current page", () => {
    authState.hasRestaurantContext = true;
    routeState.path = "/dashboard/reviews";

    const wrapper = mountSidebar();

    expect(isOpen(wrapper, "operations")).toBe(true);
    expect(isOpen(wrapper, "customers")).toBe(true);
    expect(isOpen(wrapper, "team")).toBe(false);
  });

  it("remembers which groups were opened", async () => {
    authState.hasRestaurantContext = true;

    const wrapper = mountSidebar();
    await wrapper
      .get('[data-testid="nav-group-team"] summary')
      .trigger("click");
    expect(isOpen(wrapper, "team")).toBe(true);

    expect(isOpen(mountSidebar(), "team")).toBe(true);
  });

  it("marks the current page, also from one of its sub-pages", () => {
    authState.hasRestaurantContext = true;
    routeState.path = "/dashboard/employees/attendance";

    const wrapper = mountSidebar();
    const current = wrapper.findAll('[aria-current="page"]');

    expect(current.map((item) => item.attributes("data-testid"))).toEqual([
      "nav-item-employees",
    ]);
  });

  it("drops a group whose every page is behind a missing module", () => {
    authState.hasRestaurantContext = true;
    lockedModules.value = new Set(["analytics", "ai_analytics"]);

    const wrapper = mountSidebar();

    expect(wrapper.find('[data-testid="nav-item-analytics"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="nav-group-reports"]').exists()).toBe(
      false,
    );
  });

  it("leaves other entries untouched when one feature is off", () => {
    disabledFeatures.value = new Set(["marketCheckouts"]);

    const wrapper = mountSidebar();

    expect(
      wrapper
        .find('[data-testid="nav-item-platform-markets"]')
        .attributes("data-disabled"),
    ).toBeUndefined();
  });

  it("renders no CJK nav labels in en-US for admin and shop owner", () => {
    english.value = true;
    authState.hasRestaurantContext = true;
    const cjk = /[\u3000-\u9fff]/;

    const admin = mountSidebar();
    expect(
      admin.get('[data-testid="nav-item-platform-markets"]').text(),
    ).toContain("Market Quality");
    expect(
      admin.get('[data-testid="nav-item-platform-market-checkouts"]').text(),
    ).toContain("Market Checkouts");
    expect(
      admin.get('[data-testid="nav-item-platform-onboarding"]').text(),
    ).toContain("Shop Applications");
    expect(cjk.test(admin.text())).toBe(false);

    authState.user = { username: "owner", role: 1 };
    authState.isAdminRole = false;
    const owner = mountSidebar();
    expect(
      owner.get('[data-testid="nav-item-service-bookings"]').text(),
    ).toContain("Service Bookings");
    expect(cjk.test(owner.text())).toBe(false);
  });
});
