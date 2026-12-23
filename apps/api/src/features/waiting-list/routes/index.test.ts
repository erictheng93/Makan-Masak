import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { D1EphemeralStore } from "../../../shared/utils/ephemeral-store";
import type { AuthUser } from "../../../middleware/auth";

const auth = vi.hoisted(() => {
  // Admins (role 0) carry no restaurant scope, matching AuthUser.restaurantId
  // being optional in production.
  const user: AuthUser = {
    id: "user-7",
    username: "owner",
    role: 1,
    restaurantId: "rest-1",
  };
  return {
    user,
    customer: undefined as undefined | { id: string },
  };
});

// The join limits count in a real store, rebuilt for each test.
const counters = vi.hoisted(() => ({ store: undefined as unknown }));
vi.mock("../../../shared/utils/ephemeral-store", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../shared/utils/ephemeral-store")
  >()),
  ephemeralStore: () => counters.store,
}));

function createCounterStore() {
  const sqlite = new Database(":memory:");
  for (const statement of readFileSync(
    fileURLToPath(
      new URL(
        "../../../../../../packages/database/migrations_fresh/0043_ephemeral_kv.sql",
        import.meta.url,
      ).href,
    ),
    "utf8",
  ).split("--> statement-breakpoint")) {
    sqlite.exec(statement);
  }
  return new D1EphemeralStore(
    drizzle(sqlite) as unknown as ConstructorParameters<
      typeof D1EphemeralStore
    >[0],
  );
}

vi.mock("../../../middleware/auth", () => ({
  optionalCanonicalCustomerAuthMiddleware: vi.fn(async (c, next) => {
    if (auth.customer) c.set("customer", auth.customer);
    await next();
  }),
  optionalAuth: vi.fn(async (c, next) => {
    if (c.req.header("x-test-staff")) c.set("user", auth.user);
    await next();
  }),
  authMiddleware: vi.fn(async (c, next) => {
    c.set("user", auth.user);
    await next();
  }),
  // Mirrors the real guard's role check so the route's role list is exercised.
  requireRole: vi.fn(
    (allowed: number[]) =>
      async (
        c: {
          get: (key: "user") => { role: number } | undefined;
          json: (body: unknown, status: number) => Response;
        },
        next: () => Promise<void>,
      ) => {
        const role = c.get("user")?.role;
        if (role === undefined || !allowed.includes(role)) {
          return c.json(
            { success: false, error: { code: "INSUFFICIENT_ROLE" } },
            403,
          );
        }
        await next();
      },
  ),
}));

// The real gate prefers the caller's own restaurant when it sees a user.
const gate = vi.hoisted(() => ({ users: [] as unknown[] }));
vi.mock("../../../middleware/moduleGate", () => ({
  moduleGate: vi.fn(
    () =>
      async (
        c: { get: (key: string) => unknown },
        next: () => Promise<void>,
      ) => {
        gate.users.push(c.get("user"));
        await next();
      },
  ),
}));

vi.mock("../../../middleware/rateLimit", () => ({
  strictRateLimit: vi.fn(async (_c, next) => next()),
}));

const serviceFns = vi.hoisted(() => ({
  joinWaitingList: vi.fn(),
  findActiveTicketByPhone: vi.fn(),
  listWaitingListHistoryByPhone: vi.fn(),
  getWaitingListEntryById: vi.fn(),
  getQueueStatus: vi.fn(),
  estimateWaitTime: vi.fn(),
  cancelWaiting: vi.fn(),
  confirmWaiting: vi.fn(),
  listWaitingList: vi.fn(),
  listAvailableTables: vi.fn(),
  callWaiting: vi.fn(),
  markSeated: vi.fn(),
  expireWaiting: vi.fn(),
  getWaitingStats: vi.fn(),
  batchCallNext: vi.fn(),
  drainBackgroundTasks: vi.fn(),
}));

