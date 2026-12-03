import { getTableConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { orders } from "./orders";
import { platformOrders } from "./platform-orders";

describe("orders UUID-native primary key", () => {
  it("uses orders.id as the UUID text primary key without a public_id bridge", () => {
    const config = getTableConfig(orders);
    const idColumn = config.columns.find((column) => column.name === "id");
    const columnNames = config.columns.map((column) => column.name);
    const indexNames = config.indexes.map((index) => index.config.name);

    expect(idColumn?.columnType).toBe("SQLiteText");
    expect(columnNames).not.toContain("public_id");
    expect(indexNames).not.toContain("orders_public_id_unique");
  });

  it("uses UUID text foreign keys for platform order references", () => {
    const config = getTableConfig(platformOrders);
    const idColumn = config.columns.find((column) => column.name === "id");
    const orderIdColumn = config.columns.find(
      (column) => column.name === "order_id",
    );

    expect(idColumn?.columnType).toBe("SQLiteText");
    expect(orderIdColumn?.columnType).toBe("SQLiteText");
  });
});
