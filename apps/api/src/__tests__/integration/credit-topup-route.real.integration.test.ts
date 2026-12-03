import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  createTestDatabase,
  type TestDatabase,
} from "@makanmasak/database/testing";
import { creditLedgerEntries } from "@makanmasak/database";
import { eq } from "drizzle-orm";
import type { Env } from "../../types/env";
import { CreditService } from "../../features/credits/services/CreditService";

// The caller's role comes from an x-test-role header (admin by default), and
// requireRole enforces the list the route passes it, so the route's real
// ADMIN_ONLY gate stays in force instead of being mocked open.
vi.mock("../../middleware/auth", () => ({
  authMiddleware: vi.fn(
    async (
      c: {
        req: { header: (name: string) => string | undefined };
        set: (key: string, value: unknown) => void;
      },
      next: () => Promise<void>,
    ) => {
      const role = Number(c.req.header("x-test-role") ?? "0");
      c.set("user", { id: `user-role-${role}`, role, restaurantId: null });
      await next();
    },
  ),
  requireRole: vi.fn(
    (allowed: number[]) =>
      async (
        c: {
          get: (key: string) => { role: number } | undefined;
          json: (body: unknown, status: number) => Response;
        },
        next: () => Promise<void>,
      ) => {
        const role = c.get("user")?.role;
        if (role === undefined || !allowed.includes(role)) {
          return c.json(
            {
              success: false,
              error: { code: "INSUFFICIENT_ROLE", message: "forbidden" },
            },
            403,
          );
        }
        await next();
      },
  ),
}));

import routes from "../../features/credits/routes";

let testDb: TestDatabase;

function env(): Env {
  return {
    DB: testDb.bindings.DB,
    CACHE_KV: testDb.bindings.CACHE_KV,
  } as Env;
}

function topup(publicId: string, idempotencyKey: string, role = 0) {
  return routes.request(
    `/cards/${publicId}/topup`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
        "x-test-role": String(role),
      },
      body: JSON.stringify({ amountCents: 1500, currency: "TWD" }),
    },
    env(),
  );
}

routes.onError((error, c) =>
  c.json(
    {
      success: false,
      error: {
        message: error instanceof Error ? error.message : String(error),
      },
    },
    500,
  ),
);

beforeAll(async () => {
  testDb = await createTestDatabase();
});

afterAll(async () => {
  await testDb.dispose();
});

beforeEach(async () => {
  await testDb.truncateAll();
});

describe("credit topup route — retry after transient failure", () => {
  it("releases a 500 reservation and credits one movement on same-key retry", async () => {
    const service = new CreditService(env());
    const card = await service.issueCard({ currency: "TWD" });
    const idempotencyKey = "topup-route-transient-retry";

    await testDb.db
      .prepare(
        `CREATE TRIGGER poison_route_topup_ledger
           BEFORE INSERT ON credit_ledger_entries
           WHEN NEW.idempotency_key = '${idempotencyKey}'
           BEGIN SELECT RAISE(ABORT, 'temporary topup ledger failure'); END`,
      )
      .run();

    let first: Response;
    try {
      first = await topup(card.publicId, idempotencyKey);
    } finally {
      await testDb.db.prepare("DROP TRIGGER poison_route_topup_ledger").run();
    }

    expect(first.status).toBe(500);
    expect((await service.getBalance(card.publicId)).balanceCents).toBe(0);

    const second = await topup(card.publicId, idempotencyKey);
    expect(second.status).toBe(200);
    expect(second.headers.get("X-Idempotent-Replay")).toBeNull();

    const replay = await topup(card.publicId, idempotencyKey);
    expect(replay.status).toBe(200);
    expect(replay.headers.get("X-Idempotent-Replay")).toBe("true");
    expect((await service.getBalance(card.publicId)).balanceCents).toBe(1500);

    const topups = (
      await testDb.drizzle
        .select()
        .from(creditLedgerEntries)
        .where(eq(creditLedgerEntries.accountId, card.accountId))
        .all()
    ).filter((entry) => entry.entryType === "topup");
    expect(topups).toHaveLength(1);
    expect(topups[0]).toMatchObject({
      amountCents: 1500,
      balanceAfterCents: 1500,
      idempotencyKey,
    });
  });

  it.each([1, 2, 3, 4, 5])(
    "refuses a role-%i caller and moves no money",
    async (role) => {
      const service = new CreditService(env());
      const card = await service.issueCard({ currency: "TWD" });

      const res = await topup(card.publicId, `topup-role-${role}`, role);

      expect(res.status).toBe(403);
      expect((await service.getBalance(card.publicId)).balanceCents).toBe(0);
      const ledger = await testDb.drizzle
        .select()
        .from(creditLedgerEntries)
        .where(eq(creditLedgerEntries.accountId, card.accountId))
        .all();
      expect(ledger.filter((e) => e.entryType === "topup")).toHaveLength(0);
    },
  );
});
