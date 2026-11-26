import { describe, expect, it } from "vitest";
import type { SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { ApiError } from "@makanmasak/utils";
import { UserService } from "./user";

/** A db whose username / email lookups report an existing row when asked to. */
function serviceWith(existing: { username?: boolean; email?: boolean }) {
  const service = new UserService({} as D1Database, {} as never);
  let call = 0;
  const wheres: SQL[] = [];
  const select = () => ({
    from: () => ({
      where: (condition: SQL) => ({
        get: async () => {
          wheres.push(condition);
          call += 1;
          // createUser checks the username first, then the email.
          if (call === 1) return existing.username ? { id: "u-1" } : undefined;
          return existing.email ? { id: "u-2" } : undefined;
        },
      }),
    }),
  });
  Object.defineProperty(service, "db", { value: { select } });
  return Object.assign(service, { wheres });
}

function render(condition: SQL | undefined) {
  return new SQLiteSyncDialect().sqlToQuery(condition as SQL);
}

const input = {
  username: "chef",
  password: "QaTemp!2026xyz",
  fullName: "Chef",
  email: "chef@example.com",
  role: 2,
  restaurantId: "rest-1",
} as never;

describe("UserService.createUser duplicate checks", () => {
  // A plain Error used to reach the client as a 500 "cannot process this".
  it("rejects a taken username with a 409 pinned to the username field", async () => {
    const error = await serviceWith({ username: true })
      .createUser(input)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: "USERNAME_TAKEN",
      details: [expect.objectContaining({ field: "username" })],
    });
  });

  it("rejects a taken email with a 409 pinned to the email field", async () => {
    const error = await serviceWith({ email: true })
      .createUser(input)
      .catch((e: unknown) => e);

    expect(error).toMatchObject({
      status: 409,
      code: "EMAIL_TAKEN",
      details: [expect.objectContaining({ field: "email" })],
    });
  });

  // Usernames are unique per restaurant (migration 0042). The stub above
  // answers "taken" whatever it is asked, so assert on the question itself:
  // an unscoped lookup would refuse a name another shop already uses.
  it("scopes the username lookup to the new user's restaurant", async () => {
    const service = serviceWith({ username: true });
    await service.createUser(input).catch(() => undefined);

    const query = render(service.wheres[0]);
    expect(query.sql).toMatch(/"username"\s*=\s*\?/);
    expect(query.sql).toMatch(/"restaurant_id"\s*=\s*\?/);
    expect(query.params).toEqual(["chef", "rest-1"]);
  });

  it("scopes a platform account's username lookup to restaurant-less rows", async () => {
    const service = serviceWith({ username: true });
    await service
      .createUser({
        ...(input as object),
        role: 0,
        restaurantId: undefined,
      } as never)
      .catch(() => undefined);

    const query = render(service.wheres[0]);
    expect(query.sql).toMatch(/"restaurant_id"\s+is null/i);
    expect(query.params).toEqual(["chef"]);
  });
});
