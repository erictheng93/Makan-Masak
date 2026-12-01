import { afterAll, beforeAll, expect, it } from "vitest";
import scheduler from "../../workers/backup-scheduler";
import { BackupService } from "../../services/BackupService";
import {
  createRealIntegrationTestApp,
  type RealIntegrationTestApp,
} from "./helpers/real-test-app";
import { buildSeedHelpers } from "./helpers/seed-helper";

let testApp: RealIntegrationTestApp;

beforeAll(async () => {
  testApp = await createRealIntegrationTestApp();
});

afterAll(async () => {
  await testApp?.dispose();
});

it("persists a scheduled backup before acknowledging it", async () => {
  const restaurant = await buildSeedHelpers(testApp.testDb).restaurant();
  const service = new BackupService(
    testApp.env.DB,
    testApp.env.BACKUP_STORAGE,
    testApp.env.CACHE_KV,
  );

  const result = await service.createBackup(
    {
      restaurant_id: restaurant.id,
      name: "Master flow scheduled backup verification",
      backup_type: "full",
      include_tables: ["orders"],
      force_immediate: false,
    },
    "system",
  );

  const persisted = await testApp.env.DB.prepare(
    "SELECT id, status FROM backup_records WHERE id = ?",
  )
    .bind(result.backup_id)
    .first();

  expect(persisted).toEqual({ id: result.backup_id, status: "pending" });
});

it("completes one configured daily backup across concurrent deliveries of the six-hour cron", async () => {
  const { id: restaurant } = await buildSeedHelpers(
    testApp.testDb,
  ).restaurant();
  const config = crypto.randomUUID();
  const db = testApp.env.DB;
  await db
    .prepare(
      `
    INSERT INTO backup_configurations
      (id, restaurant_id, name, schedule_enabled, schedule_cron, include_tables, created_by)
    VALUES (?, ?, 'Nightly', 1, '0 2 * * *', '["orders"]', 'system')
  `,
    )
    .bind(config, restaurant)
    .run();
  const poll = () =>
    scheduler.scheduled(
      {
        cron: "0 */6 * * *",
        scheduledTime: Date.UTC(2026, 10, 30, 6),
      } as ScheduledEvent,
      {
        DB: db,
        BACKUP_STORAGE: testApp.env.BACKUP_STORAGE,
        BACKUP_KV: testApp.env.CACHE_KV,
      } as Parameters<typeof scheduler.scheduled>[1],
      {} as ExecutionContext,
    );
  await Promise.all([poll(), poll()]);
  // Simulate interruption between completing the backup and recording its slot.
  await db
    .prepare(
      "UPDATE backup_schedules SET last_run_at_ms = NULL, last_run_at = NULL WHERE configuration_id = ?",
    )
    .bind(config)
    .run();
  await poll();
  const slot = await db
    .prepare(
      "SELECT last_run_at_ms FROM backup_schedules WHERE configuration_id = ?",
    )
    .bind(config)
    .first();
  expect(slot).toEqual({ last_run_at_ms: Date.UTC(2026, 10, 30, 2) });
  const rows = await db
    .prepare(
      "SELECT status, tables_included, storage_path FROM backup_records WHERE configuration_id = ?",
    )
    .bind(config)
    .all();
  expect(rows.results).toEqual([
    {
      status: "completed",
      tables_included: '["orders"]',
      storage_path: expect.any(String),
    },
  ]);
  expect(
    await testApp.env.BACKUP_STORAGE.head(String(rows.results[0].storage_path)),
  ).toBeTruthy();
});

