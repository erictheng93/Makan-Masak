import { getTableConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import { restaurantCustomers } from "./restaurant-customers";

describe("restaurantCustomers", () => {
  it("uses an opaque member id and tenant-scoped rollup columns", () => {
    expect(Object.keys(restaurantCustomers)).toEqual(
      expect.arrayContaining([
        "id",
        "restaurantId",
        "customerId",
        "orderCount",
        "cancelledOrderCount",
        "totalSpentCents",
        "firstOrderAt",
        "lastOrderAt",
        "recomputedAt",
      ]),
    );
  });

  it("stores spend as integer cents and keys one row per (restaurant, customer)", () => {
    const config = getTableConfig(restaurantCustomers);
    const sqlType = (name: string) =>
      config.columns.find((column) => column.name === name)?.getSQLType();

    expect(sqlType("id")).toBe("text");
    expect(sqlType("total_spent_cents")).toBe("integer");
    expect(sqlType("last_order_at_ms")).toBe("integer");

    const tenantUnique = config.indexes.find(
      (index) =>
        index.config.name === "restaurant_customers_tenant_customer_unique",
    );
    expect(tenantUnique?.config.unique).toBe(true);
    expect(
      tenantUnique?.config.columns.map((column) =>
        "name" in column ? column.name : undefined,
      ),
    ).toEqual(["restaurant_id", "customer_id"]);
  });
});