vi.mock("@makanmasak/database", async (importOriginal) => ({
  ephemeralKv: (await importOriginal<typeof import("@makanmasak/database")>())
    .ephemeralKv,
  WaitingListService: class {
    joinWaitingList = serviceFns.joinWaitingList;
    findActiveTicketByPhone = serviceFns.findActiveTicketByPhone;
    listWaitingListHistoryByPhone = serviceFns.listWaitingListHistoryByPhone;
    getWaitingListEntryById = serviceFns.getWaitingListEntryById;
    getQueueStatus = serviceFns.getQueueStatus;
    estimateWaitTime = serviceFns.estimateWaitTime;
    cancelWaiting = serviceFns.cancelWaiting;
    confirmWaiting = serviceFns.confirmWaiting;
    listWaitingList = serviceFns.listWaitingList;
    listAvailableTables = serviceFns.listAvailableTables;
    callWaiting = serviceFns.callWaiting;
    markSeated = serviceFns.markSeated;
    expireWaiting = serviceFns.expireWaiting;
    getWaitingStats = serviceFns.getWaitingStats;
    batchCallNext = serviceFns.batchCallNext;
    drainBackgroundTasks = serviceFns.drainBackgroundTasks;
  },
}));

import routes from "./index";
import { ApiError } from "../../../shared/utils/api-error";

routes.onError((err, c) => {
  if (err instanceof ApiError) {
    return c.json(
      { success: false, error: { code: err.code, message: err.message } },
      err.status as 400 | 401 | 403 | 404 | 409,
    );
  }
  return c.json({ success: false, error: { message: String(err) } }, 500);
});

function request(
  path: string,
  method = "GET",
  body?: unknown,
  token?: string,
  extraHeaders: Record<string, string> = {},
) {
  return routes.request(
    path,
    {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "X-Waiting-Ticket-Token": token } : {}),
        ...extraHeaders,
      },
    },
    {
      JWT_SECRET: "test-waiting-secret-with-32-characters",
      DB: {
        prepare: () => ({
          bind: () => ({ first: async () => ({ verified: 1 }) }),
        }),
      },
      CACHE_KV: {},
    } as never,
  );
}

const entry = {
  id: "ticket-1",
  restaurantId: "rest-1",
  customerName: "Amy",
  customerPhone: "0912345678",
  partySize: 2,
  queueDisplay: "A001",
  status: "waiting",
};

beforeEach(() => {
  counters.store = createCounterStore();
  gate.users = [];
  vi.clearAllMocks();
  auth.user = {
    id: "user-7",
    username: "owner",
    role: 1,
    restaurantId: "rest-1",
  };
  auth.customer = undefined;

  serviceFns.joinWaitingList.mockResolvedValue(entry);
  serviceFns.findActiveTicketByPhone.mockResolvedValue(entry);
  serviceFns.listWaitingListHistoryByPhone.mockResolvedValue([entry]);
  serviceFns.getWaitingListEntryById.mockResolvedValue(entry);
  serviceFns.getQueueStatus.mockResolvedValue({ waiting: 3 });
  serviceFns.estimateWaitTime.mockResolvedValue({ estimatedMinutes: 20 });
  serviceFns.cancelWaiting.mockResolvedValue({ ...entry, status: "cancelled" });
  serviceFns.confirmWaiting.mockResolvedValue({
    ...entry,
    status: "confirmed",
  });
  serviceFns.listWaitingList.mockResolvedValue({ data: [entry], total: 1 });
  serviceFns.callWaiting.mockResolvedValue({ ...entry, status: "called" });
  serviceFns.markSeated.mockResolvedValue({ ...entry, status: "seated" });
  serviceFns.expireWaiting.mockResolvedValue({ ...entry, status: "expired" });
  serviceFns.getWaitingStats.mockResolvedValue({ total: 4 });
  serviceFns.batchCallNext.mockResolvedValue([
    { success: true, id: "ticket-1" },
  ]);
  serviceFns.drainBackgroundTasks.mockReturnValue([]);
});

