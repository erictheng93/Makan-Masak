import { beforeEach, describe, expect, it, vi } from "vitest";

const backupServiceState = vi.hoisted(() => {
  const buildHealth = (overrides: Record<string, unknown> = {}) => ({
    overall_status: "healthy",
    running_backups: 0,
    failed_backups_24h: 0,
    last_successful_backup_at: null,
    alerts_summary: { critical: 0, high: 0, medium: 0, low: 0 },
    performance_metrics: {
      average_backup_duration_minutes: 0,
      average_success_rate_percentage: 100,
      average_compression_ratio: 1,
    },
    ...overrides,
  });

  return {
    instances: [] as Array<{
      getSystemHealth: ReturnType<typeof vi.fn>;
      createBackup: ReturnType<typeof vi.fn>;
      deleteBackup: ReturnType<typeof vi.fn>;
      createAlert: ReturnType<typeof vi.fn>;
    }>,
    buildHealth,
    health: buildHealth(),
  };
});

vi.mock("../services/BackupService", () => ({
  BackupService: function MockBackupService() {
    const instance = {
      getBackupById: vi.fn(async () => null),
      getSystemHealth: vi.fn(async () => backupServiceState.health),
      createBackup: vi.fn(async () => ({ backup_id: "backup-1" })),
      deleteBackup: vi.fn(async () => undefined),
      createAlert: vi.fn(async () => undefined),
    };
    backupServiceState.instances.push(instance);
    return instance;
  },
}));

import worker, {
  buildRestoreDrillPlan,
  executeRestoreDrill,
  shouldRunBackup,
} from "./backup-scheduler";

function createDb(
  results: Record<string, unknown>[] = [],
  shouldFail?: (sql: string) => boolean,
) {
  return {
    batch: vi.fn(async () => []),
    prepare: vi.fn((sql: string) => {
      const maybeThrow = async () => {
        if (shouldFail?.(sql)) {
          throw new Error(`query failed: ${sql}`);
        }
      };

      return {
        bind: vi.fn(() => ({
          run: vi.fn(async () => {
            await maybeThrow();
            return { meta: { changes: 1 } };
          }),
          all: vi.fn(async () => {
            await maybeThrow();
            return { results };
          }),
        })),
        run: vi.fn(async () => {
          await maybeThrow();
          return { meta: { changes: 1 } };
        }),
        all: vi.fn(async () => {
          await maybeThrow();
          return { results };
        }),
      };
    }),
  };
}

function createEnv(db = createDb()) {
  return {
    DB: db,
    BACKUP_STORAGE: {},
    BACKUP_KV: {
      get: vi.fn(async (_key: string) => null as string | null),
      put: vi.fn(async () => undefined),
    },
    ANALYTICS: {
      writeDataPoint: vi.fn(),
    },
  };
}

