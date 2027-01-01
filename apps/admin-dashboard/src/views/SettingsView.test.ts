// @vitest-environment jsdom

import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { ref } from "vue";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import SettingsView from "./SettingsView.vue";
import { AxiosHeaders, type AxiosResponse } from "axios";
import type { ApiResponse } from "@/types";
import { api } from "@/services/api";
import { marketsService } from "@/services/marketsService";
import { useAuthStore } from "@/stores/auth";
import { useRoute } from "vue-router";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: ref("zh-TW"),
  }),
}));

const toastSuccess = vi.hoisted(() => vi.fn());
const confirmModal = vi.hoisted(() => vi.fn(async () => true));
const routerReplace = vi.hoisted(() => vi.fn());
const leaveGuards = vi.hoisted(() => [] as Array<() => unknown>);
const toastError = vi.hoisted(() => vi.fn());

vi.mock("vue-toastification", () => ({
  useToast: () => ({
    success: toastSuccess,
    error: toastError,
  }),
}));

vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: confirmModal }),
}));

vi.mock("@/stores/auth", () => ({
  useAuthStore: vi.fn(),
}));

vi.mock("vue-router", () => ({
  useRoute: vi.fn(),
  useRouter: vi.fn(() => ({ push: vi.fn(), replace: routerReplace })),
  onBeforeRouteLeave: (guard: () => unknown) => leaveGuards.push(guard),
}));

vi.mock("@/services/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
  unwrapApiPayload: vi.fn((payload) => {
    if (payload && typeof payload === "object" && "data" in payload) {
      return (payload as { data: unknown }).data;
    }

    return payload;
  }),
  unwrapApiData: vi.fn((response: { data: unknown }) => {
    const payload = response.data;
    if (payload && typeof payload === "object" && "data" in payload) {
      return (payload as { data: unknown }).data;
    }

    return payload;
  }),
  unwrapApiList: vi.fn((payload) => {
    const data =
      payload && typeof payload === "object" && "data" in payload
        ? (payload as { data: unknown }).data
        : payload;
    return Array.isArray(data) ? data : [];
  }),
}));

vi.mock("@/services/marketsService", () => ({
  marketsService: {
    listMarkets: vi.fn(),
    listRestaurantMemberships: vi.fn(),
    listJoinRequests: vi.fn(),
    requestJoin: vi.fn(),
  },
}));

vi.mock("@/composables/useCurrency", () => ({
  setRestaurantCurrency: vi.fn(),
}));

const toPrintableDataUrl = vi.hoisted(() =>
  vi.fn(async () => "data:image/png;base64,c2hvcA=="),
);
const printQRCodeSheet = vi.hoisted(() => vi.fn(() => true));

vi.mock("@/utils/qrPrintSheet", () => ({
  toPrintableDataUrl,
  printQRCodeSheet,
}));

// api.get resolves a full AxiosResponse whose body is the { success, data }
// envelope; the mock has to produce the same thing.
function apiGetResponse<T>(data: T): AxiosResponse<ApiResponse<T>> {
  return {
    data: { success: true, data },
    status: 200,
    statusText: "OK",
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  };
}

/** Saving is off until something changed, so touch a field nothing asserts on. */
async function editAndSave(wrapper: VueWrapper) {
  await wrapper.get('input[type="tel"]').setValue("0912345678");
  await wrapper.get('[data-testid="settings-save"]').trigger("click");
}

// No test in this file asserts on these three panels' own output, and each of
// them costs a render on every mount -- the booking-slots panel additionally
// runs its own async load, which lands in whichever timed body did the mount.
// The api.get mock for /service-bookings/slots is kept so a stub can be
// dropped again without re-deriving it.
const settingsStubs = {
  RouterLink: true,
  IntegrationsSettings: true,
  ShopWalletSettings: true,
  RestaurantServiceItemsManager: true,
  ServiceBookingSlotsManager: true,
};

// Two one-off costs used to be paid inside whichever timed body happened to
// hit them first, which is why this file failed only under `turbo run test`
// (#351). Measured on a loaded 4-core box:
//
//   * the first mount of this 3,000-line view costs ~1,240ms; later mounts
//     cost ~200-440ms.
//   * the first `getComputedStyle` call in a jsdom environment costs ~2,070ms
//     (jsdom builds its CSSOM lazily), and the first `isVisible()` on top of
//     that another ~470ms. Steady state is ~60ms. Only the "does not show
//     desktop notification controls" test calls `isVisible()`, so it paid the
//     whole ~2.5s -- half the 5s testTimeout -- for the rest of the file.
//
// Both are re-usable state, not per-test work, so pay them once here under the
// hook's own budget. Do not replace this with a raised testTimeout: the point
// is that the timed bodies stop containing one-off costs at all.
beforeAll(async () => {
  vi.mocked(useAuthStore).mockReturnValue({
    restaurantId: "restaurant-warmup",
  } as unknown as ReturnType<typeof useAuthStore>);
  vi.mocked(useRoute).mockReturnValue({
    query: {},
  } as unknown as ReturnType<typeof useRoute>);
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url.endsWith("/contact-profile")) {
      return apiGetResponse({ messagingChannels: {}, faqs: [] });
    }
    if (url.endsWith("/service-items")) {
      return apiGetResponse([]);
    }
    if (url === "/service-bookings/slots") {
      return apiGetResponse({ slots: [] });
    }
    return apiGetResponse({});
  });
  vi.mocked(marketsService.listMarkets).mockResolvedValue([]);
  vi.mocked(marketsService.listRestaurantMemberships).mockResolvedValue([]);
  vi.mocked(marketsService.listJoinRequests).mockResolvedValue([]);

  const warmup = mount(SettingsView, {
    global: {
      stubs: settingsStubs,
    },
  });
  await flushPromises();
  // Exercises the same path the notification-visibility assertion uses, so the
  // jsdom CSSOM and the resolved-value machinery are both warm by then.
  warmup.findAll('input[type="checkbox"]')[0]?.isVisible();
  warmup.unmount();
}, 30_000);