it("cleans up expired backup objects and retains recent ones across both timestamp formats", async () => {
  const { id: restaurant } = await buildSeedHelpers(
    testApp.testDb,
  ).restaurant();
  const { DB, BACKUP_STORAGE } = testApp.env;
  const recent = Date.now();
  const expired = recent - 31 * 86_400_000;
  const fixtures = [
    { id: crypto.randomUUID(), legacy: null, ms: recent, keep: true },
    {
      id: crypto.randomUUID(),
      legacy: new Date(expired).toISOString(),
      ms: null,
      keep: false,
    },
    { id: crypto.randomUUID(), legacy: null, ms: expired, keep: false },
  ];
  for (const { id, legacy, ms } of fixtures) {
    await BACKUP_STORAGE.put(id, "fixture");
    await DB.prepare(
      `INSERT INTO backup_records
      (id, restaurant_id, name, backup_type, status, storage_path, started_at, started_at_ms, created_by)
      VALUES (?, ?, 'retention test', 'full', 'completed', ?, ?, ?, 'system')`,
    )
      .bind(id, restaurant, id, legacy, ms)
      .run();
  }
  await scheduler.scheduled(
    { cron: "0 2 * * *", scheduledTime: recent } as ScheduledEvent,
    { DB, BACKUP_STORAGE, BACKUP_KV: testApp.env.CACHE_KV } as Parameters<
      typeof scheduler.scheduled
    >[1],
    {} as ExecutionContext,
  );
  for (const { id, keep } of fixtures) {
    expect(Boolean(await BACKUP_STORAGE.head(id))).toBe(keep);
    expect(
      Boolean(
        await DB.prepare("SELECT id FROM backup_records WHERE id = ?")
          .bind(id)
          .first(),
      ),
    ).toBe(keep);
  }
});

it("keeps an expired backup when it is the restaurant's last completed restore point", async () => {
  const { id: restaurant } = await buildSeedHelpers(
    testApp.testDb,
  ).restaurant();
  const { DB, BACKUP_STORAGE } = testApp.env;
  const now = Date.now();
  const lastGood = crypto.randomUUID();
  const newerFailed = crypto.randomUUID();
  for (const [id, status, ms] of [
    [lastGood, "completed", now - 90 * 86_400_000],
    [newerFailed, "failed", now - 86_400_000],
  ] as const) {
    await BACKUP_STORAGE.put(id, "fixture");
    await DB.prepare(
      `INSERT INTO backup_records
      (id, restaurant_id, name, backup_type, status, storage_path, started_at_ms, created_by)
      VALUES (?, ?, 'last restore point', 'full', ?, ?, ?, 'system')`,
    )
      .bind(id, restaurant, status, id, ms)
      .run();
  }
  await scheduler.scheduled(
    { cron: "0 2 * * *", scheduledTime: now } as ScheduledEvent,
    { DB, BACKUP_STORAGE, BACKUP_KV: testApp.env.CACHE_KV } as Parameters<
      typeof scheduler.scheduled
    >[1],
    {} as ExecutionContext,
  );
  expect(await BACKUP_STORAGE.head(lastGood)).toBeTruthy();
  expect(
    await DB.prepare("SELECT id FROM backup_records WHERE id = ?")
      .bind(lastGood)
      .first(),
  ).toBeTruthy();
});

