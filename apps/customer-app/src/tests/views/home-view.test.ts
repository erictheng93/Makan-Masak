import { mount, RouterLinkStub } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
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
