import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { eq, getTableColumns, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { D1Database } from "@cloudflare/workers-types";
import {
  auditLogs,
  categories,
  coupons,
  ephemeralKv,
  waitingList,
  ingredientDefinitions,
  ingredientStockMovements,
  menuItemIngredients,
  couponUsage,
  menuItems,
  menuItemOptionGroups,
  optionChoices,
  optionGroups,
  orderItems,
  orders,
  restaurants,
  restaurantCustomers,
  tables,
  users,
  customers,
} from "../schema";
import { ApiError, DEFAULT_CURRENCY, formatCurrency } from "@makanmasak/utils";
import {
  createTestDatabase,
  REAL_D1_SETUP_TIMEOUT_MS,
  type TestDatabase,
} from "../testing/create-test-database";
import { CouponService } from "./coupon";
import { orderMenuItemSummaryColumns, OrderService } from "./order";

const restaurantId = "restaurant-price-test";
const menuItemId = 101;
const couponUserId = "018f0000-0000-7000-8000-000000000077";

function findUncoveredProjectionColumns(
  tableColumns: string[],
  projectedColumns: Iterable<string>,
  exemptColumns: Iterable<string>,
): string[] {
  const projected = new Set(projectedColumns);
  const exempt = new Set(exemptColumns);
  return tableColumns.filter(
    (column) => !projected.has(column) && !exempt.has(column),
  );
}

describe("OrderService projection drift guards", () => {
  const menuItemColumns = Object.keys(getTableColumns(menuItems));
  const orderMenuItemSummaryExemptColumns = [
    "restaurantId",
    "categoryId",
    "catalogType",
    "description",
    "ingredients",
    "priceCents",
    "originalPriceCents",
    "costPriceCents",
    "imageVariants",
    "imageId",
    "isAvailable",
    "isFeatured",
    "isPopular",
    "sortOrder",
    "inventoryCount",
    "minInventoryAlert",
    "spiceLevel",
    "preparationTime",
    "calories",
    "dietaryInfo",
    "allergens",
    "options",
    "availableHours",
    "orderCount",
    "rating",
    "reviewCount",
    "viewCount",
    "tags",
    "keywords",
    "createdAt",
    "updatedAt",
    "deletedAt",
  ];

  it("keeps order menu item summaries explicit about included/exempt fields", () => {
    expect(
      findUncoveredProjectionColumns(
        menuItemColumns,
        Object.keys(orderMenuItemSummaryColumns),
        orderMenuItemSummaryExemptColumns,
      ),
    ).toEqual([]);
  });

  it("fails closed when a new menu item column is neither projected nor exempted", () => {
    const futureColumn = "__futureColumn";

    expect(
      findUncoveredProjectionColumns(
        [...menuItemColumns, futureColumn],
        Object.keys(orderMenuItemSummaryColumns),
        orderMenuItemSummaryExemptColumns,
      ),
    ).toContain(futureColumn);
  });
});

describe("OrderService order pricing", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  // The customer app enforces these by disabling controls. A request that never
  // went through that UI has to meet the same rules, or "required" and
  // "maxSelections" are decorations the owner sets and nothing keeps.
  describe("customization group rules", () => {
    const service = () =>
      new OrderService(testDb.bindings.DB, { JWT_SECRET: "test" });

    async function seedGroups(
      groups: NonNullable<
        NonNullable<typeof menuItems.$inferInsert.options>["customizations"]
      >,
    ) {
      await testDb.drizzle
        .update(menuItems)
        .set({ options: { customizations: groups } })
        .where(eq(menuItems.id, menuItemId));
    }

    it("refuses an order that skips a required group", async () => {
      await seedGroups([
        {
          id: "spice",
          name: "Spice",
          type: "single",
          required: true,
          choices: [{ id: "hot", name: "Hot", priceAdjustment: 0 }],
        },
      ]);

      await expect(
        service().createOrder({
          restaurantId,
          items: [{ menuItemId, quantity: 1 }],
        }),
      ).rejects.toThrow(/Invalid customization: group spice is required/);
    });

    it("refuses two choices from a single-choice group", async () => {
      await seedGroups([
        {
          id: "spice",
          name: "Spice",
          type: "single",
          required: false,
          choices: [
            { id: "hot", name: "Hot", priceAdjustment: 0 },
            { id: "mild", name: "Mild", priceAdjustment: 0 },
          ],
        },
      ]);

      await expect(
        service().createOrder({
          restaurantId,
          items: [
            {
              menuItemId,
              quantity: 1,
              customizations: {
                options: [
                  {
                    id: "spice",
                    optionName: "Spice",
                    choiceId: "hot",
                    choiceName: "Hot",
                  },
                  {
                    id: "spice",
                    optionName: "Spice",
                    choiceId: "mild",
                    choiceName: "Mild",
                  },
                ],
              },
            },
          ],
        }),
      ).rejects.toThrow(
        /Invalid customization: group spice accepts a single choice/,
      );
    });

    it("refuses more choices than maxSelections allows", async () => {
      await seedGroups([
        {
          id: "toppings",
          name: "Toppings",
          type: "multiple",
          required: false,
          maxSelections: 1,
          choices: [
            { id: "pearl", name: "Pearl", priceAdjustment: 0 },
            { id: "jelly", name: "Jelly", priceAdjustment: 0 },
          ],
        },
      ]);

      await expect(
        service().createOrder({
          restaurantId,
          items: [
            {
              menuItemId,
              quantity: 1,
              customizations: {
                options: [
                  {
                    id: "toppings",
                    optionName: "Toppings",
                    choiceId: "pearl",
                    choiceName: "Pearl",
                  },
                  {
                    id: "toppings",
                    optionName: "Toppings",
                    choiceId: "jelly",
                    choiceName: "Jelly",
                  },
                ],
              },
            },
          ],
        }),
      ).rejects.toThrow(
        /Invalid customization: group toppings allows at most 1 choices/,
      );
    });

    // The seeded egg is capped at 3. Until the modal grew a stepper nothing
    // could send more than one, so this bound had never been exercised.
    it("refuses an add-on quantity above its cap", async () => {
      await expect(
        service().createOrder({
          restaurantId,
          items: [
            {
              menuItemId,
              quantity: 1,
              customizations: {
                addOns: [
                  {
                    id: "egg",
                    name: "Egg",
                    unitPrice: 1,
                    quantity: 4,
                    totalPrice: 4,
                  },
                ],
              },
            },
          ],
        }),
      ).rejects.toThrow(/Add-on egg quantity exceeds maximum/);
    });

    it("prices a multi-unit add-on from the catalog", async () => {
      const order = await service().createOrder({
        restaurantId,
        items: [
          {
            menuItemId,
            quantity: 1,
            customizations: {
              addOns: [
                {
                  id: "egg",
                  name: "Egg",
                  unitPrice: -99,
                  quantity: 3,
                  totalPrice: -297,
                },
              ],
            },
          },
        ],
      });

      // 10.00 base + 3 x 1.00 catalog price, not the client's numbers.
      expect(order.subtotal).toBe(13);
      expect(order.items?.[0].customizations?.addOns?.[0]).toMatchObject({
        quantity: 3,
        unitPrice: 1,
        totalPrice: 3,
      });
    });

    it("accepts a selection that satisfies every group rule", async () => {
      await seedGroups([
        {
          id: "toppings",
          name: "Toppings",
          type: "multiple",
          required: true,
          maxSelections: 2,
          choices: [
            { id: "pearl", name: "Pearl", priceAdjustment: 0 },
            { id: "jelly", name: "Jelly", priceAdjustment: 0 },
          ],
        },
      ]);

      const order = await service().createOrder({
        restaurantId,
        items: [
          {
            menuItemId,
            quantity: 1,
            customizations: {
              options: [
                {
                  id: "toppings",
                  optionName: "Toppings",
                  choiceId: "pearl",
                  choiceName: "Pearl",
                },
                {
                  id: "toppings",
                  optionName: "Toppings",
                  choiceId: "jelly",
                  choiceName: "Jelly",
                },
              ],
            },
          },
        ],
      });

      expect(order.items?.[0].customizations?.options).toHaveLength(2);
    });

    // The menu form numbers choices from "choice-1" in every group, so a drink
    // with sugar and ice levels carries each id twice.
    it("tells the same choice id in two groups apart", async () => {
      const level = (id: string, name: string, priceAdjustment: number) => ({
        id,
        name,
        type: "single" as const,
        required: true,
        choices: [{ id: "choice-1", name: `${name} low`, priceAdjustment }],
      });
      await seedGroups([
        level("group-1", "Sugar", 0),
        level("group-2", "Ice", 5),
      ]);

      const order = await service().createOrder({
        restaurantId,
        items: [
          {
            menuItemId,
            quantity: 1,
            customizations: {
              options: ["group-1", "group-2"].map((id) => ({
                id,
                optionName: id,
                choiceId: "choice-1",
                choiceName: "low",
              })),
            },
          },
        ],
      });

      expect(order.items?.[0].customizations?.options).toMatchObject([
        { id: "group-1", choiceName: "Sugar low", priceAdjustment: 0 },
        { id: "group-2", choiceName: "Ice low", priceAdjustment: 5 },
      ]);
    });
  });

  it("prices selected customizations from the catalog instead of client prices", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });

    const order = await service.createOrder({
      restaurantId,
      items: [
        {
          menuItemId,
          quantity: 1,
          customizations: {
            size: {
              id: "large",
              name: "Large",
              priceAdjustment: -9.99,
            },
            options: [
              {
                id: "spice",
                optionName: "Spice",
                choiceId: "hot",
                choiceName: "Hot",
                priceAdjustment: -9.99,
              },
            ],
            addOns: [
              {
                id: "egg",
                name: "Egg",
                unitPrice: -9.99,
                quantity: 2,
                totalPrice: -19.98,
              },
            ],
          },
        },
      ],
    });

    expect(order.subtotal).toBe(15.5);
    expect(order.totalAmount).toBe(15.5);
    expect(order.items?.[0]).toMatchObject({
      unitPrice: 15.5,
      totalPrice: 15.5,
      customizations: {
        size: { id: "large", name: "Large", priceAdjustment: 2 },
        options: [
          {
            id: "spice",
            optionName: "Spice",
            choiceId: "hot",
            choiceName: "Hot",
            priceAdjustment: 1.5,
          },
        ],
        addOns: [
          {
            id: "egg",
            name: "Egg",
            unitPrice: 1,
            quantity: 2,
            totalPrice: 2,
          },
        ],
      },
    });
  });

  it("rejects unknown customization choices", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      await expect(
        service.createOrder({
          restaurantId,
          items: [
            {
              menuItemId,
              quantity: 1,
              customizations: {
                options: [
                  {
                    id: "spice",
                    optionName: "Spice",
                    choiceId: "not-on-menu",
                    choiceName: "Hidden discount",
                    priceAdjustment: -9.99,
                  },
                ],
              },
            },
          ],
        }),
      ).rejects.toThrow(
        "Unknown customization choice not-on-menu for menu item 101",
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  describe("assembled option row validation", () => {
    async function replaceCatalogWithOptionRows() {
      await testDb.drizzle
        .update(menuItems)
        .set({ options: null })
        .where(eq(menuItems.id, menuItemId));
      await testDb.drizzle.insert(optionGroups).values([
        {
          id: "order-group-spice",
          restaurantId,
          publicId: "spice",
          kind: "choice",
          name: "Spice",
          type: "multiple",
          required: true,
          maxSelections: 1,
          sortOrder: 1,
        },
        {
          id: "order-group-addons",
          restaurantId,
          publicId: "addOns",
          kind: "addon",
          name: "Add-ons",
          type: "multiple",
          required: false,
          sortOrder: 2,
        },
      ]);
      await testDb.drizzle.insert(optionChoices).values([
        {
          id: "order-choice-hot",
          groupId: "order-group-spice",
          publicId: "hot",
          name: "Hot",
          priceAdjustmentCents: 150,
          sortOrder: 1,
        },
        {
          id: "order-choice-mild",
          groupId: "order-group-spice",
          publicId: "mild",
          name: "Mild",
          priceAdjustmentCents: 0,
          sortOrder: 2,
        },
        {
          id: "order-choice-egg",
          groupId: "order-group-addons",
          publicId: "egg",
          name: "Egg",
          priceAdjustmentCents: 100,
          maxQuantity: 3,
          sortOrder: 1,
        },
      ]);
      await testDb.drizzle.insert(menuItemOptionGroups).values([
        {
          menuItemId,
          groupId: "order-group-spice",
          sortOrder: 1,
        },
        {
          menuItemId,
          groupId: "order-group-addons",
          sortOrder: 2,
        },
      ]);
    }

    it("enforces required, maxSelections, and maxQuantity from rows", async () => {
      const service = new OrderService(testDb.bindings.DB, {
        JWT_SECRET: "test",
      });
      await replaceCatalogWithOptionRows();

      await expect(
        service.createOrder({
          restaurantId,
          items: [{ menuItemId, quantity: 1 }],
        }),
      ).rejects.toThrow(/Invalid customization: group spice is required/);

      await expect(
        service.createOrder({
          restaurantId,
          items: [
            {
              menuItemId,
              quantity: 1,
              customizations: {
                options: [
                  {
                    id: "spice",
                    optionName: "Spice",
                    choiceId: "hot",
                    choiceName: "Hot",
                  },
                  {
                    id: "spice",
                    optionName: "Spice",
                    choiceId: "mild",
                    choiceName: "Mild",
                  },
                ],
              },
            },
          ],
        }),
      ).rejects.toThrow(/Invalid customization: group spice allows at most 1/);

      await expect(
        service.createOrder({
          restaurantId,
          items: [
            {
              menuItemId,
              quantity: 1,
              customizations: {
                options: [
                  {
                    id: "spice",
                    optionName: "Spice",
                    choiceId: "hot",
                    choiceName: "Hot",
                  },
                ],
                addOns: [
                  {
                    id: "egg",
                    name: "Egg",
                    unitPrice: 1,
                    quantity: 4,
                    totalPrice: 4,
                  },
                ],
              },
            },
          ],
        }),
      ).rejects.toThrow(/Add-on egg quantity exceeds maximum/);
    });
  });

  it("filters orders by canonical payment status", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const pendingOrder = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    const completedOrder = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    await testDb.drizzle
      .update(orders)
      .set({ paymentStatus: "completed" })
      .where(eq(orders.id, completedOrder.id));

    const result = await service.getOrders({
      restaurantId,
      paymentStatus: "pending",
    });

    expect(result.orders.map((order) => order.id)).toEqual([pendingOrder.id]);
    expect(result.pagination.total).toBe(1);
  });

  it("hands back a partially refunded status instead of rewriting it to pending", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    // What refundPayment writes for a partial refund. The column is
    // unconstrained TEXT, so the value lands whether or not the read path
    // knows it; `toOrderPaymentStatus` falls back to "pending" for anything
    // outside ORDER_PAYMENT_STATUSES, which turned every partially refunded
    // order into an apparently unpaid one (#311).
    await testDb.drizzle
      .update(orders)
      .set({ paymentStatus: "partial_refunded" })
      .where(eq(orders.id, order.id));

    // The list path is enough: getOrder and getOrders both project through the
    // same `mapToOrder`, so either one exercises the fallback.
    const listed = await service.getOrders({
      restaurantId,
      paymentStatus: "partial_refunded",
    });
    expect(listed.orders.map((o) => o.id)).toEqual([order.id]);
    expect(listed.orders[0]?.paymentStatus).toBe("partial_refunded");
  });

  // Few rows are open, so an open-only list must not walk the restaurant's
  // whole history in date order; a closed-only list must (sorting it is worse).
  it.each([
    [["pending", "confirmed", "preparing", "ready"], "status=?"],
    [["delivered", "paid"], "orders_restaurant_created_idx"],
    [["pending", "paid"], "orders_restaurant_created_idx"],
  ])("plans the %j list around %s", async (status, expected) => {
    const d1 = testDb.bindings.DB;
    const statements: string[] = [];
    const service = new OrderService(
      {
        prepare: (text: string) => {
          statements.push(text);
          return d1.prepare(text);
        },
        batch: d1.batch.bind(d1),
      } as unknown as typeof d1,
      { JWT_SECRET: "test" },
    );

    await service.getOrders({ restaurantId, status });

    const query = statements.find((text) =>
      /from "orders".*order by/is.test(text),
    )!;
    const plan = await testDb.bindings.DB.prepare(`EXPLAIN QUERY PLAN ${query}`)
      .bind(...Array.from(query.matchAll(/\?/g), () => "x"))
      .all<{ detail: string }>();
    const rootStep = plan.results.find((row) =>
      /^SEARCH orders USING INDEX/.test(row.detail),
    );
    expect(rootStep?.detail).toContain(expected);
  });

  it("searches the complete order set by customer name", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const adaOrder = await service.createOrder({
      restaurantId,
      customerInfo: { name: "Ada Lovelace" },
      items: [{ menuItemId, quantity: 1 }],
    });
    await service.createOrder({
      restaurantId,
      customerInfo: { name: "Grace Hopper" },
      items: [{ menuItemId, quantity: 1 }],
    });

    const result = await service.getOrders({ restaurantId, search: "Ada" });

    expect(result.orders.map((order) => order.id)).toEqual([adaOrder.id]);
    expect(result.pagination.total).toBe(1);
  });
});

