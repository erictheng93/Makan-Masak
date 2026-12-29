import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alertOnMissingArchives } from "./archive-freshness";

const sendAlert = vi.hoisted(() => vi.fn());
vi.mock("../services/AlertService", () => ({
  AlertService: class {
    sendAlert = sendAlert;
  },
}));

const NOW = Date.parse("2026-12-29T04:00:00Z");
const FRESH = { size: 1024, uploaded: new Date("2026-12-28T22:51:00Z") };
const MISSED_A_DAY = { size: 1024, uploaded: new Date("2026-12-28T02:23:00Z") };

function buildEnv(archives: Record<string, unknown[]>) {
  const list = vi.fn(async ({ prefix }: { prefix: string }) => ({
    objects: archives[prefix] ?? [],
  }));
  return { list, env: { BACKUP_STORAGE: { list } } as never };
}

describe("alertOnMissingArchives", () => {
  beforeEach(() => {
    sendAlert.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("stays silent when both databases have a recent archive", async () => {
    const { env, list } = buildEnv({
      "platform-d1/": [MISSED_A_DAY, FRESH],
      "management-d1/": [FRESH],
    });

    await alertOnMissingArchives(env, NOW);

    expect(sendAlert).not.toHaveBeenCalled();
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

    await alertOnMissingArchives(env, NOW);

    expect(sendAlert).toHaveBeenCalledOnce();
    expect(sendAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "D1 備份缺漏",
        message: expect.stringContaining("for: management-d1/."),
      }),
    );
    expect(list).toHaveBeenCalledTimes(2);
  });
});
