/**
 * "The owner changes something, the diner sees it": real D1, with the edge
 * response cache switched ON (the shared harness disables it).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  categories,
  menuItems,
  restaurants,
  shopSubscriptions,
} from "@makanmasak/database";
import { createApp } from "../../app-factory";
import { ManagerActionsService } from "../../features/manager/services/ManagerActionsService";
import type { AuthUser } from "../../middleware/auth";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";

type DinerMenu = {
  cache_hit?: boolean;
  data: {
    categories: { name: string }[];
    menuItems: {
      id: number;
      price: number;
      inventoryCount: number | null;
      options?: unknown;
    }[];
  };
};
type DinerShop = { cache_hit?: boolean; data: { name: string } };

describe("diner freshness with the edge cache on — real D1", () => {
  let harness: RealIntegrationTestApp;
  let app: ReturnType<typeof createApp>;
  let restaurantId: string;
  let itemId: number;
  let ownerToken: string;
  let adminToken: string;

  beforeAll(async () => {
    const entries = new Map<string, Response>();
    vi.stubGlobal("caches", {
      default: {
        match: async (key: RequestInfo | URL) =>
          entries.get(String(key))?.clone(),
        put: async (key: RequestInfo | URL, response: Response) => {
          entries.set(String(key), response.clone());
        },
        delete: async (key: RequestInfo | URL) => entries.delete(String(key)),
      },
    });
    harness = await createRealIntegrationTestApp();
    app = createApp(harness.env, { disableObservability: true });
    const seed = buildSeedHelpers(harness.testDb);
    restaurantId = (await seed.restaurant()).id;
    itemId = Number(
      (await seed.menuItem(restaurantId, { isAvailable: true })).id,
    );
    await harness.testDb.drizzle.insert(shopSubscriptions).values({
      id: `sub-${restaurantId}`,
      restaurantId,
      planTier: "trial",
      isActive: true,
      trialEndsAt: new Date(Date.now() + 86_400_000),
    });
    ownerToken = await harness.authHelper.ownerToken(1, restaurantId);
    // No restaurantId: nothing in the URL or token names the shop.
    adminToken = await harness.authHelper.adminToken(undefined, 2);
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await harness?.dispose();
  });

  async function call(
    path: string,
    init: { method?: string; token?: string; body?: unknown } = {},
  ) {
    const background: Array<Promise<unknown>> = [];
    const csrf = "a".repeat(64);
    const response = await app.fetch(
      new Request(`https://test/api/v1${path}`, {
        method: init.method ?? "GET",
        headers: {
          "content-type": "application/json",
          host: "test",
          origin: "https://test",
          "x-csrf-token": csrf,
          cookie: `csrf_token=${csrf}`,
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        },
        ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      }),
      harness.env,
      {
        waitUntil: (work: Promise<unknown>) => background.push(work),
        passThroughOnException: () => {},
      } as unknown as ExecutionContext,
    );
    // Menu writes answer first and clear caches in waitUntil.
    for (let i = 0; i < background.length; i++) await background[i];
    expect(
      response.status,
      `${init.method ?? "GET"} ${path} ${response.status < 300 ? "" : await response.clone().text()}`,
    ).toBeLessThan(300);
    return response;
  }

  const dinerMenu = async () =>
    (await call(`/menu/${restaurantId}`)).json() as Promise<DinerMenu>;
  const dinerShop = async () =>
    (await call(`/restaurants/${restaurantId}`)).json() as Promise<DinerShop>;
  const dinerItem = async () =>
    (await dinerMenu()).data.menuItems.find((item) => item.id === itemId);

  /** Fills the diner's cache first, so the write has something to invalidate. */
  async function afterWrite(write: () => Promise<unknown>) {
    await dinerMenu();
    expect((await dinerMenu()).cache_hit).toBe(true);
    await write();
    const fresh = await dinerMenu();
    expect(fresh.cache_hit).toBeUndefined();
    return fresh.data;
  }

  it("shows item, category, option, stock and delete writes to the diner", async () => {
    const [{ updatedAt }] = await harness.testDb.drizzle
      .select({ updatedAt: menuItems.updatedAt })
      .from(menuItems)
      .where(eq(menuItems.id, itemId));
    let data = await afterWrite(() =>
      call(`/menu/items/${itemId}`, {
        method: "PUT",
        token: adminToken,
        body: { price: 199, updatedAt },
      }),
    );
    expect(data.menuItems[0].price).toBe(199);

    await call(`/menu/${restaurantId}/categories`, {
      method: "POST",
      token: ownerToken,
      body: { name: "Desserts" },
    });
    const [category] = await harness.testDb.drizzle
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.name, "Desserts"));
    data = await afterWrite(() =>
      call(`/menu/categories/${category.id}`, {
        method: "PUT",
        token: adminToken,
        body: { name: "Sweets" },
      }),
    );
    expect(data.categories.map((row) => row.name)).toContain("Sweets");

    const group = (
      (await (
        await call(`/menu/${restaurantId}/option-groups`, {
          method: "POST",
          token: ownerToken,
          body: {
            publicId: "spice",
            kind: "choice",
            name: "Spice",
            type: "single",
          },
        })
      ).json()) as { data: { id: string } }
    ).data;
    await call(`/menu/option-groups/${group.id}/choices`, {
      method: "POST",
      token: ownerToken,
      body: { publicId: "hot", name: "Hot" },
    });
    data = await afterWrite(() =>
      call(`/menu/items/${itemId}/option-groups`, {
        method: "PUT",
        token: adminToken,
        body: { groups: [{ groupId: group.id }] },
      }),
    );
    expect(JSON.stringify(data.menuItems[0].options)).toContain("Hot");

    data = await afterWrite(() =>
      call(`/menu/items/${itemId}`, {
        method: "PUT",
        token: ownerToken,
        body: { inventoryCount: 3 },
      }),
    );
    expect(data.menuItems[0].inventoryCount).toBe(3);

    data = await afterWrite(() =>
      call(`/menu/${restaurantId}/items/availability`, {
        method: "PATCH",
        token: ownerToken,
        body: { updates: [{ id: itemId, isAvailable: false }] },
      }),
    );
    expect(data.menuItems).toEqual([]);

    // Not under /menu: the edge sweep has to come from the service itself.
    data = await afterWrite(() =>
      new ManagerActionsService(harness.env).execute(
        {
          restaurantId,
          action: "update_menu_availability",
          resource: "menu_item",
          resourceId: String(itemId),
          payload: { isAvailable: true },
        },
        {
          id: "01900000-0000-7000-8000-000000000001",
          role: 1,
          restaurantId,
        } as AuthUser,
      ),
    );
    expect(data.menuItems.map((item) => item.id)).toContain(itemId);

    data = await afterWrite(() =>
      call(`/menu/items/${itemId}`, { method: "DELETE", token: adminToken }),
    );
    expect(data.menuItems).toEqual([]);

    await afterWrite(() =>
      call(`/menu/items/${itemId}/restore`, {
        method: "POST",
        token: adminToken,
      }),
    );
    expect(await dinerItem()).toBeUndefined(); // restored unavailable
  });

  it("shows restaurant writes to the diner", async () => {
    await dinerShop();
    expect((await dinerShop()).cache_hit).toBe(true);

    await call(`/restaurants/${restaurantId}`, {
      method: "PUT",
      token: ownerToken,
      body: { name: "Renamed Shop" },
    });

    expect((await dinerShop()).data.name).toBe("Renamed Shop");
  });

  it("gives a signed-in reader what D1 holds, with no KV copy", async () => {
    const read = async () => {
      const menu = (await (
        await call(`/menu/${restaurantId}?includeAll=true`, {
          token: ownerToken,
        })
      ).json()) as DinerMenu;
      const shop = (await (
        await call(`/restaurants/${restaurantId}`, { token: ownerToken })
      ).json()) as DinerShop;
      return { menu, shop };
    };
    await read();

    // A write no cache hears about, like an order taking stock.
    await harness.testDb.drizzle
      .update(menuItems)
      .set({ inventoryCount: 1 })
      .where(eq(menuItems.id, itemId));
    await harness.testDb.drizzle
      .update(restaurants)
      .set({ name: "Written Directly" })
      .where(eq(restaurants.id, restaurantId));

    const { menu, shop } = await read();
    expect(
      menu.data.menuItems.find((item) => item.id === itemId)?.inventoryCount,
    ).toBe(1);
    expect(shop.data.name).toBe("Written Directly");
    const keys = (await harness.env.CACHE_KV.list()).keys.map((k) => k.name);
    expect(
      keys.filter(
        (key) =>
          key.startsWith("query:menu:") || key === `restaurant:${restaurantId}`,
      ),
    ).toEqual([]);
  });
});