const INJECTED_FAILURE = "injected D1 failure";

/**
 * Wraps a real D1 binding so that any statement whose SQL matches
 * `shouldFail` throws — simulating the transient write failures D1 can
 * surface in production. A failed db.batch() never partially commits
 * (D1 batches are transactional), so the wrapper also rejects whole
 * batches containing a matching statement.
 */
function withFailureInjection(
  db: D1Database,
  shouldFail: (sql: string) => boolean,
): D1Database {
  type WrappedStatement = D1PreparedStatement & {
    __sql: string;
    __real: D1PreparedStatement;
  };

  const wrapStatement = (
    stmt: D1PreparedStatement,
    sqlText: string,
  ): WrappedStatement => ({
    __sql: sqlText,
    __real: stmt,
    bind: (...args: unknown[]) => wrapStatement(stmt.bind(...args), sqlText),
    run: async (...args: unknown[]) => {
      if (shouldFail(sqlText)) throw new Error(INJECTED_FAILURE);
      return stmt.run(...args);
    },
    all: async (...args: unknown[]) => {
      if (shouldFail(sqlText)) throw new Error(INJECTED_FAILURE);
      return stmt.all(...args);
    },
    first: async (...args: unknown[]) => {
      if (shouldFail(sqlText)) throw new Error(INJECTED_FAILURE);
      return stmt.first(...args);
    },
    raw: async (...args: unknown[]) => {
      if (shouldFail(sqlText)) throw new Error(INJECTED_FAILURE);
      return stmt.raw(...args);
    },
  });

  return {
    prepare: (sqlText: string) => wrapStatement(db.prepare(sqlText), sqlText),
    batch: async (statements: D1PreparedStatement[]) => {
      if (
        statements.some(
          (statement) =>
            "__sql" in statement &&
            typeof statement.__sql === "string" &&
            shouldFail(statement.__sql),
        )
      ) {
        throw new Error(INJECTED_FAILURE);
      }
      return db.batch(
        statements.map((statement) =>
          "__real" in statement ? statement.__real : statement,
        ),
      );
    },
    exec: (query: string) => db.exec(query),
    dump: () => db.dump(),
  } as unknown as D1Database;
}

function withBeforeBatch(
  db: D1Database,
  beforeBatch: () => Promise<void>,
): D1Database {
  let pending = true;
  return {
    prepare: (query: string) => db.prepare(query),
    batch: async (statements: D1PreparedStatement[]) => {
      if (pending) {
        pending = false;
        await beforeBatch();
      }
      return db.batch(statements);
    },
    exec: (query: string) => db.exec(query),
    dump: () => db.dump(),
  } as unknown as D1Database;
}

describe("OrderService applyOrderDiscount", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  const service = () =>
    new OrderService(testDb.bindings.DB, { JWT_SECRET: "test" });

  async function seedOrder() {
    return service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });
  }

  it("derives the money from the order's own cents and rewrites the total", async () => {
    const order = await seedOrder();
    const discounted = await service().applyOrderDiscount(order.id, 10);

    expect(discounted.discountAmount).toBeCloseTo(
      (order.subtotal ?? 0) * 0.1,
      2,
    );
    expect(discounted.totalAmount).toBeCloseTo(
      (order.totalAmount ?? 0) - (discounted.discountAmount ?? 0),
      2,
    );
  });

  it("bumps the version so a concurrent writer loses", async () => {
    const order = await seedOrder();
    const discounted = await service().applyOrderDiscount(order.id, 10);
    expect(discounted.version).toBe((order.version ?? 0) + 1);

    // The stale caller still holds the pre-discount version.
    await expect(
      service().applyOrderDiscount(order.id, 20, order.version),
    ).rejects.toThrow(/version conflict/i);
  });

  it("refuses a percentage outside 0-100 rather than clamping silently", async () => {
    const order = await seedOrder();
    await expect(service().applyOrderDiscount(order.id, 101)).rejects.toThrow(
      /between 0 and 100/i,
    );
    await expect(service().applyOrderDiscount(order.id, -1)).rejects.toThrow(
      /between 0 and 100/i,
    );
  });

  it("never lets the total go negative at 100%", async () => {
    const order = await seedOrder();
    const discounted = await service().applyOrderDiscount(order.id, 100);
    // 100% takes off all the food, and with it what is charged on the food.
    expect(discounted.discountAmount).toBe(order.subtotal);
    expect(discounted.totalAmount).toBe(0);
  });

  it("refuses to overwrite a coupon discount", async () => {
    const order = await seedOrder();
    await testDb.drizzle
      .update(orders)
      .set({ couponCode: "SAVE10" })
      .where(eq(orders.id, order.id));

    // One column holds one figure; a manual discount would cancel the coupon
    // while coupon_code went on claiming it applied (#327).
    await expect(service().applyOrderDiscount(order.id, 10)).rejects.toThrow(
      /coupon discount/i,
    );
  });

  it("refuses once the order is finalized", async () => {
    const order = await seedOrder();
    await testDb.drizzle
      .update(orders)
      .set({ status: "paid" })
      .where(eq(orders.id, order.id));

    await expect(service().applyOrderDiscount(order.id, 10)).rejects.toThrow(
      /version conflict/i,
    );
  });

  it("refuses to reprice an order whose payment completed without closing it", async () => {
    const order = await seedOrder();
    await testDb.drizzle
      .update(orders)
      .set({ paymentStatus: "completed" })
      .where(eq(orders.id, order.id));

    await expect(service().applyOrderDiscount(order.id, 10)).rejects.toThrow(
      "Cannot modify order total after payment is completed",
    );
  });
});

