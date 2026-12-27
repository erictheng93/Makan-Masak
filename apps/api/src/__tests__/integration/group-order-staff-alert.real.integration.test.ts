/**
 * A group order reaches the shop like any other order: staff hear about it, and
 * a shop that accepts orders automatically gets it straight in the kitchen.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import { GroupOrdersService } from "../../features/group-orders/services/GroupOrdersService";
import { sweepExpiringGroupOrders } from "../../workers/group-order-expiry";

let testApp: RealIntegrationTestApp;
let seed: ReturnType<typeof buildSeedHelpers>;
let events: {
  room: string;
  type: string;
  status?: string;
  dishes?: string[];
}[];

beforeAll(async () => {
  testApp = await createRealIntegrationTestApp();
  seed = buildSeedHelpers(testApp.testDb);
  testApp.env.REALTIME_SESSION = {
    idFromName: (room: string) => room,
    get: (room: string) => ({
      fetch: async (_url: string, init: RequestInit) => {
        const { type, data } = JSON.parse(String(init.body));
        events.push({
          room: room.split(":")[0],
          type,
          status: data.status,
          dishes: data.items?.map(
            (item: { menuItemName: string }) => item.menuItemName,
          ),
        });
        return Response.json({ success: true, recipientCount: 1 });
      },
    }),
  } as unknown as DurableObjectNamespace;
});

afterAll(async () => {
  await testApp?.dispose();
});

beforeEach(async () => {
  await testApp.testDb.truncateAll();
  events = [];
});

async function groupWithOneDish(autoAcceptOrders: boolean) {
  const restaurant = await seed.restaurant();
  await testApp.env.DB.prepare(
    "UPDATE restaurants SET settings = ? WHERE id = ?",
  )
    .bind(JSON.stringify({ currency: "TWD", autoAcceptOrders }), restaurant.id)
    .run();
  const rice = await seed.menuItem(restaurant.id, {
    name: "Rice",
    priceCents: 10000,
  });
  const service = new GroupOrdersService(testApp.env.DB, testApp.env.CACHE_KV);
  const { data, error } = await service.createGroupOrder(
    { restaurantId: String(restaurant.id), hostName: "Alex" } as never,
    null,
  );
  if (!data) throw new Error(error);
  await service.addCartItem(data.groupOrderId, {
    memberId: data.host.id,
    menuItemId: rice.id,
    quantity: 1,
  });
  return data;
}

type Group = Awaited<ReturnType<typeof groupWithOneDish>>;

const hostSends = async ({ groupOrderId, ...group }: Group) => {
  const response = await testApp.app.fetch(
    new Request(`http://localhost/api/v1/orders/group/${groupOrderId}/lock`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberToken: group.memberToken }),
    }),
  );
  expect(response.status).toBe(200);
};

const timeRunsOut = async ({ groupOrderId }: Group) => {
  await testApp.env.DB.prepare(
    "UPDATE group_orders SET expires_at_ms = ?, settings = json_set(settings, '$.autoSubmitOnExpiry', json('true')) WHERE id = ?",
  )
    .bind(Date.now() - 1000, groupOrderId)
    .run();
  expect(await sweepExpiringGroupOrders(testApp.env)).toMatchObject({
    finalized: 1,
    errors: [],
  });
};

const orderStatus = () =>
  testApp.env.DB.prepare("SELECT status FROM orders").first("status");

describe.each([
  ["the host sends it", hostSends],
  ["its time runs out", timeRunsOut],
])("a group order when %s", (_when, send) => {
  it("goes straight to the kitchen of a shop that accepts automatically", async () => {
    await send(await groupWithOneDish(true));

    expect(await orderStatus()).toBe("confirmed");
    for (const room of ["admin", "kitchen"]) {
      expect(events).toContainEqual({
        room,
        type: "new_order",
        status: "confirmed",
        // The kitchen draws its card from this event alone.
        dishes: ["Rice"],
      });
    }
  }, 60_000);

  it("alerts the staff of a shop that confirms by hand, and waits", async () => {
    await send(await groupWithOneDish(false));

    expect(await orderStatus()).toBe("pending");
    expect(events).toContainEqual({
      room: "admin",
      type: "new_order",
      status: "pending",
      dishes: ["Rice"],
    });
  }, 60_000);
});
