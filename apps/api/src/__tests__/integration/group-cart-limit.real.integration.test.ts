/**
 * The 100-line cap on a group cart holds when the adds arrive together.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import { GroupOrdersService } from "../../features/group-orders/services/GroupOrdersService";

let testApp: RealIntegrationTestApp;
let seed: ReturnType<typeof buildSeedHelpers>;

beforeAll(async () => {
  testApp = await createRealIntegrationTestApp();
  seed = buildSeedHelpers(testApp.testDb);
});

afterAll(async () => {
  await testApp?.dispose();
});

beforeEach(async () => {
  await testApp.testDb.truncateAll();
});

describe("group cart line limit", () => {
  it("accepts only up to 100 lines from parallel adds", async () => {
    const restaurant = await seed.restaurant();
    const item = await seed.menuItem(restaurant.id);
    const service = new GroupOrdersService(
      testApp.env.DB,
      testApp.env.CACHE_KV,
    );
    const created = await service.createGroupOrder(
      { restaurantId: String(restaurant.id), hostName: "Alex" } as never,
      null,
    );
    if (!created.data) throw new Error(created.error);
    const { groupOrderId, host } = created.data as unknown as {
      groupOrderId: string;
      host: { id: string; memberId?: string };
    };
    const hostMemberId = host.memberId ?? host.id;
    const add = () =>
      service.addCartItem(groupOrderId, {
        memberId: hostMemberId,
        menuItemId: item.id,
        quantity: 1,
      } as never);
    const lines = async () =>
      (
        await testApp.env.DB.prepare(
          "SELECT COUNT(*) AS n FROM group_cart_items WHERE group_order_id = ?",
        )
          .bind(groupOrderId)
          .first<{ n: number }>()
      )?.n;

    for (let i = 0; i < 98; i++) expect((await add()).success).toBe(true);

    const results = await Promise.allSettled([add(), add(), add(), add()]);

    expect(
      results.filter((r) => r.status === "fulfilled" && r.value.success),
    ).toHaveLength(2);
    for (const result of results) {
      if (result.status === "rejected") {
        expect(result.reason).toMatchObject({
          code: "GROUP_CART_FULL",
          status: 409,
        });
      }
    }
    // Refused lines leave nothing behind.
    expect(await lines()).toBe(100);

    // A full cart can still change the quantity of a line it holds.
    const line = await testApp.env.DB.prepare(
      "SELECT id FROM group_cart_items WHERE group_order_id = ? LIMIT 1",
    )
      .bind(groupOrderId)
      .first<{ id: string }>();
    const updated = await service.updateCartItem(groupOrderId, line!.id, {
      memberId: hostMemberId,
      quantity: 2,
    } as never);
    expect(updated.success).toBe(true);
  }, 60_000);
});
