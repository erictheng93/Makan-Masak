import { VueQueryPlugin } from "@tanstack/vue-query";
import { enableAutoUnmount, mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { i18n } from "@/i18n";
import router from "@/router";
import { prefetchMenuOnNavigation } from "@/services/prefetchMenu";
import { queryClient } from "@/services/queryClient";

/**
 * The real router, query client and menu pages; only the wire is faked. The
 * pages keep their own query keys, so a key that drifted from the prefetch
 * shows up here as a second request for the same thing.
 */
const sent = vi.hoisted(() => [] as string[]);
const pageCode = vi.hoisted(() => ({
  arrived: Promise.resolve() as Promise<void>,
}));

vi.mock("@/services/api", () => {
  const answer = (url: string) => {
    if (url.startsWith("/menu/"))
      return {
        categories: [{ id: 1, name: "麵食", sortOrder: 1 }],
        menuItems: [
          {
            id: 7,
            categoryId: 1,
            name: "牛肉麵",
            price: 180,
            isAvailable: true,
          },
        ],
      };
    if (url.endsWith("/validate"))
      return { isValid: true, table: { id: 3, number: "A1" } };
    if (url === "/restaurants/restaurant-1")
      return {
        id: "restaurant-1",
        name: "小館",
        enableShopMode: true,
        settings: { enableTakeaway: true },
      };
    if (url.startsWith("/qr/verify/shop/"))
      return { valid: true, restaurantId: "restaurant-1" };
    return [];
  };
  const get = async (url: string) => {
    sent.push(url);
    return answer(url);
  };
  return {
    apiClient: {
      get,
      request: ({ url }: { url: string }) => get(url),
      post: () => new Promise(() => {}),
    },
    ApiException: class extends Error {},
  };
});
vi.mock("@/composables/useBreakpoint", async () => {
  const { ref } = await import("vue");
  return { useIsDesktop: () => ref(false) };
});
vi.mock("@/views/MenuView.vue", async (importOriginal) => {
  await pageCode.arrived;
  return importOriginal();
});
vi.mock("@/views/ShopMenuView.vue", async (importOriginal) => {
  await pageCode.arrived;
  return importOriginal();
});
vi.mock("@/views/OrderTypeLandingView.vue", async (importOriginal) => {
  await pageCode.arrived;
  return importOriginal();
});

enableAutoUnmount(afterEach);

describe("menu data while the page is still downloading", () => {
  beforeAll(async () => {
    prefetchMenuOnNavigation(router);
    // Pay for the page graphs here; the mocked modules above stay unloaded.
    await Promise.all([
      vi.importActual("@/views/MenuView.vue"),
      vi.importActual("@/views/ShopMenuView.vue"),
      vi.importActual("@/views/OrderTypeLandingView.vue"),
    ]);
  }, 60_000);

  beforeEach(() => {
    sent.length = 0;
    queryClient.clear();
  });

  /** Visit `path`: `wanted` goes out before its code, and only once. */
  async function open(path: string, wanted: string[], shows: string) {
    let arrive!: () => void;
    pageCode.arrived = new Promise((resolve) => (arrive = resolve));
    const app = mount(
      { template: "<router-view />" },
      {
        global: {
          plugins: [
            createPinia(),
            router,
            i18n,
            [VueQueryPlugin, { queryClient }],
          ],
        },
      },
    );
    void router.push(path);

    await vi.waitFor(() => expect([...sent].sort()).toEqual(wanted));
    expect(app.text()).not.toContain(shows);

    arrive();
    await vi.waitFor(() => expect(app.text()).toContain(shows));
    for (const url of wanted)
      expect(sent.filter((other) => other === url)).toHaveLength(1);
    return app;
  }

  it("asks for a table's menu, restaurant and table once", async () => {
    await open(
      "/restaurant/restaurant-1/table/3",
      [
        "/menu/restaurant-1?tableId=3",
        "/restaurants/restaurant-1",
        "/restaurants/restaurant-1/tables/3/validate",
      ],
      "牛肉麵",
    );
  });

  it("asks for a takeaway menu and restaurant once", async () => {
    await open(
      "/restaurant/restaurant-1/shop/menu",
      ["/menu/restaurant-1", "/restaurants/restaurant-1"],
      "牛肉麵",
    );
  });

  it("asks about a shop code once, for the choices and the menu after them", async () => {
    const app = await open(
      "/restaurant/restaurant-1/shop/order-type?qr=SHOP-restaurant-1-1",
      ["/qr/verify/shop/SHOP-restaurant-1-1", "/restaurants/restaurant-1"],
      "小館",
    );
    await app.get('[data-testid="order-type-takeaway"]').trigger("click");
    await vi.waitFor(() => expect(app.text()).toContain("牛肉麵"));

    const again = [
      "/qr/verify/shop/SHOP-restaurant-1-1",
      "/restaurants/restaurant-1",
    ];
    expect(sent.filter((url) => again.includes(url)).sort()).toEqual(again);
  });

  it("asks for nothing on a page without a menu", async () => {
    await router.push("/scan");
    expect(sent).toEqual([]);
  });
});
