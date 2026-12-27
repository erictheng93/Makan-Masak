import { expect, test, type Page } from "@playwright/test";
import {
  getSmokeOwnerSession,
  hasSmokeOwnerCredentials,
  setSmokeOwnerSession,
  type SmokeOwnerSession,
} from "./owner-auth";

const ADMIN_URL = process.env.SMOKE_ADMIN_URL || "http://localhost:3001";

type OwnerSession = SmokeOwnerSession;

interface MockRouteResult {
  status: number;
  body: unknown;
}

interface POSMockHandlers {
  orders: () => MockRouteResult;
  registers: () => MockRouteResult;
  currentShift: () => MockRouteResult;
  dailyRevenue: () => MockRouteResult;
  transactions: () => MockRouteResult;
  promotions: () => MockRouteResult;
  payment: () => MockRouteResult;
  marketCheckoutPay: () => MockRouteResult;
  shiftStart: () => MockRouteResult;
  shiftEnd: () => MockRouteResult;
  createRegister: () => MockRouteResult;
  activateRegister: () => MockRouteResult;
  deactivateRegister: () => MockRouteResult;
  updatePromotion: () => MockRouteResult;
  createPromotion: () => MockRouteResult;
  exportTransactions: () => MockRouteResult;
  cashMovement: () => MockRouteResult;
  shiftReport: () => MockRouteResult;
  printReceipt: () => MockRouteResult;
  refund: () => MockRouteResult;
}

interface POSMockStats {
  orders: number;
  registers: number;
  currentShift: number;
  dailyRevenue: number;
  transactions: number;
  promotions: number;
  payment: number;
  marketCheckoutPay: number;
  shiftStart: number;
  shiftEnd: number;
  createRegister: number;
  activateRegister: number;
  deactivateRegister: number;
  updatePromotion: number;
  createPromotion: number;
  exportTransactions: number;
  cashMovement: number;
  shiftReport: number;
  printReceipt: number;
  refund: number;
}

const defaultOrders = [
  {
    id: "01890a5d-ac96-774b-bcce-b302099a1001",
    orderNumber: "POS-1001",
    status: "ready",
    table: { number: "T01" },
    customerInfo: { name: "Alice" },
    createdAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    subtotal: 108,
    serviceCharge: 4,
    taxAmount: 8,
    discountAmount: 0,
    totalAmount: 120,
    paymentStatus: "pending",
    items: [
      {
        id: 11,
        itemSnapshot: { name: "Roasted Noodles" },
        quantity: 1,
        unitPrice: 108,
        totalPrice: 108,
      },
      {
        id: 12,
        itemSnapshot: { name: "Drink" },
        quantity: 1,
        unitPrice: 4,
        totalPrice: 4,
      },
      {
        id: 13,
        itemSnapshot: { name: "Tax" },
        quantity: 1,
        unitPrice: 8,
        totalPrice: 8,
      },
      {
        id: 14,
        itemSnapshot: { name: "Service fee" },
        quantity: 1,
        unitPrice: 0,
        totalPrice: 4,
      },
    ],
  },
  {
    id: "01890a5d-ac96-774b-bcce-b302099a1002",
    orderNumber: "POS-1002",
    status: "delivered",
    table: { number: "T05" },
    customerInfo: { name: "Bob" },
    createdAt: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
    subtotal: 72,
    serviceCharge: 3,
    taxAmount: 4,
    discountAmount: 0,
    totalAmount: 79,
    paymentStatus: "pending",
    items: [
      {
        id: 21,
        itemSnapshot: { name: "Soup" },
        quantity: 1,
        unitPrice: 72,
        totalPrice: 72,
      },
      {
        id: 22,
        itemSnapshot: { name: "Tax" },
        quantity: 1,
        unitPrice: 4,
        totalPrice: 4,
      },
      {
        id: 23,
        itemSnapshot: { name: "Service fee" },
        quantity: 1,
        unitPrice: 0,
        totalPrice: 3,
      },
    ],
  },
];

const defaultRegisters = [
  {
    id: "reg-front",
    name: "Front Counter",
    isActive: true,
    currentBalance: 1200,
    todayTransactions: 10,
    lastActivity: new Date().toISOString(),
    location: "Entrance",
  },
  {
    id: "reg-takeout",
    name: "Takeout Desk",
    isActive: false,
    currentBalance: 300,
    todayTransactions: 4,
    lastActivity: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    location: "Left Wing",
  },
];

const defaultCurrentShift = {
  id: "shift-001",
  name: "Morning Shift",
  startTime: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
  endTime: "",
  operatorName: "Owner Main",
  registerId: "reg-front",
  operatorId: 1,
  startingCash: 1000,
  totalSales: 560,
  processedOrders: 8,
  status: "active",
};

const defaultDailyStats = {
  totalSales: 1320,
  totalOrders: 12,
  avgOrderValue: 110,
  totalRefundAmount: 0,
};

const defaultTransactions = [
  {
    id: "txn-001",
    registerId: "reg-front",
    type: "sale",
    amount: 120,
    description: "Initial balance reconciliation",
    createdAt: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
    operatorId: 1,
  },
];