describe("backup scheduler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backupServiceState.instances.length = 0;
    backupServiceState.health = backupServiceState.buildHealth();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("dispatches the exact Cloudflare SUN weekly cron trigger", async () => {
    const db = createDb([
      {
        restaurant_id: "restaurant-1",
        total_backups: 10,
        successful_backups: 7,
        failed_backups: 3,
        avg_size: 1024,
      },
    ]);
    const env = createEnv(db);

    await worker.scheduled(
      { cron: "0 0 * * SUN" } as ScheduledEvent,
      env as never,
      {} as ExecutionContext,
    );

    expect(db.prepare).toHaveBeenCalledWith(
      expect.stringContaining("FROM backup_records"),
    );
    expect(backupServiceState.instances[0].createAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurant_id: "restaurant-1",
        alert_type: "performance_degraded",
        severity: "medium",
        title: "Poor Backup Performance",
      }),
    );
    expect(env.ANALYTICS.writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        blobs: ["weekly_report_generated"],
        indexes: ["weekly_report"],
      }),
    );
  });

  it("creates a throttled critical system alert when health is critical", async () => {
    backupServiceState.health = backupServiceState.buildHealth({
      overall_status: "critical",
      running_backups: 2,
      failed_backups_24h: 12,
      performance_metrics: {
        average_backup_duration_minutes: 3,
        average_success_rate_percentage: 42.5,
        average_compression_ratio: 1,
      },
    });
    const env = createEnv();

    await worker.scheduled(
      { cron: "*/5 * * * *" } as ScheduledEvent,
      env as never,
      {} as ExecutionContext,
    );

    const service = backupServiceState.instances[0];
    expect(service.getSystemHealth).toHaveBeenCalledOnce();
    expect(service.createAlert).toHaveBeenCalledOnce();
    expect(service.createAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurant_id: "system",
        severity: "critical",
        alert_type: "backup_failed",
        title: "Backup System Unhealthy",
        message: expect.stringContaining("12 failed backups"),
      }),
    );
    expect(env.BACKUP_KV.get).toHaveBeenCalledWith(
      "backup-health:last-system-alert:critical",
    );
    expect(env.BACKUP_KV.put).toHaveBeenCalledWith(
      "backup-health:last-system-alert:critical",
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) }),
    );
    expect(env.ANALYTICS.writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        blobs: ["backup_health_check", "critical"],
        indexes: ["health"],
      }),
    );
  });

  it("creates a high-severity alert when health is degraded", async () => {
    // Warning driven by success rate; failures stay below the legacy
    // criticalIssues > 5 escalation rule.
    backupServiceState.health = backupServiceState.buildHealth({
      overall_status: "warning",
      failed_backups_24h: 2,
      performance_metrics: {
        average_backup_duration_minutes: 3,
        average_success_rate_percentage: 75,
        average_compression_ratio: 1,
      },
    });
    const env = createEnv();

    await worker.scheduled(
      { cron: "*/5 * * * *" } as ScheduledEvent,
      env as never,
      {} as ExecutionContext,
    );

    expect(backupServiceState.instances[0].createAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurant_id: "system",
        severity: "high",
        alert_type: "performance_degraded",
        title: "Backup System Degraded",
      }),
    );
    expect(env.BACKUP_KV.get).toHaveBeenCalledWith(
      "backup-health:last-system-alert:high",
    );
    expect(env.BACKUP_KV.put).toHaveBeenCalledOnce();
  });

  it("skips duplicate health alerts inside the throttle window", async () => {
    backupServiceState.health = backupServiceState.buildHealth({
      overall_status: "critical",
      failed_backups_24h: 12,
    });
    const env = createEnv();
    env.BACKUP_KV.get.mockImplementation(async (key: string) =>
      key === "backup-health:last-system-alert:critical"
        ? new Date().toISOString()
        : null,
    );

    await worker.scheduled(
      { cron: "*/5 * * * *" } as ScheduledEvent,
      env as never,
      {} as ExecutionContext,
    );

    expect(backupServiceState.instances[0].createAlert).not.toHaveBeenCalled();
    expect(env.BACKUP_KV.put).not.toHaveBeenCalled();
    expect(env.ANALYTICS.writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        blobs: ["backup_health_check", "critical"],
      }),
    );
  });

  it("escalates critical health alerts even when warning alerts are throttled", async () => {
    backupServiceState.health = backupServiceState.buildHealth({
      overall_status: "critical",
      failed_backups_24h: 12,
    });
    const env = createEnv();
    env.BACKUP_KV.get.mockImplementation(async (key: string) =>
      key === "backup-health:last-system-alert:high"
        ? new Date().toISOString()
        : null,
    );

    await worker.scheduled(
      { cron: "*/5 * * * *" } as ScheduledEvent,
      env as never,
      {} as ExecutionContext,
    );

    expect(env.BACKUP_KV.get).toHaveBeenCalledWith(
      "backup-health:last-system-alert:critical",
    );
    expect(backupServiceState.instances[0].createAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        restaurant_id: "system",
        severity: "critical",
        alert_type: "backup_failed",
      }),
    );
    expect(env.BACKUP_KV.put).toHaveBeenCalledWith(
      "backup-health:last-system-alert:critical",
      expect.any(String),
      expect.objectContaining({ expirationTtl: expect.any(Number) }),
    );
  });

  it("does not create alerts when the system is healthy", async () => {
    const env = createEnv();

    await worker.scheduled(
      { cron: "*/5 * * * *" } as ScheduledEvent,
      env as never,
      {} as ExecutionContext,
    );

    const service = backupServiceState.instances[0];
    expect(service.getSystemHealth).toHaveBeenCalledOnce();
    expect(service.createAlert).not.toHaveBeenCalled();
    expect(env.BACKUP_KV.put).not.toHaveBeenCalled();
    expect(env.ANALYTICS.writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        blobs: ["backup_health_check", "healthy"],
        indexes: ["health"],
      }),
    );
  });

  it("runs daily backup schedules once in the six-hour UTC polling window", () => {
    const config = {
      id: "config-1",
      restaurant_id: "restaurant-1",
      name: "Nightly",
      schedule_cron: "0 2 * * *",
    };

    expect(
      shouldRunBackup(config as never, new Date(Date.UTC(2026, 5, 12, 1))),
    ).toBe(false);
    expect(
      shouldRunBackup(config as never, new Date(Date.UTC(2026, 5, 12, 2))),
    ).toBe(true);
    expect(
      shouldRunBackup(
        {
          ...config,
          last_run_at: new Date(Date.UTC(2026, 5, 12, 2)).toISOString(),
        } as never,
        new Date(Date.UTC(2026, 5, 12, 2)),
      ),
    ).toBe(false);
    expect(
      shouldRunBackup(
        {
          ...config,
          last_run_at: new Date(Date.UTC(2026, 5, 11, 2)).toISOString(),
        } as never,
        new Date(Date.UTC(2026, 5, 12, 2)),
      ),
    ).toBe(true);
  });

  it.each([
    ["0 */6 * * *", "2026-06-14T06:00:00Z", "0 */6 * * *"],
    ["15 22 * * SAT", "2026-06-14T00:00:00Z", "0 */6 * * *"],
    ["*/15 * * * *", "2026-06-14T00:15:00Z", "* * * * *"],
  ])("dispatches %s at the UTC poll %s", async (schedule_cron, time, cron) => {
    const env = createEnv(
      createDb([
        { id: "a", restaurant_id: "b", name: "scheduled", schedule_cron },
      ]),
    );
    await worker.scheduled(
      { cron, scheduledTime: Date.parse(time) } as ScheduledEvent,
      env as never,
      {} as ExecutionContext,
    );
    expect(backupServiceState.instances[0].createBackup).toHaveBeenCalledOnce();
  });

  it("recovers the previous six-hour slot and still runs the current one", async () => {
    const env = createEnv(
      createDb([
        {
          id: "a",
          restaurant_id: "b",
          name: "six-hourly",
          schedule_cron: "0 */6 * * *",
          next_run_at_ms: Date.parse("2026-06-14T00:00:00Z"),
        },
      ]),
    );
    await worker.scheduled(
      {
        cron: "0 */6 * * *",
        scheduledTime: Date.parse("2026-06-14T06:00:00Z"),
      } as ScheduledEvent,
      env as never,
      {} as ExecutionContext,
    );
    const calls = backupServiceState.instances[0].createBackup.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][2]).not.toBe(calls[1][2]);
  });

  it.each(["5oops * * * *", "*/15 * * * *"])(
    "records a schedule failure when the six-hour poll cannot service %s",
    async (schedule_cron) => {
      const env = createEnv(
        createDb([
          {
            id: "a",
            name: "broken",
            restaurant_id: "b",
            schedule_cron,
          },
        ]),
      );
      await worker.scheduled(
        { cron: "0 */6 * * *", scheduledTime: Date.now() } as ScheduledEvent,
        env as never,
        {} as ExecutionContext,
      );
      expect(env.DB.batch).toHaveBeenCalledOnce();
      expect(
        backupServiceState.instances[0].createBackup,
      ).not.toHaveBeenCalled();
    },
  );

  it("keeps daily maintenance running when one step fails", async () => {
    const db = createDb([], (sql) =>
      sql.includes("LEFT JOIN backup_configurations"),
    );
    const env = createEnv(db);

    await expect(
      worker.scheduled(
        { cron: "0 2 * * *" } as ScheduledEvent,
        env as never,
        {} as ExecutionContext,
      ),
    ).resolves.toBeUndefined();

    const preparedSql = db.prepare.mock.calls.map(([sql]) => sql);
    // The steps after the failed expired-backup query still ran. Anchored on
    // the metrics select list, not its WHERE, which moved to started_at_ms.
    expect(
      preparedSql.some((sql) => sql.includes("as average_duration_seconds")),
    ).toBe(true);
    expect(
      preparedSql.some((sql) => sql.includes("DELETE FROM backup_audit_logs")),
    ).toBe(true);
    expect(
      preparedSql.some((sql) => sql.includes("DELETE FROM backup_alerts")),
    ).toBe(true);
    expect(env.ANALYTICS.writeDataPoint).toHaveBeenCalledWith(
      expect.objectContaining({
        blobs: ["daily_maintenance_completed"],
        // [timestamp, backups cleaned, audit logs, alerts, errors]: the one
        // failed step is counted, the later deletes report their changes.
        doubles: [expect.any(Number), 0, 1, 1, 1],
        indexes: ["maintenance"],
      }),
    );
    expect(console.error).toHaveBeenCalledWith(
      "Daily maintenance step failed: expired_backup_cleanup",
      expect.any(Error),
    );
  });

  it("builds a safe dry-run restore drill command plan", () => {
    const plan = buildRestoreDrillPlan({
      environment: "production",
      backupFile: "artifacts/backup.sql",
      restoreDatabase: "makanmasak-restore-drill-20260612",
    });

    expect(plan).toMatchObject({
      mode: "dry-run",
      environment: "production",
      restoreDatabase: "makanmasak-restore-drill-20260612",
      evidenceKey:
        "restore-drills/production/makanmasak-restore-drill-20260612",
    });
    expect(plan.commands.map((step) => step.command)).toEqual([
      "pnpm exec wrangler d1 create makanmasak-restore-drill-20260612",
      "pnpm exec wrangler d1 execute makanmasak-restore-drill-20260612 --remote --file artifacts/backup.sql",
      'pnpm exec wrangler d1 execute makanmasak-restore-drill-20260612 --remote --command "SELECT COUNT(*) AS count FROM restaurants;"',
      'pnpm exec wrangler d1 execute makanmasak-restore-drill-20260612 --remote --command "SELECT COUNT(*) AS count FROM users;"',
      'pnpm exec wrangler d1 execute makanmasak-restore-drill-20260612 --remote --command "SELECT COUNT(*) AS count FROM menu_items;"',
      'pnpm exec wrangler d1 execute makanmasak-restore-drill-20260612 --remote --command "SELECT COUNT(*) AS count FROM orders;"',
    ]);
  });

  it("keeps the backup filename literal in a restore drill plan", () => {
    const plan = buildRestoreDrillPlan({
      environment: "development",
      backupFile: "Chef's $50 receipts.sql",
      restoreDatabase: "drill",
    });
    expect(plan.commands[1].command).toContain(
      "--file 'Chef'\\''s $50 receipts.sql'",
    );
  });

  it("executes restore drills through an injected command runner", async () => {
    const executor = vi.fn(async (command: string) => ({
      stdout: `ran ${command}`,
    }));

    const result = await executeRestoreDrill(
      {
        environment: "production",
        backupFile: "backup.sql",
        restoreDatabase: "makanmasak-restore-drill-20260612",
        dryRun: false,
        validationTables: ["restaurants"],
        productionApproval: "RESTORE DRILL APPROVED",
      },
      executor,
    );

    expect(result.mode).toBe("executed");
    expect(executor).toHaveBeenCalledTimes(3);
    expect(result.commandResults).toEqual([
      expect.objectContaining({ stdout: expect.stringContaining("d1 create") }),
      expect.objectContaining({
        stdout: expect.stringContaining("--file backup.sql"),
      }),
      expect.objectContaining({
        stdout: expect.stringContaining("FROM restaurants"),
      }),
    ]);
  });

  it("refuses production restore drill execution without explicit approval", async () => {
    const executor = vi.fn();
    await expect(
      executeRestoreDrill(
        {
          environment: "production",
          backupFile: "backup.sql",
          restoreDatabase: "makanmasak-restore-drill-prod",
          dryRun: false,
          productionApproval: "yes",
        },
        executor,
      ),
    ).rejects.toThrow("Production restore drills require productionApproval");
    expect(executor).not.toHaveBeenCalled();
  });
});
