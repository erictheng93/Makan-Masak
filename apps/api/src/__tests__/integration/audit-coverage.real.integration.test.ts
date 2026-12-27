import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  cashRegisters,
  coupons,
  ingredientDefinitions,
  restaurantServiceItems,
  shopPaymentCredentials,
  shopSubscriptions,
  users,
} from "@makanmasak/database";
import bcrypt from "bcryptjs";
import { asc, eq } from "drizzle-orm";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers, type SeedHelpers } from "./helpers/seed-helper";
import { cleanupOldLoginAudits } from "../../scheduled/cleanup-tokens";

/**
 * Real D1: who changed what outside orders and the menu, and above all that
 * no password, key, wage or contact detail is copied into the audit log.
 */
describe("audit coverage for staff, payments and shop setup (real D1)", () => {
  let testApp: RealIntegrationTestApp;
  let seed: SeedHelpers;
  let restaurantId: string;
  let ownerId: string;
  let token: string;

  beforeAll(async () => {
    testApp = await createRealIntegrationTestApp();
    seed = buildSeedHelpers(testApp.testDb);
  }, 120_000);

  afterAll(async () => {
    await testApp?.dispose();
  });

  beforeEach(async () => {
    await testApp.testDb.truncateAll();
    restaurantId = (
      await seed.restaurant({
        name: "Audit Cafe",
        settings: { currency: "MYR" },
      })
    ).id;
    await db()
      .insert(shopSubscriptions)
      .values({ restaurantId, planTier: "enterprise" });
    ownerId = (await seed.user({ role: 1, restaurantId })).id;
    token = await testApp.authHelper.ownerToken(ownerId, restaurantId);
  });

  const db = () => testApp.testDb.drizzle;

  async function send<T = { id: number }>(
    method: string,
    path: string,
    body?: unknown,
    status = 200,
  ): Promise<T> {
    const csrf = "b".repeat(64);
    const deferred: Promise<unknown>[] = [];
    const response = await testApp.app.fetch(
      new Request(`http://test/api/v1${path}`, {
        method,
        headers: {
          host: "test",
          origin: "https://test",
          "content-type": "application/json",
          "x-csrf-token": csrf,
          "idempotency-key": crypto.randomUUID(),
          "cf-connecting-ip": "203.0.113.7",
          cookie: `csrf_token=${csrf}`,
          authorization: `Bearer ${token}`,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      testApp.env,
      {
        waitUntil: (work: Promise<unknown>) => deferred.push(work),
        passThroughOnException: () => {},
      } as unknown as ExecutionContext,
    );
    await Promise.allSettled(deferred);
    const text = await response.text();
    expect(response.status, `${method} ${path}: ${text}`).toBe(status);
    return (JSON.parse(text) as { data: T }).data;
  }

  const trail = (resource: string) =>
    db()
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.resource, resource))
      .orderBy(asc(auditLogs.id));

  const steps = async (resource: string) =>
    (await trail(resource)).map(({ action, changes }) => [
      action,
      changes?.before,
      changes?.after,
    ]);

  const asAdmin = async () => {
    const admin = await seed.user({ role: 0, adminTier: "administrator" });
    await db()
      .update(users)
      .set({ adminTier: "administrator" })
      .where(eq(users.id, admin.id));
    token = await testApp.authHelper.adminToken(undefined, admin.id);
    return admin.id;
  };

  it("records a staff account's life without its personal data", async () => {
    const created = await send<{ id: string }>(
      "POST",
      "/users",
      {
        username: "ahmad",
        fullName: "Ahmad",
        password: "First@Pass123",
        phone: "0123456789",
        role: 4,
        restaurantId,
        hourlyRateCents: 1500,
      },
      201,
    );
    await send("PUT", `/users/${created.id}`, {
      fullName: "Ahmad B",
      phone: "0198765432",
      hourlyRateCents: 1800,
    });
    await send("POST", `/users/${created.id}/reset-password`, {
      newPassword: "Second@Pass456",
      confirmPassword: "Second@Pass456",
    });
    await send("PATCH", `/users/${created.id}/status`, { isActive: false });
    await send("DELETE", `/users/${created.id}`);
    await send("POST", `/users/${created.id}/restore`);

    expect(await steps("users")).toEqual([
      [
        "user_create",
        undefined,
        expect.objectContaining({ username: "ahmad", role: 4 }),
      ],
      [
        "user_update",
        { fullName: "Ahmad", phone: "***", hourlyRateCents: "***" },
        { fullName: "Ahmad B", phone: "***", hourlyRateCents: "***" },
      ],
      ["password_change", { password: "***" }, { password: "***" }],
      ["user_update", { isActive: true }, { isActive: false }],
      ["user_archive", { deletedAt: null }, { deletedAt: expect.any(String) }],
      [
        "user_restore",
        { isActive: false, deletedAt: expect.any(String) },
        { isActive: true, deletedAt: null },
      ],
    ]);

    const rows = await trail("users");
    expect(rows.every((row) => row.userId === ownerId)).toBe(true);
    expect(rows.every((row) => row.restaurantId === restaurantId)).toBe(true);
    const [account] = await db()
      .select()
      .from(users)
      .where(eq(users.id, created.id));
    const stored = JSON.stringify(rows);
    for (const secret of [
      account.passwordHash,
      "$2",
      "@Pass",
      "0123456789",
      "0198765432",
      "1500",
      "1800",
    ]) {
      expect(stored).not.toContain(secret);
    }
  });

  it("records payment account changes, disconnecting included, without keys", async () => {
    const path = `/shop-payments/${restaurantId}/grabpay`;
    await send(
      "POST",
      `${path}/connect`,
      {
        merchantId: "MERCHANT-0001",
        secret: { merchantKey: "key-one", clientSecret: "client-one" },
      },
      201,
    );
    const [credential] = await db().select().from(shopPaymentCredentials);
    await send("PUT", path, { merchantId: "MERCHANT-0002" });
    await send("PUT", path, {
      secret: { merchantKey: "key-two", clientSecret: "client-two" },
    });
    await send("DELETE", path);

    expect(await steps("shop_payment_credentials")).toEqual([
      [
        "record_update",
        undefined,
        expect.objectContaining({ provider: "grabpay", merchantId: "***0001" }),
      ],
      ["record_update", { merchantId: "***0001" }, { merchantId: "***0002" }],
      ["record_update", { secret: "***" }, { secret: "***" }],
      [
        "record_update",
        expect.objectContaining({ merchantId: "***0002" }),
        undefined,
      ],
    ]);
    const stored = JSON.stringify(await trail("shop_payment_credentials"));
    for (const secret of [
      credential.secretPayloadEncrypted,
      "key-one",
      "client-two",
      "MERCHANT",
      "secretPayloadEncrypted",
    ]) {
      expect(stored).not.toContain(secret);
    }
  });

  it("records the platform turning modules and a whole shop off", async () => {
    const adminId = await asAdmin();
    const path = `/admin/subscriptions/${restaurantId}`;
    await send("PATCH", `${path}/modules`, { overrides: { coupons: false } });
    await send("PATCH", `${path}/status`, { isActive: false });

    expect(await steps("shop_subscriptions")).toEqual([
      [
        "subscription_update",
        { moduleOverrides: expect.toSatisfy((v) => !v?.coupons) },
        { moduleOverrides: { coupons: false } },
      ],
      ["subscription_update", { isActive: true }, { isActive: false }],
    ]);
    const [row] = await trail("shop_subscriptions");
    expect(row).toMatchObject({ userId: adminId, restaurantId });
  });

  it("records tables and seats", async () => {
    const table = await send(
      "POST",
      "/tables",
      { restaurantId, number: "A1", capacity: 4 },
      201,
    );
    await send("PUT", `/tables/${table.id}`, { capacity: 6 });
    await send("POST", `/tables/${table.id}/regenerate-qr`, {});
    const [seat] = await send<Array<{ id: number }>>(
      "POST",
      "/seats/batch-create",
      { tableId: table.id, seatCount: 2 },
      201,
    );
    await send("DELETE", `/seats/${seat.id}`);
    await send("DELETE", `/tables/${table.id}`);
    await send("POST", `/tables/${table.id}/restore`);

    const tableRows = await trail("tables");
    expect(tableRows.map((row) => row.action)).toEqual([
      "record_create",
      "record_update",
      "record_update",
      "record_delete",
      "record_restore",
    ]);
    expect(tableRows[1].changes).toMatchObject({
      before: { capacity: 4 },
      after: { capacity: 6 },
      metadata: { name: "A1" },
    });
    expect(tableRows[2].changes?.after).toMatchObject({ qrCode: "***" });
    const seatRows = await trail("seats");
    expect(seatRows.map((row) => row.action)).toEqual([
      "record_create",
      "record_create",
      "record_delete",
    ]);
    // Seats have no restaurant column of their own.
    expect(seatRows.every((row) => row.restaurantId === restaurantId)).toBe(
      true,
    );
  });

  it("records coupons from both the coupon and the POS screens", async () => {
    const body = (code: string) => ({
      restaurantId,
      code,
      name: code,
      discountType: "percentage",
      discountValue: 10,
      validFrom: "2026-01-01T00:00:00.000Z",
      validTo: "2099-01-01T00:00:00.000Z",
    });
    const coupon = await send("POST", "/coupons", body("TEN"), 201);
    await send("PUT", `/coupons/${coupon.id}`, { discountValue: 20 });
    await send("POST", "/coupons/bulk", {
      couponIds: [coupon.id],
      action: "deactivate",
    });
    const promotion = await send("POST", "/pos/promotions", body("POS"), 201);
    await send("DELETE", `/pos/promotions/${promotion.id}`);

    const rows = await trail("coupons");
    expect(rows.map((row) => [row.action, row.resourceId])).toEqual([
      ["record_create", String(coupon.id)],
      ["record_update", String(coupon.id)],
      ["record_update", String(coupon.id)],
      ["record_create", String(promotion.id)],
      ["record_delete", String(promotion.id)],
    ]);
    expect(rows[1].changes).toMatchObject({
      before: { discountPercentageBps: 1000 },
      after: { discountPercentageBps: 2000 },
    });
    expect(await db().select().from(coupons)).not.toHaveLength(0);
  });

  it("records delivery platform settings without credentials", async () => {
    const path = `/integrations/${restaurantId}/uber_eats`;
    await send(
      "POST",
      `${path}/connect`,
      {
        clientId: "client-id-1",
        clientSecret: "client-secret-1",
        storeId: "store-1",
      },
      201,
    );
    await send("PUT", path, { webhookSecret: "hook-secret-1" });
    const rows = await trail("platform_integrations");
    expect(rows).toHaveLength(2);
    expect(rows[0].changes?.after).toMatchObject({
      platform: "uber_eats",
      storeId: "store-1",
    });
    expect(rows[1].changes).toMatchObject({ after: { secret: "***" } });
    expect(JSON.stringify(rows)).not.toMatch(/client-id-1|secret-1/);
  });

  it("records registers and profit-and-loss rates", async () => {
    await send("POST", "/pos/registers", { name: "Front", restaurantId });
    const [register] = await db().select().from(cashRegisters);
    await send("POST", `/pos/registers/${register.id}/deactivate`);
    await send("DELETE", `/pos/registers/${register.id}`);
    expect((await steps("cash_registers")).map(([action]) => action)).toEqual([
      "record_create",
      "record_update",
      "record_delete",
    ]);

    await send("PUT", `/pnl/${restaurantId}/rates`, {
      paymentFeeBps: {},
      platformCommissionBps: { uber_eats: 3000 },
    });
    const [rates] = await trail("restaurants");
    expect(rates.action).toBe("restaurant_update");
    expect(JSON.stringify(rates.changes?.after)).toContain("3000");
  });

  it("records rosters, leave types, balances and recipes", async () => {
    const employee = await seed.user({ role: 3, restaurantId });
    const template = await send(
      "POST",
      `/scheduling/${restaurantId}/templates`,
      {
        name: "Morning",
        startTime: "09:00",
        endTime: "17:00",
        durationMinutes: 480,
      },
      201,
    );
    const schedule = await send(
      "POST",
      `/scheduling/${restaurantId}/schedules`,
      {
        employeeId: employee.id,
        shiftTemplateId: template.id,
        workDate: "2099-01-05",
        startTime: "09:00",
        endTime: "17:00",
        scheduledHours: 8,
      },
      201,
    );
    await send("PUT", `/scheduling/schedules/${schedule.id}`, {
      endTime: "18:00",
    });
    await send("DELETE", `/scheduling/schedules/${schedule.id}`);
    await send("DELETE", `/scheduling/templates/${template.id}`);
    expect((await steps("shift_templates")).map(([action]) => action)).toEqual([
      "record_create",
      "record_delete",
    ]);
    const rosterRows = await trail("employee_schedules");
    expect(rosterRows.map((row) => row.action)).toEqual([
      "record_create",
      "record_update",
      "record_delete",
    ]);
    expect(rosterRows[1].changes).toMatchObject({
      before: { endTime: "17:00" },
      after: { endTime: "18:00" },
      metadata: { name: "2099-01-05", employeeId: employee.id },
    });

    const leaveType = await send(
      "POST",
      `/leaves/${restaurantId}/types`,
      {
        code: "ANNUAL",
        name: "Annual leave",
        accrualType: "yearly",
        accrualAmount: 8,
      },
      201,
    );
    await send("PUT", `/leaves/types/${leaveType.id}`, { name: "Annual" });
    expect(await steps("leave_types")).toEqual([
      ["record_create", undefined, expect.objectContaining({ code: "ANNUAL" })],
      ["record_update", { name: "Annual leave" }, { name: "Annual" }],
    ]);

    const item = await seed.menuItem(restaurantId, { name: "Laksa" });
    const [noodle] = await db()
      .insert(ingredientDefinitions)
      .values({ restaurantId, name: "Noodle", unit: "g" })
      .returning();
    await send("PUT", `/ingredients/${restaurantId}/recipes/${item.id}`, {
      ingredients: [
        { ingredientId: noodle.id, quantityPerServing: 120, unit: "g" },
      ],
    });
    const [recipe] = await trail("menu_item_recipes");
    expect(recipe).toMatchObject({
      resourceId: String(item.id),
      changes: {
        before: { recipe: [] },
        after: { recipe: [{ name: "Noodle", quantity: 120, unit: "g" }] },
        metadata: { name: "Laksa" },
      },
    });
  });

  it("records batch rosters, leave balances and service slots", async () => {
    const employee = await seed.user({ role: 3, restaurantId });
    const template = await send(
      "POST",
      `/scheduling/${restaurantId}/templates`,
      {
        name: "Morning",
        startTime: "09:00",
        endTime: "17:00",
        durationMinutes: 480,
      },
      201,
    );
    await send(
      "POST",
      `/scheduling/${restaurantId}/schedules/bulk`,
      {
        shiftTemplateId: template.id,
        employeeIds: [employee.id],
        dateRange: { startDate: "2099-03-01", endDate: "2099-03-02" },
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      },
      201,
    );
    expect((await trail("employee_schedules")).map((r) => r.changes)).toEqual([
      { metadata: { event: "BATCH_CREATED", count: 2 } },
    ]);

    const leaveType = await send(
      "POST",
      `/leaves/${restaurantId}/types`,
      {
        code: "SICK",
        name: "Sick leave",
        accrualType: "yearly",
        accrualAmount: 8,
      },
      201,
    );
    const adjust = (adjustment: number) =>
      send("POST", "/leaves/balances/adjust", {
        employeeId: employee.id,
        leaveTypeId: leaveType.id,
        year: 2026,
        adjustment,
        reason: "Correction",
      });
    await adjust(2);
    await adjust(3);
    // The balance row keeps only the last adjustment; the log keeps each.
    const balances = await trail("employee_leave_balances");
    expect(balances).toHaveLength(2);
    expect(balances[1].changes?.metadata).toMatchObject({
      employeeId: employee.id,
    });

    const [service] = await db()
      .insert(restaurantServiceItems)
      .values({ restaurantId, name: "Private room", priceCents: 5000 })
      .returning();
    const slot = {
      restaurantId,
      serviceItemId: service.id,
      date: "2099-01-05",
      timeSlot: "10:00",
    };
    const opened = await send<{ slot: { id: string } }>(
      "POST",
      "/service-bookings/slots",
      { ...slot, maxCapacity: 2 },
      201,
    );
    await send("POST", "/service-bookings/slots/block", slot);
    await send("DELETE", `/service-bookings/slots/${opened.slot.id}`);
    expect(
      (await trail("service_booking_slots")).map((row) => row.action),
    ).toEqual(["record_create", "record_update", "record_delete"]);
  });

  it("records opened reservation slots, a batch as one row", async () => {
    await send("POST", "/reservations/slots", {
      restaurantId,
      date: "2099-01-05",
      timeSlot: "18:00",
      maxCapacity: 10,
      maxTables: 3,
    });
    await send("POST", "/reservations/slots/batch", {
      restaurantId,
      startDate: "2099-02-01",
      endDate: "2099-02-03",
      timeSlots: ["18:00", "19:00"],
      maxCapacity: 10,
      maxTables: 3,
    });
    const [single, batch] = await trail("reservation_slots");
    expect(single.changes?.after).toMatchObject({ timeSlot: "18:00" });
    expect(batch.changes).toEqual({
      metadata: { event: "BATCH_CREATED", count: 6 },
    });
  });

  describe("sign-ins", () => {
    const password = "Right-Pass-123";
    let staff: { id: string; username: string };

    beforeEach(async () => {
      staff = await seed.user({ role: 4, restaurantId });
      await db()
        .update(users)
        .set({ passwordHash: await bcrypt.hash(password, 4) })
        .where(eq(users.id, staff.id));
    });

    it("records success, a wrong password and sign-out, but never an unknown name", async () => {
      const login = (username: string, secret: string, status: number) =>
        send<{ token: string }>(
          "POST",
          "/auth/login",
          { username, password: secret },
          status,
        );
      await login(staff.username, "Wrong-Pass-123", 401);
      await login("typed-my-password-here", "x-Pass-1234", 401);
      const session = await login(staff.username, password, 200);
      token = session.token;
      await send("POST", "/auth/logout");

      const rows = await trail("logins");
      expect(rows.map((row) => [row.action, row.userId, row.success])).toEqual([
        ["login_failed", null, false],
        ["login_failed", null, false],
        ["login", staff.id, true],
        ["logout", staff.id, true],
      ]);
      const [, unknown, ...known] = rows;
      expect(unknown).toMatchObject({
        restaurantId: null,
        resourceId: null,
        ipAddress: "203.0.113.7",
      });
      for (const row of [rows[0], ...known]) {
        expect(row).toMatchObject({
          restaurantId,
          resourceId: staff.id,
          ipAddress: "203.0.113.7",
        });
      }
      expect(JSON.stringify(await db().select().from(auditLogs))).not.toMatch(
        /Pass-|typed-my/,
      );
    });

    it("lets security staff find last night's lockout, noted once however often it is retried", async () => {
      for (let attempt = 0; attempt < 9; attempt++) {
        await send(
          "POST",
          "/auth/login",
          { username: staff.username, password: "Wrong-Pass-123" },
          401,
        );
      }
      const lastNight = new Date(Date.now() - 12 * 60 * 60 * 1000);
      await db().update(auditLogs).set({ createdAt: lastNight });
      await asAdmin();

      type Found = Array<Record<string, unknown>>;
      const find = (query: string) =>
        send<Found>("GET", `/auth/security-events?${query}`);
      const from = new Date(lastNight.getTime() - 1000).toISOString();
      const to = new Date(lastNight.getTime() + 1000).toISOString();

      expect(await find("severity=HIGH")).toEqual([
        expect.objectContaining({
          type: "ACCOUNT_LOCKED",
          userId: staff.id,
          username: staff.username,
          restaurantName: "Audit Cafe",
          ipAddress: "203.0.113.7",
          severity: "HIGH",
          timestamp: lastNight.toISOString(),
        }),
      ]);
      expect(
        await find(`type=LOGIN_FAILED&startDate=${from}&endDate=${to}`),
      ).toHaveLength(5);
      expect(await find(`endDate=${from}`)).toEqual([]);
      expect(await find("type=LOGIN_FAILED&limit=3&page=2")).toHaveLength(2);
    });

    it("lists them for the owner only on request, without the IP address", async () => {
      const row = {
        restaurantId,
        resource: "logins",
        resourceId: staff.id,
        description: "x",
        ipAddress: "203.0.113.7",
      };
      await db()
        .insert(auditLogs)
        .values([
          { ...row, action: "login", userId: staff.id },
          { ...row, action: "record_update", resource: "tables" },
        ]);
      type View = { logs: Array<{ resource: string; resourceLabel: string }> };
      const path = `/audit-logs/restaurants/${restaurantId}`;
      const all = await send<View>("GET", path);
      expect(all.logs.map((log) => log.resource)).toEqual(["tables"]);

      const signIns = await send<View>("GET", `${path}?category=logins`);
      expect(signIns.logs).toHaveLength(1);
      expect(signIns.logs[0].resourceLabel).toBeTruthy();
      expect(JSON.stringify(signIns)).not.toContain("203.0.113.7");
    });

    it("drops sign-ins after 90 days and nothing else", async () => {
      const day = 24 * 60 * 60 * 1000;
      const row = { restaurantId, resource: "logins", description: "x" };
      await db()
        .insert(auditLogs)
        .values([
          {
            ...row,
            action: "login",
            createdAt: new Date(Date.now() - 91 * day),
          },
          {
            ...row,
            action: "logout",
            createdAt: new Date(Date.now() - 89 * day),
          },
          {
            ...row,
            action: "account_locked",
            createdAt: new Date(Date.now() - 91 * day),
          },
          {
            ...row,
            action: "user_update",
            resource: "users",
            createdAt: new Date(Date.now() - 400 * day),
          },
        ]);
      await cleanupOldLoginAudits(testApp.env);
      const left = await db().select().from(auditLogs);
      expect(left.map((entry) => entry.action).sort()).toEqual([
        "logout",
        "user_update",
      ]);
    });
  });
});