describe("waiting list routes", () => {
  it("rejects phone-only reads and mutations and duplicate-join recovery", async () => {
    for (const path of [
      "/ticket-1",
      "/lookup?restaurantId=rest-1&phone=0912345678",
      "/history?restaurantId=rest-1&phone=0912345678",
    ]) {
      expect((await request(path)).status).toBe(403);
    }
    expect(
      (
        await request("/ticket-1", "DELETE", {
          customerPhone: entry.customerPhone,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request("/ticket-1/confirm", "POST", {
          customerPhone: entry.customerPhone,
        })
      ).status,
    ).toBe(403);
    serviceFns.joinWaitingList.mockResolvedValueOnce({
      ...entry,
      alreadyJoined: true,
    });
    expect((await request("/", "POST", entry)).status).toBe(403);
    expect(serviceFns.cancelWaiting).not.toHaveBeenCalled();
    expect(serviceFns.confirmWaiting).not.toHaveBeenCalled();
    expect(serviceFns.findActiveTicketByPhone).not.toHaveBeenCalled();
    expect(serviceFns.listWaitingListHistoryByPhone).not.toHaveBeenCalled();
  });

  it("joins the waiting list with optional customer identity", async () => {
    auth.customer = { id: "customer-1" };

    const response = await request("/", "POST", {
      restaurantId: "rest-1",
      customerName: "Amy",
      customerPhone: "0912345678",
      partySize: 2,
    });

    expect(response.status).toBe(201);
    expect(serviceFns.joinWaitingList).toHaveBeenCalledWith(
      {
        restaurantId: "rest-1",
        customerName: "Amy",
        customerPhone: "0912345678",
        partySize: 2,
        customerId: "customer-1",
      },
      { maySendSms: expect.any(Function) },
    );

    const invalid = await request("/", "POST", {
      restaurantId: "rest-1",
      customerName: "Amy",
    });
    expect(invalid.status).toBe(400);
  });

  it("looks up tickets after verified phone recovery", async () => {
    auth.customer = { id: "customer-1" };
    let response = await request(
      "/lookup?restaurantId=rest-1&phone=0912-345-678",
    );

    expect(response.status).toBe(200);
    expect(serviceFns.findActiveTicketByPhone).toHaveBeenCalledWith(
      "rest-1",
      "0912345678",
    );

    response = await request("/lookup?restaurantId=rest-1&phone=123");
    expect(response.status).toBe(400);

    serviceFns.findActiveTicketByPhone.mockResolvedValueOnce(null);
    response = await request("/lookup?restaurantId=rest-1&phone=0912345678");
    expect(response.status).toBe(404);
  });

  it("returns owner ticket history and detail, public queue status and wait estimates", async () => {
    auth.customer = { id: "customer-1" };
    let response = await request(
      "/history?restaurantId=rest-1&phone=0912 345 678&limit=5",
    );

    expect(response.status).toBe(200);
    expect(serviceFns.listWaitingListHistoryByPhone).toHaveBeenCalledWith(
      "rest-1",
      "0912345678",
      5,
    );

    response = await request("/ticket-1");
    expect(response.status).toBe(200);
    expect(serviceFns.getWaitingListEntryById).toHaveBeenCalledWith("ticket-1");

    response = await request("/queue-status/rest-1");
    expect(response.status).toBe(200);
    expect(serviceFns.getQueueStatus).toHaveBeenCalledWith("rest-1");

    response = await request("/estimate-wait/rest-1?partySize=4");
    expect(response.status).toBe(200);
    expect(serviceFns.estimateWaitTime).toHaveBeenCalledWith({
      restaurantId: "rest-1",
      partySize: 4,
    });

    serviceFns.getWaitingListEntryById.mockResolvedValueOnce(null);
    response = await request("/missing");
    expect(response.status).toBe(404);
  });

  it("cancels and confirms tickets with a scoped guest capability", async () => {
    const joined = await request("/", "POST", entry);
    const joinedBody = (await joined.json()) as {
      data: { waitingToken: string };
    };
    const token = joinedBody.data.waitingToken;
    let response = await request(
      "/ticket-1",
      "DELETE",
      {
        customerPhone: "0912345678",
      },
      token,
    );

    expect(response.status).toBe(200);
    expect(serviceFns.cancelWaiting).toHaveBeenCalledWith("ticket-1");

    response = await request(
      "/ticket-1/confirm",
      "POST",
      {
        customerPhone: "0912345678",
      },
      token,
    );
    expect(response.status).toBe(200);
    expect(serviceFns.confirmWaiting).toHaveBeenCalledWith("ticket-1");

    serviceFns.getWaitingListEntryById.mockResolvedValueOnce({
      ...entry,
      customerPhone: "0999999999",
    });
    response = await request("/ticket-1/confirm", "POST", {
      customerPhone: "0912345678",
    });
    expect(response.status).toBe(403);
    expect(serviceFns.confirmWaiting).toHaveBeenCalledTimes(1);
  });

  it("lists protected waiting entries with role-scoped filters", async () => {
    let response = await request("/?status=waiting&page=2&limit=10");

    expect(response.status).toBe(200);
    expect(serviceFns.listWaitingList).toHaveBeenCalledWith({
      restaurantId: "rest-1",
      status: "waiting",
      customerPhone: undefined,
      date: undefined,
      page: 2,
      limit: 10,
    });

    // An owner cannot widen the list to another shop through the query.
    response = await request("/?restaurantId=rest-2");
    expect(serviceFns.listWaitingList).toHaveBeenLastCalledWith(
      expect.objectContaining({ restaurantId: "rest-1" }),
    );

    auth.user = { id: "user-1", username: "admin", role: 0 };
    response = await request("/?restaurantId=rest-2");

    expect(response.status).toBe(200);
    expect(serviceFns.listWaitingList).toHaveBeenLastCalledWith(
      expect.objectContaining({ restaurantId: "rest-2" }),
    );
  });

  it.each([2, 5])(
    "rejects role %i from every staff queue route",
    async (role) => {
      auth.user = { ...auth.user, role };

      const responses = await Promise.all([
        request("/"),
        request("/ticket-1/call", "POST", { tableId: "table-1" }),
        request("/ticket-1/seat", "POST"),
        request("/ticket-1/expire", "POST"),
        request("/batch-call", "POST", { count: 2 }),
      ]);

      expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
      expect(serviceFns.listWaitingList).not.toHaveBeenCalled();
      expect(serviceFns.callWaiting).not.toHaveBeenCalled();
      expect(serviceFns.markSeated).not.toHaveBeenCalled();
      expect(serviceFns.expireWaiting).not.toHaveBeenCalled();
      expect(serviceFns.batchCallNext).not.toHaveBeenCalled();
    },
  );

  it.each([2, 3, 4, 5])("rejects role %i from queue stats", async (role) => {
    auth.user = { ...auth.user, role };

    const response = await request("/stats/rest-1");

    expect(response.status).toBe(403);
    expect(serviceFns.getWaitingStats).not.toHaveBeenCalled();
  });

  it.each(["called", "confirmed", "seated", "cancelled", "expired", "no_show"])(
    "rejects table lookup for a %s ticket",
    async (status) => {
      serviceFns.getWaitingListEntryById.mockResolvedValueOnce({
        ...entry,
        status,
      });
      const response = await request("/ticket-1/tables");
      expect(response.status).toBe(409);
      expect(serviceFns.listAvailableTables).not.toHaveBeenCalled();
    },
  );

  it("looks up tables using the authorized ticket's shop and size", async () => {
    serviceFns.listAvailableTables.mockResolvedValue([
      { id: 2, table_number: "B", capacity: 4 },
    ]);
    const result = await request("/ticket-1/tables");
    expect(await result.json()).toEqual({
      success: true,
      data: [{ id: 2, number: "B", capacity: 4 }],
    });
    expect(serviceFns.listAvailableTables).toHaveBeenCalledWith("rest-1", 2);
  });

  it("calls, seats, and expires entries after restaurant access checks", async () => {
    let response = await request("/ticket-1/call", "POST", {
      tableId: "table-1",
    });

    expect(response.status).toBe(200);
    expect(serviceFns.callWaiting).toHaveBeenCalledWith("ticket-1", {
      tableId: "table-1",
    });

    response = await request("/ticket-1/seat", "POST");
    expect(response.status).toBe(200);
    expect(serviceFns.markSeated).toHaveBeenCalledWith("ticket-1");

    response = await request("/ticket-1/expire", "POST");
    expect(response.status).toBe(200);
    expect(serviceFns.expireWaiting).toHaveBeenCalledWith("ticket-1");

    serviceFns.getWaitingListEntryById.mockResolvedValueOnce({
      ...entry,
      restaurantId: "other",
    });
    response = await request("/ticket-1/call", "POST", {
      tableId: "table-1",
    });
    expect(response.status).toBe(403);
    expect(serviceFns.callWaiting).toHaveBeenCalledTimes(1);

    response = await request("/ticket-1/call", "POST", {});
    expect(response.status).toBe(400);
  });

  it("returns waiting stats with owner restaurant checks", async () => {
    let response = await request("/stats/rest-1?date=2026-06-07");

    expect(response.status).toBe(200);
    expect(serviceFns.getWaitingStats).toHaveBeenCalledWith(
      "rest-1",
      "2026-06-07",
    );

    response = await request("/stats/other");
    expect(response.status).toBe(403);
    expect(serviceFns.getWaitingStats).toHaveBeenCalledTimes(1);
  });

  it("batch-calls next entries using admin or owner target restaurants", async () => {
    let response = await request("/batch-call", "POST", {
      count: 2,
    });

    expect(response.status).toBe(200);
    expect(serviceFns.batchCallNext).toHaveBeenCalledWith("rest-1", 2);

    // An owner's body restaurantId is ignored in favour of their own shop.
    response = await request("/batch-call", "POST", {
      restaurantId: "rest-2",
      count: 1,
    });
    expect(serviceFns.batchCallNext).toHaveBeenLastCalledWith("rest-1", 1);

    auth.user = { id: "user-1", username: "admin", role: 0 };
    response = await request("/batch-call", "POST", {
      restaurantId: "rest-2",
      count: 3,
    });

    expect(response.status).toBe(200);
    expect(serviceFns.batchCallNext).toHaveBeenLastCalledWith("rest-2", 3);

    response = await request("/batch-call", "POST", {});
    expect(response.status).toBe(400);
  });
});

describe("waiting list join limits", () => {
  const join = (
    phone: string,
    headers: Record<string, string> = {},
    restaurantId = "rest-1",
  ) =>
    request(
      "/",
      "POST",
      {
        restaurantId,
        customerName: "A",
        customerPhone: phone,
        partySize: 2,
      },
      undefined,
      headers,
    );
  const ip = { "CF-Connecting-IP": "203.0.113.10" };
  const phone = (i: number) => `09${String(i).padStart(8, "0")}`;

  /** Asks what the service asks just before it texts the joiner. */
  const askToText = () =>
    Promise.all(
      serviceFns.joinWaitingList.mock.calls.map(([, options]) =>
        options.maySendSms(),
      ),
    );

  it("texts one number 5 times a day across restaurants but never refuses the join", async () => {
    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        join(i % 2 ? "0912-345-678" : "0912345678", {}, `rest-${i}`),
      ),
    );

    expect(responses.every((r) => r.status === 201)).toBe(true);
    expect((await askToText()).filter(Boolean)).toHaveLength(5);
  });

  it("stops texting for a restaurant after 500 a day", async () => {
    await join("0912345678");
    const [, options] = serviceFns.joinWaitingList.mock.calls[0];
    const store = counters.store as D1EphemeralStore;
    const day = Math.floor(Date.now() / 86_400_000);
    await store.put(`waiting_sms_shop:rest-1:${day}`, "499", {
      expirationTtl: 60,
    });

    expect(await options.maySendSms()).toBe(true);
    expect(await options.maySendSms()).toBe(false);
  });

  it("counts an IPv6 /64 as one address", async () => {
    const responses = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        join(phone(i), {
          "CF-Connecting-IP": i % 2 ? `2001:DB8::${i}` : `2001:db8:0:0:${i}::1`,
        }),
      ),
    );
    expect(responses.filter((r) => r.status === 201)).toHaveLength(20);
    const refused = responses.find((r) => r.status === 429)!;
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(await refused.json()).toMatchObject({
      success: false,
      error: { code: "WAITING_LIST_RATE_LIMITED" },
    });

    const elsewhere = await join(phone(99), {
      "CF-Connecting-IP": "2001:db8:0:1::1",
    });
    expect(elsewhere.status).toBe(201);
  });

  it("gates on the shop being joined, not the staff caller's own", async () => {
    await join("0912345678", { "x-test-staff": "1" }, "rest-2");
    expect(gate.users).toEqual([undefined]);
  });

  it("lets one address join 20 times an hour", async () => {
    const responses = await Promise.all(
      Array.from({ length: 25 }, (_, i) => join(phone(i), ip)),
    );

    expect(responses.filter((r) => r.status === 201)).toHaveLength(20);
    expect(serviceFns.joinWaitingList).toHaveBeenCalledTimes(20);
  });

  it("does not hold that restaurant's staff to the address limit", async () => {
    for (let i = 0; i < 25; i++) {
      const response = await join(phone(i), { ...ip, "x-test-staff": "1" });
      expect(response.status).toBe(201);
    }

    // Another shop's staff account is an ordinary caller here.
    const other = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        join(phone(100 + i), { ...ip, "x-test-staff": "1" }, "rest-2"),
      ),
    );
    expect(other.filter((r) => r.status === 201)).toHaveLength(20);
  });
});
