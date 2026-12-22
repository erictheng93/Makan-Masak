import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import type { AuthUser } from "../../../middleware/auth";
import type { Env } from "../../../types/env";
import { ManagerActionsService } from "./ManagerActionsService";

const mocks = vi.hoisted(() => ({
  menuGet: vi.fn(),
  menuUpdate: vi.fn(),
  db: {
    insert: vi.fn(),
    select: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock("drizzle-orm/d1", () => ({
  drizzle: vi.fn(() => mocks.db),
}));

vi.mock("../../menu/services/MenuService", () => ({
  MenuService: class {
    getMenuItem = mocks.menuGet;
    updateMenuItem = mocks.menuUpdate;
  },
}));

function createQuery(result: unknown[]) {
  const builder = {
    from: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    returning: vi.fn(() => builder),
    // `set` and `values` receive the payload the service writes; the tests
    // that capture mutations replace these implementations, so the parameter
    // has to be part of the mock's signature.
    set: vi.fn((_payload: unknown) => builder),
    values: vi.fn((_payload: unknown) => builder),
    where: vi.fn(() => builder),
    then: (
      resolve: (value: unknown[]) => void,
      reject?: (reason: unknown) => void,
    ) => Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

function mockSelectResult(result: unknown[]) {
  mocks.menuGet.mockResolvedValue(
    result[0]
      ? { id: 55, restaurantId: "restaurant-1", ...(result[0] as object) }
      : null,
  );
}

function mockMutations() {
  const inserted: unknown[] = [];
  const updated: unknown[] = [];

  mocks.menuUpdate.mockImplementation(async (_id: number, data: unknown) => {
    updated.push(data);
    return data;
  });

  mocks.db.insert.mockImplementation(() => {
    const query = createQuery([{ id: 777 }]);
    query.values.mockImplementation((payload: unknown) => {
      inserted.push(payload);
      return query;
    });
    query.returning.mockReturnValue(query);
    return query;
  });

  return { inserted, updated };
}

function createService(env: Partial<Env> = {}) {
  return new ManagerActionsService({
    DB: { binding: "db" },
    ...env,
  } as unknown as Env);
}

function actor(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: "user-7",
    username: "owner",
    role: 1,
    restaurantId: "restaurant-1",
    ...overrides,
  };
}

describe("ManagerActionsService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-07T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rejects onBehalfOfUserId outside the restaurant before writing anything", async () => {
    mockSelectResult([{ isAvailable: true }]);
    mockMutations();
    const delegateQuery = createQuery([]);
    mocks.db.select.mockReturnValue(delegateQuery);

    await expect(
      createService().execute(
        {
          action: "update_menu_availability",
          onBehalfOfUserId: "foreign-user",
          resource: "menu_item",
          resourceId: "55",
          restaurantId: "restaurant-1",
        },
        actor(),
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: "ON_BEHALF_OF_USER_INVALID",
    });
    // The delegate lookup must be scoped to the action's restaurant, or a
    // user from another shop would pass as a valid delegate.
    expect(delegateQuery.where).toHaveBeenCalledOnce();
    const where = new SQLiteSyncDialect().sqlToQuery(
      (delegateQuery.where.mock.calls[0] as unknown[])[0] as SQL,
    );
    expect(where.sql).toContain('"users"."restaurant_id" = ?');
    expect(where.params).toEqual(["foreign-user", "restaurant-1"]);
    expect(mocks.menuUpdate).not.toHaveBeenCalled();
    expect(mocks.db.insert).not.toHaveBeenCalled();
  });

  it("updates menu availability and writes a delegated audit log", async () => {
    mockSelectResult([{ isAvailable: true }]);
    mocks.db.select.mockImplementation(() => createQuery([{ id: "user-8" }]));
    const mutations = mockMutations();

    await expect(
      createService().execute(
        {
          action: "update_menu_availability",
          onBehalfOfUserId: "user-8",
          payload: { isAvailable: false },
          reason: "Temporarily sold out",
          resource: "menu_item",
          resourceId: "55",
          restaurantId: "restaurant-1",
        },
        actor(),
      ),
    ).resolves.toEqual({
      auditLogId: 777,
      actorId: "user-7",
      onBehalfOfUserId: "user-8",
      action: "update_menu_availability",
      resource: "menu_item",
      resourceId: "55",
      executed: true,
    });

    expect(mutations.updated).toEqual([
      {
        isAvailable: false,
      },
    ]);
    expect(mutations.inserted).toEqual([
      expect.objectContaining({
        userId: "user-7",
        onBehalfOfUserId: "user-8",
        restaurantId: "restaurant-1",
        action: "update_menu_availability",
        resource: "menu_item",
        resourceId: "55",
        description: "Temporarily sold out",
        success: true,
        changes: {
          before: { isAvailable: true },
          after: { isAvailable: false },
          metadata: {
            onBehalfOfUserId: "user-8",
            payload: { isAvailable: false },
            reason: "Temporarily sold out",
          },
        },
      }),
    ]);
  });

  it("toggles menu availability and falls back to generated descriptions", async () => {
    mockSelectResult([{ isAvailable: false }]);
    const mutations = mockMutations();

    await expect(
      createService().execute(
        {
          action: "update_menu_availability",
          resource: "menu_item",
          resourceId: "55",
          restaurantId: "restaurant-1",
        },
        actor(),
      ),
    ).resolves.toMatchObject({
      auditLogId: 777,
      executed: true,
      resourceId: "55",
    });

    expect(mutations.updated[0]).toMatchObject({ isAvailable: true });
    expect(mutations.inserted[0]).toMatchObject({
      description: "update_menu_availability on menu_item#55",
      onBehalfOfUserId: null,
    });
  });

  it("does not let an owner choose another restaurant in the action body", async () => {
    mockSelectResult([{ isAvailable: true, restaurantId: "other" }]);
    mockMutations();
    await expect(
      createService().execute(
        {
          action: "update_menu_availability",
          resource: "menu_item",
          resourceId: "55",
          restaurantId: "other",
        },
        actor(),
      ),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    // Refused on the actor's own restaurant, before the item is even read;
    // the item-ownership check alone would also 403 here.
    expect(mocks.menuGet).not.toHaveBeenCalled();
    expect(mocks.menuUpdate).not.toHaveBeenCalled();
    expect(mocks.db.insert).not.toHaveBeenCalled();
  });

  it("rejects foreign items and fractional resource ids before writing or auditing", async () => {
    mockSelectResult([{ isAvailable: true, restaurantId: "other" }]);
    const mutations = mockMutations();
    const command = {
      action: "update_menu_availability",
      resource: "menu_item",
      resourceId: "55",
      restaurantId: "restaurant-1",
    };
    await expect(
      createService().execute(command, actor()),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createService().execute({ ...command, resourceId: "1.5" }, actor()),
    ).rejects.toMatchObject({ status: 400 });
    expect(mutations.updated).toEqual([]);
    expect(mutations.inserted).toEqual([]);
  });

  it("rejects invalid resources, invalid IDs, and missing menu items", async () => {
    mockMutations();

    await expect(
      createService().execute(
        {
          action: "update_menu_availability",
          resource: "restaurant",
          resourceId: "55",
          restaurantId: "restaurant-1",
        },
        actor(),
      ),
    ).rejects.toMatchObject({
      code: "MANAGER_ACTION_INVALID",
      status: 400,
    });

    await expect(
      createService().execute(
        {
          action: "update_menu_availability",
          resource: "menu_item",
          resourceId: "abc",
          restaurantId: "restaurant-1",
        },
        actor(),
      ),
    ).rejects.toMatchObject({
      code: "MANAGER_ACTION_INVALID",
      status: 400,
    });

    mockSelectResult([]);
    await expect(
      createService().execute(
        {
          action: "update_menu_availability",
          resource: "menu_item",
          resourceId: "55",
          restaurantId: "restaurant-1",
        },
        actor(),
      ),
    ).rejects.toMatchObject({
      code: "MENU_ITEM_NOT_FOUND",
      status: 404,
    });
  });

  it("lets a platform admin act on any restaurant", async () => {
    mockSelectResult([{ isAvailable: true, restaurantId: "restaurant-9" }]);
    const mutations = mockMutations();

    await expect(
      createService().execute(
        {
          action: "update_menu_availability",
          resource: "menu_item",
          resourceId: "55",
          restaurantId: "restaurant-9",
        },
        actor({ role: 0, restaurantId: "platform" }),
      ),
    ).resolves.toMatchObject({ executed: true });
    expect(mutations.updated).toHaveLength(1);
  });

  it("refuses a restaurant other than the tenant in independent deployments", async () => {
    mockSelectResult([{ isAvailable: true }]);
    const mutations = mockMutations();

    await expect(
      createService({
        DEPLOYMENT_MODE: "independent",
        TENANT_ID: "restaurant-2",
      } as Partial<Env>).execute(
        {
          action: "update_menu_availability",
          resource: "menu_item",
          resourceId: "55",
          restaurantId: "restaurant-1",
        },
        actor({ role: 0 }),
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(mutations.updated).toEqual([]);
    expect(mutations.inserted).toEqual([]);
  });
});
