import { describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { ReservationService } from "./ReservationService";

describe("ReservationService confirmation credentials", () => {
  it("generates opaque, non-enumerable confirmation codes", () => {
    const service = new ReservationService({} as D1Database, {
      JWT_SECRET: "test",
    });
    const codes = Array.from({ length: 32 }, () =>
      (
        service as unknown as { generateConfirmationCode: () => string }
      ).generateConfirmationCode(),
    );

    expect(new Set(codes)).toHaveLength(codes.length);
    expect(codes.every((code) => /^[A-Z0-9]{24}$/.test(code))).toBe(true);
    expect(codes.some((code) => /^\d{6}$/.test(code))).toBe(false);
  });
});

describe("ReservationService.updateReservation table scope", () => {
  function buildService(tableRow: { id: number } | undefined) {
    const service = new ReservationService({} as D1Database, {
      JWT_SECRET: "test",
    });
    const where = vi.fn().mockResolvedValue(undefined);
    const set = vi.fn(() => ({ where }));
    const db = {
      get: vi.fn().mockResolvedValue(tableRow),
      update: vi.fn(() => ({ set })),
    };
    Object.assign(service, {
      db,
      getReservationById: vi.fn().mockResolvedValue({ restaurantId: "r1" }),
    });
    return { service, db, set };
  }

  function renderedLookup(db: { get: ReturnType<typeof vi.fn> }) {
    const fragment = db.get.mock.calls[0]?.[0] as SQL;
    return new SQLiteSyncDialect().sqlToQuery(fragment);
  }

  it("rejects a tableId that belongs to another restaurant", async () => {
    const { service, db } = buildService(undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      await expect(
        service.updateReservation("res-1", { tableId: 99 }),
      ).rejects.toThrow("桌位不存在");
    } finally {
      errorSpy.mockRestore();
    }
    expect(db.get).toHaveBeenCalledOnce();
    expect(db.update).not.toHaveBeenCalled();
    // The lookup itself must be scoped to the reservation's restaurant; a
    // mock that returns undefined proves nothing unless the query asked for it.
    const query = renderedLookup(db);
    expect(query.sql).toMatch(/"restaurant_id"\s*=\s*\?/);
    expect(query.params).toEqual([99, "r1"]);
  });

  it("writes the tableId once the same-restaurant lookup finds it", async () => {
    const { service, db, set } = buildService({ id: 7 });

    await service.updateReservation("res-1", { tableId: 7 });

    expect(renderedLookup(db).params).toEqual([7, "r1"]);
    expect(db.update).toHaveBeenCalledOnce();
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ tableId: 7 }));
  });
});
