import { describe, expect, it, vi } from "vitest";
import { assertRecentArchives } from "./archive-freshness";

const NOW = Date.parse("2026-12-29T04:00:00Z");
const FRESH = { size: 1024, uploaded: new Date("2026-12-28T22:51:00Z") };
const MISSED_A_DAY = { size: 1024, uploaded: new Date("2026-12-28T02:23:00Z") };

function buildEnv(archives: Record<string, unknown[]>) {
  const list = vi.fn(async ({ prefix }: { prefix: string }) => ({
    objects: archives[prefix] ?? [],
  }));
  return { list, env: { BACKUP_STORAGE: { list } } as never };
}

describe("assertRecentArchives", () => {
  it("passes when both databases have a recent archive", async () => {
    const { env, list } = buildEnv({
      "platform-d1/": [MISSED_A_DAY, FRESH],
      "management-d1/": [FRESH],
    });

    await expect(assertRecentArchives(env, NOW)).resolves.toBeUndefined();
    expect(list).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledWith({
      prefix: "platform-d1/",
      startAfter: "platform-d1/2026-12-28",
    });
  });

  it.each([
    ["missing", []],
    ["older than 24 hours", [MISSED_A_DAY]],
    ["empty", [{ ...FRESH, size: 0 }]],
  ])("names only the database whose archive is %s", async (_case, objects) => {
    const { env, list } = buildEnv({
      "platform-d1/": [FRESH],
      "management-d1/": objects,
    });

    await expect(assertRecentArchives(env, NOW)).rejects.toThrow(
      "for: management-d1/.",
    );
    expect(list).toHaveBeenCalledTimes(2);
  });
});