describe("OrderService createOrder atomicity", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
    await seedCoupon(testDb);
  });

  const couponOrder = {
    restaurantId,
    couponCode: "SAVE5",
    items: [{ menuItemId, quantity: 2 }],
  };

  it("persists order, items, coupon usage, and counters together on success", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });

    const order = await service.createOrder(couponOrder);

    expect(order.subtotal).toBe(20);
    expect(order.discountAmount).toBe(5);
    expect(order.totalAmount).toBe(15);
    expect(order.items).toHaveLength(1);

    const [usage] = await testDb.drizzle.select().from(couponUsage);
    expect(usage).toMatchObject({
      orderId: order.id,
      discountAmountCents: 500,
      status: "active",
    });

    const [coupon] = await testDb.drizzle.select().from(coupons);
    expect(coupon.usedCount).toBe(1);

    const [item] = await testDb.drizzle
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(item.inventoryCount).toBe(8);
    expect(item.orderCount).toBe(2);

    const [restaurant] = await testDb.drizzle
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId));
    expect(restaurant.totalOrders).toBe(1);
  });

  it("uses the menu item's preparation time when creating an order", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    await testDb.drizzle
      .update(menuItems)
      .set({ preparationTime: 12 })
      .where(eq(menuItems.id, menuItemId));

    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    expect(order.estimatedPrepTime).toBe(12);
    const [persisted] = await testDb.drizzle
      .select({ estimatedPrepTime: orders.estimatedPrepTime })
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(persisted.estimatedPrepTime).toBe(12);
  });

  it("uses the added menu item's preparation time and keeps the longest estimate", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    await testDb.drizzle
      .update(menuItems)
      .set({ preparationTime: 12 })
      .where(eq(menuItems.id, menuItemId));
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    await testDb.drizzle
      .update(menuItems)
      .set({ preparationTime: 30 })
      .where(eq(menuItems.id, menuItemId));
    const updated = await service.addItemsToOrder(order.id, [
      { menuItemId, quantity: 1 },
    ]);

    expect(updated.estimatedPrepTime).toBe(30);
    const [persisted] = await testDb.drizzle
      .select({ estimatedPrepTime: orders.estimatedPrepTime })
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(persisted.estimatedPrepTime).toBe(30);
  });

  it("creates human-readable order numbers without embedding restaurant ids", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });

    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    expect(order.orderNumber).toMatch(
      /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
    );
    expect(order.orderNumber).not.toContain(restaurantId.toUpperCase());
    expect(order.orderNumber.length).toBe(9);
  });

  it("enforces per-user coupon limits and records the coupon user", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    await testDb.drizzle
      .update(coupons)
      .set({ usageLimitPerUser: 1 })
      .where(eq(coupons.code, "SAVE5"));
    await testDb.drizzle.insert(users).values({
      id: couponUserId,
      username: "coupon-user-77",
      fullName: "Coupon User",
      passwordHash: "hash",
      role: 5,
      restaurantId,
      isActive: true,
      isVerified: true,
    });

    const firstOrder = await service.createOrder({
      ...couponOrder,
      couponUserId,
      clientMutationId: "coupon-user-first",
    });

    const [usage] = await testDb.drizzle.select().from(couponUsage);
    expect(usage).toMatchObject({
      orderId: firstOrder.id,
      userId: couponUserId,
      status: "active",
    });

    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      await expect(
        service.createOrder({
          ...couponOrder,
          couponUserId,
          clientMutationId: "coupon-user-second",
        }),
      ).rejects.toThrow("您已達到此優惠券的使用次數上限");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("adds items to an existing order and updates totals and inventory", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    const updated = await service.addItemsToOrder(order.id, [
      { menuItemId, quantity: 2, notes: "extra sambal" },
    ]);

    expect(updated.items).toHaveLength(2);
    expect(updated.subtotal).toBe(30);
    expect(updated.totalAmount).toBe(30);
    expect(updated.items?.[1]).toMatchObject({
      menuItemId,
      quantity: 2,
      totalPrice: 20,
      notes: "extra sambal",
    });

    const persistedItems = await testDb.drizzle.select().from(orderItems);
    expect(persistedItems).toHaveLength(2);

    const [item] = await testDb.drizzle
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(item.inventoryCount).toBe(7);
    expect(item.orderCount).toBe(3);
  });

  it("snapshots the menu item's cost on each line and keeps it after a cost edit", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const setCost = (costPriceCents: number | null) =>
      testDb.drizzle
        .update(menuItems)
        .set({ costPriceCents })
        .where(eq(menuItems.id, menuItemId));
    const storedCosts = async (orderId: string) =>
      (
        await testDb.drizzle
          .select({ unitCostCents: orderItems.unitCostCents })
          .from(orderItems)
          .where(eq(orderItems.orderId, orderId))
          .orderBy(orderItems.id)
      ).map((row) => row.unitCostCents);

    await setCost(400);
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    expect(await storedCosts(order.id)).toEqual([400]);
    // Cost is the owner's margin data; the mapped order never carries it.
    expect(order.items?.[0]).not.toHaveProperty("unitCostCents");

    await setCost(450);
    const updated = await service.addItemsToOrder(order.id, [
      { menuItemId, quantity: 1 },
    ]);
    expect(await storedCosts(order.id)).toEqual([400, 450]);
    expect(updated.items?.[1]).not.toHaveProperty("unitCostCents");

    await setCost(null);
    const unknownCost = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    expect(await storedCosts(unknownCost.id)).toEqual([null]);
    expect(await storedCosts(order.id)).toEqual([400, 450]);
  });

  it("rejects added items after payment completes without closing the order", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    await testDb.drizzle
      .update(orders)
      .set({ paymentStatus: "completed" })
      .where(eq(orders.id, order.id));

    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      await expect(
        service.addItemsToOrder(order.id, [{ menuItemId, quantity: 1 }]),
      ).rejects.toThrow("Cannot modify order total after payment is completed");
    } finally {
      consoleError.mockRestore();
    }

    const persistedItems = await testDb.drizzle
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    expect(persistedItems).toHaveLength(1);
  });

  it("rejects adding items to non-open orders", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    await service.updateOrderStatus(order.id, { status: "ready" });

    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      await expect(
        service.addItemsToOrder(order.id, [{ menuItemId, quantity: 1 }]),
      ).rejects.toThrow("Cannot add items to an order with status: ready");
    } finally {
      consoleError.mockRestore();
    }

    const persistedItems = await testDb.drizzle.select().from(orderItems);
    expect(persistedItems).toHaveLength(1);
  });

  it("rejects a stale expectedVersion when adding items", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    // Another actor advances the order between the client reading it and
    // sending its edit.
    await service.updateOrderStatus(order.id, { status: "confirmed" });

    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      await expect(
        service.addItemsToOrder(
          order.id,
          [{ menuItemId, quantity: 1 }],
          order.version,
        ),
      ).rejects.toThrow("Order version conflict");
    } finally {
      consoleError.mockRestore();
    }

    const persistedItems = await testDb.drizzle.select().from(orderItems);
    expect(persistedItems).toHaveLength(1);
  });

  it("rejects duplicate menu item lines that exceed available inventory together", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      await expect(
        service.createOrder({
          restaurantId,
          items: [
            { menuItemId, quantity: 6 },
            { menuItemId, quantity: 6 },
          ],
        }),
      ).rejects.toThrow("Insufficient inventory for Nasi Lemak");
    } finally {
      consoleError.mockRestore();
    }

    await expect(testDb.drizzle.select().from(orders)).resolves.toEqual([]);
    await expect(testDb.drizzle.select().from(orderItems)).resolves.toEqual([]);

    const [item] = await testDb.drizzle
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(item.inventoryCount).toBe(10);
    expect(item.orderCount).toBe(0);
  });

  it.each([
    ["order items insert", /insert into\s+"?order_items"?/i],
    ["inventory update", /update\s+"?menu_items"?/i],
  ])(
    "leaves no partial writes when the %s fails",
    async (_label, failurePattern) => {
      const service = new OrderService(
        withFailureInjection(testDb.bindings.DB, (sqlText) =>
          failurePattern.test(sqlText),
        ),
        { JWT_SECRET: "test" },
      );
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);

      try {
        // The surfaced message varies (drizzle wraps injected errors as
        // "Failed query: ..."), so only the rejection itself is asserted —
        // the no-partial-write checks below are the actual contract.
        await expect(service.createOrder(couponOrder)).rejects.toThrow();
      } finally {
        consoleError.mockRestore();
      }

      // Nothing from the failed attempt may remain: no orphan order, no
      // items, no coupon consumption, no inventory drift.
      await expect(testDb.drizzle.select().from(orders)).resolves.toEqual([]);
      await expect(testDb.drizzle.select().from(orderItems)).resolves.toEqual(
        [],
      );
      await expect(testDb.drizzle.select().from(couponUsage)).resolves.toEqual(
        [],
      );

      const [coupon] = await testDb.drizzle.select().from(coupons);
      expect(coupon.usedCount).toBe(0);

      const [item] = await testDb.drizzle
        .select()
        .from(menuItems)
        .where(eq(menuItems.id, menuItemId));
      expect(item.inventoryCount).toBe(10);
      expect(item.orderCount).toBe(0);

      const [restaurant] = await testDb.drizzle
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, restaurantId));
      expect(restaurant.totalOrders ?? 0).toBe(0);
    },
  );
});