describe("SettingsView market join requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuthStore).mockReturnValue({
      restaurantId: "restaurant-1",
    } as unknown as ReturnType<typeof useAuthStore>);
    vi.mocked(useRoute).mockReturnValue({
      query: { tab: "markets" },
    } as unknown as ReturnType<typeof useRoute>);
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/restaurants/restaurant-1") {
        return apiGetResponse({
          name: "雞排攤",
          address: "台中市西屯區文華路 12 號",
          city: "台中市",
          district: "西屯區",
        });
      }
      if (url === "/restaurants/restaurant-1/contact-profile") {
        return apiGetResponse({ messagingChannels: {}, faqs: [] });
      }
      if (url === "/restaurants/restaurant-1/qr/shop") {
        return apiGetResponse({ enabled: false });
      }
      if (url === "/restaurants/restaurant-1/service-items") {
        return apiGetResponse([]);
      }
      if (url === "/service-bookings/slots") {
        return apiGetResponse({ slots: [] });
      }
      return apiGetResponse({});
    });
    vi.mocked(marketsService.listMarkets).mockResolvedValue([
      {
        id: "market-1",
        slug: "fengjia",
        name: "逢甲夜市",
        type: "night_market",
        city: "台中市",
        district: "西屯區",
        vendorCount: 3,
        catalogCoverage: {
          searchableProductCount: 12,
          publicServiceCount: 4,
        },
        publicReadiness: {
          ready: true,
          score: 100,
          completedCount: 7,
          totalCount: 7,
          issues: [],
        },
      },
    ]);
    vi.mocked(marketsService.listRestaurantMemberships).mockResolvedValue([]);
    vi.mocked(marketsService.listJoinRequests)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 9,
          restaurantId: "restaurant-1",
          marketId: "market-1",
          status: "pending",
          message: "我們想加入夜市。",
          requestedAt: Date.now(),
          market: {
            id: "market-1",
            slug: "fengjia",
            name: "逢甲夜市",
            type: "night_market",
            city: "台中市",
            district: "西屯區",
          },
        },
      ]);
    vi.mocked(marketsService.requestJoin).mockResolvedValue({
      id: 9,
      restaurantId: "restaurant-1",
      marketId: "market-1",
      status: "pending",
      message: "我們想加入夜市。",
      requestedAt: Date.now(),
      market: {
        id: "market-1",
        slug: "fengjia",
        name: "逢甲夜市",
        type: "night_market",
        city: "台中市",
        district: "西屯區",
      },
    });
  });

  it("lets a restaurant owner submit a market join request from settings", async () => {
    const wrapper = mount(SettingsView, {
      global: {
        stubs: settingsStubs,
      },
    });
    await flushPromises();

    await wrapper.get('[data-testid="market-join-search"]').setValue("逢甲");
    await wrapper
      .get('[data-testid="market-join-select"]')
      .setValue("market-1");
    await wrapper
      .get('[data-testid="market-join-message"]')
      .setValue("我們想加入夜市。");
    await wrapper.get('[data-testid="market-join-submit"]').trigger("click");
    await flushPromises();

    expect(marketsService.requestJoin).toHaveBeenCalledWith("restaurant-1", {
      marketId: "market-1",
      message: "我們想加入夜市。",
    });
    expect(toastSuccess).toHaveBeenCalledWith(
      "settings.markets.requestSuccess",
    );
    expect(marketsService.listJoinRequests).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain("逢甲夜市");
    expect(wrapper.text()).toContain("settings.markets.requestStatus.pending");
  });
});

