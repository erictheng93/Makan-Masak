import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { orders, WaitingListService } from "@makanmasak/database";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers, type SeedHelpers } from "./helpers/seed-helper";

/**
 * Cancelling a ticket cancels an unpaid pre-order but leaves a paid one for
 * staff to refund. The ticket has to say so, or nobody knows the money is held.
 */
describe("Waiting ticket with a pre-order - real integration", () => {
  let testApp: RealIntegrationTestApp;
  let seed: SeedHelpers;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  });
  afterAll(() => testApp.dispose());
  beforeEach(() => testApp.testDb.truncateAll());

  it.each([
    ["completed", true, "pending"],
    ["pending", false, "cancelled"],
  ])(
    "payment %s: flagged %s, order ends %s",
    async (paymentStatus, flagged, orderStatus) => {
      const restaurantId = String((await seed.restaurant()).id);
      const service = new WaitingListService(testApp.env.DB, testApp.env);
      const ticket = await service.joinWaitingList({
        restaurantId,
        customerName: "Diner",
        customerPhone: "0912345678",
        partySize: 2,
      });
      const order = await seed.order(restaurantId, { status: "pending" });
      await testApp.testDb.drizzle
        .update(orders)
        .set({ waitingListId: ticket.id, paymentStatus });

      const listed = await service.listWaitingList({ restaurantId });
      expect(listed.data.map((entry) => entry.hasPaidPreOrder)).toEqual([
        flagged,
      ]);
      const found = await service.findActiveTicketByPhone(
        restaurantId,
        "0912345678",
      );
      expect(found?.hasPaidPreOrder).toBe(flagged);

      expect(await service.cancelWaiting(ticket.id)).toMatchObject({
        status: "cancelled",
        hasPaidPreOrder: flagged,
      });
      expect(
        await testApp.env.DB.prepare("SELECT status FROM orders WHERE id = ?")
          .bind(String(order.id))
          .first(),
      ).toEqual({ status: orderStatus });
    },
  );
});
