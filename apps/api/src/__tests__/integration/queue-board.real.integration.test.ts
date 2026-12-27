import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { tables, WaitingListService } from "@makanmasak/database";
import { UnifiedQueueService } from "../../features/queue/services/UnifiedQueueService";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers, type SeedHelpers } from "./helpers/seed-helper";

describe("Queue board - real integration", () => {
  let testApp: RealIntegrationTestApp;
  let seed: SeedHelpers;
  let restaurantId: string;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  });
  afterAll(() => testApp.dispose());
  beforeEach(async () => {
    await testApp.testDb.truncateAll();
    restaurantId = String((await seed.restaurant()).id);
  });

  const join = async (count: number) => {
    const service = new WaitingListService(testApp.env.DB, testApp.env);
    for (let i = 0; i < count; i++)
      await service.joinWaitingList({
        restaurantId,
        customerName: `Party ${i}`,
        customerPhone: `09123456${String(i).padStart(2, "0")}`,
        partySize: 2,
      });
    return service;
  };

  it("keeps a called party on the board until it is seated", async () => {
    await testApp.testDb.drizzle
      .insert(tables)
      .values({ restaurantId, number: "A1", capacity: 2, qrCode: "a1" });
    await join(2);
    const queue = new UnifiedQueueService(testApp.env);
    const board = async () =>
      (await queue.getCurrentQueue(restaurantId)).data?.map((entry) => [
        entry.customerName,
        entry.status,
        entry.table?.number,
      ]);

    const called = await queue.callNext(restaurantId, { restaurantId });
    expect(called).toMatchObject({ success: true });
    expect(await board()).toEqual([
      ["Party 1", "waiting", null],
      ["Party 0", "called", "A1"],
    ]);

    await queue.seatCustomer(called.data!.queueId);
    expect(await board()).toEqual([["Party 1", "waiting", null]]);
  });

  it("reads a long list with as many queries as a short one", async () => {
    const service = await join(2);
    const { db } = service as unknown as {
      db: Record<"get" | "all", () => unknown>;
    };
    const calls = [vi.spyOn(db, "get"), vi.spyOn(db, "all")];
    const read = async () => {
      calls.forEach((spy) => spy.mockClear());
      const { data } = await service.listWaitingList({ restaurantId });
      return {
        ahead: data.map((entry) => entry.partiesAhead),
        queries: calls.flatMap((spy) => spy.mock.calls).length,
      };
    };

    await read(); // the shop's timezone is looked up once
    const short = await read();
    await join(6); // the first two already hold a ticket
    const long = await read();

    expect(short.ahead).toEqual([0, 1]);
    expect(long.ahead).toEqual([0, 1, 2, 3, 4, 5]);
    expect(short.queries).toBeGreaterThan(0);
    expect(long.queries).toBe(short.queries);
  });
});