describe("SettingsView guest ordering availability", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuthStore).mockReturnValue({
      restaurantId: "restaurant-1",
    } as unknown as ReturnType<typeof useAuthStore>);
    vi.mocked(useRoute).mockReturnValue({
      query: { tab: "orders" },
    } as unknown as ReturnType<typeof useRoute>);
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/restaurants/restaurant-1") {
        return apiGetResponse({
          name: "雞排攤",
          address: "台中市西屯區文華路 12 號",
          city: "台中市",
          district: "西屯區",
          isAvailable: false,
          settings: {
            allowGuestOrders: false,
            currency: "MYR",
            enableDineIn: true,
            enableTakeaway: true,
            enableDelivery: false,
          },
        });
      }
      if (url === "/restaurants/restaurant-1/contact-profile") {
        return apiGetResponse({ messagingChannels: {}, faqs: [] });
      }
      if (url === "/restaurants/restaurant-1/qr/shop") {
        return apiGetResponse({ enabled: false });
      }
      if (url === "/restaurants/restaurant-1/service-items") {
        return apiGetResponse([]);
      }
      if (url === "/service-bookings/slots") {
        return apiGetResponse({ slots: [] });
      }
      return apiGetResponse({});
    });
    vi.mocked(marketsService.listMarkets).mockResolvedValue([]);
    vi.mocked(marketsService.listRestaurantMemberships).mockResolvedValue([]);
    vi.mocked(marketsService.listJoinRequests).mockResolvedValue([]);
  });

  async function mountSettings() {
    const wrapper = mount(SettingsView, {
      global: {
        stubs: settingsStubs,
      },
    });
    await flushPromises();
    return wrapper;
  }

  it("defaults automatic confirmation off when the restaurant has not saved it", async () => {
    const wrapper = await mountSettings();
    const autoConfirmCheckbox = wrapper.get<HTMLInputElement>(
      '[data-testid="settings-auto-confirm"]',
    );

    expect(autoConfirmCheckbox.element.checked).toBe(false);

    await editAndSave(wrapper);
    await flushPromises();

    expect(api.put).toHaveBeenCalledWith(
      "/restaurants/restaurant-1",
      expect.objectContaining({
        settings: expect.objectContaining({ autoAcceptOrders: false }),
      }),
    );
  });

  it("shows a stored auto-accept value and saves the owner's change", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      apiGetResponse(
        url === "/restaurants/restaurant-1"
          ? {
              name: "Vendor",
              district: "Datong",
              settings: { autoAcceptOrders: true },
            }
          : {},
      ),
    );
    const wrapper = await mountSettings();
    const checkbox = wrapper.get<HTMLInputElement>(
      '[data-testid="settings-auto-confirm"]',
    );
    expect(checkbox.element.checked).toBe(true);

    await checkbox.setValue(false);
    await editAndSave(wrapper);
    await flushPromises();

    expect(api.put).toHaveBeenCalledWith(
      "/restaurants/restaurant-1",
      expect.objectContaining({
        settings: expect.objectContaining({ autoAcceptOrders: false }),
      }),
    );
  });

  it.each([true, false])(
    "preserves authoritative fulfillment columns over stale JSON (%s)",
    async (enabled) => {
      vi.mocked(api.get).mockImplementation(async (url: string) =>
        apiGetResponse(
          url === "/restaurants/restaurant-1"
            ? {
                name: "Vendor",
                district: "Datong",
                supportsTakeaway: enabled,
                supportsDelivery: enabled,
                settings: {
                  enableTakeaway: !enabled,
                  enableDelivery: !enabled,
                },
              }
            : {},
        ),
      );
      const wrapper = await mountSettings();
      await editAndSave(wrapper);
      await flushPromises();
      expect(api.put).toHaveBeenCalledWith(
        "/restaurants/restaurant-1",
        expect.objectContaining({
          supportsTakeaway: enabled,
          supportsDelivery: enabled,
          settings: expect.objectContaining({
            enableTakeaway: enabled,
            enableDelivery: enabled,
          }),
        }),
      );
      wrapper.unmount();
    },
  );

  it("saves the guest ordering switch to both restaurant availability gates", async () => {
    const wrapper = await mountSettings();

    const guestOrderingCheckbox = wrapper.get<HTMLInputElement>(
      '[data-testid="settings-accept-guest-orders"]',
    );
    expect(guestOrderingCheckbox.element.checked).toBe(false);

    await guestOrderingCheckbox.setValue(true);
    await editAndSave(wrapper);
    await flushPromises();

    expect(api.put).toHaveBeenCalledWith(
      "/restaurants/restaurant-1",
      expect.objectContaining({
        isAvailable: true,
        settings: expect.objectContaining({ allowGuestOrders: true }),
      }),
    );
    // Untouched, so a change made elsewhere meanwhile is not written over.
    const body = vi.mocked(api.put).mock.calls[0][1] as {
      settings: Record<string, unknown>;
    };
    expect(body).not.toHaveProperty("supportsTakeaway");
    expect(body.settings).not.toHaveProperty("currency");
  });

  it("lets an owner replace city and district and rejects an empty district", async () => {
    const wrapper = await mountSettings();
    await wrapper.get('[data-testid="settings-city"]').setValue("Kuala Lumpur");
    await wrapper
      .get('[data-testid="settings-district"]')
      .setValue("Bukit Bintang");
    const save = () =>
      wrapper.get('[data-testid="settings-save"]').trigger("click");
    await save();
    await flushPromises();
    expect(api.put).toHaveBeenCalledWith(
      "/restaurants/restaurant-1",
      expect.objectContaining({
        city: "Kuala Lumpur",
        district: "Bukit Bintang",
      }),
    );

    vi.mocked(api.put).mockClear();
    await wrapper.get('[data-testid="settings-district"]').setValue("");
    await save();
    await flushPromises();
    expect(api.put).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(
      "settings.general.districtRequired",
    );
  });

  // Editing a field, saving, and reloading used to return the original value:
  // the payload carried three sources out of the reactive tree's thirty-odd
  // leaves and the rest were dropped between the form and the request, with a
  // success toast either way (#309).
  it("sends what changed and the keys the server does not hold yet", async () => {
    const wrapper = await mountSettings();

    await editAndSave(wrapper);
    await flushPromises();

    const body = vi.mocked(api.put).mock.calls[0][1] as {
      name?: string;
      timezone?: string;
      settings: Record<string, unknown>;
    };

    // Columns nobody touched stay out of the request.
    expect(body).not.toHaveProperty("name");
    expect(body).not.toHaveProperty("timezone");

    // Declared by restaurantSettingsSchema and read by the server.
    expect(body.settings).toMatchObject({
      minOrderAmount: expect.any(Number),
      autoAcceptOrders: expect.any(Boolean),
    });

    // Console-only preferences, grouped so the flat namespace stays "settings
    // the server acts on".
    expect(body.settings.adminConsole).toMatchObject({
      retentionDays: expect.any(Number),
      tables: expect.objectContaining({ prefix: expect.any(String) }),
      notifications: expect.objectContaining({
        sound: expect.objectContaining({ enabled: expect.any(Boolean) }),
      }),
      security: expect.objectContaining({
        password: expect.objectContaining({ minLength: expect.any(Number) }),
      }),
    });
  });

  // The order gate is `minOrderAmount > 0`, so zero and "off" are the same
  // state. Storing the toggle as well would let the two disagree with no way
  // to tell which one the gate follows.
  it("sends zero for the minimum spend when the toggle is off", async () => {
    const wrapper = await mountSettings();

    await editAndSave(wrapper);
    await flushPromises();

    const body = vi.mocked(api.put).mock.calls[0][1] as {
      settings: { minOrderAmount: number };
    };
    expect(body.settings.minOrderAmount).toBe(0);
  });

  // The prefix was a hardcoded "RM" beside a label reading "(TWD)", so a
  // Taiwanese shop saw ringgit on the field that decides whether an order can
  // be placed at all.
  it("prefixes the minimum spend with the shop's own currency", async () => {
    const baseGet = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/restaurants/restaurant-1") {
        return apiGetResponse({
          name: "廣東粥",
          isAvailable: true,
          settings: {
            allowGuestOrders: true,
            currency: "TWD",
            minOrderAmount: 200,
            enableDineIn: true,
            enableTakeaway: false,
            enableDelivery: false,
          },
        });
      }
      return baseGet(url);
    });

    const wrapper = await mountSettings();

    expect(
      wrapper.get('[data-testid="settings-min-order-currency"]').text(),
    ).toBe("NT$");
  });

  describe("shop currency", () => {
    function restaurantWith(overrides: Record<string, unknown>) {
      const baseGet = vi.mocked(api.get).getMockImplementation()!;
      vi.mocked(api.get).mockImplementation(async (url: string) => {
        if (url === "/restaurants/restaurant-1") {
          return apiGetResponse({
            name: "新店",
            address: "台中市西屯區文華路 12 號",
            city: "台中市",
            district: "西屯區",
            isAvailable: true,
            ...overrides,
          });
        }
        return baseGet(url);
      });
    }

    async function saveAndReadCurrency(wrapper: VueWrapper) {
      await editAndSave(wrapper);
      await flushPromises();
      const body = vi.mocked(api.put).mock.calls[0][1] as {
        settings: { currency: string };
      };
      return body.settings.currency;
    }

    // #394: a shop created by onboarding has settings NULL, and the form's
    // hardcoded MYR default was written back on the first save.
    it("saves a Taipei shop with no currency as TWD, not MYR (#394)", async () => {
      restaurantWith({ timezone: "Asia/Taipei", settings: null });
      const wrapper = await mountSettings();
      expect(await saveAndReadCurrency(wrapper)).toBe("TWD");
    });

    it("infers MYR for a Kuala Lumpur shop with no saved currency", async () => {
      restaurantWith({ timezone: "Asia/Kuala_Lumpur", settings: {} });
      const wrapper = await mountSettings();
      expect(await saveAndReadCurrency(wrapper)).toBe("MYR");
    });

    it("keeps a saved currency over the timezone guess", async () => {
      restaurantWith({
        timezone: "Asia/Taipei",
        settings: { currency: "VND" },
      });
      const wrapper = await mountSettings();
      // Already stored, so not resent over whatever is there now.
      expect(await saveAndReadCurrency(wrapper)).toBeUndefined();
      expect(
        wrapper.get<HTMLSelectElement>('[data-testid="settings-currency"]')
          .element.value,
      ).toBe("VND");
    });

    it("offers VND alongside TWD and MYR", async () => {
      const wrapper = await mountSettings();
      const values = wrapper
        .get('[data-testid="settings-currency"]')
        .findAll("option")
        .map((option) => option.attributes("value"));
      expect(values).toEqual(expect.arrayContaining(["TWD", "MYR", "VND"]));
    });

    it.each([
      ["TWD", "1", "0", "NT$"],
      ["MYR", "0.01", "0.00", "RM"],
      ["VND", "1", "0", "₫"],
    ] as const)(
      "steps the minimum spend and delivery fee by the %s unit",
      async (currency, step, placeholder, symbol) => {
        restaurantWith({
          settings: { currency, minOrderAmount: 200, enableDelivery: true },
        });
        const wrapper = await mountSettings();

        const minOrder = wrapper.get(
          '[data-testid="settings-min-order-amount"]',
        );
        expect(minOrder.attributes("step")).toBe(step);
        expect(minOrder.attributes("placeholder")).toBe(placeholder);
        // RM500 was a ringgit-sized cap: NT$500 is a modest minimum spend.
        expect(minOrder.attributes("max")).toBeUndefined();

        expect(
          wrapper
            .get('[data-testid="settings-delivery-fee"]')
            .attributes("step"),
        ).toBe(step);
        expect(
          wrapper.get('[data-testid="settings-delivery-fee-currency"]').text(),
        ).toBe(symbol);
      },
    );
  });

  // OrderService computes tax as `subtotalCents * taxRate`, so the server
  // wants a fraction while the owner types a percentage. Both rates had no
  // field at all on this screen, so every order carried taxAmount 0 and
  // serviceCharge 0 whatever the shop actually charged (#313).
  it("converts the tax and service percentages to the fractions the server multiplies by", async () => {
    const wrapper = await mountSettings();

    // 0.7 is one of the 261 percentages in the 0.1-step range whose division
    // by 100 is inexact: 0.7 / 100 is 0.006999999999999999. A round number
    // like 5 divides cleanly and would pass with the rounding removed.
    await wrapper.get('[data-testid="settings-tax-rate"]').setValue(0.7);
    await wrapper
      .get('[data-testid="settings-service-charge-rate"]')
      .setValue(10);
    await editAndSave(wrapper);
    await flushPromises();

    const body = vi.mocked(api.put).mock.calls[0][1] as {
      settings: { taxRate: number; serviceChargeRate: number };
    };
    expect(body.settings.taxRate).toBe(0.007);
    expect(body.settings.serviceChargeRate).toBe(0.1);
  });

  const chargeSwitch = (
    wrapper: Awaited<ReturnType<typeof mountSettings>>,
    way: "takeaway" | "delivery",
  ) =>
    wrapper.get<HTMLInputElement>(
      `[data-testid="settings-service-charge-on-${way}"]`,
    );

  it("lets the shop charge takeaway without charging delivery", async () => {
    const wrapper = await mountSettings();
    // Neither pays it until the shop says so.
    expect(chargeSwitch(wrapper, "takeaway").element.checked).toBe(false);
    expect(chargeSwitch(wrapper, "delivery").element.checked).toBe(false);

    await chargeSwitch(wrapper, "takeaway").setValue(true);
    await editAndSave(wrapper);
    await flushPromises();

    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({
      settings: {
        serviceChargeOnTakeaway: true,
        serviceChargeOnDelivery: false,
      },
    });
  });

  it("shows what the shop chose for delivery", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      apiGetResponse(
        url === "/restaurants/restaurant-1"
          ? { name: "雞排攤", settings: { serviceChargeOnDelivery: true } }
          : {},
      ),
    );
    const wrapper = await mountSettings();

    expect(chargeSwitch(wrapper, "delivery").element.checked).toBe(true);
    expect(chargeSwitch(wrapper, "takeaway").element.checked).toBe(false);
  });

  it("reads a stored fraction back as the percentage the owner entered", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/restaurants/restaurant-1") {
        return apiGetResponse({
          name: "雞排攤",
          // 0.07 and 0.035 are picked because they are among the 93 rates in
          // the 0.1-step range whose value changes across an unrounded round
          // trip: 0.07 * 100 is 7.000000000000001. A tidier-looking fixture
          // like 0.0825 multiplies back exactly and would pass with the
          // rounding removed, proving nothing.
          settings: { taxRate: 0.07, serviceChargeRate: 0.035 },
        });
      }
      return apiGetResponse({});
    });
    const wrapper = await mountSettings();

    expect(
      (
        wrapper.get('[data-testid="settings-tax-rate"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("7");
    expect(
      (
        wrapper.get('[data-testid="settings-service-charge-rate"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("3.5");
  });

  // The picker used to offer nine options while every business-day bucket was
  // a hardcoded '+8 hours': choosing GMT+9 reported success and changed
  // nothing, which #309 made worse by finally persisting the value. #329 moved
  // the boundary onto restaurants.timezone and made the report layer read it.
  it("round-trips the timezone through the restaurant column, not settings", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/restaurants/restaurant-1") {
        return apiGetResponse({
          name: "雞排攤",
          address: "台中市西屯區文華路 12 號",
          city: "台中市",
          district: "西屯區",
          timezone: "Asia/Tokyo",
        });
      }
      return apiGetResponse({});
    });
    const wrapper = await mountSettings();

    const select = wrapper.get<HTMLSelectElement>(
      '[data-testid="settings-timezone"]',
    );
    expect(select.element.value).toBe("Asia/Tokyo");

    await select.setValue("Asia/Ho_Chi_Minh");
    await editAndSave(wrapper);
    await flushPromises();

    const body = vi.mocked(api.put).mock.calls[0][1] as {
      timezone?: string;
      settings: Record<string, unknown>;
    };
    expect(body.timezone).toBe("Asia/Ho_Chi_Minh");
    // One boundary, one place. A settings copy is what #311 is about.
    expect(body.settings).not.toHaveProperty("timezone");
  });

  // SQLite takes a constant date modifier, so a zone whose offset moves twice
  // a year cannot be bucketed correctly. Offering one would put the platform
  // straight back into "the choice is stored and then ignored".
  it("offers no daylight-saving zone", async () => {
    const wrapper = await mountSettings();

    const offered = wrapper
      .get('[data-testid="settings-timezone"]')
      .findAll("option")
      .map((option) => option.attributes("value"));

    expect(offered).toContain("Asia/Tokyo");
    expect(offered).not.toContain("America/New_York");
    expect(offered).not.toContain("America/Los_Angeles");
  });

  // businessHours is Record<day, ...> and the customer app renders it per day.
  // This screen shows one pair for the week, so sending it unconditionally
  // would flatten per-day hours the owner never looked at.
  it("leaves business hours alone when the hours fields were not touched", async () => {
    const wrapper = await mountSettings();

    await editAndSave(wrapper);
    await flushPromises();

    const body = vi.mocked(api.put).mock.calls[0][1] as Record<string, unknown>;
    expect(body).not.toHaveProperty("businessHours");
  });
});

