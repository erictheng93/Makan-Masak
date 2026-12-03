// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";

const sheet = vi.hoisted(() => ({
  aoa_to_sheet: vi.fn(
    (rows: unknown[][]) => ({ rows }) as Record<string, unknown>,
  ),
  book_new: vi.fn(() => ({})),
  book_append_sheet: vi.fn(),
  write: vi.fn(() => new ArrayBuffer(8)),
}));

vi.mock("xlsx", () => ({
  utils: {
    aoa_to_sheet: sheet.aoa_to_sheet,
    book_new: sheet.book_new,
    book_append_sheet: sheet.book_append_sheet,
  },
  write: sheet.write,
}));

import {
  buildPnlRangeCsv,
  buildPnlRangeSheet,
  downloadXlsx,
  formatPnlMoney,
  inclusiveDays,
  neutralizeFormula,
  pnlStatus,
  shiftDay,
  type PnlCsvHeaders,
} from "./pnl";
import type { PnlRange } from "@/services/pnlService";

describe("downloadXlsx", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("writes one named sheet from the rows, with column widths", async () => {
    const rows = [
      ["日期", "損益"],
      ["2026-11-01", 2100],
    ];
    await downloadXlsx(rows, "pnl_x.xlsx", "日帳損益表");

    expect(sheet.aoa_to_sheet).toHaveBeenCalledWith(rows);
    const created = sheet.aoa_to_sheet.mock.results[0].value;
    expect(created["!cols"]).toHaveLength(2);
    expect(sheet.book_append_sheet).toHaveBeenCalledWith(
      expect.anything(),
      created,
      "日帳損益表",
    );
    expect(sheet.write).toHaveBeenCalledWith(expect.anything(), {
      bookType: "xlsx",
      type: "array",
    });
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });
});

describe("neutralizeFormula", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])(
    "prefixes %j",
    (text) => {
      expect(neutralizeFormula(text)).toBe(`'${text}`);
    },
  );
  it("leaves ordinary text alone", () => {
    expect(neutralizeFormula("11 月場租")).toBe("11 月場租");
    expect(neutralizeFormula("")).toBe("");
  });
});

const headers: PnlCsvHeaders = {
  date: "date",
  orders: "orders",
  netRevenue: "net",
  cogs: "cogs",
  grossProfit: "gross",
  fees: "fees",
  labor: "labor",
  expenses: "expenses",
  netProfit: "profit",
  totals: "total",
};

function range(currency: string, cents: number, loss = 0): PnlRange {
  const row = {
    orderCount: 2,
    netRevenueCents: cents,
    cogsCents: 0,
    grossProfitCents: cents,
    feesCents: 0,
    laborCents: 0,
    expensesCents: loss,
    netProfitCents: cents - loss,
  };
  return {
    from: "2026-11-01",
    to: "2026-11-01",
    currency,
    days: [{ date: "2026-11-01", ...row }],
    totals: row,
  };
}

describe("P&L money in integer cents", () => {
  it("exports TWD whole dollars and MYR sen from cents", () => {
    const twd = buildPnlRangeCsv(range("TWD", 15500), headers).split("\n");
    expect(twd[1]).toBe("2026-11-01,2,155,0,155,0,0,0,155");
    const myr = buildPnlRangeCsv(range("MYR", 15050), headers).split("\n");
    expect(myr[1]).toBe(
      "2026-11-01,2,150.50,0.00,150.50,0.00,0.00,0.00,150.50",
    );
  });

  it("keeps a loss as a plain negative number in CSV and a real number in the sheet", () => {
    const csv = buildPnlRangeCsv(range("TWD", 1000, 3000), headers);
    expect(csv.split("\n")[2].endsWith(",-20")).toBe(true);
    const sheet = buildPnlRangeSheet(range("TWD", 1000, 3000), headers);
    expect(sheet[1][8]).toBe(-20);
    expect(sheet[2][0]).toBe("total");
  });

  it("formats with the statement currency and a real minus for losses", () => {
    expect(formatPnlMoney(15500, "TWD")).toContain("155");
    const loss = formatPnlMoney(-15500, "TWD");
    expect(loss.startsWith("−")).toBe(true);
    expect(loss).toContain("155");
  });

  it("classifies profit, loss and exactly zero", () => {
    expect(pnlStatus(1)).toBe("profit");
    expect(pnlStatus(-1)).toBe("loss");
    expect(pnlStatus(0)).toBe("even");
  });

  it("shifts days in UTC and counts ranges inclusively", () => {
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(inclusiveDays("2026-11-01", "2026-11-07")).toBe(7);
  });
});
