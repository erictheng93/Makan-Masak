import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cashRegisters,
  cashShifts,
  orders,
  refunds,
  restaurants,
} from "@makanmasak/database";
import {
  createSelectFixtureDb,
  type SelectFixtures,
} from "@makanmasak/database/testing";
import { RefundService } from "./RefundService";

const mocks = vi.hoisted(() => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    batch: vi.fn(),
  },
}));

const uuidMocks = vi.hoisted(() => ({ generateUUID: vi.fn() }));

vi.mock("@makanmasak/utils", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateUUID: uuidMocks.generateUUID,
}));

// Reads restaurants.settings; the real-D1 suite covers it.
vi.mock("../../../shared/utils/restaurant-currency", () => ({
  resolveRestaurantCurrency: vi.fn(async () => "TWD"),
}));

vi.mock("drizzle-orm/d1", () => ({
  drizzle: vi.fn(() => mocks.db),
}));

const fixtureTables = {
  cashRegisters,
  cashShifts,
  orders,
  refunds,
  restaurants,
};
type FixtureName = keyof typeof fixtureTables;

/**
 * Restaurant-scoped queries resolve the shop's business-day boundary first
 * (#329). It is read once per service instance and is not what these tests are
 * about, so the default answers Taipei; a test that cares declares its own.
 */
const BUSINESS_TIMEZONE_FIXTURES: SelectFixtures<FixtureName> = {
  cashRegisters: [[{ restaurantId: "restaurant-1" }]],
  restaurants: [[{ timezone: "Asia/Taipei" }]],
};

function mockSelectResults(fixtures: SelectFixtures<FixtureName>) {
  Object.assign(
    mocks.db,
    createSelectFixtureDb(fixtureTables, {
      ...BUSINESS_TIMEZONE_FIXTURES,
      ...fixtures,
    }),
  );
}

/**
 * Records write payloads. A statement counts as written once it is awaited or
 * its batch runs. The SQL guards are covered by the real-D1 suite
 * (pos-refunds.real.integration.test.ts).
 */
function mockMutations(
  options: { failBatch?: boolean; orderStatusAfter?: string } = {},
) {
  const inserted: unknown[] = [];
  const updated: unknown[] = [];

  const statement = (sink: unknown[]) => {
    let payload: unknown;
    const builder = {
      values: vi.fn((value: unknown) => {
        payload = value;
        return builder;
      }),
      set: vi.fn((value: unknown) => {
        payload = value;
        return builder;
      }),
      where: vi.fn(() => builder),
      returning: vi.fn(() => builder),
      commit: () => sink.push(payload),
      then: (resolve: (value: unknown) => void) => {
        builder.commit();
        resolve(undefined);
      },
    };
    return builder;
  };

  mocks.db.insert.mockImplementation(() => statement(inserted));
  mocks.db.update.mockImplementation(() => statement(updated));
  mocks.db.batch = vi.fn(async (statements: Array<{ commit: () => void }>) => {
    if (options.failBatch) throw new Error("injected insert failure");
    statements.forEach((s) => s.commit());
    return statements.map(() =>
      options.orderStatusAfter
        ? [{ status: options.orderStatusAfter }]
        : undefined,
    );
  });

  return { inserted, updated };
}

function createService(
  options?: ConstructorParameters<typeof RefundService>[1],
) {
  return new RefundService({} as D1Database, options);
}

function refundRequest(overrides: Record<string, unknown> = {}) {
  return {
    originalOrderId: "101",
    refundType: "partial" as const,
    refundAmount: 25,
    refundMethod: "cash",
    reasonCode: "customer_request",
    reasonDescription: "Changed mind",
    itemsRefunded: [{ itemId: 1, quantity: 1 }],
    customerSignature: "signed",
    ...overrides,
  };
}

function refundRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "refund-1",
    originalOrderId: "101",
    registerId: "register-1",
    shiftId: "shift-1",
    refundNumber: "RF1",
    refundType: "partial",
    originalAmountCents: 10000,
    refundAmountCents: 2500,
    refundMethod: "cash",
    reasonCode: "customer_request",
    itemsRefunded: JSON.stringify([{ itemId: 1 }]),
    processedBy: 7,
    status: "processing",
    metadata: "{}",
    ...overrides,
  };
}