it.each(["failed", "interrupted"])(
  "retries the %s scheduled slot once without a health tick",
  async (state) => {
    const { id: restaurant } = await buildSeedHelpers(
      testApp.testDb,
    ).restaurant();
    const { DB, BACKUP_STORAGE, CACHE_KV: BACKUP_KV } = testApp.env;
    const config = crypto.randomUUID();
    await DB.prepare(
      `INSERT INTO backup_configurations
       (id, restaurant_id, name, schedule_enabled, schedule_cron, include_tables, encryption_enabled, created_by)
     VALUES (?, ?, 'Retry', 1, '0 2 * * *', '["orders"]', 1, 'system')`,
    )
      .bind(config, restaurant)
      .run();
    const poll = (hour: number) =>
      scheduler.scheduled(
        {
          cron: "0 */6 * * *",
          scheduledTime: Date.UTC(2026, 10, 30, hour),
        } as ScheduledEvent,
        { DB, BACKUP_STORAGE, BACKUP_KV } as Parameters<
          typeof scheduler.scheduled
        >[1],
        {} as ExecutionContext,
      );
    const records = () =>
      DB.prepare(
        "SELECT id, status, error_message, storage_path FROM backup_records WHERE configuration_id = ?",
      )
        .bind(config)
        .all();
    await poll(6);
    const failed = (await records()).results;
    expect(failed).toEqual([
      expect.objectContaining({
        status: "failed",
        error_message: expect.stringContaining("encryption key"),
      }),
    ]);

    if (state === "interrupted") {
      await DB.prepare(
        `UPDATE backup_records SET status = 'in_progress',
         started_at_ms = unixepoch('now', '-2 hours') * 1000,
         updated_at_ms = unixepoch('now', '-2 hours') * 1000
       WHERE configuration_id = ?`,
      )
        .bind(config)
        .run();
    }
    await DB.prepare(
      "UPDATE backup_configurations SET encryption_enabled = 0 WHERE id = ?",
    )
      .bind(config)
      .run();
    await Promise.all([poll(12), poll(12)]);
    const completed = (await records()).results;
    expect(completed).toEqual([
      {
        id: failed[0].id,
        status: "completed",
        error_message: null,
        storage_path: expect.any(String),
      },
    ]);
    expect(
      await BACKUP_STORAGE.head(String(completed[0].storage_path)),
    ).toBeTruthy();
    const logs = await DB.prepare(
      "SELECT COUNT(*) AS n FROM backup_audit_logs WHERE restaurant_id = ? AND action = 'backup_created'",
    )
      .bind(restaurant)
      .first();
    expect(logs).toEqual({ n: 1 });
  },
);

it.each(["manual", "health"])(
  "releases stale records during %s processing and preserves recent activity",
  async (entryPoint) => {
    const { id: restaurant } = await buildSeedHelpers(
      testApp.testDb,
    ).restaurant();
    const { DB, BACKUP_STORAGE, CACHE_KV: BACKUP_KV } = testApp.env;
    const now = Date.now();
    const stale = now - 2 * 3_600_000;
    const inputs = [
      ["old-pending", "pending", new Date(stale).toISOString(), null, null],
      ["old-running", "in_progress", null, stale, stale],
      ["undated", "pending", null, null, null],
      ["active", "in_progress", null, stale, now],
    ] as const;
    for (const [name, status, started, startedMs, updatedMs] of inputs) {
      await DB.prepare(
        `INSERT INTO backup_records
       (id, restaurant_id, name, status, backup_type, created_by, started_at, started_at_ms, updated_at_ms)
       VALUES (?, ?, ?, ?, 'full', 'system', ?, ?, ?)`,
      )
        .bind(
          crypto.randomUUID(),
          restaurant,
          name,
          status,
          started,
          startedMs,
          updatedMs,
        )
        .run();
    }
    if (entryPoint === "health") {
      await scheduler.scheduled(
        { cron: "*/5 * * * *", scheduledTime: now } as ScheduledEvent,
        { DB, BACKUP_STORAGE, BACKUP_KV } as Parameters<
          typeof scheduler.scheduled
        >[1],
        {} as ExecutionContext,
      );
    }
    const service = new BackupService(DB, BACKUP_STORAGE, BACKUP_KV);
    await expect(
      service.createBackup(
        {
          restaurant_id: restaurant,
          name: "Capacity recovered",
          include_tables: ["orders"],
          backup_type: "full",
        },
        "system",
      ),
    ).resolves.toMatchObject({ status: "pending" });
    const rows = await DB.prepare(
      "SELECT name, status FROM backup_records WHERE restaurant_id = ? AND name <> 'Capacity recovered' ORDER BY name",
    )
      .bind(restaurant)
      .all();
    expect(rows.results).toEqual([
      { name: "active", status: "in_progress" },
      { name: "old-pending", status: "failed" },
      { name: "old-running", status: "failed" },
      { name: "undated", status: "failed" },
    ]);
  },
);
