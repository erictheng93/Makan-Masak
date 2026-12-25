import { nextTick } from "vue";
import { mount, RouterLinkStub } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomeView from "@/views/HomeView.vue";

vi.mock("vue-router", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

vi.mock("vue-toastification", () => ({
  useToast: () => ({
    error: vi.fn(),
  }),
}));

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock("@/stores/app", () => ({
  useAppStore: () => ({
    isInstallable: false,
    installApp: vi.fn(),
  }),
}));

vi.mock("@/components/LanguageSwitcher.vue", () => ({
  default: { template: "<div />" },
}));

vi.mock("@/components/ActiveOrderRow.vue", () => ({
  default: { template: "<div />" },
}));

vi.mock("@/components/ManualInputModal.vue", () => ({
  default: { template: "<div />" },
}));

describe("HomeView", () => {
  afterEach(() => localStorage.clear());

  it("takes diners straight back to a shop they visited lately", async () => {
    localStorage.setItem(
      "makanmakan_recent_restaurants",
      JSON.stringify([
        { id: "shop-1", name: "阿姨麵店", address: "", lastVisit: Date.now() },
      ]),
    );
    const wrapper = mount(HomeView, {
      global: { stubs: { RouterLink: RouterLinkStub, AppBar: true } },
    });
    await nextTick();

    const link = wrapper
      .findAllComponents(RouterLinkStub)
      .find((routerLink) => routerLink.text().includes("阿姨麵店"));
    expect(link?.props("to")).toBe("/restaurant/shop-1/shop/order-type");
  });

  it("leads diners to their own orders", () => {
    const wrapper = mount(HomeView, {
      global: { stubs: { RouterLink: RouterLinkStub, AppBar: true } },
    });

    const link = wrapper
      .findAllComponents(RouterLinkStub)
      .find((routerLink) => routerLink.props("to") === "/orders");
    expect(link?.text()).toContain("navigation.myOrders");
  });

  it("links customers to the full market directory", () => {
    const wrapper = mount(HomeView, {
      global: {
        stubs: {
          RouterLink: RouterLinkStub,
          LanguageSwitcher: true,
          ManualInputModal: true,
          AppBar: true,
        },
      },
    });

    const link = wrapper.get('[data-testid="market-directory-link"]');

    expect(link.text()).toContain("navigation.markets");
    expect(
      wrapper
        .findAllComponents(RouterLinkStub)
        .some((routerLink) => routerLink.props("to") === "/markets"),
    ).toBe(true);
  });
});