// 這一組全部是「顧客送來的請求本身不成立」。#352 之前它們是
// `throw new Error("...")`，一路穿過 OrdersService、路由、app-factory 的
// sanitizer，最後變成 500 GENERIC_ERROR —— 顧客看到的是系統壞了，而不是
// 自己的單哪裡不對。斷言重點在 code / status / details，不在字串。
describe("OrderService createOrder business-rule rejections", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  const service = () =>
    new OrderService(testDb.bindings.DB, { JWT_SECRET: "test" });

  async function updateSettings(
    settings: NonNullable<typeof restaurants.$inferSelect.settings>,
  ) {
    await testDb.drizzle
      .update(restaurants)
      .set({ settings })
      .where(eq(restaurants.id, restaurantId));
  }

  // `rejects.toThrow` only ever proves "something threw". These rejections are
  // now carrying a code, a status and (for the minimum) structured details, so
  // the thrown value itself has to be inspected.
  async function rejectionOf(run: () => Promise<unknown>): Promise<ApiError> {
    try {
      await run();
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      return error as ApiError;
    }
    throw new Error("expected createOrder to reject, but it resolved");
  }

  it("rejects an order below the minimum as 400 MINIMUM_ORDER_NOT_MET with the shortfall", async () => {
    await updateSettings({
      taxRate: 0,
      serviceChargeRate: 0,
      minOrderAmount: 300,
      currency: "TWD",
    });

    const error = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 2 }],
      }),
    );

    expect(error.status).toBe(400);
    expect(error.code).toBe("MINIMUM_ORDER_NOT_MET");
    expect(error.details).toEqual(
      expect.objectContaining({
        minOrderAmount: 300,
        currentAmount: 20,
        shortfall: 280,
        currency: "TWD",
      }),
    );
  });

  it("formats the minimum-order message in the restaurant's own currency", async () => {
    await updateSettings({
      taxRate: 0,
      serviceChargeRate: 0,
      minOrderAmount: 300,
      currency: "TWD",
    });

    const twdError = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 2 }],
      }),
    );

    // The hardcoded `RM` was the bug: the live demo restaurant is TWD and was
    // being quoted Malaysian ringgit for a Taiwanese price.
    expect(twdError.message).toContain("NT$300");
    expect(twdError.message).not.toContain("RM");

    await updateSettings({
      taxRate: 0,
      serviceChargeRate: 0,
      minOrderAmount: 50,
      currency: "MYR",
    });

    const myrError = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 2 }],
      }),
    );

    expect(myrError.message).toContain("RM");
    expect(myrError.message).not.toContain("NT$");
    expect(myrError.details).toEqual(
      expect.objectContaining({ currency: "MYR", shortfall: 30 }),
    );
  });

  it("falls back to the platform default currency when the setting is missing", async () => {
    // Unset is not a misconfiguration: it is the state of every restaurant
    // created before the setting existed.
    await updateSettings({
      taxRate: 0,
      serviceChargeRate: 0,
      minOrderAmount: 300,
    });

    const error = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 2 }],
      }),
    );

    expect(error.details).toEqual(
      expect.objectContaining({ currency: DEFAULT_CURRENCY }),
    );
    expect(error.message).toContain(formatCurrency(300, DEFAULT_CURRENCY));
  });

  it("refuses to price an order against an unsupported currency setting", async () => {
    // This used to answer TWD, which is how a restaurant configured in a code
    // nobody supports took orders priced on the TWD step that the payment
    // side — always strict — then refused. Writing no order beats writing one
    // that can never be collected.
    await updateSettings({
      taxRate: 0,
      serviceChargeRate: 0,
      minOrderAmount: 300,
      currency: "XYZ",
    });

    const error = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 2 }],
      }),
    );

    expect(error.code).toBe("RESTAURANT_CURRENCY_INVALID");
    expect(error.status).toBe(500);
    expect(await testDb.drizzle.select().from(orders)).toHaveLength(0);
  });

  it("rejects an unavailable restaurant as 409 RESTAURANT_UNAVAILABLE", async () => {
    await testDb.drizzle
      .update(restaurants)
      .set({ isAvailable: false })
      .where(eq(restaurants.id, restaurantId));

    const error = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 1 }],
      }),
    );

    expect(error.status).toBe(409);
    expect(error.code).toBe("RESTAURANT_UNAVAILABLE");
  });

  it("rejects a deactivated or unknown table as 409 TABLE_UNAVAILABLE", async () => {
    const [inactiveTable] = await testDb.drizzle
      .insert(tables)
      .values({
        restaurantId,
        number: "A1",
        qrCode: "TABLE-A1-INACTIVE",
        isActive: false,
      })
      .returning({ id: tables.id });

    const deactivated = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        tableId: inactiveTable.id,
        items: [{ menuItemId, quantity: 1 }],
      }),
    );
    expect(deactivated.status).toBe(409);
    expect(deactivated.code).toBe("TABLE_UNAVAILABLE");

    // A sticker for a table that no longer exists reaches the same place.
    const unknown = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        tableId: inactiveTable.id + 9999,
        items: [{ menuItemId, quantity: 1 }],
      }),
    );
    expect(unknown.status).toBe(409);
    expect(unknown.code).toBe("TABLE_UNAVAILABLE");
  });

  it("rejects another restaurant's table as 409 TABLE_UNAVAILABLE", async () => {
    const otherId = "other-restaurant";
    await testDb.drizzle.insert(restaurants).values({
      id: otherId,
      name: "Other Restaurant",
      type: "restaurant",
      category: "casual",
      address: "2 Test St",
      district: "Test District",
      city: "Test City",
      phone: "0912345679",
      isAvailable: true,
    });
    const [foreignTable] = await testDb.drizzle
      .insert(tables)
      .values({
        restaurantId: otherId,
        number: "F1",
        qrCode: "TABLE-F1-FOREIGN",
        isActive: true,
      })
      .returning({ id: tables.id });

    const error = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        tableId: foreignTable.id,
        items: [{ menuItemId, quantity: 1 }],
      }),
    );
    expect(error.status).toBe(409);
    expect(error.code).toBe("TABLE_UNAVAILABLE");
  });

  it("rejects an unusable coupon code as 400 COUPON_INVALID", async () => {
    const error = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        couponCode: "NO-SUCH-CODE",
        items: [{ menuItemId, quantity: 1 }],
      }),
    );

    expect(error.status).toBe(400);
    expect(error.code).toBe("COUPON_INVALID");
    expect(error.message).toContain("優惠券驗證失敗");
  });

  it("claims guest slots atomically with each order and rolls back the overflow", async () => {
    const slotKeys = ["slot", "slot:1", "slot:2"];
    await testDb.drizzle
      .insert(ephemeralKv)
      .values({ key: "slot", value: "expired", expiresAt: new Date(0) });
    const tokens = ["a", "b", "c", "d"];
    const tokenExpiresAt = new Date(Date.now() + 14_400_000);
    const results = await Promise.allSettled(
      tokens.map((token) =>
        service().createOrder({
          restaurantId,
          customerInfo: { name: "Diner" },
          items: [{ menuItemId, quantity: 1 }],
          guestAccess: { token, slotKeys, tokenExpiresAt },
        }),
      ),
    );
    const accepted = results.flatMap((r) =>
      r.status === "fulfilled" ? [r.value.id] : [],
    );
    expect(accepted).toHaveLength(3);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "ACTIVE_GUEST_ORDER_EXISTS", status: 429 },
    });
    const rows = await testDb.drizzle.select().from(ephemeralKv);
    const keys = new Map(rows.map((row) => [row.key, row.value]));
    expect(keys.size).toBe(9);
    for (const [index, result] of results.entries()) {
      if (result.status === "rejected") continue;
      const id = result.value.id;
      const token = rows.find(
        (row) => row.key === `guest_token:${tokens[index]}`,
      )!;
      expect(token.expiresAt).toEqual(tokenExpiresAt);
      expect(JSON.parse(token.value)).toMatchObject({
        orderId: id,
        restaurantId,
        guestName: "Diner",
        createdAt: expect.any(Number),
      });
      const slot = keys.get(`guest_active_lookup:${id}`)!;
      expect(slotKeys).toContain(slot);
      expect(keys.get(slot)).toBe(id);
    }
    expect(await testDb.drizzle.select().from(orders)).toHaveLength(3);
    const [item] = await testDb.drizzle.select().from(menuItems);
    expect(item).toMatchObject({ inventoryCount: 7, orderCount: 3 });
  });

  it("only prices items from the order's restaurant on create and add", async () => {
    await seedMenuItem(testDb, "other-restaurant", 102);
    const foreignItems = [{ menuItemId: 102, quantity: 1 }];
    const unavailable = { status: 409, code: "MENU_ITEM_UNAVAILABLE" };
    await expect(
      service().createOrder({ restaurantId, items: foreignItems }),
    ).rejects.toMatchObject(unavailable);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    await expect(
      service().addItemsToOrder(order.id, foreignItems),
    ).rejects.toMatchObject(unavailable);
  });

  it("counts duplicate dishes together without merging customized lines", async () => {
    const items = [
      { menuItemId, quantity: 2, notes: "normal" },
      { menuItemId, quantity: 1, notes: "no peanuts" },
    ];
    const order = await service().createOrder({ restaurantId, items });
    const updated = await service().addItemsToOrder(order.id, items);
    expect(updated.items).toHaveLength(4);
    const [item] = await testDb.drizzle.select().from(menuItems);
    expect(item).toMatchObject({ inventoryCount: 4, orderCount: 6 });
  });

  // The up-front catalog check, as opposed to the lost-the-race case below.
  // Both conditions now answer with the same code and status; before #352 this
  // one was a 500 on every route and the race was a 500 too.
  it("rejects an unavailable menu item up front as 409 MENU_ITEM_UNAVAILABLE", async () => {
    await testDb.drizzle
      .update(menuItems)
      .set({ isAvailable: false })
      .where(eq(menuItems.id, menuItemId));

    const error = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 1 }],
      }),
    );

    expect(error.status).toBe(409);
    expect(error.code).toBe("MENU_ITEM_UNAVAILABLE");
    expect(error.details).toEqual(
      expect.objectContaining({ menuItemId, name: "Nasi Lemak" }),
    );
  });

  it("rejects a cart that exceeds stock up front as 409 INSUFFICIENT_INVENTORY", async () => {
    // Two lines of the same dish: 6 + 6 against 10 in stock. `requested` is
    // the running total, which is the only number that explains the refusal —
    // neither line is individually too large.
    const error = await rejectionOf(() =>
      service().createOrder({
        restaurantId,
        items: [
          { menuItemId, quantity: 6 },
          { menuItemId, quantity: 6 },
        ],
      }),
    );

    expect(error.status).toBe(409);
    expect(error.code).toBe("INSUFFICIENT_INVENTORY");
    expect(error.details).toEqual(
      expect.objectContaining({
        menuItemId,
        name: "Nasi Lemak",
        requested: 12,
        available: 10,
      }),
    );

    // Nothing was written on the way to the refusal.
    await expect(testDb.drizzle.select().from(orders)).resolves.toEqual([]);
  });

  it("rejects stock lost between the availability check and the write as 409 INSUFFICIENT_INVENTORY", async () => {
    // prepareOrderItems sees 10 in stock; another order drains it before the
    // batch lands, so the conditional inventory update matches no rows and the
    // batch trips the `restaurants.id` NOT NULL sentinel. That race used to
    // surface as a 500 (#352) even though the modify-order path had been
    // answering the identical condition with 409 INSUFFICIENT_INVENTORY.
    const racingService = new OrderService(
      withBeforeBatch(testDb.bindings.DB as unknown as D1Database, async () => {
        await testDb.drizzle
          .update(menuItems)
          .set({ inventoryCount: 0 })
          .where(eq(menuItems.id, menuItemId));
      }),
      { JWT_SECRET: "test" },
    );

    const error = await rejectionOf(() =>
      racingService.createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 1 }],
      }),
    );

    expect(error.status).toBe(409);
    expect(error.code).toBe("INSUFFICIENT_INVENTORY");

    // The whole batch rolled back with it: no orphan order or items.
    await expect(testDb.drizzle.select().from(orders)).resolves.toEqual([]);
    await expect(testDb.drizzle.select().from(orderItems)).resolves.toEqual([]);
  });
});

describe("OrderService cancelOrder atomicity", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  it("restores inventory and sold count only for the cancellation that changes order status", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });

    const [afterCreate] = await testDb.drizzle
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(afterCreate).toMatchObject({ inventoryCount: 8, orderCount: 2 });

    await expect(service.cancelOrder(order.id, "customer")).resolves.toEqual(
      expect.objectContaining({ status: "cancelled" }),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      await expect(service.cancelOrder(order.id, "duplicate")).rejects.toThrow(
        "Order cannot be cancelled",
      );
    } finally {
      consoleError.mockRestore();
    }

    const [afterDuplicateCancel] = await testDb.drizzle
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(afterDuplicateCancel).toMatchObject({
      inventoryCount: 10,
      orderCount: 0,
    });
  });

  it("does not double-restore inventory or sold count for concurrent duplicate cancellations", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const order = await service.createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      const results = await Promise.allSettled([
        service.cancelOrder(order.id, "customer"),
        service.cancelOrder(order.id, "duplicate"),
      ]);

      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      const rejected = results.filter(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      );
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toEqual(
        expect.objectContaining({ message: "Order cannot be cancelled" }),
      );
    } finally {
      consoleError.mockRestore();
    }

    const [afterConcurrentCancel] = await testDb.drizzle
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(afterConcurrentCancel).toMatchObject({
      inventoryCount: 10,
      orderCount: 0,
    });

    const [persistedOrder] = await testDb.drizzle
      .select()
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(persistedOrder.status).toBe("cancelled");
  });
});

async function seedCoupon(testDb: TestDatabase) {
  await testDb.drizzle.insert(coupons).values({
    restaurantId,
    code: "SAVE5",
    name: "RM5 off",
    discountType: "fixed",
    discountValueCents: 500,
    usageLimit: 5,
    usedCount: 0,
    validFrom: new Date("2020-01-01T00:00:00.000Z"),
    validTo: new Date("2099-12-31T00:00:00.000Z"),
    isActive: true,
    isVisible: true,
  });
}