describe("SettingsView shop QR management", () => {
  const shopQrCode = "SHOP-019fa136-cfe3-709f-a2ab-f8a3ebcd31a1-1785563580";
  const shopQrUrl = `https://makanmasak.com/restaurant/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1/shop/order-type?qr=${encodeURIComponent(shopQrCode)}`;
  let shopQrInfo: Record<string, unknown> = {};

  beforeEach(() => {
    shopQrInfo = {
      enabled: true,
      qrCode: shopQrCode,
      qrUrl: shopQrUrl,
      qrCodeImageUrl: null,
      version: 1,
    };
    vi.clearAllMocks();
    vi.mocked(useAuthStore).mockReturnValue({
      restaurantId: "019fa136-cfe3-709f-a2ab-f8a3ebcd31a1",
    } as unknown as ReturnType<typeof useAuthStore>);
    vi.mocked(useRoute).mockReturnValue({
      query: { tab: "qrcode" },
    } as unknown as ReturnType<typeof useRoute>);
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1/qr/shop") {
        return apiGetResponse(shopQrInfo);
      }
      if (url === "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1") {
        return apiGetResponse({ name: "雞排攤" });
      }
      if (
        url ===
        "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1/contact-profile"
      ) {
        return apiGetResponse({ messagingChannels: {}, faqs: [] });
      }
      if (
        url ===
        "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1/service-items"
      ) {
        return apiGetResponse([]);
      }
      if (url === "/service-bookings/slots") {
        return apiGetResponse({ slots: [] });
      }
      return apiGetResponse({});
    });
    vi.mocked(marketsService.listMarkets).mockResolvedValue([]);
    vi.mocked(marketsService.listRestaurantMemberships).mockResolvedValue([]);
    vi.mocked(marketsService.listJoinRequests).mockResolvedValue([]);
  });

  it("renders, downloads, and prints a shop QR even when the API image URL is null", async () => {
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const wrapper = mount(SettingsView, {
      global: {
        stubs: settingsStubs,
      },
    });
    await flushPromises();

    // The bitmap must encode the openable link, not the internal lookup key —
    // a phone camera does nothing useful with a bare "SHOP-…" string.
    expect(toPrintableDataUrl).toHaveBeenCalledWith(shopQrUrl);
    const fallbackImage = wrapper.get(
      `img[src="data:image/png;base64,c2hvcA=="]`,
    );
    expect(fallbackImage.attributes("alt")).toBe("settings.qrcode.previewAlt");

    await wrapper.get('[data-testid="shop-qr-download"]').trigger("click");
    await flushPromises();

    expect(anchorClick).toHaveBeenCalledOnce();
    // mock.instances is typed from the spied signature (`click(): void`), so it
    // carries no element type of its own.
    const anchor = anchorClick.mock.instances[0] as HTMLAnchorElement;
    expect(anchor.download).toBe(`shop-qr-${shopQrCode}.png`);
    expect(anchor.href).toBe("data:image/png;base64,c2hvcA==");

    await wrapper.get('[data-testid="shop-qr-print"]').trigger("click");
    await flushPromises();

    expect(printQRCodeSheet).toHaveBeenCalledWith(
      "settings.qrcode.printTitle",
      [
        {
          label: "settings.qrcode.printTitle",
          dataUrl: "data:image/png;base64,c2hvcA==",
        },
      ],
    );
    anchorClick.mockRestore();
  });

  it("falls back to the raw code when the API predates qrUrl", async () => {
    // A dashboard deployed ahead of the API must still print something
    // scannable-by-the-app rather than a blank sticker.
    delete shopQrInfo.qrUrl;

    mount(SettingsView, {
      global: {
        stubs: settingsStubs,
      },
    });
    await flushPromises();

    expect(toPrintableDataUrl).toHaveBeenCalledWith(shopQrCode);
  });

  it("does not show desktop notification controls on the QR Code tab", async () => {
    const wrapper = mount(SettingsView, {
      attachTo: document.body,
      global: {
        stubs: settingsStubs,
      },
    });
    await flushPromises();

    const desktopCheckbox = wrapper
      .findAll<HTMLInputElement>('input[type="checkbox"]')
      .find((input) =>
        input.element.parentElement?.parentElement?.textContent?.includes(
          "settings.notifications.enableDesktop",
        ),
      );

    expect(desktopCheckbox?.isVisible()).toBe(false);
    wrapper.unmount();
  });

  it("blocks enabling shop mode until at least one fulfillment method is enabled", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1/qr/shop") {
        return apiGetResponse({ enabled: false });
      }
      if (url === "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1") {
        return apiGetResponse({
          name: "雞排攤",
          supportsTakeaway: false,
          settings: {
            enableDineIn: false,
            enableTakeaway: false,
            enableDelivery: false,
          },
        });
      }
      if (
        url ===
        "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1/contact-profile"
      ) {
        return apiGetResponse({ messagingChannels: {}, faqs: [] });
      }
      if (
        url ===
        "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1/service-items"
      ) {
        return apiGetResponse([]);
      }
      if (url === "/service-bookings/slots") {
        return apiGetResponse({ slots: [] });
      }
      return apiGetResponse({});
    });
    const wrapper = mount(SettingsView, {
      global: {
        stubs: settingsStubs,
      },
    });
    await flushPromises();

    const shopModeCheckbox = wrapper
      .findAll<HTMLInputElement>('input[type="checkbox"]')
      .find((input) =>
        input.element.parentElement?.parentElement?.textContent?.includes(
          "settings.qrcode.enableShopMode",
        ),
      );
    await shopModeCheckbox?.setValue(true);
    await flushPromises();

    expect(api.put).not.toHaveBeenCalledWith(
      "/restaurants/019fa136-cfe3-709f-a2ab-f8a3ebcd31a1/shop-mode",
      expect.anything(),
    );
    expect(toastError).toHaveBeenCalledWith(
      "settings.alerts.fulfillmentRequired",
    );
  });
});

