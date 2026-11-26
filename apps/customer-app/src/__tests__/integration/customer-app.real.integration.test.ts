/**
 * Real integration smoke — Customer App API contracts
 *
 * Covers the three endpoint groups that customer-app service layer depends on:
 *   Menu    : GET /api/v1/menu/:restaurantId
 *             GET /api/v1/restaurants/:restaurantId/categories
 *   Orders  : POST /api/v1/orders, GET /api/v1/orders/:id
 *   Discovery: GET /api/v1/discovery/restaurants
 *
 * Single file = single Miniflare boot. This eliminates the workerd IPC
 * "fetch failed" flake that appears when multiple miniflare instances boot
 * sequentially in the same process (observed at attempt 3+ with 3 separate files).
 *
 * Uses the deployed service and database paths.
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "../../../../api/src/__tests__/integration/helpers/real-test-app";
import { buildSeedHelpers } from "../../../../api/src/__tests__/integration/helpers/seed-helper";
// ── Shared Miniflare instance (one boot for the entire file) ──────────────────
let testApp: RealIntegrationTestApp;
let seed: ReturnType<typeof buildSeedHelpers>;

beforeAll(async () => {
  testApp = await createRealIntegrationTestApp();
  seed = buildSeedHelpers(testApp.testDb);
});

afterAll(async () => {
  await testApp.dispose();
});

beforeEach(async () => {
  await testApp.testDb.truncateAll();
});

// ── CSRF helpers for mutating endpoints ──────────────────────────────────────
const CSRF_TOKEN = "a".repeat(64);
const CSRF_HEADERS = {
  host: "test",
  origin: "https://test",
  "x-csrf-token": CSRF_TOKEN,
  cookie: `csrf_token=${CSRF_TOKEN}`,
  "content-type": "application/json",
};

// ═══════════════════════════════════════════════════════════════════════════════
// MENU
// ═══════════════════════════════════════════════════════════════════════════════

describe("Customer Menu API — real integration", () => {
  it("returns categories and menuItems arrays for a restaurant with items", async () => {
    const restaurant = await seed.restaurant();
    await seed.menuItem(restaurant.id, {
      name: "Nasi Lemak",
      priceCents: 12000,
      isAvailable: true,
    });

    const res = await testApp.app.fetch(
      new Request(`https://test/api/v1/menu/${restaurant.id}`),
    );

    expect(res.status).toBe(200);
    const json: unknown = await res.json();
    expect(json.success).toBe(true);

    // menuApi.getRestaurantMenu() depends on both these arrays
    expect(Array.isArray(json.data.categories)).toBe(true);
    expect(Array.isArray(json.data.menuItems)).toBe(true);
    expect(json.data.menuItems.length).toBeGreaterThanOrEqual(1);

    const item = json.data.menuItems.find(
      (i: unknown) => i.name === "Nasi Lemak",
    );
    expect(item).toBeTruthy();
    expect(item.price).toBe(120);
  });

  it("excludes unavailable items from the public menu", async () => {
    const restaurant = await seed.restaurant();
    const visible = await seed.menuItem(restaurant.id, {
      name: "Visible Roti",
      isAvailable: true,
    });
    const hidden = await seed.menuItem(restaurant.id, {
      name: "Hidden Char Kway",
      isAvailable: false,
    });

    const res = await testApp.app.fetch(
      new Request(`https://test/api/v1/menu/${restaurant.id}`),
    );
    expect(res.status).toBe(200);
    const json: unknown = await res.json();
    const items: unknown[] = json.data.menuItems ?? [];

    expect(items.find((i: unknown) => i.id === visible.id)).toBeTruthy();
    expect(items.find((i: unknown) => i.id === hidden.id)).toBeUndefined();
  });

  it("returns 404 MENU_NOT_FOUND for an unknown restaurant", async () => {
    const res = await testApp.app.fetch(
      new Request("https://test/api/v1/menu/nonexistent-restaurant-id"),
    );
    expect(res.status).toBe(404);
    const json: unknown = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("MENU_NOT_FOUND");
  });

  it("wraps successful responses in { success: true, data: ... }", async () => {
    const restaurant = await seed.restaurant();
    await seed.menuItem(restaurant.id, { isAvailable: true });

    const res = await testApp.app.fetch(
      new Request(`https://test/api/v1/menu/${restaurant.id}`),
    );
    expect(res.status).toBe(200);
    const json: unknown = await res.json();
    expect(json).toHaveProperty("success", true);
    expect(json).toHaveProperty("data");
  });

  it("links each public menu item to a category listed in the same response", async () => {
    const restaurant = await seed.restaurant();
    const item = await seed.menuItem(restaurant.id, {
      name: "Teh Tarik",
      isAvailable: true,
    });

    const res = await testApp.app.fetch(
      new Request(`https://test/api/v1/menu/${restaurant.id}`),
    );
    expect(res.status).toBe(200);
    const json: unknown = await res.json();
    expect(json.data.categories).toHaveLength(1);
    const served = json.data.menuItems.find((i: unknown) => i.id === item.id);
    expect(served.categoryId).toBe(json.data.categories[0].id);
    // costPrice is the owner's business and must not reach the public menu
    expect(served).not.toHaveProperty("costPrice");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// ORDERS
// ═══════════════════════════════════════════════════════════════════════════════

describe("Customer Orders API — real integration", () => {
  it("creates an order and returns id + status", async () => {
    const restaurant = await seed.restaurant({ enableShopMode: true });
    // users.id FK required; seed actor matching admin token sub=1
    await seed.user({ id: 1, role: 0, username: "test-admin" });
    const item = await seed.menuItem(restaurant.id, {
      isAvailable: true,
      price: 800,
    });

    const token = await testApp.authHelper.adminToken(String(restaurant.id));

    const res = await testApp.app.fetch(
      new Request("https://test/api/v1/orders", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, ...CSRF_HEADERS },
        body: JSON.stringify({
          restaurantId: String(restaurant.id),
          items: [{ menuItemId: item.id, quantity: 1 }],
        }),
      }),
    );

    expect(res.status).toBe(201);
    const json: unknown = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.id).toBeTruthy();
    expect(typeof json.data.status).toBe("string");
  });

  it("round-trips the order: POST then GET returns same id and valid createdAt", async () => {
    const restaurant = await seed.restaurant({ enableShopMode: true });
    await seed.user({ id: 1, role: 0, username: "test-admin" });
    const item = await seed.menuItem(restaurant.id, {
      isAvailable: true,
      price: 500,
    });
    const token = await testApp.authHelper.adminToken(String(restaurant.id));

    const postRes = await testApp.app.fetch(
      new Request("https://test/api/v1/orders", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, ...CSRF_HEADERS },
        body: JSON.stringify({
          restaurantId: String(restaurant.id),
          items: [{ menuItemId: item.id, quantity: 2 }],
        }),
      }),
    );
    expect(postRes.status).toBe(201);
    const created: unknown = (await postRes.json()).data;

    const getRes = await testApp.app.fetch(
      new Request(`https://test/api/v1/orders/${created.id}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(getRes.status).toBe(200);
    const fetched: unknown = (await getRes.json()).data;

    expect(fetched.id).toBe(created.id);
    expect(fetched.restaurantId).toBe(String(restaurant.id));

    // createdAt: ISO string or ms integer — both are valid (documented wire variance)
    const ms =
      typeof fetched.createdAt === "number"
        ? fetched.createdAt
        : Date.parse(fetched.createdAt);
    expect(Number.isFinite(ms)).toBe(true);
    expect(Math.abs(ms - Date.now())).toBeLessThan(10_000);
  });

  it("returns 401 when no Authorization header is sent", async () => {
    const res = await testApp.app.fetch(
      new Request("https://test/api/v1/orders", {
        method: "POST",
        headers: CSRF_HEADERS,
        body: JSON.stringify({ restaurantId: "1", items: [] }),
      }),
    );
    expect(res.status).toBe(401);
    const json: unknown = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("MISSING_AUTH_HEADER");
  });

  it("returns 404 when fetching a nonexistent order id", async () => {
    const restaurant = await seed.restaurant();
    await seed.user({ id: 1, role: 0, username: "test-admin" });
    const token = await testApp.authHelper.adminToken(String(restaurant.id));

    const res = await testApp.app.fetch(
      new Request("https://test/api/v1/orders/99999999", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(res.status).toBe(404);
    const json: unknown = await res.json();
    expect(json.success).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// DISCOVERY
// ═══════════════════════════════════════════════════════════════════════════════

describe("Customer Discovery API — real integration", () => {
  // /discovery/restaurants matches the query against restaurant fields
  // (name, type, cuisine, address, ...), not the dish index.
  it("returns a paginated envelope with the matching restaurant", async () => {
    const restaurant = await seed.restaurant({ name: "Nasi Corner" });
    await seed.restaurant({ name: "Roti House" });

    const res = await testApp.app.fetch(
      new Request("https://test/api/v1/discovery/restaurants?q=nasi&limit=10"),
    );

    expect(res.status).toBe(200);
    const json: unknown = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.results).toHaveLength(1);
    expect(json.data.results[0].restaurantId).toBe(restaurant.id);
    expect(json.data).toMatchObject({ page: 1, limit: 10 });
  });

  it("returns empty results for a query with no matches", async () => {
    await seed.restaurant({ name: "Roti Canai Place" });

    const res = await testApp.app.fetch(
      new Request(
        "https://test/api/v1/discovery/restaurants?q=nonexistentdish&limit=10",
      ),
    );
    expect(res.status).toBe(200);
    const json: unknown = await res.json();
    expect(json.data.results).toEqual([]);
  });

  it("respects the limit parameter", async () => {
    for (let i = 1; i <= 5; i++) {
      await seed.restaurant({ name: `Mee Stall ${i}` });
    }

    const res = await testApp.app.fetch(
      new Request("https://test/api/v1/discovery/restaurants?q=mee&limit=3"),
    );
    expect(res.status).toBe(200);
    const json: unknown = await res.json();
    expect(json.data.results).toHaveLength(3);
    expect(json.data.limit).toBe(3);
  });

  it("returns 200 with empty results when no restaurants exist", async () => {
    const res = await testApp.app.fetch(
      new Request(
        "https://test/api/v1/discovery/restaurants?q=anything&limit=10",
      ),
    );
    expect(res.status).toBe(200);
    const json: unknown = await res.json();
    expect(json.data.results).toEqual([]);
  });
});