function movementResponse(rows: typeof defaultTransactions) {
  return successResponse({
    movements: rows.map(({ amount, operatorId, ...row }) => ({
      ...row,
      amountCents: amount * 100,
      recordedBy: String(operatorId),
    })),
  });
}

const defaultPromotions = [
  {
    id: 1,
    name: "Weekend Pack",
    code: "WEEKEND",
    description: "10% off dine-in",
    discountType: "percentage",
    discountValue: 10,
    isActive: true,
    validFrom: "2020-01-01T00:00:00Z",
    validTo: "2099-12-31T00:00:00Z",
    conditions: "minAmount>=50",
  },
  {
    id: 2,
    name: "Lunch Deal",
    code: "LUNCH",
    description: "RM 5 off",
    discountType: "fixed",
    discountValue: 5,
    isActive: false,
    validFrom: "2020-01-01T00:00:00Z",
    validTo: "2099-12-31T00:00:00Z",
    conditions: "minAmount>=30",
  },
];

// Same shape as GET /pos/shifts/:id/report; the page rejects anything else.
const defaultShiftReport = {
  reportData: {
    shift: { id: "shift-001" },
    summary: { totalSales: 600, totalRefunds: 0, expectedCashAmount: 1600 },
    breakdown: { cashSales: 600, cardSales: 0, digitalSales: 0 },
    orderStats: { totalOrders: 12, avgOrderValue: 50 },
  },
};

function successResponse(body: unknown): MockRouteResult {
  return {
    status: 200,
    body: { success: true, data: body },
  };
}

function failureResponse(message = "mocked API failure"): MockRouteResult {
  return {
    status: 500,
    body: { success: false, error: { message } },
  };
}

function mockPayload(result: MockRouteResult) {
  return {
    status: result.status,
    contentType: "application/json",
    body: JSON.stringify(result.body),
  };
}

async function openPOSCheckout(page: Page, ctx: OwnerSession) {
  await setSmokeOwnerSession(page, ctx);
  await page.goto(`${ADMIN_URL}/dashboard/pos/checkout`, {
    waitUntil: "networkidle",
  });
}

async function openPOSManagement(page: Page, ctx: OwnerSession) {
  await setSmokeOwnerSession(page, ctx);
  await page.goto(`${ADMIN_URL}/dashboard/pos/management`, {
    waitUntil: "networkidle",
  });
}