describe("RefundService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("processes live cash refunds and records a cash movement", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-07T00:00:00.000Z"));
    uuidMocks.generateUUID
      .mockReturnValueOnce("refund-1")
      .mockReturnValueOnce("movement-1");
    // businessNumber() keeps crypto.randomUUID on purpose: a v7 suffix would be
    // timestamp-derived and collide for refunds issued in the same millisecond.
    vi.spyOn(crypto, "randomUUID").mockReturnValue(
      "abcdef12-3456-4000-8000-abcdef123456",
    );
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random should not be used for refund numbers");
    });
    const mutations = mockMutations();
    mockSelectResults({
      orders: [
        [
          {
            id: 101,
            totalAmount: 100,
            totalAmountCents: 10000,
            paymentStatus: "completed",
          },
        ],
      ],
      refunds: [[{ totalRefunded: 10 }], [refundRow()]],
      cashShifts: [[{ status: "active" }]],
    });

    const result = await createService().processRefund(
      refundRequest(),
      "register-1",
      "user-7",
      "shift-1",
    );

    expect(result).toMatchObject({
      success: true,
      data: {
        refundId: "refund-1",
        ledgerMutation: true,
        itemsRefunded: [{ itemId: 1 }],
        metadata: {},
      },
    });
    expect(mutations.inserted).toHaveLength(2);
    expect(mutations.inserted[0]).toMatchObject({
      originalOrderId: "101",
      registerId: "register-1",
      shiftId: "shift-1",
      originalAmountCents: 10000,
      refundAmountCents: 2500,
      refundNumber: "RF1780790400000-ABCDEF12",
      metadata: "{}",
    });
    expect(mutations.inserted[1]).toMatchObject({
      id: "movement-1",
      shiftId: "shift-1",
      registerId: "register-1",
      type: "refund",
      amountCents: -2500,
      description: "退款 - RF1780790400000-ABCDEF12",
      referenceId: null,
      referenceType: "refund",
    });
    expect(mutations.updated).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          refundAmountCents: expect.anything(),
          paymentStatus: expect.anything(),
          updatedAt: expect.any(Date),
        }),
        expect.objectContaining({ totalRefundsCents: expect.anything() }),
      ]),
    );
    expect(randomSpy).not.toHaveBeenCalled();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("leaves a cashier refund pending until owner approval settles its order and cash ledger", async () => {
    uuidMocks.generateUUID
      .mockReturnValueOnce("refund-1")
      .mockReturnValueOnce("movement-1");
    const mutations = mockMutations();
    const pendingMetadata = JSON.stringify({ approvalRequired: true });
    mockSelectResults({
      orders: Array.from({ length: 2 }, () => [
        {
          id: 101,
          totalAmount: 100,
          totalAmountCents: 10000,
          paymentStatus: "completed",
        },
      ]),
      refunds: [
        [{ totalRefunded: 0 }],
        [refundRow({ metadata: pendingMetadata, refundMethod: "cash" })],
        [refundRow({ metadata: pendingMetadata, refundMethod: "cash" })],
      ],
      cashShifts: [[{ status: "active" }], [{ status: "active" }]],
    });

    const pending = await createService().processRefund(
      refundRequest(),
      "register-1",
      "cashier-7",
      "shift-1",
      { requireApproval: true },
    );

    expect(pending).toMatchObject({
      success: true,
      data: {
        refundId: "refund-1",
        ledgerMutation: false,
        approvalRequired: true,
      },
    });
    expect(mutations.inserted).toHaveLength(1);
    expect(mutations.inserted[0]).toMatchObject({
      status: "processing",
      metadata: pendingMetadata,
    });
    expect(mutations.updated).not.toContainEqual(
      expect.objectContaining({ refundAmountCents: expect.anything() }),
    );

    await expect(
      createService().approveRefund("refund-1", "owner-1"),
    ).resolves.toEqual({ success: true });

    expect(mutations.updated).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: "completed", approvedBy: "owner-1" }),
        expect.objectContaining({
          refundAmountCents: expect.anything(),
          paymentStatus: expect.anything(),
        }),
        expect.objectContaining({ totalRefundsCents: expect.anything() }),
      ]),
    );
    expect(mutations.inserted[1]).toMatchObject({
      id: "movement-1",
      shiftId: "shift-1",
      type: "refund",
      amountCents: -2500,
      recordedBy: "owner-1",
    });
  });

  it("audits the status change when an approved refund closes the order", async () => {
    const mutations = mockMutations({ orderStatusAfter: "refunded" });
    mockSelectResults({
      refunds: [[refundRow()]],
      orders: [
        [
          {
            id: "101",
            restaurantId: "restaurant-1",
            status: "paid",
            totalAmountCents: 2500,
          },
        ],
      ],
    });

    await expect(
      createService().approveRefund("refund-1", "owner-1"),
    ).resolves.toEqual({ success: true });

    expect(mutations.inserted).toEqual([
      expect.objectContaining({
        userId: "owner-1",
        restaurantId: "restaurant-1",
        resource: "orders",
        resourceId: "101",
        changes: {
          before: { status: "paid" },
          after: { status: "refunded" },
          metadata: { event: "ORDER_STATUS_CHANGED", refundId: "refund-1" },
        },
      }),
    ]);
  });

  it("records post-close refunds without mutating the live cash ledger", async () => {
    vi.useFakeTimers();
    const mutations = mockMutations();
    mockSelectResults({
      orders: [
        [
          {
            id: 101,
            totalAmount: 100,
            totalAmountCents: 10000,
            paymentStatus: "completed",
          },
        ],
      ],
      refunds: [
        [{ totalRefunded: 0 }],
        [
          refundRow({
            metadata: JSON.stringify({ postCloseAdjustment: true }),
          }),
        ],
      ],
      cashShifts: [[{ status: "closed" }]],
    });

    const result = await createService().processRefund(
      refundRequest(),
      "register-1",
      "user-7",
      "shift-1",
    );

    expect(result).toMatchObject({
      success: true,
      data: {
        refundId: "refund-1",
        adjustmentId: "refund-1",
        ledgerMutation: false,
        metadata: { postCloseAdjustment: true },
      },
    });
    expect(mutations.inserted).toHaveLength(1);
    expect(mutations.inserted[0]).toMatchObject({
      metadata: JSON.stringify({ postCloseAdjustment: true }),
    });
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("does not commit a live cash refund row if its cash movement fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const mutations = mockMutations({ failBatch: true });
    mockSelectResults({
      orders: [
        [
          {
            id: 101,
            totalAmount: 100,
            totalAmountCents: 10000,
            paymentStatus: "completed",
          },
        ],
      ],
      refunds: [[{ totalRefunded: 0 }]],
      cashShifts: [[{ status: "active" }]],
    });

    try {
      await expect(
        createService().processRefund(
          refundRequest(),
          "register-1",
          "user-7",
          "shift-1",
        ),
      ).resolves.toMatchObject({
        success: false,
        error: "injected insert failure",
      });
    } finally {
      consoleError.mockRestore();
    }

    expect(mocks.db.batch).toHaveBeenCalledOnce();
    expect(mutations.inserted).toEqual([]);
  });

  it("alerts and reports failure when the synchronous batch fails", async () => {
    const alertSink = vi.fn();
    const mutations = mockMutations({ failBatch: true });
    mockSelectResults({
      orders: [
        [{ id: 101, totalAmountCents: 10000, paymentStatus: "completed" }],
      ],
      refunds: [[{ totalRefunded: 0 }]],
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    try {
      await expect(
        createService({ alertSink }).processRefund(
          refundRequest({ refundMethod: "card" }),
          "register-1",
          "user-7",
        ),
      ).resolves.toEqual({ success: false, error: "injected insert failure" });
    } finally {
      consoleError.mockRestore();
    }

    expect(mutations.inserted).toEqual([]);
    expect(alertSink).toHaveBeenCalledOnce();
    expect(alertSink).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Refund completion failed",
        severity: "error",
        metadata: expect.objectContaining({
          completionError: "injected insert failure",
        }),
      }),
    );
  });

  it("marks the refund completed synchronously before returning", async () => {
    const mutations = mockMutations();
    mockSelectResults({
      orders: [
        [
          {
            id: 101,
            totalAmount: 100,
            totalAmountCents: 10000,
            paymentStatus: "completed",
          },
        ],
      ],
      refunds: [[{ totalRefunded: 0 }], [refundRow()]],
    });

    const result = await createService().processRefund(
      refundRequest({ refundMethod: "card" }),
      "register-1",
      "user-7",
    );

    expect(result).toMatchObject({ success: true });
    // The terminal "completed" write happened during the awaited call — the
    // row does not linger in "processing".
    expect(mutations.inserted[0]).toEqual(
      expect.objectContaining({ status: "completed" }),
    );
  });

  it("allows cent-exact cumulative refunds that reach the order total", async () => {
    const mutations = mockMutations();
    mockSelectResults({
      orders: [
        [
          {
            id: 101,
            totalAmount: 19.99,
            totalAmountCents: 1999,
            paymentStatus: "completed",
          },
        ],
      ],
      refunds: [
        [{ totalRefunded: 19.98 }],
        [
          refundRow({
            originalAmountCents: 1999,
            refundAmountCents: 1,
            refundMethod: "card",
          }),
        ],
      ],
    });

    const result = await createService().processRefund(
      refundRequest({ refundAmount: 0.01, refundMethod: "card" }),
      "register-1",
      "user-7",
    );

    expect(result).toMatchObject({
      success: true,
      data: {
        originalAmount: 19.99,
        refundAmount: 0.01,
      },
    });
    expect(mutations.inserted[0]).toMatchObject({
      originalAmountCents: 1999,
      refundAmountCents: 1,
    });
  });

  it("rejects invalid refund requests before inserting rows", async () => {
    const mutations = mockMutations();

    // The order fixtures carry totalAmountCents: without it the service reads
    // an order total of 0, and every refund fails the first cap for the wrong
    // reason, so the cumulative-cap check below would never be reached.
    const paidOrder = {
      id: 101,
      totalAmount: 100,
      totalAmountCents: 10000,
      paymentStatus: "completed",
    };

    mockSelectResults({ orders: [[]] });
    await expect(
      createService().processRefund(refundRequest(), "register-1", "user-7"),
    ).resolves.toEqual({
      success: false,
      error: "原訂單不存在",
      code: "ORDER_NOT_FOUND",
    });

    mockSelectResults({ orders: [[paidOrder]] });
    await expect(
      createService().processRefund(
        refundRequest({ refundAmount: 125 }),
        "register-1",
        "user-7",
      ),
    ).resolves.toEqual({
      success: false,
      error: "退款金額不能超過原訂單金額",
      code: "REFUND_AMOUNT_EXCEEDS_PAYMENT",
    });

    // NT$90 already refunded + NT$25 now > NT$100 order.
    mockSelectResults({
      orders: [[paidOrder]],
      refunds: [[{ totalRefunded: 90 }]],
    });
    await expect(
      createService().processRefund(refundRequest(), "register-1", "user-7"),
    ).resolves.toEqual({
      success: false,
      error: "退款金額超過可退款額度",
      code: "REFUND_AMOUNT_EXCEEDS_PAYMENT",
    });

    mockSelectResults({ orders: [[paidOrder]] });
    // Schema failures come back as the field message, not Zod's JSON dump,
    // and are not logged as server errors.
    const invalidAmount = await createService().processRefund(
      refundRequest({ refundAmount: 19.995 }),
      "register-1",
      "user-7",
    );
    expect(invalidAmount).toEqual({
      success: false,
      error: "refundAmount must not have more than two decimal places",
    });

    expect(mutations.inserted).toHaveLength(0);
  });

  /**
   * orders.payment_status 是無約束 TEXT，所以這裡逐個列出實際會落在欄位裡的
   * 未收款值——包含 NULL 與漂進來的未知字串。只驗 "pending" 會讓其他值繼續
   * 可退，而未付款訂單退現金會直接從錢櫃扣出一筆 cash_movement。
   */
  it.each([["pending"], ["failed"], [null], ["unpaid"]])(
    "refuses to refund an order whose payment status is %s",
    async (paymentStatus) => {
      const mutations = mockMutations();
      mockSelectResults({
        orders: [
          [
            {
              id: 101,
              totalAmount: 100,
              totalAmountCents: 10000,
              paymentStatus,
            },
          ],
        ],
      });

      await expect(
        createService().processRefund(
          refundRequest(),
          "register-1",
          "user-7",
          "shift-1",
        ),
      ).resolves.toMatchObject({
        success: false,
        error: "訂單尚未付款，無法退款",
        code: "PAYMENT_NOT_REFUNDABLE",
      });
      expect(mutations.inserted).toHaveLength(0);
    },
  );

  /**
   * "paid" 是 #311 修正前寫進 payment_status 的舊值，正式環境仍有存量；
   * "partial_refunded" 則是連續部分退款的第二筆。兩者都必須留在可退範圍內。
   */
  it.each([["paid"], ["partial_refunded"]])(
    "still refunds an order already settled as %s",
    async (paymentStatus) => {
      uuidMocks.generateUUID
        .mockReturnValueOnce("refund-1")
        .mockReturnValueOnce("movement-1");
      const mutations = mockMutations();
      mockSelectResults({
        orders: [
          [
            {
              id: 101,
              totalAmount: 100,
              totalAmountCents: 10000,
              paymentStatus,
            },
          ],
        ],
        refunds: [[{ totalRefunded: 0 }], [refundRow()]],
        cashShifts: [[{ status: "active" }]],
      });

      await expect(
        createService().processRefund(
          refundRequest(),
          "register-1",
          "user-7",
          "shift-1",
        ),
      ).resolves.toMatchObject({ success: true });
      expect(mutations.inserted[0]).toMatchObject({
        originalOrderId: "101",
        refundAmountCents: 2500,
      });
    },
  );

  it("does not write anything when an approval is replayed", async () => {
    const mutations = mockMutations();
    mockSelectResults({
      refunds: [[refundRow({ status: "completed" })]],
    });

    await expect(
      createService().approveRefund("refund-1", "owner-1"),
    ).resolves.toEqual({ success: true });

    expect(mutations.updated).toEqual([]);
    expect(mutations.inserted).toEqual([]);
  });

  it("lists refunds with parsed JSON fields and pagination metadata", async () => {
    mockSelectResults({
      refunds: [
        [
          refundRow({
            id: "refund-1",
            itemsRefunded: JSON.stringify([{ itemId: 1 }]),
            metadata: JSON.stringify({ channel: "pos" }),
          }),
          refundRow({
            id: "refund-2",
            itemsRefunded: "",
            metadata: "",
          }),
        ],
      ],
    });

    await expect(
      createService().getRefunds("register-1", {
        startDate: "2026-06-01",
        endDate: "2026-06-07",
        status: "completed",
        orderId: "101",
        page: 2,
        limit: 2,
      }),
    ).resolves.toMatchObject({
      success: true,
      data: {
        refunds: [
          {
            id: "refund-1",
            itemsRefunded: [{ itemId: 1 }],
            metadata: { channel: "pos" },
          },
          { id: "refund-2", itemsRefunded: [], metadata: {} },
        ],
        pagination: { page: 2, limit: 2, hasMore: true },
      },
    });
  });

  it("returns refund details, missing refunds, and status transition updates", async () => {
    const mutations = mockMutations();
    mockSelectResults({
      orders: [
        [{ id: 101, totalAmountCents: 10000, paymentStatus: "completed" }],
      ],
      refunds: [[refundRow()], [], [refundRow()]],
    });

    await expect(
      createService().getRefundDetail("refund-1"),
    ).resolves.toMatchObject({
      success: true,
      data: { id: "refund-1", itemsRefunded: [{ itemId: 1 }], metadata: {} },
    });
    await expect(
      createService().getRefundDetail("missing"),
    ).resolves.toMatchObject({
      success: false,
    });

    await expect(
      createService().cancelRefund("refund-1", "user-7", "duplicate"),
    ).resolves.toEqual({ success: true });
    await expect(
      createService().approveRefund("refund-1", "user-8"),
    ).resolves.toEqual({
      success: true,
    });
    await expect(
      createService().rejectRefund("refund-1", "user-9", "not eligible"),
    ).resolves.toEqual({ success: true });

    expect(mutations.updated).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          status: "cancelled",
          approvedBy: "user-7",
          metadata: JSON.stringify({ cancellation_reason: "duplicate" }),
        }),
        expect.objectContaining({
          status: "completed",
          approvedBy: "user-8",
          completedAt: expect.any(Date),
        }),
        expect.objectContaining({
          status: "failed",
          approvedBy: "user-9",
          metadata: JSON.stringify({ rejection_reason: "not eligible" }),
        }),
      ]),
    );
    expect(mutations.updated).toContainEqual(
      expect.objectContaining({
        refundAmountCents: expect.anything(),
        paymentStatus: expect.anything(),
      }),
    );
  });
});
