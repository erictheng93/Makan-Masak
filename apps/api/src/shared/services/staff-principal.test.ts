import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../utils/api-error";
import {
  resolveStaffPrincipal,
  toStaffPrincipalLookupInput,
  type StaffPrincipalRow,
} from "./staff-principal";

function createDb(rows: Array<StaffPrincipalRow | null>) {
  const bind = vi.fn((..._bindings: unknown[]) => ({
    first: vi.fn(async () => rows.shift() ?? null),
  }));
  const prepare = vi.fn((_sql: string) => ({ bind }));
  const db = { prepare } as unknown as D1Database;
  return Object.assign(db, { bind, prepare });
}

describe("staff principal resolver", () => {
  it("normalizes UUID staff principal ids", () => {
    expect(
      toStaffPrincipalLookupInput(" 018f0000-0000-7000-8000-000000000777 "),
    ).toEqual({ userId: "018f0000-0000-7000-8000-000000000777" });
  });

  it.each([
    "",
    0,
    "owner@example.test",
    "018f0000-0000-4000-8000-000000000777",
  ])(
    "rejects invalid staff principal %j before querying",
    async (identifier) => {
      const db = createDb([]);
      await expect(resolveStaffPrincipal(db, identifier)).rejects.toMatchObject(
        {
          code: "STAFF_PRINCIPAL_INVALID",
          status: 400,
        },
      );
      expect(db.prepare).not.toHaveBeenCalled();
    },
  );

  it("resolves active UUID users", async () => {
    const userId = "018f0000-0000-7000-8000-000000000777";
    const db = createDb([
      {
        id: userId,
        username: "owner",
        role: 1,
        restaurant_id: "restaurant-1",
        is_active: 1,
        token_version: 2,
      },
    ]);

    const principal = await resolveStaffPrincipal(db, userId);

    expect(principal).toEqual({
      id: userId,
      publicUserId: userId,
      username: "owner",
      role: 1,
      restaurantId: "restaurant-1",
      isActive: true,
      tokenVersion: 2,
    });
    expect(db.prepare).toHaveBeenCalledWith(
      expect.stringContaining("WHERE `id` = ?"),
    );
  });

  it("defaults a null token_version to 1 and binds the users.id lookup", async () => {
    const userId = "018f0000-0000-7000-8000-000000000888";
    const db = createDb([
      {
        id: userId,
        username: "chef",
        role: 2,
        restaurant_id: null,
        is_active: true,
        token_version: null,
      },
    ]);

    const principal = await resolveStaffPrincipal(db, userId);

    expect(principal).toMatchObject({
      id: userId,
      publicUserId: userId,
      username: "chef",
      role: 2,
      isActive: true,
      tokenVersion: 1,
    });
    expect(principal.restaurantId).toBeUndefined();
    expect(principal.adminTier).toBeUndefined();
    expect(db.bind).toHaveBeenCalledOnce();
    expect(db.bind).toHaveBeenCalledWith(userId);
  });

  // The tier is read from D1 on every request; a role-0 row with a NULL tier
  // must read as operator, never as administrator.
  it.each([
    [0, "administrator", "administrator"],
    [0, "support", "support"],
    [0, null, "operator"],
    [1, "administrator", undefined],
  ] as const)(
    "maps role %s with admin_tier %s to adminTier %s",
    async (role, adminTier, expected) => {
      const userId = "018f0000-0000-7000-8000-000000000aaa";
      const principal = await resolveStaffPrincipal(
        createDb([
          {
            id: userId,
            username: "staff",
            role,
            restaurant_id: role === 0 ? null : "restaurant-1",
            is_active: 1,
            token_version: 1,
            admin_tier: adminTier,
          },
        ]),
        userId,
      );

      expect(principal.adminTier).toBe(expected);
    },
  );

  it("rejects inactive users by default", async () => {
    const userId = "018f0000-0000-7000-8000-000000000999";
    await expect(
      resolveStaffPrincipal(
        createDb([
          {
            id: userId,
            username: "inactive",
            role: 4,
            restaurant_id: null,
            is_active: 0,
            token_version: 1,
          },
        ]),
        userId,
      ),
    ).rejects.toMatchObject({
      code: "STAFF_PRINCIPAL_INACTIVE",
      status: 403,
    });
  });

  it("can return inactive users for compatibility callers", async () => {
    const userId = "018f0000-0000-7000-8000-000000000999";
    const principal = await resolveStaffPrincipal(
      createDb([
        {
          id: userId,
          username: "inactive",
          role: 4,
          restaurant_id: null,
          is_active: 0,
          token_version: 1,
        },
      ]),
      userId,
      { requireActive: false },
    );

    expect(principal).toMatchObject({
      id: userId,
      isActive: false,
    });
  });

  it("maps misses to STAFF_PRINCIPAL_NOT_FOUND", async () => {
    await expect(
      resolveStaffPrincipal(
        createDb([null]),
        "018f0000-0000-7000-8000-000000000404",
      ),
    ).rejects.toBeInstanceOf(ApiError);

    await expect(
      resolveStaffPrincipal(
        createDb([null]),
        "018f0000-0000-7000-8000-000000000404",
      ),
    ).rejects.toMatchObject({
      code: "STAFF_PRINCIPAL_NOT_FOUND",
      status: 404,
    });
  });
});