describe("OrderService changeOrderItemQuantity", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  const service = () =>
    new OrderService(testDb.bindings.DB, { JWT_SECRET: "test" });

  async function menuItemRow() {
    const [row] = await testDb.drizzle
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    return row;
  }

  function silenceServiceErrors() {
    return vi.spyOn(console, "error").mockImplementation(() => undefined);
  }

  it("reduces a line, restores its stock, and recomputes the total", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 3 }],
    });
    expect((await menuItemRow()).inventoryCount).toBe(7);

    const lineId = order.items![0].id;
    const updated = await service().changeOrderItemQuantity(
      order.id,
      lineId,
      1,
    );

    expect(updated.items).toHaveLength(1);
    expect(updated.items![0]).toMatchObject({ quantity: 1, totalPrice: 10 });
    expect(updated.subtotal).toBe(10);
    expect(updated.totalAmount).toBe(10);
    // The two the kitchen no longer needs go back on the shelf.
    expect((await menuItemRow()).inventoryCount).toBe(9);
    expect(updated.version).toBe(order.version + 1);
  });

  it("increases a line and takes the extra stock", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    const updated = await service().changeOrderItemQuantity(
      order.id,
      order.items![0].id,
      4,
    );

    expect(updated.items![0]).toMatchObject({ quantity: 4, totalPrice: 40 });
    expect(updated.subtotal).toBe(40);
    expect((await menuItemRow()).inventoryCount).toBe(6);
  });

  it("rejects a quantity change after payment completes without closing the order", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    await testDb.drizzle
      .update(orders)
      .set({ paymentStatus: "completed" })
      .where(eq(orders.id, order.id));

    const consoleError = silenceServiceErrors();
    try {
      await expect(
        service().changeOrderItemQuantity(order.id, order.items![0].id, 2),
      ).rejects.toThrow("Cannot modify order total after payment is completed");
    } finally {
      consoleError.mockRestore();
    }

    expect((await menuItemRow()).inventoryCount).toBe(9);
  });

  it("rejects quantity changes to platform-owned orders", async () => {
    const order = await service().createOrder({
      restaurantId,
      orderSource: "uber_eats",
      items: [{ menuItemId, quantity: 1 }],
    });

    const consoleError = silenceServiceErrors();
    try {
      await expect(
        service().changeOrderItemQuantity(order.id, order.items![0].id, 2),
      ).rejects.toThrow(
        "Cannot modify order total for a uber_eats platform order",
      );
    } finally {
      consoleError.mockRestore();
    }

    expect((await menuItemRow()).inventoryCount).toBe(9);
  });

  it("recomputes the member projection after each total-changing item edit", async () => {
    const customerId = "customer-order-edit-projection";
    await testDb.drizzle.insert(customers).values({
      id: customerId,
      displayName: "Order Editor",
    });
    const order = await service().createOrder({
      restaurantId,
      customerId,
      items: [{ menuItemId, quantity: 1 }],
    });

    await service().changeOrderItemQuantity(order.id, order.items![0].id, 3);
    let [member] = await testDb.drizzle
      .select({ totalSpentCents: restaurantCustomers.totalSpentCents })
      .from(restaurantCustomers)
      .where(eq(restaurantCustomers.customerId, customerId));
    // The projection stores cents; the menu price above is 10 major units.
    expect(member?.totalSpentCents).toBe(3000);

    await service().addItemsToOrder(order.id, [{ menuItemId, quantity: 1 }]);
    [member] = await testDb.drizzle
      .select({ totalSpentCents: restaurantCustomers.totalSpentCents })
      .from(restaurantCustomers)
      .where(eq(restaurantCustomers.customerId, customerId));
    expect(member?.totalSpentCents).toBe(4000);
  });

  it("removes a line entirely when the quantity is 0", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [
        { menuItemId, quantity: 2 },
        { menuItemId, quantity: 1, notes: "no chilli" },
      ],
    });
    expect((await menuItemRow()).inventoryCount).toBe(7);

    const updated = await service().changeOrderItemQuantity(
      order.id,
      order.items![0].id,
      0,
    );

    expect(updated.items).toHaveLength(1);
    expect(updated.items![0].notes).toBe("no chilli");
    expect(updated.subtotal).toBe(10);
    expect((await menuItemRow()).inventoryCount).toBe(9);

    const persisted = await testDb.drizzle
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    expect(persisted).toHaveLength(1);
  });

  it("refuses to remove the last line, so an empty order cannot exist", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    const consoleError = silenceServiceErrors();
    try {
      await expect(
        service().changeOrderItemQuantity(order.id, order.items![0].id, 0),
      ).rejects.toThrow("Cannot remove the last item");
    } finally {
      consoleError.mockRestore();
    }

    const persisted = await testDb.drizzle
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    expect(persisted).toHaveLength(1);
  });

  it("moves the items with an order that staff advance directly", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [
        { menuItemId, quantity: 1 },
        { menuItemId, quantity: 1 },
        { menuItemId, quantity: 1 },
      ],
    });
    const [, second, third] = order.items!.map((item) => item.id);
    await testDb.drizzle
      .update(orderItems)
      .set({ status: "ready" })
      .where(eq(orderItems.id, second));
    await testDb.drizzle
      .update(orderItems)
      .set({ status: "cancelled" })
      .where(eq(orderItems.id, third));
    const statuses = async () =>
      (
        await testDb.drizzle
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id))
          .orderBy(orderItems.id)
      ).map((line) => [line.status, line.preparedAt !== null]);

    const consoleError = silenceServiceErrors();
    try {
      await expect(
        service().updateOrderStatus(order.id, {
          status: "preparing",
          expectedVersion: order.version + 5,
        }),
      ).rejects.toThrow("Order version conflict");
    } finally {
      consoleError.mockRestore();
    }
    expect((await statuses())[0]).toEqual(["pending", false]);

    // The kitchen moving the parent after one dish leaves the others alone.
    await service().updateOrderStatus(order.id, {
      status: "preparing",
      keepItemStatuses: true,
    });
    expect((await statuses())[0]).toEqual(["pending", false]);

    await service().updateOrderStatus(order.id, { status: "preparing" });
    expect(await statuses()).toEqual([
      ["preparing", false],
      ["ready", false],
      ["cancelled", false],
    ]);

    await service().updateOrderStatus(order.id, { status: "ready" });
    expect(await statuses()).toEqual([
      ["ready", true],
      ["ready", false],
      ["cancelled", false],
    ]);
  });

  it("refuses to edit an order the kitchen has already started", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });
    await service().updateOrderStatus(order.id, { status: "preparing" });

    const consoleError = silenceServiceErrors();
    try {
      await expect(
        service().changeOrderItemQuantity(order.id, order.items![0].id, 1),
      ).rejects.toThrow(
        "Cannot modify items on an order with status: preparing",
      );
    } finally {
      consoleError.mockRestore();
    }

    // Nothing moved: not the line, not the shelf.
    const [line] = await testDb.drizzle
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    expect(line.quantity).toBe(2);
    expect((await menuItemRow()).inventoryCount).toBe(8);
  });

  it("rejects a stale expectedVersion before anything moves", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 3 }],
    });
    // Someone else advances the order first.
    await service().updateOrderStatus(order.id, { status: "confirmed" });

    const consoleError = silenceServiceErrors();
    try {
      await expect(
        service().changeOrderItemQuantity(
          order.id,
          order.items![0].id,
          1,
          order.version,
        ),
      ).rejects.toThrow("Order version conflict");
    } finally {
      consoleError.mockRestore();
    }

    const [line] = await testDb.drizzle
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    expect(line.quantity).toBe(3);
    expect((await menuItemRow()).inventoryCount).toBe(7);
  });

  it("refuses an increase the shelf cannot cover, leaving the order untouched", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    const consoleError = silenceServiceErrors();
    try {
      await expect(
        service().changeOrderItemQuantity(order.id, order.items![0].id, 20),
      ).rejects.toThrow("Insufficient inventory");
    } finally {
      consoleError.mockRestore();
    }

    const [line] = await testDb.drizzle
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    expect(line.quantity).toBe(1);
    expect((await menuItemRow()).inventoryCount).toBe(9);
    // The order row must not have advanced either -- a version bump with no
    // change is how a client's next optimistic write gets rejected for nothing.
    const refreshed = await service().getOrder(order.id);
    expect(refreshed!.version).toBe(order.version);
  });

  it("refuses an item id that belongs to a different order", async () => {
    const mine = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    const theirs = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    const consoleError = silenceServiceErrors();
    try {
      await expect(
        service().changeOrderItemQuantity(mine.id, theirs.items![0].id, 0),
      ).rejects.toThrow("Order item not found");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("restores ingredient stock proportionally when a line shrinks", async () => {
    const [ingredient] = await testDb.drizzle
      .insert(ingredientDefinitions)
      .values({
        restaurantId,
        name: "Rice",
        unit: "kg",
        currentStock: 20,
        isActive: true,
      } as never)
      .returning({ id: ingredientDefinitions.id });
    await testDb.drizzle.insert(menuItemIngredients).values({
      menuItemId,
      ingredientId: ingredient.id,
      quantityPerServing: 0.25,
      unit: "kg",
      isOptional: false,
    } as never);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 4 }],
    });
    const [afterOrder] = await testDb.drizzle
      .select({ currentStock: ingredientDefinitions.currentStock })
      .from(ingredientDefinitions)
      .where(eq(ingredientDefinitions.id, ingredient.id));
    expect(afterOrder.currentStock).toBeCloseTo(19);

    await service().changeOrderItemQuantity(order.id, order.items![0].id, 1);

    const [afterShrink] = await testDb.drizzle
      .select({ currentStock: ingredientDefinitions.currentStock })
      .from(ingredientDefinitions)
      .where(eq(ingredientDefinitions.id, ingredient.id));
    expect(afterShrink.currentStock).toBeCloseTo(19.75);

    const ledger = await testDb.drizzle
      .select({
        delta: ingredientStockMovements.delta,
        reason: ingredientStockMovements.reason,
      })
      .from(ingredientStockMovements)
      .where(eq(ingredientStockMovements.orderId, order.id));
    expect(ledger).toEqual([
      expect.objectContaining({ delta: -1, reason: "order_consumption" }),
      expect.objectContaining({ delta: 0.75, reason: "order_item_removal" }),
    ]);
  });

  it("requires cancel and reorder for coupon-bearing item changes", async () => {
    // A 5-off coupon on a 30 order. Shrinking to a single 10 item leaves 5 due,
    // and shrinking further would drive the arithmetic below zero.
    await seedCoupon(testDb);
    const order = await service().createOrder({
      restaurantId,
      couponCode: "SAVE5",
      items: [{ menuItemId, quantity: 3 }],
    });
    expect(order.totalAmount).toBe(25);
    expect(order).toMatchObject({ couponCode: "SAVE5", discountAmount: 5 });

    await expect(
      service().changeOrderItemQuantity(order.id, order.items![0].id, 1),
    ).rejects.toThrow("Cancel and reorder");
    await expect(
      service().addItemsToOrder(order.id, [{ menuItemId, quantity: 1 }]),
    ).rejects.toThrow("Cancel and reorder");
    expect((await service().getOrder(order.id))?.totalAmount).toBe(25);
  });
});

/**
 * #278. The acceptance criteria are lifecycle properties, so they are checked
 * through OrderService rather than against the consumption service directly --
 * the wiring (claim before the batch, ledger rows inside it, restore on
 * cancel) is the part that can regress without the unit tests noticing.
 */
