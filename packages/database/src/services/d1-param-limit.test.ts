/**
 * D1 rejects a statement with more than 100 bound parameters. better-sqlite3
 * does not, so these run against miniflare's D1, which does.
 */
import { getTableColumns } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  categories,
  couponDistributions,
  coupons,
  customers,
  errorReports,
  menuItems,
  restaurants,
  seats,
  tables,
  userCoupons,
  users,
} from "../schema";
import {
  createTestDatabase,
  REAL_D1_SETUP_TIMEOUT_MS,
  type TestDatabase,
} from "../testing/create-test-database";
import { chunkForD1 } from "../utils/d1-chunk";
import { CouponService } from "./coupon";
import { ErrorReportingService } from "./error-reporting";
import { MenuService } from "./menu";
import { SchedulingService } from "./SchedulingService";
import { SeatService } from "./seat";

const restaurantId = "d1-limit-restaurant";

describe("chunkForD1", () => {
  it("leaves room for the parameters the rest of the statement binds", () => {
    const ids = Array.from({ length: 100 }, (_, index) => index);
    const chunks = chunkForD1(ids, 1, 1);

    expect(chunks.map((c) => c.length)).toEqual([99, 1]);
    expect(chunks.flat()).toEqual(ids);
  });

  it("sizes insert chunks by the table's columns", () => {
    const rows = Array.from({ length: 40 }, () => ({}));
    const columns = Object.keys(getTableColumns(userCoupons)).length;
    for (const chunk of chunkForD1(rows, userCoupons)) {
      expect(chunk.length * columns).toBeLessThanOrEqual(100);
    }
  });
});

describe("writes larger than one D1 statement", () => {
  let testDb: TestDatabase;
  const env = { JWT_SECRET: "d1-param-limit-test-secret-32-bytes" };

  beforeAll(async () => {
    testDb = await createTestDatabase();
  }, REAL_D1_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await testDb?.dispose();
  });

  beforeEach(async () => {
    await testDb.truncateAll();
    await testDb.drizzle.insert(restaurants).values({
      id: restaurantId,
      name: "Limit Restaurant",
      type: "restaurant",
      category: "casual",
      address: "1 Limit St",
      district: "Central",
      city: "Taipei",
      phone: "0200000000",
    });
  });

  it("creates 100 seats at once", async () => {
    const [table] = await testDb.drizzle
      .insert(tables)
      .values({
        restaurantId,
        number: "A1",
        capacity: 100,
        qrCode: "table-qr-a1",
        qrMode: "seat",
      })
      .returning({ id: tables.id });

    const created = await new SeatService(testDb.db, {
      ...env,
      QR_SIGNING_KEY: "d1-param-limit-signing-key-32-bytes",
    }).createSeatsForTable(table!.id, 100);

    expect(created).toHaveLength(100);
    expect(await testDb.drizzle.select().from(seats)).toHaveLength(100);
  });

  it("stores 50 error reports from one call", async () => {
    const [user] = await testDb.drizzle
      .insert(users)
      .values({
        username: "reporter",
        fullName: "Reporter",
        passwordHash: "x",
        role: 1,
      })
      .returning({ id: users.id });
    const reports = Array.from({ length: 50 }, (_, index) => ({
      userId: user!.id,
      errorType: "unknown" as const,
      severity: "low" as const,
      errorMessage: `error ${index}`,
      timestamp: new Date(),
    }));

    const stored = await new ErrorReportingService(
      testDb.db,
      env,
    ).createBulkErrorReports(reports);

    expect(stored).toHaveLength(50);
    expect(await testDb.drizzle.select().from(errorReports)).toHaveLength(50);
  });

  async function seedCoupon(recipients: number) {
    const ids = Array.from({ length: recipients }, (_, i) => `customer-${i}`);
    for (const id of ids) {
      await testDb.drizzle
        .insert(customers)
        .values({ id, displayName: id, status: "active" });
    }
    const [coupon] = await testDb.drizzle
      .insert(coupons)
      .values({
        code: "PLATFORM",
        name: "Platform",
        restaurantId: null,
        discountType: "percentage",
        discountPercentageBps: 1000,
        validFrom: new Date("2020-01-01T00:00:00.000Z"),
        validTo: new Date("2099-12-31T00:00:00.000Z"),
      })
      .returning({ id: coupons.id });
    return { couponId: coupon!.id, ids };
  }

  it("issues a coupon to more than 100 explicit customers", async () => {
    const { couponId, ids } = await seedCoupon(120);

    const result = await new CouponService(testDb.db, env).distributeCoupon({
      couponId,
      distributionType: "manual",
      targetType: "user",
      targetCriteria: { customerIds: ids },
    });

    expect(result).toMatchObject({ targeted: 120, issued: 120, skipped: 0 });
    expect(await testDb.drizzle.select().from(userCoupons)).toHaveLength(120);
    const [record] = await testDb.drizzle.select().from(couponDistributions);
    expect(record?.totalDistributed).toBe(120);
  });

  it("records no distribution when the coupons cannot be written", async () => {
    const { couponId } = await seedCoupon(2);
    await testDb.db
      .prepare(
        `CREATE TRIGGER fail_issue BEFORE INSERT ON user_coupons
         BEGIN SELECT RAISE(ABORT, 'issue failed'); END`,
      )
      .run();

    try {
      await expect(
        new CouponService(testDb.db, env).distributeCoupon({
          couponId,
          distributionType: "manual",
          targetType: "all",
        }),
      ).rejects.toThrow();
      expect(
        await testDb.drizzle.select().from(couponDistributions),
      ).toHaveLength(0);
    } finally {
      await testDb.db.prepare("DROP TRIGGER fail_issue").run();
    }
  });

  it("names more than 100 employees on one report", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 101; i += 1) {
      const [user] = await testDb.drizzle
        .insert(users)
        .values({
          username: `staff-${i}`,
          fullName: `Staff ${i}`,
          passwordHash: "x",
          role: 3,
          restaurantId,
        })
        .returning({ id: users.id });
      ids.push(user!.id);
    }

    const names = await new SchedulingService(testDb.db, env).getEmployeeNames(
      ids,
    );

    expect(names.size).toBe(101);
  });

  it("looks up 100 menu items and categories for a bulk update", async () => {
    const [category] = await testDb.drizzle
      .insert(categories)
      .values({ restaurantId, name: "Mains" })
      .returning({ id: categories.id });
    const [item] = await testDb.drizzle
      .insert(menuItems)
      .values({
        restaurantId,
        categoryId: category!.id,
        name: "Noodles",
        priceCents: 10000,
      })
      .returning({ id: menuItems.id });
    // 100 ids is the bulk endpoints' cap; restaurantId makes 101 parameters.
    const ids = Array.from({ length: 100 }, (_, i) => item!.id + i);
    const service = new MenuService(testDb.db, env);

    expect(await service.findOwnedMenuItemIds(restaurantId, ids)).toEqual(
      new Set([item!.id]),
    );
    expect((await service.getMenuItemPrices(restaurantId, ids)).size).toBe(1);
    expect(
      await service.findOwnedCategoryIds(restaurantId, [
        category!.id,
        ...ids.slice(1).map((id) => id + 1000),
      ]),
    ).toEqual(new Set([category!.id]));
  });
});
