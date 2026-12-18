import type { D1Database } from "@cloudflare/workers-types";
import { expect, it } from "vitest";
import { ExportService } from "./ExportService";

it.each([10000, 10001])(
  "checks the export boundary at %i rows",
  async (count) => {
    const rows = Array.from({ length: count }, (_, id) => ({ id }));
    const db = {
      prepare(query: string) {
        expect(query).toMatch(/LIMIT \?$/);
        return {
          bind(...params: unknown[]) {
            expect(params.at(-1)).toBe(10001);
            return { all: async () => ({ results: rows }) };
          },
        };
      },
    };
    const service = new ExportService(db as unknown as D1Database);
    const options = { format: "csv" } as const;
    const exports = await Promise.all([
      service.exportLeaveRequests("restaurant", options),
      service.exportLeaveBalances("restaurant", 2026, options),
      service.exportSchedules("restaurant", options),
    ]);

    for (const result of exports) {
      if (count === 10000) {
        expect(result.success).toBe(true);
        expect(String(result.data).split("\n")).toHaveLength(10001);
      } else {
        expect(result.success).toBe(false);
        expect(result.error).toContain("請縮小匯出範圍");
        expect(result.data).toBeUndefined();
      }
    }
  },
);
