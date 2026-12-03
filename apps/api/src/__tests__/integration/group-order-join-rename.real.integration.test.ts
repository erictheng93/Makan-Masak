import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";
import { GroupOrdersService } from "../../features/group-orders/services/GroupOrdersService";

const CSRF_TOKEN = "c".repeat(64);

/**
 * Scanning a group invite joins under an automatic name, so a member renaming
 * themselves is part of joining. These go through the real routes and D1.
 */
describe("group order join preview and member rename", () => {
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

  function call(method: string, path: string, body?: unknown) {
    return testApp.app.fetch(
      new Request(`https://test/api/v1/orders/group${path}`, {
        method,
        headers: {
          "content-type": "application/json",
          host: "test",
          origin: "https://test",
          "x-csrf-token": CSRF_TOKEN,
          cookie: `csrf_token=${CSRF_TOKEN}`,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      testApp.env,
    );
  }

  async function groupWithTwoMembers() {
    const restaurant = await seed.restaurant();
    const created = await new GroupOrdersService(
      testApp.env.DB,
      testApp.env.CACHE_KV,
    ).createGroupOrder(
      { restaurantId: String(restaurant.id), hostName: "Alex" } as never,
      null,
    );
    if (!created.data) throw new Error(created.error);
    const { groupOrderId, shareCode } = created.data;

    const join = async (memberName: string) => {
      const res = await call("POST", `/join/${shareCode}`, { memberName });
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        data: { member: { id: string }; memberToken: string };
      };
      return { id: json.data.member.id, token: json.data.memberToken };
    };

    return {
      groupOrderId,
      shareCode,
      sam: await join("成員 2"),
      kim: await join("成員 3"),
    };
  }

  it("previews tableId so a returning device can route back in", async () => {
    const { shareCode } = await groupWithTwoMembers();

    const res = await call("GET", `/join/${shareCode}`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: Record<string, unknown> };
    expect(json.data).toEqual(
      expect.objectContaining({ tableId: null, memberCount: 3 }),
    );
  });

  it("lists a member in the summary right after they join, even when it was cached before", async () => {
    const restaurant = await seed.restaurant();
    const service = new GroupOrdersService(
      testApp.env.DB,
      testApp.env.CACHE_KV,
    );
    const created = await service.createGroupOrder(
      { restaurantId: String(restaurant.id), hostName: "Alex" } as never,
      null,
    );
    if (!created.data) throw new Error(created.error);
    const { groupOrderId, shareCode } = created.data;
    // The host's page reads (and caches) the summary before anyone joins.
    await call("GET", `/${groupOrderId}`);

    const res = await call("POST", `/join/${shareCode}`, { memberName: "Sam" });
    const joined = (await res.json()) as { data: { member: { id: string } } };

    const summary = await call("GET", `/${groupOrderId}`);
    const json = (await summary.json()) as {
      data: { members: Array<{ id: string }> };
    };
    expect(json.data.members.map((m) => m.id)).toContain(joined.data.member.id);
  });

  it("tags a name clash on join so scan-to-join can retry the next number", async () => {
    const { shareCode } = await groupWithTwoMembers();

    const res = await call("POST", `/join/${shareCode}`, {
      memberName: "成員 3",
    });
    expect(res.status).toBe(409);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("GROUP_MEMBER_NAME_TAKEN");
  });

  it("lets a member rename themselves and shows it in the summary", async () => {
    const { groupOrderId, sam } = await groupWithTwoMembers();

    const res = await call("PUT", `/${groupOrderId}/members/${sam.id}`, {
      memberName: "  Sam  ",
      memberToken: sam.token,
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { memberName: string } };
    expect(json.data.memberName).toBe("Sam");

    const summary = await new GroupOrdersService(
      testApp.env.DB,
      testApp.env.CACHE_KV,
    ).getGroupOrder(groupOrderId);
    expect(JSON.stringify(summary)).toContain('"Sam"');
  });

  it("refuses renaming someone else, even with a valid member token", async () => {
    const { groupOrderId, sam, kim } = await groupWithTwoMembers();

    const res = await call("PUT", `/${groupOrderId}/members/${sam.id}`, {
      memberName: "Hijacked",
      memberToken: kim.token,
    });
    expect(res.status).toBe(403);
  });

  it("refuses a name another member already uses", async () => {
    const { groupOrderId, sam } = await groupWithTwoMembers();

    const res = await call("PUT", `/${groupOrderId}/members/${sam.id}`, {
      memberName: "成員 3",
      memberToken: sam.token,
    });
    expect(res.status).toBe(409);
    const json = (await res.json()) as { error: { code: string } };
    expect(json.error.code).toBe("GROUP_MEMBER_NAME_TAKEN");
  });

  it("lets only one of two concurrent renames take the same name", async () => {
    const { groupOrderId, sam, kim } = await groupWithTwoMembers();

    const results = await Promise.all(
      [sam, kim].map((m) =>
        call("PUT", `/${groupOrderId}/members/${m.id}`, {
          memberName: "Jo",
          memberToken: m.token,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);

    const rows = await testApp.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM group_members WHERE group_order_id = ? AND name = 'Jo'",
    )
      .bind(groupOrderId)
      .first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });

  it("lets only one of two concurrent joins take the same name", async () => {
    const { shareCode } = await groupWithTwoMembers();

    const results = await Promise.all(
      [0, 1].map(() =>
        call("POST", `/join/${shareCode}`, { memberName: "Jo" }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("does not let concurrent joins push a group past its member cap", async () => {
    const restaurant = await seed.restaurant();
    const created = await new GroupOrdersService(
      testApp.env.DB,
      testApp.env.CACHE_KV,
    ).createGroupOrder(
      {
        restaurantId: String(restaurant.id),
        hostName: "Alex",
        maxMembers: 2,
      } as never,
      null,
    );
    if (!created.data) throw new Error(created.error);
    const { groupOrderId, shareCode } = created.data;

    const results = await Promise.all(
      ["Sam", "Kim"].map((memberName) =>
        call("POST", `/join/${shareCode}`, { memberName }),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);

    const rows = await testApp.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM group_members WHERE group_order_id = ? AND left_at_ms IS NULL",
    )
      .bind(groupOrderId)
      .first<{ n: number }>();
    expect(rows?.n).toBe(2);
  });

  describe("member session check", () => {
    it("reports a live credential as active", async () => {
      const { groupOrderId, sam } = await groupWithTwoMembers();

      const res = await call(
        "POST",
        `/${groupOrderId}/members/${sam.id}/session`,
        {
          memberToken: sam.token,
        },
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as { data: { active: boolean } };
      expect(json.data.active).toBe(true);
    });

    it("reports another member's token as inactive, not as an error", async () => {
      const { groupOrderId, sam, kim } = await groupWithTwoMembers();

      const res = await call(
        "POST",
        `/${groupOrderId}/members/${sam.id}/session`,
        {
          memberToken: kim.token,
        },
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as { data: { active: boolean } };
      expect(json.data.active).toBe(false);
    });

    it("refuses a request without a token", async () => {
      const { groupOrderId, sam } = await groupWithTwoMembers();

      const res = await call(
        "POST",
        `/${groupOrderId}/members/${sam.id}/session`,
        {},
      );
      expect(res.status).toBe(403);
    });
  });

  describe("host removing a member", () => {
    async function groupWithHostAndOrder() {
      const restaurant = await seed.restaurant();
      const item = await seed.menuItem(restaurant.id, {
        name: "滷肉飯",
        isAvailable: true,
        priceCents: 10000,
      });
      const service = new GroupOrdersService(
        testApp.env.DB,
        testApp.env.CACHE_KV,
      );
      const created = await service.createGroupOrder(
        { restaurantId: String(restaurant.id), hostName: "Alex" } as never,
        null,
      );
      if (!created.data) throw new Error(created.error);
      const { groupOrderId, shareCode, memberToken: hostToken } = created.data;
      const hostId = created.data.host.id;

      const join = async (memberName: string) => {
        const res = await call("POST", `/join/${shareCode}`, { memberName });
        const json = (await res.json()) as {
          data: { member: { id: string }; memberToken: string };
        };
        return { id: json.data.member.id, token: json.data.memberToken };
      };
      const sam = await join("Sam");
      const kim = await join("Kim");
      await service.addCartItem(groupOrderId, {
        memberId: sam.id,
        menuItemId: Number(item.id),
        quantity: 1,
      } as never);

      return { service, groupOrderId, hostId, hostToken, sam, kim };
    }

    it("removes the member and their dishes, and their token stops working", async () => {
      const { service, groupOrderId, hostToken, sam } =
        await groupWithHostAndOrder();

      const res = await call("POST", `/${groupOrderId}/leave/${sam.id}`, {
        memberToken: hostToken,
      });
      expect(res.status).toBe(200);

      const summary = (await service.getGroupOrder(groupOrderId)) as {
        members: Array<{ id: string }>;
        cartItems: unknown[];
      };
      expect(summary.members.map((m) => m.id)).not.toContain(sam.id);
      expect(summary.cartItems).toHaveLength(0);

      const rename = await call("PUT", `/${groupOrderId}/members/${sam.id}`, {
        memberName: "Back",
        memberToken: sam.token,
      });
      expect(rename.status).toBe(403);

      const session = await call(
        "POST",
        `/${groupOrderId}/members/${sam.id}/session`,
        { memberToken: sam.token },
      );
      const json = (await session.json()) as { data: { active: boolean } };
      expect(json.data.active).toBe(false);
    });

    it("refuses a member removing someone else", async () => {
      const { groupOrderId, sam, kim } = await groupWithHostAndOrder();

      const res = await call("POST", `/${groupOrderId}/leave/${sam.id}`, {
        memberToken: kim.token,
      });
      expect(res.status).toBe(403);
    });

    it("refuses removing the host while others are still in", async () => {
      const { groupOrderId, hostId, hostToken } = await groupWithHostAndOrder();

      const res = await call("POST", `/${groupOrderId}/leave/${hostId}`, {
        memberToken: hostToken,
      });
      expect(res.status).toBe(400);
    });
  });

  it("keeps your own name when you resubmit it unchanged", async () => {
    const { groupOrderId, sam } = await groupWithTwoMembers();

    const res = await call("PUT", `/${groupOrderId}/members/${sam.id}`, {
      memberName: "成員 2",
      memberToken: sam.token,
    });
    expect(res.status).toBe(200);
  });
});
