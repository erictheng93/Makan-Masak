import { getTableConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { users } from "./users";

describe("users UUID-native primary key", () => {
  it("uses users.id as the UUID text primary key without a public_id bridge", () => {
    const config = getTableConfig(users);
    const idColumn = config.columns.find((column) => column.name === "id");
    const columnNames = config.columns.map((column) => column.name);
    const indexNames = config.indexes.map((index) => index.config.name);

    expect(idColumn?.columnType).toBe("SQLiteText");
    expect(columnNames).not.toContain("public_id");
    expect(indexNames).not.toContain("users_public_id_unique");
  });
});