describe("OrderService ingredient consumption", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  const service = () =>
    new OrderService(
      testDb.bindings.DB as unknown as D1Database,
      {
        JWT_SECRET: "test-secret",
      } as never,
    );

  async function seedIngredientWithRecipe(
    quantityPerServing: number,
    overrides: Record<string, unknown> = {},
  ) {
    const [ingredient] = await testDb.drizzle
      .insert(ingredientDefinitions)
      .values({
        restaurantId,
        name: "Rice",
        unit: "kg",
        currentStock: 20,
        isActive: true,
        ...overrides,
      } as never)
      .returning({ id: ingredientDefinitions.id });

    await testDb.drizzle.insert(menuItemIngredients).values({
      menuItemId,
      ingredientId: ingredient.id,
      quantityPerServing,
      unit: "kg",
      isOptional: false,
    } as never);

    return ingredient.id;
  }

  async function stockOf(ingredientId: number) {
    const [row] = await testDb.drizzle
      .select({ currentStock: ingredientDefinitions.currentStock })
      .from(ingredientDefinitions)
      .where(eq(ingredientDefinitions.id, ingredientId));
    return row?.currentStock ?? null;
  }

  async function ledgerFor(orderId: string) {
    return testDb.drizzle
      .select({
        delta: ingredientStockMovements.delta,
        reason: ingredientStockMovements.reason,
      })
      .from(ingredientStockMovements)
      .where(eq(ingredientStockMovements.orderId, orderId));
  }

  it("deducts ingredient stock when the order is placed", async () => {
    const rice = await seedIngredientWithRecipe(0.25);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });

    expect(await stockOf(rice)).toBeCloseTo(19.5);
    // The ledger row carries the order, which is what makes the cancellation
    // reversible without consulting the recipe again.
    expect(await ledgerFor(order.id)).toEqual([
      expect.objectContaining({ delta: -0.5, reason: "order_consumption" }),
    ]);
  });

  it("leaves a dish with no recipe alone", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });

    expect(order.id).toBeTruthy();
    expect(await ledgerFor(order.id)).toEqual([]);
  });

  it("restores ingredient stock when the order is cancelled", async () => {
    const rice = await seedIngredientWithRecipe(0.5);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 3 }],
    });
    expect(await stockOf(rice)).toBeCloseTo(18.5);

    await service().cancelOrder(order.id, "Customer changed their mind");

    expect(await stockOf(rice)).toBe(20);
    expect(await ledgerFor(order.id)).toEqual([
      expect.objectContaining({ reason: "order_consumption" }),
      expect.objectContaining({ delta: 1.5, reason: "order_cancellation" }),
    ]);
  });

  it("does not restore a second time when the order was already cancelled", async () => {
    const rice = await seedIngredientWithRecipe(0.5);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });
    await service().cancelOrder(order.id, "First cancel");
    expect(await stockOf(rice)).toBe(20);

    // The restore runs only after the cancel row is confirmed changed. A
    // conditional UPDATE matching zero rows is not a batch failure, so if the
    // order were restored first its ledger row would already be durable and
    // undoing the stock would leave a movement nothing can reconcile.
    await expect(
      service().cancelOrder(order.id, "Second cancel"),
    ).rejects.toThrow(/cannot be cancelled/i);

    expect(await stockOf(rice)).toBe(20);
    expect(await ledgerFor(order.id)).toHaveLength(2);
  });

  it("restores exactly once when two cancellations race", async () => {
    const rice = await seedIngredientWithRecipe(0.5);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });
    expect(await stockOf(rice)).toBeCloseTo(19);

    // Both calls read the order while it is still cancellable, so both get
    // past the status guard at the top of cancelOrder. Only one of their
    // conditional UPDATEs can match a row -- and the loser must not restore,
    // because a zero-match UPDATE is not a batch failure and its ledger row
    // would already be durable.
    const results = await Promise.allSettled([
      service().cancelOrder(order.id, "A"),
      service().cancelOrder(order.id, "B"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);

    expect(await stockOf(rice)).toBe(20);
    expect(await ledgerFor(order.id)).toEqual([
      expect.objectContaining({ reason: "order_consumption" }),
      expect.objectContaining({ delta: 1, reason: "order_cancellation" }),
    ]);
  });

  it("leaves no partial add effects when add-items races cancellation", async () => {
    const rice = await seedIngredientWithRecipe(0.5);
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    await Promise.allSettled([
      service().addItemsToOrder(order.id, [{ menuItemId, quantity: 1 }]),
      service().cancelOrder(order.id, "Concurrent cancellation"),
    ]);

    const [persisted] = await testDb.drizzle
      .select({ status: orders.status })
      .from(orders)
      .where(eq(orders.id, order.id));
    const items = await testDb.drizzle
      .select({ quantity: orderItems.quantity })
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));

    if (persisted.status === "cancelled") {
      const [net] = await testDb.drizzle
        .select({
          net: sql<number>`COALESCE(SUM(${ingredientStockMovements.delta}), 0)`,
        })
        .from(ingredientStockMovements)
        .where(eq(ingredientStockMovements.orderId, order.id));
      expect(net.net).toBeCloseTo(0);
      expect(await stockOf(rice)).toBe(20);
    } else {
      // Cancellation lost its CAS, so only a complete add (never an orphan
      // item/inventory movement) may be visible.
      expect(items).toHaveLength(2);
      expect(await stockOf(rice)).toBeCloseTo(19);
    }
  });

  it("aborts a stale add batch before any dependent write", async () => {
    const rice = await seedIngredientWithRecipe(0.5);
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    const [before] = await testDb.drizzle
      .select({
        subtotalCents: orders.subtotalCents,
        totalAmountCents: orders.totalAmountCents,
        version: orders.version,
      })
      .from(orders)
      .where(eq(orders.id, order.id));

    const staleService = new OrderService(
      withBeforeBatch(testDb.bindings.DB as unknown as D1Database, async () => {
        await testDb.drizzle
          .update(orders)
          .set({ version: sql`${orders.version} + 1` })
          .where(eq(orders.id, order.id));
      }),
      { JWT_SECRET: "test-secret" } as never,
    );

    await expect(
      staleService.addItemsToOrder(order.id, [{ menuItemId, quantity: 1 }]),
    ).rejects.toThrow("Order cannot accept items");

    const [persisted] = await testDb.drizzle
      .select({
        subtotalCents: orders.subtotalCents,
        totalAmountCents: orders.totalAmountCents,
        version: orders.version,
      })
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(persisted).toEqual({
      ...before,
      version: before.version + 1,
    });
    expect(
      await testDb.drizzle
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id)),
    ).toHaveLength(1);
    const [menuStock] = await testDb.drizzle
      .select({
        inventoryCount: menuItems.inventoryCount,
        orderCount: menuItems.orderCount,
      })
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(menuStock).toMatchObject({ inventoryCount: 9, orderCount: 1 });
    expect(await stockOf(rice)).toBeCloseTo(19.5);
    expect(await ledgerFor(order.id)).toHaveLength(1);
  });

  it("keeps the customer's note and puts the cancellation reason in internalNotes", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
      notes: "不要香菜",
    });

    await service().cancelOrder(order.id, "Waiting list entry cancelled");

    const [row] = await testDb.drizzle
      .select({ notes: orders.notes, internalNotes: orders.internalNotes })
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(row.notes).toBe("不要香菜");
    expect(row.internalNotes).toBe("Waiting list entry cancelled");
  });

  it("deducts again when items are added to an existing order", async () => {
    const rice = await seedIngredientWithRecipe(0.5);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    await service().addItemsToOrder(order.id, [{ menuItemId, quantity: 2 }]);

    expect(await stockOf(rice)).toBeCloseTo(18.5);
    expect(await ledgerFor(order.id)).toHaveLength(2);
  });

  it("rolls back create, add, and cancel together when an ingredient ledger write fails", async () => {
    const rice = await seedIngredientWithRecipe(0.5);
    const rejectsLedgerWrite = async (operation: () => Promise<unknown>) => {
      await testDb.bindings.DB.exec(
        "CREATE TRIGGER fail_order_ledger BEFORE INSERT ON ingredient_stock_movements BEGIN SELECT RAISE(ABORT, 'forced ledger failure'); END",
      );
      try {
        await expect(operation()).rejects.toThrow("forced ledger failure");
      } finally {
        await testDb.bindings.DB.exec("DROP TRIGGER fail_order_ledger");
      }
    };

    await rejectsLedgerWrite(() =>
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 1 }],
      }),
    );
    expect(await testDb.drizzle.select().from(orders)).toEqual([]);
    expect(await stockOf(rice)).toBe(20);
    let [menuStock] = await testDb.drizzle
      .select({
        inventoryCount: menuItems.inventoryCount,
        orderCount: menuItems.orderCount,
      })
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(menuStock).toMatchObject({ inventoryCount: 10, orderCount: 0 });

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    const [beforeFailedMutations] = await testDb.drizzle
      .select({
        status: orders.status,
        version: orders.version,
        subtotalCents: orders.subtotalCents,
        totalAmountCents: orders.totalAmountCents,
      })
      .from(orders)
      .where(eq(orders.id, order.id));
    await rejectsLedgerWrite(() =>
      service().addItemsToOrder(order.id, [{ menuItemId, quantity: 1 }]),
    );
    expect(await testDb.drizzle.select().from(orderItems)).toHaveLength(1);
    expect(await stockOf(rice)).toBeCloseTo(19.5);
    [menuStock] = await testDb.drizzle
      .select({
        inventoryCount: menuItems.inventoryCount,
        orderCount: menuItems.orderCount,
      })
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(menuStock).toMatchObject({ inventoryCount: 9, orderCount: 1 });

    await rejectsLedgerWrite(() =>
      service().cancelOrder(order.id, "Failure injection"),
    );
    const [persisted] = await testDb.drizzle
      .select({
        status: orders.status,
        version: orders.version,
        subtotalCents: orders.subtotalCents,
        totalAmountCents: orders.totalAmountCents,
      })
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(persisted).toEqual(beforeFailedMutations);
    expect(await stockOf(rice)).toBeCloseTo(19.5);
    [menuStock] = await testDb.drizzle
      .select({
        inventoryCount: menuItems.inventoryCount,
        orderCount: menuItems.orderCount,
      })
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(menuStock).toMatchObject({ inventoryCount: 9, orderCount: 1 });
    expect(await ledgerFor(order.id)).toHaveLength(1);
  });

  it("stamps cancelledAt so the projected field is not always null", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    await service().cancelOrder(order.id, "Changed their mind");

    const [row] = await testDb.drizzle
      .select({ cancelledAt: orders.cancelledAt })
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(row.cancelledAt).toBeInstanceOf(Date);
  });

  async function preOrderRequest() {
    const [entry] = await testDb.drizzle
      .insert(waitingList)
      .values({
        id: "018f0000-0000-7000-8000-000000000901",
        restaurantId,
        customerName: "Pre-order customer",
        customerPhone: "0912345678",
        partySize: 2,
        queueNumber: 1,
        status: "waiting",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      } as never)
      .returning({ id: waitingList.id });

    return {
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
      waitingListId: entry.id,
      waitingListCustomerPhone: "0912345678",
    };
  }

  it("refuses a pre-order if its ticket closes while the cart is priced", async () => {
    const request = await preOrderRequest();
    const racingService = new OrderService(
      withBeforeBatch(testDb.bindings.DB as unknown as D1Database, async () => {
        await testDb.drizzle
          .update(waitingList)
          .set({ status: "cancelled" })
          .where(eq(waitingList.id, request.waitingListId));
      }),
      { JWT_SECRET: "test" },
    );

    await expect(racingService.createOrder(request)).rejects.toThrow(
      "WAITING_LIST_TICKET_NOT_ACTIVE",
    );
    expect(await testDb.drizzle.select().from(orders)).toHaveLength(0);
    const [item] = await testDb.drizzle.select().from(menuItems);
    expect(item.inventoryCount).toBe(10);
  });

  it("invalidates pending order edits when seating the party", async () => {
    const request = await preOrderRequest();
    const order = await service().createOrder(request);
    const [table] = await testDb.drizzle
      .insert(tables)
      .values({ restaurantId, number: "A1", qrCode: "A1" })
      .returning();
    const [confirmed] = await service().confirmWaitingListPreOrders(
      request.waitingListId,
      table.id,
    );
    expect(confirmed).toMatchObject({
      status: "confirmed",
      tableId: table.id,
      version: (order.version ?? 0) + 1,
    });
    const [audit] = await testDb.drizzle
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.resourceId, order.id));
    expect(audit).toMatchObject({
      action: "order_confirm",
      restaurantId,
      changes: {
        before: { status: "pending" },
        after: { status: "confirmed" },
        metadata: {
          source: "waiting_list",
          waitingListId: request.waitingListId,
        },
      },
    });
  });

  it("restores both inventories when a waiting list entry is cancelled", async () => {
    const rice = await seedIngredientWithRecipe(0.5);
    const request = await preOrderRequest();
    const order = await service().createOrder(request);
    expect(await stockOf(rice)).toBeCloseTo(19);

    await service().cancelWaitingListPreOrders(request.waitingListId);

    // The bare UPDATE this replaced restored neither of these.
    expect(await stockOf(rice)).toBe(20);
    const [item] = await testDb.drizzle
      .select({ inventoryCount: menuItems.inventoryCount })
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(item.inventoryCount).toBe(10);
    expect(await ledgerFor(order.id)).toEqual([
      expect.objectContaining({ reason: "order_consumption" }),
      expect.objectContaining({ delta: 1, reason: "order_cancellation" }),
    ]);
  });

  it("restores inventory when cancelled through the status endpoint's path", async () => {
    const rice = await seedIngredientWithRecipe(0.5);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });
    expect(await stockOf(rice)).toBeCloseTo(19);

    // PUT /orders/:id/status reaches updateOrderStatus, which used to flip the
    // status with a bare UPDATE and restore nothing (#282).
    await service().updateOrderStatus(order.id, {
      status: "cancelled",
      notes: "Cancelled from the status endpoint",
    });

    expect(await stockOf(rice)).toBe(20);
    const [item] = await testDb.drizzle
      .select({ inventoryCount: menuItems.inventoryCount })
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    expect(item.inventoryCount).toBe(10);
    expect(await ledgerFor(order.id)).toEqual([
      expect.objectContaining({ reason: "order_consumption" }),
      expect.objectContaining({ delta: 1, reason: "order_cancellation" }),
    ]);
  });

  it("cancels an order that is already being prepared", async () => {
    const rice = await seedIngredientWithRecipe(0.5);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
    });
    await service().updateOrderStatus(order.id, { status: "confirmed" });
    const preparing = await service().updateOrderStatus(order.id, {
      status: "preparing",
    });

    // ORDER_STATUS_TRANSITIONS allows preparing -> cancelled, and
    // cancellableOrderStatuses is now aligned with it.
    await service().cancelOrder(order.id, "Kitchen ran out");

    expect(await stockOf(rice)).toBe(20);
    expect(preparing.status).toBe("preparing");
  });

  it("reports a version conflict as a version conflict, not as uncancellable", async () => {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    // The API maps these two to different codes, so the delegation must not
    // collapse them.
    await expect(
      service().cancelOrder(order.id, "Stale", order.version + 99),
    ).rejects.toThrow(/version conflict/i);
  });

  it("puts the ingredients back when the order's own batch fails", async () => {
    const rice = await seedIngredientWithRecipe(0.5);

    await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 2 }],
      clientMutationId: "duplicate-mutation",
    });
    expect(await stockOf(rice)).toBeCloseTo(19);

    // (restaurant_id, client_mutation_id) is uniquely indexed, so this insert
    // fails inside the batch -- after the ingredients were already deducted in
    // a batch of their own. That is the compensation path; without it the
    // stock would stay down with no order and no ledger row to explain it.
    await expect(
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 2 }],
        clientMutationId: "duplicate-mutation",
      }),
    ).rejects.toThrow();

    expect(await stockOf(rice)).toBeCloseTo(19);
    // The failed order's ledger rows died with its batch, and the revert
    // deliberately writes none of its own.
    const allRows = await testDb.drizzle
      .select({ delta: ingredientStockMovements.delta })
      .from(ingredientStockMovements);
    expect(allRows).toHaveLength(1);
  });

  it("does not deduct twice when the order fails to be created", async () => {
    const rice = await seedIngredientWithRecipe(0.5);

    // inventoryCount is 10, so this is refused by the menu-item claim that
    // runs before ingredients are touched at all.
    await expect(
      service().createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 99 }],
      }),
    ).rejects.toThrow(/Insufficient inventory/);

    expect(await stockOf(rice)).toBe(20);
  });
});

