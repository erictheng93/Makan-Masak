import { describe, expect, it } from "vitest";
import type { AuditChanges, AuditLog } from "@/services/auditLogService";
import { auditChangeLines } from "./auditLogChanges";

const lines = (changes: AuditChanges | null, extra: Partial<AuditLog> = {}) =>
  auditChangeLines({
    id: 1,
    action: "restaurant_update",
    resource: "restaurants",
    resourceId: "1",
    resourceLabel: null,
    createdAt: 0,
    actor: null,
    changes,
    ...extra,
  });

describe("auditChangeLines", () => {
  it("lists only the settings that differ", () => {
    expect(
      lines({
        before: { settings: { currency: "TWD", autoAcceptOrders: true } },
        after: {
          settings: {
            currency: "TWD",
            autoAcceptOrders: false,
            enableDineIn: true,
          },
        },
      }),
    ).toEqual([
      { field: "autoAcceptOrders", before: true, after: false },
      { field: "enableDineIn", before: null, after: true },
    ]);
  });

  it("keeps the price of a removed record and hides soft-delete flags", () => {
    expect(
      lines({ before: { id: 1, name: "Large", priceAdjustmentCents: 2000 } }),
    ).toEqual([{ field: "priceAdjustmentCents", before: 2000 }]);
    expect(
      lines(
        { before: { isAvailable: true }, after: { isAvailable: false } },
        { action: "menu_delete" },
      ),
    ).toEqual([]);
  });

  it("turns order totals, stored in major units, into cents", () => {
    expect(
      lines(
        {
          metadata: {
            quantityBefore: 2,
            quantityAfter: 1,
            totalBefore: 25.8,
            totalAfter: 12.9,
          },
        },
        { resource: "orders" },
      ),
    ).toEqual([
      { field: "quantity", before: 2, after: 1 },
      { field: "totalCents", before: 2580, after: 1290 },
    ]);
  });

  it("has nothing to list for an entry without changes", () => {
    expect(lines(null)).toEqual([]);
  });
});
