import { describe, expect, it } from "vitest";
// Only the schemas the orders routes actually mount (orderSchemas in
// ./validation) are exercised here. The other exports in that file have no
// runtime consumer, so tests of them could not catch a regression anywhere.
import {
  bulkOrderOperationSchema,
  createOrderSchema,
  exportOrdersSchema,
  orderFilterSchema,
  orderIdParamSchema,
  orderItemPathParamSchema,
  orderStatsQuerySchema,
  previewCouponSchema,
} from "./validation";

const baseOrder = {
  restaurantId: "rest_123",
  items: [{ menuItemId: 1, quantity: 1 }],
};

describe("order validation", () => {
  it.each([
    { seatId: 11 },
    { seatId: 11, orderType: "seat" },
    { seatId: 11, orderType: "table" },
    { seatId: 11, tableId: 3, orderType: "shop" },
  ])("rejects a seat outside a table/seat order: %j", (selection) => {
    expect(
      createOrderSchema.safeParse({ ...baseOrder, ...selection }).success,
    ).toBe(false);
  });

  it("accepts an add-on that costs nothing", () => {
    const items = [
      {
        menuItemId: 1,
        quantity: 1,
        customizations: {
          addOns: [
            {
              id: "soup",
              name: "附湯",
              unitPrice: 0,
              quantity: 1,
              totalPrice: 0,
            },
          ],
        },
      },
    ];
    expect(createOrderSchema.safeParse({ ...baseOrder, items }).success).toBe(
      true,
    );
  });

  it("infers a seat order from tableId + seatId + qrCode when orderType is omitted", () => {
    expect(
      createOrderSchema.parse({
        ...baseOrder,
        tableId: 3,
        seatId: 11,
        qrCode: "https://example.test/qr?sig=abc",
      }),
    ).toMatchObject({ tableId: 3, seatId: 11, orderType: "seat" });
  });

  it("infers a table order from tableId alone and keeps shop otherwise", () => {
    expect(
      createOrderSchema.parse({ ...baseOrder, tableId: 3 }).orderType,
    ).toBe("table");
    expect(createOrderSchema.parse(baseOrder).orderType).toBe("shop");
  });

  it("does not let an inferred type override an explicit shop + seatId", () => {
    expect(
      createOrderSchema.safeParse({
        ...baseOrder,
        tableId: 3,
        seatId: 11,
        orderType: "shop",
      }).success,
    ).toBe(false);
  });

  it.each(["table", "seat"])(
    "accepts a seat with a tableId in a %s order",
    (orderType) => {
      expect(
        createOrderSchema.parse({
          ...baseOrder,
          tableId: 3,
          seatId: 11,
          orderType,
        }),
      ).toMatchObject({ tableId: 3, seatId: 11, orderType });
    },
  );

  it("normalizes multiple coupon codes and rejects duplicates and mixed request forms", () => {
    expect(
      createOrderSchema.parse({
        ...baseOrder,
        couponCodes: [" save10 ", "save20"],
      }).couponCodes,
    ).toEqual(["SAVE10", "SAVE20"]);
    for (const selection of [
      { couponCodes: ["save10", " SAVE10 "] },
      { couponCode: "SAVE10", couponCodes: ["SAVE20"] },
    ]) {
      expect(
        createOrderSchema.safeParse({ ...baseOrder, ...selection }).success,
      ).toBe(false);
    }
  });
  it("requires customerPhone when creating a waiting-list pre-order", () => {
    const result = createOrderSchema.safeParse({
      ...baseOrder,
      waitingListId: "wait_123",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["customerPhone"]);
  });

  it("accepts waiting-list pre-orders with ticket phone verification", () => {
    const result = createOrderSchema.safeParse({
      ...baseOrder,
      waitingListId: "wait_123",
      customerPhone: "0912345678",
    });

    expect(result.success).toBe(true);
  });

  it("keeps the idempotency key, and caps it at the column's width", () => {
    // zod drops whatever it does not declare, which is how the key went
    // missing on this path for as long as it did: everything behind the schema
    // -- the service, the column, the unique index, the 409 -- was already in
    // place and simply never saw one.
    const parsed = createOrderSchema.parse({
      ...baseOrder,
      clientMutationId: "cart-9f2c-1",
    });
    expect(parsed.clientMutationId).toBe("cart-9f2c-1");

    expect(
      createOrderSchema.safeParse({
        ...baseOrder,
        clientMutationId: "x".repeat(101),
      }).success,
    ).toBe(false);
  });

  it("sanitizes free-text order notes and customization instructions", () => {
    const result = createOrderSchema.parse({
      ...baseOrder,
      notes: '<script>alert("x")</script>`=',
      items: [
        {
          menuItemId: 1,
          quantity: 1,
          notes: "<b>no onions</b>",
          customizations: {
            specialInstructions: '"extra" <spicy>=true',
          },
        },
      ],
    });

    expect(result.notes).toBe("scriptalert(x)/script");
    expect(result.items[0].notes).toBe("bno onions/b");
    expect(result.items[0].customizations?.specialInstructions).toBe(
      "extra spicytrue",
    );
  });

  it("requires delivery contact details only for delivery orders", () => {
    expect(
      createOrderSchema.safeParse({
        ...baseOrder,
        deliveryInfo: { type: "takeaway" },
      }).success,
    ).toBe(true);

    const missingContact = createOrderSchema.safeParse({
      ...baseOrder,
      deliveryInfo: { type: "delivery", address: "1 Main St" },
    });
    expect(missingContact.success).toBe(false);

    expect(
      createOrderSchema.safeParse({
        ...baseOrder,
        deliveryInfo: {
          type: "delivery",
          address: "1 Main St",
          phone: "0912345678",
        },
      }).success,
    ).toBe(true);
  });

  it("normalizes order list and search query filters", () => {
    const filters = orderFilterSchema.parse({
      status: "pending,confirmed",
      paymentStatus: "paid,failed",
      paymentMethod: "cash,card",
      tableId: "12",
      minAmount: "10.50",
      maxAmount: "99",
      hasNotes: "true",
      rating: "5,4",
      createdBy: "7",
      page: "2",
      limit: "25",
    });

    expect(filters).toMatchObject({
      status: ["pending", "confirmed"],
      paymentStatus: ["paid", "failed"],
      paymentMethod: ["cash", "card"],
      tableId: 12,
      minAmount: 10.5,
      maxAmount: 99,
      hasNotes: true,
      rating: [5, 4],
      createdBy: 7,
      sortBy: "createdAt",
      sortOrder: "desc",
      page: 2,
      limit: 25,
    });
  });

  it("accepts every canonical order payment status in list filters", () => {
    expect(
      orderFilterSchema.parse({ paymentStatus: "completed,refunded" }),
    ).toMatchObject({ paymentStatus: ["completed", "refunded"] });
  });

  it("parses stats/analytics and export defaults", () => {
    expect(orderStatsQuerySchema.parse({})).toMatchObject({
      timeRange: "today",
      groupBy: "day",
      includeItems: false,
      includeCustomers: false,
    });

    expect(
      exportOrdersSchema.parse({
        format: "csv",
        includeItems: "true",
        includeCustomerInfo: "false",
      }),
    ).toMatchObject({
      format: "csv",
      includeItems: true,
      includeCustomerInfo: false,
    });
    // Export spreads the list filters but must not page.
    expect(
      exportOrdersSchema.parse({ format: "csv", page: "3" }),
    ).not.toHaveProperty("page");
    expect(exportOrdersSchema.safeParse({ format: "xml" }).success).toBe(false);
  });

  it("validates the order and item path parameters", () => {
    expect(orderIdParamSchema.parse({ id: "55" })).toEqual({ id: "55" });
    expect(orderIdParamSchema.safeParse({ id: "  " }).success).toBe(false);
    // Staff item routes are mounted under /:id/items/:itemId.
    expect(orderItemPathParamSchema.parse({ id: "5", itemId: "6" })).toEqual({
      id: "5",
      itemId: 6,
    });
    expect(
      orderItemPathParamSchema.safeParse({ id: "5", itemId: "abc" }).success,
    ).toBe(false);
  });

  it("validates bulk operations and coupon preview input", () => {
    expect(
      bulkOrderOperationSchema.parse({
        action: "cancel",
        orderIds: [1, 2],
        data: { format: "pdf", notes: "<b>queued</b>" },
      }),
    ).toMatchObject({
      action: "cancel",
      data: { format: "pdf", notes: "bqueued/b" },
    });

    // `export` and `archive` are not implemented — the schema rejects them so
    // the caller gets one 400 instead of 200 OK with an error per order.
    expect(
      bulkOrderOperationSchema.safeParse({
        action: "export",
        orderIds: [1, 2],
      }).success,
    ).toBe(false);

    // update_status without a status matched no branch in the service loop and
    // came back 200 with every order silently untouched.
    expect(
      bulkOrderOperationSchema.safeParse({
        action: "update_status",
        orderIds: [1, 2],
      }).success,
    ).toBe(false);
    expect(
      bulkOrderOperationSchema.safeParse({
        action: "update_status",
        orderIds: [1, 2],
        data: { status: "preparing" },
      }).success,
    ).toBe(true);

    expect(
      bulkOrderOperationSchema.safeParse({
        action: "cancel",
        orderIds: Array.from({ length: 101 }, (_, i) => i + 1),
      }).success,
    ).toBe(false);
    expect(
      previewCouponSchema.parse({
        restaurantId: "rest-1",
        couponCode: "SAVE10",
        orderAmount: 100,
        userId: "42",
        menuItems: [{ menuItemId: 1, quantity: 2 }],
      }),
    ).toMatchObject({ couponCode: "SAVE10", userId: "42" });
  });
});
