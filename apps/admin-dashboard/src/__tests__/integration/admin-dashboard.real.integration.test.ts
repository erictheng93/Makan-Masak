/**
 * Real integration smoke — Admin Dashboard API contracts
 *
 * Covers the three endpoint groups the admin dashboard depends on:
 *   Orders     : GET /api/v1/orders (owner list), PUT /api/v1/orders/:id/status
 *   Restaurant : GET /api/v1/restaurants/:id
 *   Kitchen    : GET /api/v1/kitchen/orders (kitchen display polling)
 *
 * Single file = single Miniflare boot — eliminates workerd IPC flake from
 * multiple sequential boots.
 *
 * Uses the deployed service and database paths.
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "../../../../api/src/__tests__/integration/helpers/real-test-app";
import { buildSeedHelpers } from "../../../../api/src/__tests__/integration/helpers/seed-helper";
// ── Shared Miniflare instance ────────────────────────────────────────────────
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

// ── CSRF helpers (required by the API's csrf.ts middleware) ──────────────────
const CSRF_TOKEN = "a".repeat(64);
const CSRF_HEADERS = {
  host: "test",
  origin: "https://test",
  "x-csrf-token": CSRF_TOKEN,
  cookie: `csrf_token=${CSRF_TOKEN}`,
  "content-type": "application/json",
};

interface ApiEnvelope<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

async function readApiEnvelope<T = unknown>(
  response: Response,
): Promise<ApiEnvelope<T>> {
  return (await response.json()) as ApiEnvelope<T>;
}

async function activateSubscriptionModules(
  restaurantId: string | number,
  modules: Record<string, boolean>,
) {
  const id = String(restaurantId);
  const now = Date.now();

  await testApp.env.DB.prepare(
    `INSERT INTO shop_subscriptions
      (id, restaurant_id, plan_tier, module_overrides,
       is_active, trial_ends_at_ms, created_at_ms, updated_at_ms)
     VALUES (?, ?, 'trial', ?, 1, ?, ?, ?)`,
  )
    .bind(
      `admin-sub-${id}`,
      id,
      JSON.stringify(modules),
      now + 24 * 60 * 60 * 1000,
      now,
      now,
    )
    .run();
}

const activateOnlineOrderingSubscription = (restaurantId: string | number) =>
  activateSubscriptionModules(restaurantId, { online_ordering: true });

// ═══════════════════════════════════════════════════════════════════════════════
// ORDERS — owner perspective
// ═══════════════════════════════════════════════════════════════════════════════

describe("Admin Orders API — real integration", () => {
  it("owner token can list orders for their own restaurant", async () => {
    const restaurant = await seed.restaurant();
    await activateOnlineOrderingSubscription(restaurant.id);
    const owner = await seed.user({ id: 1, role: 1, username: "owner-user" });
    await seed.order(restaurant.id);

    const token = await testApp.authHelper.ownerToken(
      owner.id,
      String(restaurant.id),
    );

    const res = await testApp.app.fetch(
      new Request(`https://test/api/v1/orders?restaurantId=${restaurant.id}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );

    expect(res.status).toBe(200);
    const json = await readApiEnvelope(res);
    expect(json.success).toBe(true);
    expect(Array.isArray(json.data)).toBe(true);
  });

  it("returns 401 when listing orders without authorization", async () => {
    const restaurant = await seed.restaurant();

    const res = await testApp.app.fetch(
      new Request(`https://test/api/v1/orders?restaurantId=${restaurant.id}`),
    );

    expect(res.status).toBe(401);
    const json = await readApiEnvelope(res);
    expect(json.success).toBe(false);
    expect(json.error?.code).toBeDefined();
  });

  it("creates an order and can read it back as the owner", async () => {
    const restaurant = await seed.restaurant({ enableShopMode: true });
    await seed.user({ id: 1, role: 0, username: "test-admin" });
    const item = await seed.menuItem(restaurant.id, {
      isAvailable: true,
      price: 1500,
    });

    const adminToken = await testApp.authHelper.adminToken(
      String(restaurant.id),
    );

    // Create
    const postRes = await testApp.app.fetch(
      new Request("https://test/api/v1/orders", {
        method: "POST",
        headers: { authorization: `Bearer ${adminToken}`, ...CSRF_HEADERS },
        body: JSON.stringify({
          restaurantId: String(restaurant.id),
          items: [{ menuItemId: item.id, quantity: 1 }],
        }),
      }),
    );
    expect(postRes.status).toBe(201);
    const createdResponse = await readApiEnvelope<{ id: string }>(postRes);
    expect(createdResponse.data).toBeDefined();
    const created = createdResponse.data!;

    // Read back
    const getRes = await testApp.app.fetch(
      new Request(`https://test/api/v1/orders/${created.id}`, {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(getRes.status).toBe(200);
    const fetchedResponse = await readApiEnvelope<{
      id: string;
      restaurantId: string;
    }>(getRes);
    expect(fetchedResponse.data).toBeDefined();
    const fetched = fetchedResponse.data!;
    expect(fetched.id).toBe(created.id);
    expect(fetched.restaurantId).toBe(String(restaurant.id));
  });

  it("updates order status from pending to confirmed", async () => {
    const restaurant = await seed.restaurant({ enableShopMode: true });
    await seed.user({ id: 1, role: 0, username: "test-admin" });
    const item = await seed.menuItem(restaurant.id, {
      isAvailable: true,
      price: 900,
    });
    const token = await testApp.authHelper.adminToken(String(restaurant.id));

    // Create order first
    const postRes = await testApp.app.fetch(
      new Request("https://test/api/v1/orders", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, ...CSRF_HEADERS },
        body: JSON.stringify({
          restaurantId: String(restaurant.id),
          items: [{ menuItemId: item.id, quantity: 1 }],
        }),
      }),
    );
    expect(postRes.status).toBe(201);
    const orderResponse = await readApiEnvelope<{ id: string }>(postRes);
    expect(orderResponse.data).toBeDefined();
    const order = orderResponse.data!;

    // Update status
    const patchRes = await testApp.app.fetch(
      new Request(`https://test/api/v1/orders/${order.id}/status`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, ...CSRF_HEADERS },
        body: JSON.stringify({ status: "confirmed" }),
      }),
    );

    expect(patchRes.status).toBe(200);
    const json = await readApiEnvelope<{ id: string; status: string }>(
      patchRes,
    );
    expect(json.success).toBe(true);

    // The change must be persisted, not just echoed.
    const readBack = await testApp.app.fetch(
      new Request(`https://test/api/v1/orders/${order.id}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(readBack.status).toBe(200);
    const persisted = await readApiEnvelope<{ status: string }>(readBack);
    expect(persisted.data?.status).toBe("confirmed");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// RESTAURANT — owner perspective
// ═══════════════════════════════════════════════════════════════════════════════

describe("Admin Restaurant API — real integration", () => {
  it("owner can get their restaurant info", async () => {
    const restaurant = await seed.restaurant();
    const owner = await seed.user({ id: 1, role: 1, username: "owner-user" });
    const token = await testApp.authHelper.ownerToken(
      owner.id,
      String(restaurant.id),
    );

    const res = await testApp.app.fetch(
      new Request(`https://test/api/v1/restaurants/${restaurant.id}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );

    expect(res.status).toBe(200);
    const json = await readApiEnvelope<{ id: string | number }>(res);
    expect(json.success).toBe(true);
    expect(String(json.data?.id)).toBe(String(restaurant.id));
  });

  it("serves restaurant info without auth (public by design) in the success envelope", async () => {
    const restaurant = await seed.restaurant();

    const res = await testApp.app.fetch(
      new Request(`https://test/api/v1/restaurants/${restaurant.id}`),
    );

    expect(res.status).toBe(200);
    const json = await readApiEnvelope<{ id: string | number }>(res);
    expect(json.success).toBe(true);
    expect(String(json.data?.id)).toBe(String(restaurant.id));
  });

  it("returns the unified error envelope for an unknown restaurant", async () => {
    const res = await testApp.app.fetch(
      new Request("https://test/api/v1/restaurants/does-not-exist"),
    );

    expect(res.status).toBe(404);
    const json = await readApiEnvelope(res);
    expect(json.success).toBe(false);
    expect(json.error?.code).toBeDefined();
    expect(json.error?.message).toBeDefined();
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// KITCHEN — chef / service-crew access
// Route: GET /api/v1/kitchen/:restaurantId/orders (kitchen/routes/index.ts),
// gated by the kitchen_display module and validateChefAccess (roles 0-3) plus
// an exact match between the token's restaurant and the path restaurant.
// ═══════════════════════════════════════════════════════════════════════════════

describe("Admin Kitchen API — real integration", () => {
  const kitchenOrders = (restaurantId: string | number, token?: string) =>
    testApp.app.fetch(
      new Request(`https://test/api/v1/kitchen/${restaurantId}/orders`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      }),
    );

  it("kitchen role (role=2) can fetch kitchen orders for their restaurant", async () => {
    const restaurant = await seed.restaurant();
    await activateSubscriptionModules(restaurant.id, { kitchen_display: true });
    const chef = await seed.user({ id: 10, role: 2, username: "chef-user" });
    const token = await testApp.authHelper.staffToken(
      chef.id,
      2,
      String(restaurant.id),
    );

    const res = await kitchenOrders(restaurant.id, token);

    expect(res.status).toBe(200);
    const json = await readApiEnvelope(res);
    expect(json.success).toBe(true);
    expect(json.data).toBeDefined();
  });

  it("returns 401 when accessing kitchen orders without auth", async () => {
    const restaurant = await seed.restaurant();

    const res = await kitchenOrders(restaurant.id);

    expect(res.status).toBe(401);
    const json = await readApiEnvelope(res);
    expect(json.success).toBe(false);
  });

  it("service-crew role (role=3) is allowed into kitchen endpoints", async () => {
    const restaurant = await seed.restaurant();
    await activateSubscriptionModules(restaurant.id, { kitchen_display: true });
    const crew = await seed.user({
      id: 20,
      role: 3,
      username: "service-crew",
    });
    const token = await testApp.authHelper.staffToken(
      crew.id,
      3,
      String(restaurant.id),
    );

    const res = await kitchenOrders(restaurant.id, token);

    expect(res.status).toBe(200);
  });

  it("cashier role (role=4) is refused", async () => {
    const restaurant = await seed.restaurant();
    await activateSubscriptionModules(restaurant.id, { kitchen_display: true });
    const cashier = await seed.user({ id: 30, role: 4, username: "cashier" });
    const token = await testApp.authHelper.staffToken(
      cashier.id,
      4,
      String(restaurant.id),
    );

    const res = await kitchenOrders(restaurant.id, token);

    expect(res.status).toBe(403);
    const json = await readApiEnvelope(res);
    expect(json.success).toBe(false);
    expect(json.error?.code).toBe("ACCESS_DENIED");
  });

  it("a chef cannot read another restaurant's kitchen orders", async () => {
    const shopA = await seed.restaurant();
    const shopB = await seed.restaurant();
    await activateSubscriptionModules(shopA.id, { kitchen_display: true });
    await activateSubscriptionModules(shopB.id, { kitchen_display: true });
    const chef = await seed.user({ id: 10, role: 2, username: "chef-user" });
    const token = await testApp.authHelper.staffToken(
      chef.id,
      2,
      String(shopA.id),
    );

    const res = await kitchenOrders(shopB.id, token);

    expect(res.status).toBe(403);
    const json = await readApiEnvelope(res);
    expect(json.error?.code).toBe("ACCESS_DENIED");
  });
});
