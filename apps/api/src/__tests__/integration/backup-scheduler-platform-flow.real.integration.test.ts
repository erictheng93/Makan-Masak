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