describe("SettingsView sign-in methods card", () => {
  async function mountAs(role: number) {
    vi.mocked(useAuthStore).mockReturnValue({
      restaurantId: "restaurant-1",
      user: { role },
    } as unknown as ReturnType<typeof useAuthStore>);
    vi.mocked(useRoute).mockReturnValue({
      query: {},
    } as unknown as ReturnType<typeof useRoute>);
    vi.mocked(api.get).mockResolvedValue(apiGetResponse({}));
    vi.mocked(marketsService.listMarkets).mockResolvedValue([]);
    vi.mocked(marketsService.listRestaurantMemberships).mockResolvedValue([]);
    vi.mocked(marketsService.listJoinRequests).mockResolvedValue([]);
    const wrapper = mount(SettingsView, {
      global: {
        stubs: {
          ...settingsStubs,
          SignInMethodsCard: { template: '<div data-testid="signin-stub" />' },
        },
      },
    });
    await flushPromises();
    return wrapper;
  }

  it("shows the card to owners only", async () => {
    const owner = await mountAs(1);
    expect(owner.find('[data-testid="signin-stub"]').exists()).toBe(true);
    const cashier = await mountAs(4);
    expect(cashier.find('[data-testid="signin-stub"]').exists()).toBe(false);
  });
});

describe("SettingsView saving and navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    leaveGuards.length = 0;
    vi.mocked(useAuthStore).mockReturnValue({
      restaurantId: "restaurant-1",
    } as unknown as ReturnType<typeof useAuthStore>);
    vi.mocked(useRoute).mockReturnValue({
      query: { tab: "orders" },
    } as unknown as ReturnType<typeof useRoute>);
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      apiGetResponse(
        url === "/restaurants/restaurant-1"
          ? { name: "Vendor", district: "Datong" }
          : {},
      ),
    );
    vi.mocked(marketsService.listMarkets).mockResolvedValue([]);
    vi.mocked(marketsService.listRestaurantMemberships).mockResolvedValue([]);
    vi.mocked(marketsService.listJoinRequests).mockResolvedValue([]);
  });

  async function mountSettings() {
    const wrapper = mount(SettingsView, {
      global: { stubs: settingsStubs },
    });
    await flushPromises();
    return wrapper;
  }

  const save = (wrapper: VueWrapper) =>
    wrapper.find('[data-testid="settings-save"]');

  it("keeps the open section in the URL", async () => {
    const wrapper = await mountSettings();
    await wrapper.get('[data-testid="settings-tab-security"]').trigger("click");
    expect(routerReplace).toHaveBeenCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({ tab: "security" }),
      }),
    );
  });

  it("offers to save only while something is unsaved", async () => {
    const wrapper = await mountSettings();
    expect(save(wrapper).exists()).toBe(false);

    await wrapper.get('[data-testid="settings-tax-rate"]').setValue(5);
    expect(save(wrapper).exists()).toBe(true);

    await save(wrapper).trigger("click");
    await flushPromises();
    expect(api.put).toHaveBeenCalledOnce();
    expect(toastSuccess).toHaveBeenCalledWith("settings.savedSuccess");
    expect(save(wrapper).exists()).toBe(false);
  });

  it("asks before leaving the page with unsaved changes", async () => {
    const wrapper = await mountSettings();
    const leave = () => Promise.all(leaveGuards.map((guard) => guard()));

    expect(await leave()).not.toContain(false);
    expect(confirmModal).not.toHaveBeenCalled();

    await wrapper.get('[data-testid="settings-tax-rate"]').setValue(5);
    confirmModal.mockResolvedValueOnce(false);
    expect(await leave()).toContain(false);
    expect(confirmModal).toHaveBeenCalledOnce();
  });

  it("resets console preferences only, never identity or money", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      apiGetResponse(
        url === "/restaurants/restaurant-1"
          ? {
              name: "Vendor",
              district: "Datong",
              timezone: "Asia/Ho_Chi_Minh",
              settings: {
                currency: "VND",
                taxRate: 0.05,
                adminConsole: { tables: { prefix: "Z" } },
              },
            }
          : {},
      ),
    );
    const wrapper = await mountSettings();
    await wrapper.get('[data-testid="settings-reset"]').trigger("click");
    await flushPromises();
    await save(wrapper).trigger("click");
    await flushPromises();

    const body = vi.mocked(api.put).mock.calls[0][1] as {
      settings: { adminConsole: { tables: { prefix: string } } };
    };
    expect(body).not.toHaveProperty("name");
    expect(body).not.toHaveProperty("timezone");
    expect(body.settings).not.toHaveProperty("currency");
    expect(body.settings.adminConsole.tables.prefix).toBe("T");
    expect(
      wrapper.get<HTMLInputElement>('[data-testid="settings-tax-rate"]').element
        .value,
    ).toBe("5");
  });

  it("sends no request when nothing would change", async () => {
    const wrapper = await mountSettings();
    const tax = wrapper.get('[data-testid="settings-tax-rate"]');
    await tax.setValue(5);
    await save(wrapper).trigger("click");
    await flushPromises();
    vi.mocked(api.put).mockClear();

    // The amount behind a switched-off minimum spend is never sent.
    await wrapper.get('[data-testid="settings-min-order-amount"]').setValue(80);
    await save(wrapper).trigger("click");
    await flushPromises();

    expect(api.put).not.toHaveBeenCalled();
    expect(toastSuccess).toHaveBeenLastCalledWith("settings.savedSuccess");
  });

  it("stops an out-of-range number at the field", async () => {
    const wrapper = await mountSettings();
    await wrapper.get('[data-testid="settings-tax-rate"]').setValue(500);
    await save(wrapper).trigger("click");
    await flushPromises();

    expect(api.put).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("settings.validation.percent");
  });

  it("shows a server field error and opens the tab that holds it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(api.put).mockRejectedValueOnce({
      response: {
        data: {
          error: { details: [{ field: "phone", message: "Bad phone" }] },
        },
      },
    });
    const wrapper = await mountSettings();
    await wrapper.get('[data-testid="settings-tax-rate"]').setValue(5);
    await save(wrapper).trigger("click");
    await flushPromises();

    expect(wrapper.text()).toContain("Bad phone");
    expect(routerReplace).toHaveBeenCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({ tab: "general" }),
      }),
    );
  });

  it("warns before a reload or a leave would lose typed settings", async () => {
    vi.mocked(useAuthStore).mockReturnValue({
      restaurantId: "restaurant-1",
      user: { role: 1 },
    } as unknown as ReturnType<typeof useAuthStore>);
    // Earlier tests leave their views mounted, so ask only this one's listener.
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const wrapper = await mountSettings();
    const handler = added.mock.calls.find(
      ([type]) => type === "beforeunload",
    )![1] as (event: Event) => void;
    const unload = () => {
      const event = new Event("beforeunload", { cancelable: true });
      handler(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);

    await wrapper
      .get('[data-testid="staff-login-card"] input')
      .setValue("new-code");
    expect(unload()).toBe(true);

    leaveGuards.at(-1)?.();
    expect(confirmModal).toHaveBeenCalledOnce();
    wrapper.unmount();
    expect(removed).toHaveBeenCalledWith("beforeunload", handler);
    added.mockRestore();
    removed.mockRestore();
  });

  it("offers a retry instead of a form of defaults when loading fails", async () => {
    vi.mocked(useAuthStore).mockReturnValue({
      restaurantId: "restaurant-1",
      user: { role: 1 },
    } as unknown as ReturnType<typeof useAuthStore>);
    vi.mocked(api.get).mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const wrapper = await mountSettings();

    expect(wrapper.find('[data-testid="settings-load-error"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="settings-save"]').exists()).toBe(false);
    // "No shop code yet" would be a guess, and saving one would overwrite it.
    expect(wrapper.find('[data-testid="staff-login-card"]').exists()).toBe(
      false,
    );
  });
});
