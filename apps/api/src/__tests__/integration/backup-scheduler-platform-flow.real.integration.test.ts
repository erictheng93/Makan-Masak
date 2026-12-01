import { afterAll, beforeAll, expect, it } from "vitest";
import { BackupConfigService } from "../../features/backup/services/BackupConfigService";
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

it.each([
  "legacy invalid cron",
  "failing backup",
  "existing exhausted schedule",
])(
  "caps retries, deduplicates alerts, and recovers after re-enabling (%s)",
  async (kind) => {
    const { id: restaurant } = await buildSeedHelpers(
      testApp.testDb,
    ).restaurant();
    const { DB, BACKUP_STORAGE, CACHE_KV: BACKUP_KV } = testApp.env;
    const config = crypto.randomUUID();
    const cron = kind === "legacy invalid cron" ? null : "0 2 * * *";
    await DB.prepare(
      `INSERT INTO backup_configurations
      (id, restaurant_id, name, schedule_enabled, schedule_cron, encryption_enabled, created_by)
      VALUES (?, ?, 'Broken', 1, ?, 1, 'system')`,
    )
      .bind(config, restaurant, cron)
      .run();
    if (kind === "existing exhausted schedule") {
      await DB.prepare(
        `INSERT INTO backup_schedules
        (id, configuration_id, restaurant_id, cron_expression, consecutive_failures)
        VALUES (?, ?, ?, ?, 42)`,
      )
        .bind(crypto.randomUUID(), config, restaurant, cron)
        .run();
    }
    const minutePolling = kind === "failing backup";
    const firstPoll = Date.UTC(2026, 10, 30, minutePolling ? 2 : 6);
    const interval = minutePolling ? 60_000 : 6 * 3_600_000;
    const poll = (index: number) =>
      scheduler.scheduled(
        {
          cron: minutePolling ? "* * * * *" : "0 */6 * * *",
          scheduledTime: firstPoll + index * interval,
        } as ScheduledEvent,
        { DB, BACKUP_STORAGE, BACKUP_KV } as Parameters<
          typeof scheduler.scheduled
        >[1],
        {} as ExecutionContext,
      );
    await Promise.all([poll(0), poll(0)]);
    const failures = () =>
      DB.prepare(
        "SELECT consecutive_failures FROM backup_schedules WHERE configuration_id = ?",
      )
        .bind(config)
        .first<number>("consecutive_failures");
    expect(await failures()).toBe(
      kind === "existing exhausted schedule" ? 3 : 1,
    );
    const alerts = async () =>
      (
        await DB.prepare(
          "SELECT severity, message FROM backup_alerts WHERE restaurant_id = ? AND alert_type = 'schedule_missed' ORDER BY severity DESC",
        )
          .bind(restaurant)
          .all()
      ).results;
    const firstAlert = {
      severity: "medium",
      message: expect.stringContaining("will retry"),
    };
    const finalAlert = {
      severity: "high",
      message: expect.stringContaining("re-enable"),
    };
    expect(await alerts()).toEqual(
      kind === "existing exhausted schedule" ? [finalAlert] : [firstAlert],
    );
    for (const index of [1, 2, 3, 4])
      await Promise.all([poll(index), poll(index)]);
    expect(await failures()).toBe(3);
    expect(
      await DB.prepare(
        "SELECT schedule_enabled FROM backup_configurations WHERE id = ?",
      )
        .bind(config)
        .first("schedule_enabled"),
    ).toBe(0);
    expect(await alerts()).toEqual(
      kind === "existing exhausted schedule"
        ? [finalAlert]
        : [firstAlert, finalAlert],
    );
    const attempts = await DB.prepare(
      "SELECT count(*) AS n FROM backup_records WHERE configuration_id = ?",
    )
      .bind(config)
      .first("n");
    expect(attempts).toBe(kind === "failing backup" ? 1 : 0);

    await new BackupConfigService(DB).updateConfiguration(config, {
      schedule_enabled: true,
      schedule_cron: kind === "failing backup" ? "0 2 * * *" : "0 */6 * * *",
      encryption_enabled: false,
      include_tables: ["orders"],
    });
    expect(await failures()).toBe(0);
    await poll(5);
    expect(
      await DB.prepare(
        "SELECT status FROM backup_records WHERE configuration_id = ?",
      )
        .bind(config)
        .all(),
    ).toMatchObject({ results: [{ status: "completed" }] });
  },
);

it("rejects incompatible schedules through the API before changing D1", async () => {
  const restaurant = await buildSeedHelpers(testApp.testDb).restaurant();
  const token = await testApp.authHelper.adminToken();
  const csrf = "b".repeat(64);
  const save = (input: Record<string, unknown>, interval: string) =>
    testApp.app.fetch(
      new Request("https://test/api/v1/backup/configurations", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          origin: "https://test",
          host: "test",
          cookie: `csrf_token=${csrf}`,
          "x-csrf-token": csrf,
        },
        body: JSON.stringify({
          restaurant_id: restaurant.id,
          name: "Frequent",
          ...input,
        }),
      }),
      {
        ...testApp.env,
        TENANT_BACKUPS_ENABLED: "true",
        BACKUP_POLL_INTERVAL_MINUTES: interval,
      },
    );

  const frequent = { schedule_enabled: true, schedule_cron: "*/5 * * * *" };
  const rejected = await save(frequent, "360");
  expect(rejected.status).toBe(400);
  expect(await rejected.json()).toMatchObject({
    error: { code: "INVALID_BACKUP_SCHEDULE" },
  });
  const created = await save(frequent, "1");
  expect(created.status).toBe(201);
  const { data } = (await created.json()) as { data: { id: string } };
  expect(
    (await save({ id: data.id, schedule_enabled: false }, "360")).status,
  ).toBe(201);
  expect(
    (await save({ id: data.id, schedule_enabled: true }, "360")).status,
  ).toBe(400);
  expect(
    await testApp.env.DB.prepare(
      "SELECT id, schedule_enabled FROM backup_configurations WHERE restaurant_id = ?",
    )
      .bind(restaurant.id)
      .all()
      .then((result) => result.results),
  ).toEqual([{ id: data.id, schedule_enabled: 0 }]);
});