describe("OrderService currency precision", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  const service = () =>
    new OrderService(testDb.bindings.DB, { JWT_SECRET: "test" });

  async function configure(
    settings: NonNullable<typeof restaurants.$inferSelect.settings>,
    priceCents: number,
  ) {
    await testDb.drizzle
      .update(restaurants)
      .set({ settings })
      .where(eq(restaurants.id, restaurantId));
    await testDb.drizzle
      .update(menuItems)
      .set({ priceCents, options: null })
      .where(eq(menuItems.id, menuItemId));
  }

  async function storedOrder(id: string) {
    const [row] = await testDb.drizzle
      .select()
      .from(orders)
      .where(eq(orders.id, id));
    return row;
  }

  it("names the restaurant's currency on listed and fetched orders", async () => {
    await configure({ currency: "MYR" }, 1250);
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    const listed = await service().getOrders({ restaurantId });
    expect(listed.orders[0]).toMatchObject({
      id: order.id,
      totalAmount: 12.5,
      currency: "MYR",
      restaurant: { id: restaurantId, name: "Price Test Restaurant" },
    });
    // Settings are read to name the currency, not handed to the caller.
    expect(listed.orders[0]?.restaurant).not.toHaveProperty("settings");
    expect(await service().getOrder(order.id)).toMatchObject({
      currency: "MYR",
    });

    // Unset is the platform default; an invalid value labels as the default
    // rather than failing a history list that spans restaurants.
    for (const settings of [{}, { currency: "USD" as never }]) {
      await testDb.drizzle
        .update(restaurants)
        .set({ settings })
        .where(eq(restaurants.id, restaurantId));
      const relisted = await service().getOrders({ restaurantId });
      expect(relisted.orders[0]?.currency).toBe("TWD");
    }
  });

  it("rounds a TWD service charge to whole dollars: NT$155 + 10% = NT$171", async () => {
    await configure({ currency: "TWD", serviceChargeRate: 0.1 }, 15500);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    // Used to be 1550 / 17050: NT$170.50, which no till can take.
    expect(await storedOrder(order.id)).toMatchObject({
      subtotalCents: 15500,
      serviceChargeCents: 1600,
      totalAmountCents: 17100,
    });
  });

  it("rounds TWD tax: 5% on NT$355 = NT$18, total NT$373", async () => {
    await configure({ currency: "TWD", taxRate: 0.05 }, 35500);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    expect(await storedOrder(order.id)).toMatchObject({
      taxAmountCents: 1800,
      totalAmountCents: 37300,
    });
  });

  it("keeps sen for MYR: RM155 + 10% = RM15.50", async () => {
    await configure({ currency: "MYR", serviceChargeRate: 0.1 }, 15500);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    expect(await storedOrder(order.id)).toMatchObject({
      serviceChargeCents: 1550,
      totalAmountCents: 17050,
    });
  });

  it("rounds a 15% TWD coupon on NT$155 to NT$23", async () => {
    await configure({ currency: "TWD" }, 15500);
    await testDb.drizzle.insert(coupons).values({
      restaurantId,
      code: "PCT15",
      name: "15% off",
      discountType: "percentage",
      discountPercentageBps: 1500,
      validFrom: new Date("2020-01-01T00:00:00.000Z"),
      validTo: new Date("2099-12-31T00:00:00.000Z"),
      isActive: true,
      isVisible: true,
    });

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
      couponCode: "PCT15",
    });

    expect(await storedOrder(order.id)).toMatchObject({
      discountAmountCents: 2300,
      totalAmountCents: 13200,
    });
    const [usage] = await testDb.drizzle.select().from(couponUsage);
    expect(usage).toMatchObject({
      discountAmountCents: 2300,
      originalAmountCents: 15500,
      finalAmountCents: 13200,
    });
  });

  it("rounds a TWD staff discount to whole dollars", async () => {
    await configure({ currency: "TWD", serviceChargeRate: 0.1 }, 15500);
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    // 15% of NT$155 = NT$23.25 → NT$23; 10% service on NT$132 → NT$13.
    await service().applyOrderDiscount(order.id, 15);

    expect(await storedOrder(order.id)).toMatchObject({
      serviceChargeCents: 1300,
      discountAmountCents: 2300,
      totalAmountCents: 14500,
    });
  });

  it("charges tax and service after a coupon, so a free order is free", async () => {
    await configure(
      { currency: "TWD", taxRate: 0.05, serviceChargeRate: 0.1 },
      100000,
    );
    await testDb.drizzle.insert(coupons).values({
      restaurantId,
      code: "FREE",
      name: "All of it",
      discountType: "percentage",
      discountPercentageBps: 10000,
      validFrom: new Date("2020-01-01T00:00:00.000Z"),
      validTo: new Date("2099-12-31T00:00:00.000Z"),
      isActive: true,
      isVisible: true,
    });

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
      couponCode: "FREE",
    });

    // Used to be NT$150: 15% of a meal that cost nothing.
    expect(await storedOrder(order.id)).toMatchObject({
      discountAmountCents: 100000,
      taxAmountCents: 0,
      serviceChargeCents: 0,
      totalAmountCents: 0,
    });
  });

  it("recalculates tax and service when a staff discount changes or goes", async () => {
    await configure(
      { currency: "TWD", taxRate: 0.05, serviceChargeRate: 0.1 },
      100000,
    );
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    const after = async (percent: number) => {
      await service().applyOrderDiscount(order.id, percent);
      const { taxAmountCents, serviceChargeCents, totalAmountCents } =
        (await storedOrder(order.id))!;
      return [taxAmountCents, serviceChargeCents, totalAmountCents];
    };

    expect(await after(20)).toEqual([4000, 8000, 92000]);
    expect(await after(100)).toEqual([0, 0, 0]);
    expect(await after(0)).toEqual([5000, 10000, 115000]);
  });

  it("keeps the lines adding up when items worth less than the discount are left", async () => {
    await configure({ currency: "TWD", taxRate: 0.05 }, 10000);
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 3 }],
    });
    await service().applyOrderDiscount(order.id, 50);

    await service().changeOrderItemQuantity(order.id, order.items![0]!.id, 1);
    expect(await storedOrder(order.id)).toMatchObject({
      subtotalCents: 10000,
      discountAmountCents: 10000,
      taxAmountCents: 0,
      totalAmountCents: 0,
    });
  });

  it("taxes the discounted amount when a discounted order changes", async () => {
    await configure(
      { currency: "TWD", taxRate: 0.05, serviceChargeRate: 0.1 },
      100000,
    );
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    await service().applyOrderDiscount(order.id, 50);

    await service().addItemsToOrder(order.id, [{ menuItemId, quantity: 1 }]);
    // NT$2,000 - NT$500 = NT$1,500.
    expect(await storedOrder(order.id)).toMatchObject({
      discountAmountCents: 50000,
      taxAmountCents: 7500,
      serviceChargeCents: 15000,
      totalAmountCents: 172500,
    });
  });

  it("re-applies the configured rate when items are added, not the rounded ratio", async () => {
    await configure({ currency: "TWD", taxRate: 0.05 }, 1000);
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    // 5% of NT$10 = NT$0.50 → NT$1, which reads back as a 10% ratio.
    expect(await storedOrder(order.id)).toMatchObject({
      taxAmountCents: 100,
      totalAmountCents: 1100,
    });

    await service().addItemsToOrder(order.id, [{ menuItemId, quantity: 9 }]);

    // 5% of NT$100 = NT$5, not the NT$10 the ratio would give.
    expect(await storedOrder(order.id)).toMatchObject({
      subtotalCents: 10000,
      taxAmountCents: 500,
      totalAmountCents: 10500,
    });
  });

  it("re-applies the configured rate when a quantity changes", async () => {
    await configure({ currency: "TWD", taxRate: 0.05 }, 1000);
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    await service().changeOrderItemQuantity(order.id, order.items![0].id, 3);

    // 5% of NT$30 = NT$1.50 → NT$2.
    expect(await storedOrder(order.id)).toMatchObject({
      subtotalCents: 3000,
      taxAmountCents: 200,
      totalAmountCents: 3200,
    });
  });

  it("rounds the total of a legacy fractional TWD price to whole dollars", async () => {
    // Priced NT$12.50 before precision was validated; not migrated.
    await configure({ currency: "TWD", serviceChargeRate: 0.1 }, 1250);

    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });

    expect(await storedOrder(order.id)).toMatchObject({
      subtotalCents: 1250,
      serviceChargeCents: 100,
      totalAmountCents: 1400,
    });
  });
});

async function seedMenuItem(
  testDb: TestDatabase,
  shopId = restaurantId,
  itemId = menuItemId,
) {
  await testDb.drizzle.insert(restaurants).values({
    id: shopId,
    name: "Price Test Restaurant",
    type: "restaurant",
    category: "casual",
    address: "1 Test St",
    district: "Test District",
    city: "Test City",
    phone: "0912345678",
    isAvailable: true,
    // MYR: the fixture's catalog prices (RM1.50 add-ons, RM15.50 totals)
    // are legitimate sen amounts. TWD would round them to whole dollars.
    settings: {
      currency: "MYR",
      taxRate: 0,
      serviceChargeRate: 0,
      minOrderAmount: 0,
    },
  });

  const [category] = await testDb.drizzle
    .insert(categories)
    .values({
      restaurantId: shopId,
      name: "Meals",
      sortOrder: 1,
    })
    .returning({ id: categories.id });

  await testDb.drizzle.insert(menuItems).values({
    id: itemId,
    restaurantId: shopId,
    categoryId: category.id,
    name: "Nasi Lemak",
    priceCents: 1000,
    isAvailable: true,
    inventoryCount: 10,
    options: {
      sizes: [
        {
          id: "large",
          name: "Large",
          priceAdjustment: 2,
        },
      ],
      customizations: [
        {
          id: "spice",
          name: "Spice",
          type: "single",
          required: false,
          choices: [
            {
              id: "hot",
              name: "Hot",
              priceAdjustment: 1.5,
            },
          ],
        },
      ],
      addOns: [
        {
          id: "egg",
          name: "Egg",
          price: 1,
          maxQuantity: 3,
        },
      ],
    },
  });
}