function installOwnerPOSMocks(
  page: Page,
  handlers: Partial<POSMockHandlers> = {},
) {
  const registerListRoute = /\/api\/v1\/pos\/registers(?:\?.*)?$/;
  const dailyReportRoute = /\/api\/v1\/pos\/reports\/daily(?:\?.*)?$/;
  const exportReportRoute = /\/api\/v1\/pos\/reports\/export(?:\?.*)?$/;
  const promotions = defaultPromotions.map((p) => ({ ...p }));
  const resolved: POSMockHandlers = {
    orders: handlers.orders ?? (() => successResponse(defaultOrders)),
    registers: handlers.registers ?? (() => successResponse(defaultRegisters)),
    currentShift:
      handlers.currentShift ?? (() => successResponse(defaultCurrentShift)),
    dailyRevenue:
      handlers.dailyRevenue ??
      (() =>
        successResponse({
          summary: defaultDailyStats,
          shifts: [{ id: "shift-001" }],
        })),
    transactions:
      handlers.transactions ?? (() => movementResponse(defaultTransactions)),
    promotions:
      handlers.promotions ??
      (() =>
        successResponse({ promotions, pagination: { page: 1, pages: 1 } })),
    payment:
      handlers.payment ??
      (() => successResponse({ transactionId: "transaction-1" })),
    marketCheckoutPay:
      handlers.marketCheckoutPay ??
      (() =>
        successResponse({
          checkout: { id: "mc-checkout-1", paymentStatus: "paid" },
          payment: {
            status: "paid",
            method: "cash",
            totalAmountCents: 5000,
            paidAmountCents: 5000,
          },
        })),
    shiftStart:
      handlers.shiftStart ??
      (() =>
        successResponse({
          ...defaultCurrentShift,
          id: "shift-started",
          startTime: new Date().toISOString(),
        })),
    shiftEnd: handlers.shiftEnd ?? (() => successResponse({ success: true })),
    createRegister:
      handlers.createRegister ??
      (() =>
        successResponse({
          id: "reg-new",
          name: "New Register",
          status: "inactive",
        })),
    activateRegister:
      handlers.activateRegister ?? (() => successResponse({ success: true })),
    deactivateRegister:
      handlers.deactivateRegister ?? (() => successResponse({ success: true })),
    createPromotion:
      handlers.createPromotion ??
      (() =>
        successResponse({
          id: "promo-new",
          title: "New Promotion",
          isActive: true,
        })),
    updatePromotion:
      handlers.updatePromotion ?? (() => successResponse({ success: true })),
    exportTransactions:
      handlers.exportTransactions ?? (() => successResponse("trans-1,trans-2")),
    cashMovement:
      handlers.cashMovement ??
      (() =>
        successResponse({
          id: "txn-100",
          type: "cash_in",
        })),
    shiftReport:
      handlers.shiftReport ?? (() => successResponse(defaultShiftReport)),
    printReceipt:
      handlers.printReceipt ?? (() => successResponse({ id: "rct-001" })),
    refund: handlers.refund ?? (() => successResponse({ refunded: true })),
  };

  const stats: POSMockStats = {
    orders: 0,
    registers: 0,
    currentShift: 0,
    dailyRevenue: 0,
    transactions: 0,
    promotions: 0,
    payment: 0,
    marketCheckoutPay: 0,
    shiftStart: 0,
    shiftEnd: 0,
    createRegister: 0,
    activateRegister: 0,
    deactivateRegister: 0,
    updatePromotion: 0,
    createPromotion: 0,
    exportTransactions: 0,
    cashMovement: 0,
    shiftReport: 0,
    printReceipt: 0,
    refund: 0,
  };

  const payments: { key: string; body: Record<string, unknown> }[] = [];
  page.route("**/api/v1/orders*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    stats.orders += 1;
    await route.fulfill(mockPayload(resolved.orders()));
  });

  page.route("**/api/v1/pos/registers/*/activate", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    stats.activateRegister += 1;
    await route.fulfill(mockPayload(resolved.activateRegister()));
  });

  page.route("**/api/v1/pos/registers/*/deactivate", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    stats.deactivateRegister += 1;
    await route.fulfill(mockPayload(resolved.deactivateRegister()));
  });

  page.route(registerListRoute, async (route) => {
    if (route.request().method() === "POST") {
      stats.createRegister += 1;
      await route.fulfill(mockPayload(resolved.createRegister()));
      return;
    }
    if (route.request().method() !== "GET") return route.continue();
    stats.registers += 1;
    await route.fulfill(mockPayload(resolved.registers()));
  });

  page.route("**/api/v1/pos/shifts/current/*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    stats.currentShift += 1;
    await route.fulfill(mockPayload(resolved.currentShift()));
  });

  page.route("**/api/v1/pos/shifts/start", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    stats.shiftStart += 1;
    await route.fulfill(mockPayload(resolved.shiftStart()));
  });

  page.route("**/api/v1/pos/shifts/*/end", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    stats.shiftEnd += 1;
    await route.fulfill(mockPayload(resolved.shiftEnd()));
  });

  page.route("**/api/v1/pos/shifts/*/report", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    stats.shiftReport += 1;
    await route.fulfill(mockPayload(resolved.shiftReport()));
  });

  page.route(dailyReportRoute, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    stats.dailyRevenue += 1;
    await route.fulfill(mockPayload(resolved.dailyRevenue()));
  });

  page.route(exportReportRoute, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    stats.exportTransactions += 1;
    await route.fulfill(mockPayload(resolved.exportTransactions()));
  });

  page.route("**/api/v1/payments", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    payments.push({
      key: route.request().headers()["idempotency-key"],
      body: route.request().postDataJSON(),
    });
    stats.payment += 1;
    await route.fulfill(mockPayload(resolved.payment()));
  });

  page.route("**/api/v1/pos/market-checkouts/*/pay", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    stats.marketCheckoutPay += 1;
    await route.fulfill(mockPayload(resolved.marketCheckoutPay()));
  });

  page.route("**/api/v1/pos/refunds/create", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    stats.refund += 1;
    await route.fulfill(mockPayload(resolved.refund()));
  });

  page.route("**/api/v1/pos/receipts/print", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    stats.printReceipt += 1;
    await route.fulfill(mockPayload(resolved.printReceipt()));
  });

  page.route("**/api/v1/pos/promotions*", async (route) => {
    if (route.request().method() === "POST") {
      stats.createPromotion += 1;
      await route.fulfill(mockPayload(resolved.createPromotion()));
      return;
    }
    if (route.request().method() !== "GET") return route.continue();
    stats.promotions += 1;
    await route.fulfill(mockPayload(resolved.promotions()));
  });

  page.route("**/api/v1/pos/shifts/*/cash-movements", async (route) => {
    if (route.request().method() === "GET") {
      stats.transactions += 1;
      await route.fulfill(mockPayload(resolved.transactions()));
      return;
    }
    if (route.request().method() !== "POST") return route.continue();
    stats.cashMovement += 1;
    await route.fulfill(mockPayload(resolved.cashMovement()));
    return;
  });

  page.route("**/api/v1/pos/promotions/*", async (route) => {
    if (route.request().method() === "PUT") {
      stats.updatePromotion += 1;
      const result = resolved.updatePromotion();
      const id = Number(
        new URL(route.request().url()).pathname.split("/").pop(),
      );
      const promotion = promotions.find((p) => p.id === id);
      if (promotion && result.status === 200)
        promotion.isActive = route.request().postDataJSON().isActive;
      await route.fulfill(mockPayload(result));
      return;
    }
    return route.continue();
  });

  return {
    stats,
    payments,
    restore: async () => {
      await Promise.all([
        page.unroute("**/api/v1/orders*"),
        page.unroute("**/api/v1/pos/registers/*/activate"),
        page.unroute("**/api/v1/pos/registers/*/deactivate"),
        page.unroute(registerListRoute),
        page.unroute("**/api/v1/pos/shifts/current/*"),
        page.unroute("**/api/v1/pos/shifts/start"),
        page.unroute("**/api/v1/pos/shifts/*/end"),
        page.unroute("**/api/v1/pos/shifts/*/report"),
        page.unroute(dailyReportRoute),
        page.unroute(exportReportRoute),
        page.unroute("**/api/v1/payments"),
        page.unroute("**/api/v1/pos/market-checkouts/*/pay"),
        page.unroute("**/api/v1/pos/refunds/create"),
        page.unroute("**/api/v1/pos/receipts/print"),
        page.unroute("**/api/v1/pos/promotions/*"),
        page.unroute("**/api/v1/pos/promotions*"),
        page.unroute("**/api/v1/pos/shifts/*/cash-movements"),
      ]);
    },
  };
}

async function waitForCheckoutReady(page: Page) {
  await expect(
    page.getByRole("heading", { name: "POS", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Pending Orders", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Whole shop today")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Register Management/i }),
  ).toBeVisible();
}

async function waitForManagementReady(page: Page) {
  await expect(
    page.getByRole("heading", { name: "POS", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /Register List/i }),
  ).toBeVisible();
  await expect(
    page.getByText("Collected at this register today"),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /Recent Transactions/i }),
  ).toBeVisible();
}

function pendingOrdersCard(page: Page) {
  return page.getByTestId("cashier-pending-orders");
}

function cardByHeader(page: Page, heading: RegExp | string) {
  return page
    .getByTestId("pos-card")
    .filter({ has: page.getByRole("heading", { name: heading }) })
    .last();
}

function pendingOrder(page: Page, orderNumber: string) {
  return pendingOrdersCard(page).getByRole("heading", {
    name: orderNumber,
    exact: true,
  });
}

function registerHeading(page: Page, name: string) {
  return page.getByRole("heading", { name, exact: true });
}

test.describe("Smoke: owner POS usage-state workflows (owner role)", () => {
  test.beforeEach(async () => {
    test.skip(
      !hasSmokeOwnerCredentials,
      "Owner credentials are not configured",
    );
  });

  test("1) Owner can enter POS Checkout and verify baseline UI", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page);
    await openPOSCheckout(page, session);
    await waitForCheckoutReady(page);
    await expect(page).toHaveURL(/\/dashboard\/pos\/checkout/);
    await expect(page.getByRole("link", { name: /Checkout/i })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Shift Report/i }),
    ).toBeVisible();
  });

  test("2) Owner sees pending orders and can inspect order details", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSCheckout(page, session);
    await waitForCheckoutReady(page);
    await expect(pendingOrder(page, "POS-1001")).toBeVisible();
    await expect(pendingOrder(page, "POS-1002")).toBeVisible();
    await expect.poll(() => mocks.stats.orders).toBeGreaterThan(0);

    await pendingOrder(page, "POS-1001").click();
    await expect(page.getByTestId("cashier-order-details")).toBeVisible();
    const orderDetails = page.getByTestId("cashier-order-details");
    await expect(page.getByText("Alice")).toBeVisible();
    await expect(orderDetails.getByText(/T01/)).toBeVisible();
  });

  test("3) Owner can filter checkout orders by keyword", async ({ page }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page);
    await openPOSCheckout(page, session);
    await waitForCheckoutReady(page);

    const search = page.getByPlaceholder(/Search orders/);
    await search.fill("T05");
    await expect(pendingOrder(page, "POS-1002")).toBeVisible();
    await expect(pendingOrder(page, "POS-1001")).toHaveCount(0);
    await expect(page.getByText("Table T05")).toBeVisible();
  });

  test("4) Owner payment button is disabled unless minimum cash amount is reached", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page);
    await openPOSCheckout(page, session);
    await waitUntilCheckoutAndSelect(page, "POS-1001");
    const payButton = page.getByTestId("pay-btn");
    await expect(payButton).toBeDisabled();
    await page.getByTestId("received-amount").fill("119");
    await expect(payButton).toBeDisabled();
    await page.getByTestId("received-amount").fill("120");
    await expect(payButton).toBeEnabled();
  });

  test("5) Owner completes checkout payment and clears the order from pending list", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSCheckout(page, session);
    await waitUntilCheckoutAndSelect(page, "POS-1001");
    await page.getByTestId("received-amount").fill("150");
    await page.getByTestId("pay-btn").click();

    await expect(page.getByTestId("payment-success")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Payment Successful!/i }),
    ).toBeVisible();

    expect(mocks.payments).toHaveLength(1);
    expect(mocks.payments[0].body).toMatchObject({
      orderId: defaultOrders[0].id,
      method: "cash",
      amount: 120,
      registerId: "reg-front",
      shiftId: "shift-001",
      closeOrder: true,
    });
    await page.getByRole("button", { name: /Done/i }).click();
    await expect(page.getByTestId("payment-success")).toBeHidden();
    await expect(pendingOrder(page, "POS-1001")).toHaveCount(0);
  });

  test("6) Owner gets order-level error when payment fails, while order stays pending", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page, {
      payment: () => failureResponse("payment failed"),
    });
    await openPOSCheckout(page, session);
    await waitUntilCheckoutAndSelect(page, "POS-1001");
    await page.getByTestId("received-amount").fill("150");
    await page.getByTestId("pay-btn").click();

    await expect(page.getByTestId("payment-error")).toBeVisible();

    expect(mocks.stats.payment).toBe(1);
    await expect(pendingOrder(page, "POS-1001")).toBeVisible();
  });

  test("7) Owner retries a failed checkout with the same idempotency key", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    let attempts = 0;
    const mocks = installOwnerPOSMocks(page, {
      payment: () =>
        ++attempts === 1
          ? failureResponse("payment failed")
          : successResponse({ transactionId: "retry-1" }),
    });
    await openPOSCheckout(page, session);
    await waitUntilCheckoutAndSelect(page, "POS-1001");
    await page.getByTestId("received-amount").fill("150");
    await page.getByTestId("pay-btn").click();

    await expect(page.getByTestId("payment-error")).toBeVisible();
    await page.getByTestId("pay-btn").click();
    await expect(page.getByTestId("payment-success")).toBeVisible();
    expect(mocks.payments).toHaveLength(2);
    expect(mocks.payments[0].key).toBeTruthy();
    expect(mocks.payments[1]).toEqual(mocks.payments[0]);
    await page.getByRole("button", { name: /Done/i }).click();
    await expect(pendingOrder(page, "POS-1001")).toHaveCount(0);
  });

  test("8) Owner can open and close the active shift report from checkout", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSCheckout(page, session);
    await waitForCheckoutReady(page);
    await expect(
      page.getByRole("button", { name: /Shift Report/i }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Shift Report/i }).click();
    await expect(
      page.getByRole("heading", { name: /Shift Report/i }),
    ).toBeVisible();
    await expect.poll(() => mocks.stats.shiftReport).toBe(1);

    // close modal by clicking the overlay
    await page.mouse.click(10, 10);
    await expect(
      page.getByRole("heading", { name: /Shift Report/i }),
    ).toBeHidden();
  });

  test("9) Owner can issue receipt print from checkout order panel without crashing", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSCheckout(page, session);
    await waitUntilCheckoutAndSelect(page, "POS-1001");
    await page.getByRole("button", { name: /Print Receipt/i }).click();

    await expect.poll(() => mocks.stats.printReceipt).toBe(1);
    await expect(page.getByTestId("cashier-order-details")).toBeVisible();
    await expect(pendingOrder(page, "POS-1001")).toBeVisible();
  });

  test("10) Owner sees a load error when orders API fails and keeps checkout structure", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page, {
      orders: () => failureResponse("orders failed"),
    });
    await openPOSCheckout(page, session);
    await waitForCheckoutReady(page);
    await expect(page.getByText(/Orders could not be loaded/)).toBeVisible();
    await expect(page.getByText("Whole shop today")).toBeVisible();
  });

  test("11) Owner can continue checkout when daily report API fails (graceful degradation)", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page, {
      dailyRevenue: () => failureResponse("daily report failed"),
    });
    await openPOSCheckout(page, session);
    await waitForCheckoutReady(page);
    await expect(page.getByText("POS-1001")).toBeVisible();
  });

  test("12) Owner can manually refresh checkout order list", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    let refreshRound = 0;
    const mocks = installOwnerPOSMocks(page, {
      orders: () => {
        refreshRound += 1;
        return successResponse(
          refreshRound > 1 ? [defaultOrders[1]] : defaultOrders,
        );
      },
    });
    await openPOSCheckout(page, session);
    await waitUntilCheckoutAndSelect(page, "POS-1001");
    const listCard = pendingOrdersCard(page);
    await listCard.getByRole("button", { name: /Refresh/i }).click();
    await expect.poll(() => mocks.stats.orders).toBeGreaterThanOrEqual(2);
    await expect(pendingOrder(page, "POS-1001")).toHaveCount(0);
  });

  test("13) Owner confirms /dashboard/pos navigates to Checkout by default", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await page.goto(`${ADMIN_URL}/dashboard/pos`, { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/dashboard\/pos\/checkout/);
    await waitForCheckoutReady(page);
  });

  test("14) Owner switches between checkout and management tabs and returns with state intact", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page);
    await openPOSCheckout(page, session);
    await page.getByRole("link", { name: /Register Management/i }).click();
    await waitForManagementReady(page);
    await page.getByRole("link", { name: /Checkout/i }).click();
    await waitForCheckoutReady(page);
    await expect(page.getByText("POS-1001")).toBeVisible();
  });

  test("15) Management page loads registers, current shift and daily KPI", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await expect(registerHeading(page, "Front Counter")).toBeVisible();
    await expect(registerHeading(page, "Takeout Desk")).toBeVisible();
    await expect(
      page.getByText("Collected at this register today"),
    ).toBeVisible();
    await expect(page.getByText("POS-1001", { exact: false })).toHaveCount(0);
    await expect.poll(() => mocks.stats.currentShift).toBeGreaterThanOrEqual(1);
  });

  test("16) Management can activate an inactive register and keep action recoverable", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    const inactiveCard = cardByHeader(page, "Takeout Desk");
    await inactiveCard.getByRole("button", { name: /Activate/i }).click();
    await expect.poll(() => mocks.stats.activateRegister).toBe(1);
    await expect(
      inactiveCard.getByRole("button", { name: /Deactivate/i }),
    ).toBeVisible();
  });

  test("17) Management start shift flow from no-shift state", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page, {
      currentShift: () => successResponse(null),
      shiftStart: () =>
        successResponse({
          ...defaultCurrentShift,
          id: "shift-boot",
          status: "active",
        }),
    });
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    const startShiftButton = page
      .getByRole("button", { name: "Start Shift", exact: true })
      .first();
    await expect(startShiftButton).toBeVisible();
    await startShiftButton.click();
    const startShiftModal = page.getByRole("dialog", { name: /Start Shift/i });
    await expect(startShiftModal).toBeVisible();
    await startShiftModal.getByRole("spinbutton").fill("800");
    const confirm = startShiftModal.getByRole("button", {
      name: /^Start Shift$/,
    });
    await expect(confirm).toBeVisible();
    await confirm.click();
    await expect.poll(() => mocks.stats.shiftStart).toBe(1);
    await expect(
      page.getByRole("button", { name: /End Shift/i }),
    ).toBeVisible();
  });

  test("18) Management can end an active shift and return to no-shift mode", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await expect(
      page.getByRole("button", { name: /End Shift/i }),
    ).toBeVisible();
    await page.getByRole("button", { name: /End Shift/i }).click();
    await page.getByTestId("pos-ending-cash-amount").fill("1200");
    const confirm = page.getByTestId("pos-confirm-end-shift");
    await confirm.click();
    await expect.poll(() => mocks.stats.shiftEnd).toBe(1);
  });

  test("19) Management quick payment records a transaction and refreshes recent list", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    let txnRound = 0;
    const mocks = installOwnerPOSMocks(page, {
      payment: () => successResponse({ id: "qp-1" }),
      transactions: () => {
        txnRound += 1;
        if (txnRound === 1) {
          return movementResponse(defaultTransactions);
        }
        return movementResponse([
          ...defaultTransactions,
          {
            id: `txn-qp-${txnRound}`,
            registerId: "reg-front",
            type: "sale",
            amount: 120,
            description: `Quick payment POS-1001 #${txnRound}`,
            createdAt: new Date().toISOString(),
            operatorId: 1,
          },
        ]);
      },
    });
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    const quickPaymentCard = cardByHeader(page, /Quick Payment/i);
    await quickPaymentCard
      .getByRole("textbox", { name: /Order Number/i })
      .fill("POS-1001");
    await quickPaymentCard.getByRole("spinbutton").fill("120");
    await quickPaymentCard.getByRole("combobox").selectOption("card");
    await quickPaymentCard
      .getByRole("button", { name: /Confirm Payment/i })
      .click();

    await expect.poll(() => mocks.stats.payment).toBe(1);
    expect(mocks.payments[0].body).toMatchObject({
      orderId: "POS-1001",
      restaurantId: session.user.restaurantId,
      method: "card",
      registerId: "reg-front",
      shiftId: "shift-001",
      amount: 120,
      expectedTotal: 120,
      closeOrder: true,
    });
    await expect.poll(() => mocks.stats.transactions).toBeGreaterThanOrEqual(2);
    await expect(
      quickPaymentCard.getByRole("textbox", { name: /Order Number/i }),
    ).toHaveValue("");
    await expect(page.getByText(/Quick payment POS-1001/)).toBeVisible();
  });

  test("20) Management quick payment failure preserves input for retry", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    let attempts = 0;
    const mocks = installOwnerPOSMocks(page, {
      payment: () =>
        ++attempts === 1
          ? failureResponse("quick payment fail")
          : successResponse({ transactionId: "qp-retry" }),
    });
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    const quickPaymentCard = cardByHeader(page, /Quick Payment/i);
    await quickPaymentCard
      .getByRole("textbox", { name: /Order Number/i })
      .fill("POS-1001");
    await quickPaymentCard.getByRole("spinbutton").fill("99");
    await quickPaymentCard.getByRole("combobox").selectOption("cash");
    await quickPaymentCard
      .getByRole("button", { name: /Confirm Payment/i })
      .click();

    await expect.poll(() => mocks.stats.payment).toBe(1);
    await expect(
      quickPaymentCard.getByRole("textbox", { name: /Order Number/i }),
    ).toHaveValue("POS-1001");
    await quickPaymentCard
      .getByRole("button", { name: /Confirm Payment/i })
      .click();
    await expect(
      quickPaymentCard.getByRole("textbox", { name: /Order Number/i }),
    ).toHaveValue("");
    expect(mocks.payments).toHaveLength(2);
    expect(mocks.payments[0].key).toBeTruthy();
    expect(mocks.payments[1]).toEqual(mocks.payments[0]);
  });

  test("21) Management market checkout success clears id and updates transactions", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await waitForManagementReady(page);

    await page.getByTestId("pos-market-checkout-id").fill("MC-2026-001");
    await page
      .getByTestId("pos-market-checkout-payment-method")
      .selectOption("card");
    await page.getByTestId("pos-market-checkout-pay").click();

    await expect.poll(() => mocks.stats.marketCheckoutPay).toBe(1);
    await expect(page.getByTestId("pos-market-checkout-id")).toHaveValue("");
  });

  test("22) Management market checkout failure keeps market checkout ID for retry", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page, {
      marketCheckoutPay: () => failureResponse("market checkout failed"),
    });
    await openPOSManagement(page, session);
    await waitForManagementReady(page);

    await page.getByTestId("pos-market-checkout-id").fill("MC-ERR-01");
    await page
      .getByTestId("pos-market-checkout-payment-method")
      .selectOption("cash");
    await page.getByTestId("pos-market-checkout-pay").click();

    await expect.poll(() => mocks.stats.marketCheckoutPay).toBe(1);
    await expect(page.getByTestId("pos-market-checkout-id")).toHaveValue(
      "MC-ERR-01",
    );
  });

  test("23) Management cash movement posts movement and refreshes transaction list", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    let movementCall = 0;
    const mocks = installOwnerPOSMocks(page, {
      transactions: () => {
        movementCall += 1;
        return movementResponse(
          movementCall === 1
            ? defaultTransactions
            : [
                ...defaultTransactions,
                {
                  id: "txn-cm-2",
                  registerId: "reg-front",
                  type: "cash_in",
                  amount: 50,
                  description: "Drawer count",
                  createdAt: new Date().toISOString(),
                  operatorId: 1,
                },
              ],
        );
      },
      cashMovement: () =>
        successResponse({
          id: "cm-2",
          type: "cash_in",
          amount: 50,
          description: "Drawer count",
        }),
    });
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    const frontRegisterCard = cardByHeader(page, "Front Counter");
    await frontRegisterCard
      .getByRole("button", { name: /Cash Management/i })
      .click();
    const cashMovementDialog = page.getByRole("dialog", {
      name: /Cash Management/i,
    });
    await expect(cashMovementDialog).toBeVisible();
    await cashMovementDialog.getByRole("combobox").selectOption("cash_in");
    await cashMovementDialog.getByRole("spinbutton").fill("50");
    await cashMovementDialog
      .getByPlaceholder(/Enter description/i)
      .fill("Drawer count");
    await cashMovementDialog
      .getByRole("button", { name: /^Confirm$/i })
      .click();

    await expect.poll(() => mocks.stats.cashMovement).toBe(1);
    await expect.poll(() => mocks.stats.transactions).toBeGreaterThanOrEqual(2);
    await expect(page.getByText(/^Drawer count - /)).toBeVisible();
  });

  test("24) Management can open promotions management and toggle promotion state", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await page.getByRole("button", { name: /Promotion Management/i }).click();
    await expect(
      page.getByRole("heading", { name: /Promotion Management/i }),
    ).toBeVisible();
    const lunchCard = page
      .getByTestId("pos-promotion")
      .filter({ hasText: "Lunch Deal" });
    await lunchCard.getByRole("button", { name: /Enable/i }).click();
    await expect.poll(() => mocks.stats.updatePromotion).toBe(1);
    await expect(lunchCard.getByText(/Enabled/)).toBeVisible();
  });

  test("25) Management export API is triggered via export transactions action", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await page.getByRole("button", { name: /^Export$/i }).click();
    await expect.poll(() => mocks.stats.exportTransactions).toBe(1);
  });

  test("26) Management single promotions API failure keeps page core controls usable", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page, {
      promotions: () => failureResponse("promotion failed"),
    });
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await expect(registerHeading(page, "Front Counter")).toBeVisible();
    await expect(page.getByText(/Load Failed/i)).toBeVisible();
    await expect(page.getByText(/No active promotions/i)).toHaveCount(0);
  });

  test("27) All POS APIs fail in one state, then recover after reload+re-mock", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const broken = installOwnerPOSMocks(page, {
      orders: () => failureResponse("all fail"),
      registers: () => failureResponse("all fail"),
      currentShift: () => failureResponse("all fail"),
      dailyRevenue: () => failureResponse("all fail"),
      transactions: () => failureResponse("all fail"),
      promotions: () => failureResponse("all fail"),
      payment: () => failureResponse("all fail"),
      marketCheckoutPay: () => failureResponse("all fail"),
      shiftStart: () => failureResponse("all fail"),
      shiftEnd: () => failureResponse("all fail"),
    });

    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await expect(page).toHaveURL(/\/dashboard\/pos\/management/);
    await expect(page.getByText("Register List")).toBeVisible();

    await broken.restore();
    const recovered = installOwnerPOSMocks(page);
    await page.reload();
    await waitForManagementReady(page);
    await expect.poll(() => recovered.stats.registers).toBeGreaterThan(0);
    await expect.poll(() => recovered.stats.currentShift).toBeGreaterThan(0);
    await expect(registerHeading(page, "Front Counter")).toBeVisible();
  });

  test("28) Management refreshes recent transactions repeatedly with newer server state", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    let round = 0;
    const mocks = installOwnerPOSMocks(page, {
      transactions: () => {
        round += 1;
        return movementResponse([
          ...defaultTransactions,
          {
            id: `txn-poll-${round}`,
            registerId: "reg-front",
            type: "sale",
            amount: 100 + round,
            description: `Poll ${round}`,
            createdAt: new Date().toISOString(),
            operatorId: 1,
          },
        ]);
      },
    });

    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await expect.poll(() => mocks.stats.transactions).toBeGreaterThanOrEqual(1);

    const refreshButton = page.getByTestId("refresh-btn").first();
    await refreshButton.click();
    await expect.poll(() => mocks.stats.transactions).toBeGreaterThanOrEqual(2);
    await refreshButton.click();
    await expect.poll(() => mocks.stats.transactions).toBeGreaterThanOrEqual(3);
    await refreshButton.click();
    await expect
      .poll(() => mocks.stats.transactions, { timeout: 5_000 })
      .toBeGreaterThanOrEqual(4);
    await expect(page.getByText(/Poll 4/)).toBeVisible();
  });

  test("29) Management to checkout tab and browser back keeps owner session/role", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await page.getByRole("link", { name: /Checkout/i }).click();
    await waitForCheckoutReady(page);
    await page.goBack();
    await waitForManagementReady(page);
    await expect(page).toHaveURL(/\/dashboard\/pos\/management/);
    await expect(registerHeading(page, "Front Counter")).toBeVisible();
  });

  test("30) Management single transaction-list API failure is recoverable via manual refresh", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    let transactionsTry = 0;
    const mocks = installOwnerPOSMocks(page, {
      transactions: () => {
        transactionsTry += 1;
        if (transactionsTry === 1) {
          return failureResponse("temporary tx failure");
        }

        return movementResponse([
          ...defaultTransactions,
          {
            id: "txn-recover",
            registerId: "reg-front",
            type: "refund",
            amount: 25,
            description: "Recovered by manual retry",
            createdAt: new Date().toISOString(),
            operatorId: 1,
          },
        ]);
      },
    });

    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await expect.poll(() => mocks.stats.transactions).toBe(1);
    await page.getByTestId("refresh-btn").first().click();
    await expect.poll(() => mocks.stats.transactions).toBe(2);
    await expect(
      page.getByRole("heading", { name: /Recent Transactions/i }),
    ).toBeVisible();
    await expect(page.getByText("Recovered by manual retry")).toBeVisible();
  });

  test("31) All POS APIs fail once, then retry in-place recovers without full page reload", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const broken = installOwnerPOSMocks(page, {
      orders: () => failureResponse("all fail"),
      registers: () => failureResponse("all fail"),
      currentShift: () => failureResponse("all fail"),
      dailyRevenue: () => failureResponse("all fail"),
      transactions: () => failureResponse("all fail"),
      promotions: () => failureResponse("all fail"),
      payment: () => failureResponse("all fail"),
      marketCheckoutPay: () => failureResponse("all fail"),
      shiftStart: () => failureResponse("all fail"),
      shiftEnd: () => failureResponse("all fail"),
    });

    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await expect(page.getByText(/Register List/i)).toBeVisible();
    await expect(registerHeading(page, "Front Counter")).toHaveCount(0);

    await broken.restore();
    const recovered = installOwnerPOSMocks(page);
    await page.getByTestId("pos-reload").click();
    await expect
      .poll(() => recovered.stats.registers)
      .toBeGreaterThanOrEqual(1);
    await registerHeading(page, "Front Counter").click();
    await expect
      .poll(() => recovered.stats.currentShift)
      .toBeGreaterThanOrEqual(1);
    await expect(registerHeading(page, "Front Counter")).toBeVisible();
    await expect(registerHeading(page, "Takeout Desk")).toBeVisible();
  });

  test("32) Quick navigation sequence preserves owner session while switching routes", async ({
    page,
  }) => {
    const session = await getSmokeOwnerSession();
    const mocks = installOwnerPOSMocks(page);
    await openPOSManagement(page, session);
    await waitForManagementReady(page);
    await page.getByRole("link", { name: /Checkout/i }).click();
    await waitForCheckoutReady(page);
    await pendingOrder(page, "POS-1001").click();
    await expect(page.getByTestId("cashier-order-details")).toBeVisible();

    await page.goto(`${ADMIN_URL}/dashboard/settings`, {
      waitUntil: "networkidle",
    });
    await expect(page).toHaveURL(/\/dashboard\/settings/);

    await page.goBack();
    await waitForCheckoutReady(page);
    await expect(pendingOrder(page, "POS-1001")).toBeVisible();

    await page.goBack();
    await waitForManagementReady(page);
    await expect(page).toHaveURL(/\/dashboard\/pos\/management/);
    await expect(registerHeading(page, "Front Counter")).toBeVisible();
    await expect.poll(() => mocks.stats.currentShift).toBeGreaterThanOrEqual(1);
  });
});

async function waitUntilCheckoutAndSelect(page: Page, orderNumber: string) {
  await waitForCheckoutReady(page);
  await expect(pendingOrder(page, orderNumber)).toBeVisible();
  await pendingOrder(page, orderNumber).click();
  await expect(
    page
      .getByTestId("cashier-order-details")
      .getByRole("heading", { name: orderNumber, exact: true }),
  ).toBeVisible();
}