describe("OrderService multiple coupons", () => {
  let testDb: TestDatabase;
  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
    await seedCoupon(testDb);
    for (const percent of [10, 20]) {
      await testDb.drizzle.insert(coupons).values({
        restaurantId,
        code: `PCT${percent}`,
        name: `${percent}% off`,
        discountType: "percentage",
        discountPercentageBps: percent * 100,
        minOrderAmountCents: 10000,
        validFrom: new Date("2020-01-01"),
        validTo: new Date("2099-01-01"),
      });
    }
  });
  const request = {
    restaurantId,
    couponCodes: ["SAVE5", "PCT10", "PCT20"],
    items: [{ menuItemId, quantity: 10 }],
  };
  it("applies percentages sequentially before fixed discounts, persists snapshots and releases every usage on cancellation", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const order = await service.createOrder(request);
    expect(order.discountAmount).toBe(33);
    expect(order.totalAmount).toBe(67);
    expect(
      order.appliedCoupons?.map((coupon) => [
        coupon.code,
        coupon.discountAmount,
      ]),
    ).toEqual([
      ["PCT10", 10],
      ["PCT20", 18],
      ["SAVE5", 5],
    ]);
    expect(await testDb.drizzle.select().from(couponUsage)).toHaveLength(3);
    await service.cancelOrder(order.id);
    expect(
      (await testDb.drizzle.select().from(coupons)).map(
        (coupon) => coupon.usedCount,
      ),
    ).toEqual([0, 0, 0]);
  });
  it("rejects either direction of incompatibility and foreign or self references", async () => {
    const couponService = new CouponService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const rows = await testDb.drizzle.select().from(coupons);
    const fixed = rows.find((coupon) => coupon.code === "SAVE5")!;
    const percent = rows.find((coupon) => coupon.code === "PCT10")!;
    await couponService.updateCoupon(fixed.id, {
      incompatibleCouponIds: [percent.id],
    });
    for (const codes of [
      [fixed.code, percent.code],
      [percent.code, fixed.code],
    ]) {
      expect(
        await couponService.validateCoupons({
          codes,
          restaurantId,
          orderAmount: 100,
        }),
      ).toMatchObject({ valid: false });
    }
    await expect(
      couponService.updateCoupon(fixed.id, {
        incompatibleCouponIds: [fixed.id],
      }),
    ).rejects.toMatchObject({ code: "INVALID_INCOMPATIBLE_COUPONS" });
    await testDb.drizzle
      .update(coupons)
      .set({ restaurantId: null })
      .where(eq(coupons.id, percent.id));
    await expect(
      couponService.updateCoupon(fixed.id, {
        incompatibleCouponIds: [percent.id],
      }),
    ).rejects.toMatchObject({
      code: "INVALID_INCOMPATIBLE_COUPONS",
      message: "Incompatible coupons must belong to the same restaurant",
    });
  });

  it("allows editing after an excluded coupon is soft-deleted", async () => {
    const service = new CouponService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const [first, second] = await testDb.drizzle.select().from(coupons);
    await service.updateCoupon(first.id, {
      incompatibleCouponIds: [second.id],
    });
    await service.deleteCoupon(second.id);
    await expect(
      service.updateCoupon(first.id, {
        name: "Updated",
        incompatibleCouponIds: [second.id],
      }),
    ).resolves.toMatchObject({ name: "Updated" });
  });

  it("rejects a partial date edit that reverses the existing interval", async () => {
    const service = new CouponService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const [coupon] = await testDb.drizzle.select().from(coupons);
    await expect(
      service.updateCoupon(coupon.id, { validFrom: new Date("2100-01-01") }),
    ).rejects.toMatchObject({ code: "INVALID_DATE_RANGE" });
    await expect(
      service.updateCoupon(coupon.id, { validTo: new Date("2010-01-01") }),
    ).rejects.toMatchObject({ code: "INVALID_DATE_RANGE" });
  });

  it("returns earlier claims when a later coupon runs out after preview", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const original = CouponService.prototype.claimUsageSlot;
    let calls = 0;
    const claim = vi
      .spyOn(CouponService.prototype, "claimUsageSlot")
      .mockImplementation(async function (id) {
        if (++calls === 2) throw new Error("Coupon usage limit reached");
        return original.call(this, id);
      });
    try {
      await expect(service.createOrder(request)).rejects.toThrow(
        "Coupon usage limit reached",
      );
    } finally {
      claim.mockRestore();
    }
    expect(
      (await testDb.drizzle.select().from(coupons)).map(
        (coupon) => coupon.usedCount,
      ),
    ).toEqual([0, 0, 0]);
    expect(await testDb.drizzle.select().from(orders)).toHaveLength(0);
  });

  it("rolls back all claims when the order batch fails", async () => {
    await testDb.bindings.DB.exec(
      "CREATE TRIGGER fail_multicoupon_order BEFORE INSERT ON orders BEGIN SELECT RAISE(ABORT, 'forced failure'); END;",
    );
    try {
      await expect(
        new OrderService(testDb.bindings.DB, {
          JWT_SECRET: "test",
        }).createOrder(request),
      ).rejects.toThrow("forced failure");
    } finally {
      await testDb.bindings.DB.exec("DROP TRIGGER fail_multicoupon_order");
    }
    expect(
      (await testDb.drizzle.select().from(coupons)).map(
        (coupon) => coupon.usedCount,
      ),
    ).toEqual([0, 0, 0]);
    expect(await testDb.drizzle.select().from(couponUsage)).toHaveLength(0);
  });

  it("rejects duplicate codes before claiming any usage", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    await expect(
      service.createOrder({ ...request, couponCodes: ["SAVE5", "save5"] }),
    ).rejects.toMatchObject({
      code: "COUPON_INVALID",
      message: expect.stringContaining("優惠券代碼不可重複或空白"),
    });
    expect(await testDb.drizzle.select().from(couponUsage)).toHaveLength(0);
    expect(
      (await testDb.drizzle.select().from(coupons)).map(
        (coupon) => coupon.usedCount,
      ),
    ).toEqual([0, 0, 0]);
  });
});

describe("OrderService getOrderStatistics status buckets", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  // The admin Orders page labels `preparingOrders` as 進行中 (in progress):
  // confirmed + preparing + ready share one bucket on purpose. refunded is in
  // no bucket, only in totalOrders.
  it("maps all eight statuses onto the four stat buckets", async () => {
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });
    const statuses = [
      "pending",
      "confirmed",
      "preparing",
      "ready",
      "delivered",
      "paid",
      "refunded",
      "cancelled",
    ] as const;
    for (const status of statuses) {
      const order = await service.createOrder({
        restaurantId,
        items: [{ menuItemId, quantity: 1 }],
      });
      await testDb.drizzle
        .update(orders)
        .set({ status })
        .where(eq(orders.id, order.id));
    }

    await expect(service.getOrderStatistics(restaurantId)).resolves.toEqual(
      expect.objectContaining({
        totalOrders: 8,
        pendingOrders: 1,
        preparingOrders: 3,
        completedOrders: 2,
        cancelledOrders: 1,
      }),
    );
  });
});

describe("OrderService cancellation of a paid order", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  const service = () =>
    new OrderService(testDb.bindings.DB, { JWT_SECRET: "test" });

  async function orderWithPayment(paymentStatus: string) {
    const order = await service().createOrder({
      restaurantId,
      items: [{ menuItemId, quantity: 1 }],
    });
    await testDb.drizzle
      .update(orders)
      .set({ paymentStatus })
      .where(eq(orders.id, order.id));
    return order;
  }

  const statusOf = async (id: string) =>
    (
      await testDb.drizzle
        .select({ status: orders.status })
        .from(orders)
        .where(eq(orders.id, id))
    )[0].status;

  // The refusal lives in the guarded UPDATE, so a payment landing after
  // cancelOrder's own read is refused the same way.
  it.each(["completed", "partial_refunded", "paid"])(
    "refuses without a refund when the payment is %s",
    async (paymentStatus) => {
      const order = await orderWithPayment(paymentStatus);

      await expect(service().cancelOrder(order.id, "diner")).rejects.toThrow(
        "Paid order cannot be cancelled",
      );
      expect(await statusOf(order.id)).toBe("pending");
    },
  );

  const refundOf = (guard: SQL, writes: BatchItem<"sqlite">[] = []) => ({
    guard,
    set: {
      paymentStatus: "refunded" as const,
      refundAmountCents: 1200,
      paymentTransactionId: "txn-1",
    },
    writes,
  });

  it("cancels a paid order together with its refund", async () => {
    const order = await orderWithPayment("completed");

    await service().cancelOrder(
      order.id,
      "staff",
      undefined,
      refundOf(sql`${orders.paymentStatus} = 'completed'`, [
        testDb.drizzle
          .update(orders)
          .set({ notes: "refund write ran" })
          .where(eq(orders.id, order.id)),
      ]),
    );

    const [row] = await testDb.drizzle
      .select()
      .from(orders)
      .where(eq(orders.id, order.id));
    expect(row).toMatchObject({
      status: "cancelled",
      paymentStatus: "refunded",
      refundAmountCents: 1200,
      paymentTransactionId: "txn-1",
      notes: "refund write ran",
    });
  });

  it("shows staff the money held, legacy `paid` rows included", async () => {
    const legacy = await orderWithPayment("paid");
    await testDb.drizzle
      .update(orders)
      .set({ refundAmountCents: 100 })
      .where(eq(orders.id, legacy.id));

    await expect(service().getOrder(legacy.id)).resolves.toMatchObject({
      paymentStatus: "completed",
      refundAmount: 1,
    });
  });

  it("cancels nothing when the refund no longer matches the money held", async () => {
    const order = await orderWithPayment("partial_refunded");

    await expect(
      service().cancelOrder(
        order.id,
        "staff",
        undefined,
        refundOf(sql`${orders.paymentStatus} = 'completed'`),
      ),
    ).rejects.toThrow("Order version conflict");
    expect(await statusOf(order.id)).toBe("pending");
  });

  it("counts neither unpaid nor cancelled orders as revenue", async () => {
    const partlyRefunded = await orderWithPayment("partial_refunded");
    await orderWithPayment("pending");
    const cancelled = await orderWithPayment("completed");
    await testDb.drizzle
      .update(orders)
      .set({ refundAmountCents: 100 })
      .where(eq(orders.id, partlyRefunded.id));
    await service().cancelOrder(
      cancelled.id,
      "staff",
      undefined,
      refundOf(sql`1 = 1`),
    );

    const expected = {
      totalOrders: 3,
      totalRevenue: partlyRefunded.totalAmount - 1,
      avgOrderValue: partlyRefunded.totalAmount - 1,
    };
    await expect(
      service().getOrderStatistics(restaurantId),
    ).resolves.toMatchObject(expected);
    await expect(
      service().getDailyOrderStats(restaurantId),
    ).resolves.toMatchObject(expected);
  });
});

describe("OrderService table release on status change", () => {
  let testDb: TestDatabase;
  let tableId: number;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
    const [table] = await testDb.drizzle
      .insert(tables)
      .values({ restaurantId, number: "R1", qrCode: "R1" })
      .returning({ id: tables.id });
    tableId = table.id;
  });

  const service = () =>
    new OrderService(testDb.bindings.DB, { JWT_SECRET: "test" });

  const createAtTable = () =>
    service().createOrder({
      restaurantId,
      tableId,
      items: [{ menuItemId, quantity: 1 }],
    });

  const occupy = (orderId: string) =>
    testDb.drizzle
      .update(tables)
      .set({ isOccupied: true, currentOrderId: orderId })
      .where(eq(tables.id, tableId));

  const markPaid = (orderId: string) =>
    testDb.drizzle
      .update(orders)
      .set({ paymentStatus: "completed" })
      .where(eq(orders.id, orderId));

  const tableState = async () =>
    (
      await testDb.drizzle
        .select({
          isOccupied: tables.isOccupied,
          currentOrderId: tables.currentOrderId,
        })
        .from(tables)
        .where(eq(tables.id, tableId))
    )[0];

  it("keeps the table when an unpaid order is delivered", async () => {
    const order = await createAtTable();
    await occupy(order.id);

    await service().updateOrderStatus(order.id, { status: "delivered" });

    expect(await tableState()).toEqual({
      isOccupied: true,
      currentOrderId: order.id,
    });
  });

  it("frees the table when a paid order is delivered", async () => {
    const order = await createAtTable();
    await occupy(order.id);
    await markPaid(order.id);

    await service().updateOrderStatus(order.id, { status: "delivered" });

    expect(await tableState()).toEqual({
      isOccupied: false,
      currentOrderId: null,
    });
  });

  it.each(["delivered", "paid"])(
    "hands the table to another open order when one is %s",
    async (status) => {
      const first = await createAtTable();
      const second = await createAtTable();
      await occupy(first.id);
      await markPaid(first.id);

      await service().updateOrderStatus(first.id, { status });

      expect(await tableState()).toEqual({
        isOccupied: true,
        currentOrderId: second.id,
      });
    },
  );
});

// D1 binds at most 100 parameters per statement. More distinct dishes than
// that reaches every `IN (...)` read as well as the multi-row insert.
describe("OrderService orders beyond D1's parameter limit", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await seedMenuItem(testDb);
  });

  it("creates and cancels an order of 110 distinct dishes", async () => {
    const [dish] = await testDb.drizzle
      .select()
      .from(menuItems)
      .where(eq(menuItems.id, menuItemId));
    const ids = Array.from({ length: 110 }, (_, index) => 1000 + index);
    for (const id of ids) {
      await testDb.drizzle
        .insert(menuItems)
        .values({ ...dish, id, inventoryCount: 5 });
    }
    const service = new OrderService(testDb.bindings.DB, {
      JWT_SECRET: "test",
    });

    const order = await service.createOrder({
      restaurantId,
      items: ids.map((id) => ({ menuItemId: id, quantity: 1 })),
    });
    expect(order.items).toHaveLength(110);

    const cancelled = await service.cancelOrder(order.id, "test");
    expect(cancelled.status).toBe("cancelled");
    const stock = await testDb.drizzle
      .select({ count: menuItems.inventoryCount })
      .from(menuItems)
      .where(eq(menuItems.id, ids[109]));
    expect(stock[0].count).toBe(5);
  }, 60_000);
});
