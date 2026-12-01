/**
 * Backup Scheduler Worker
 * Handles automated backup scheduling and monitoring via Cloudflare Cron Triggers
 */

import { BackupService } from "../services/BackupService";
import { expireStaleBackups } from "../features/backup/services/BackupValidationService";
import { generateUUID, namespacedUUID } from "@makanmasak/utils";
import { cronMatches, parseBackupCron } from "../utils/cron";
import type { BackupConfiguration } from "@makanmasak/shared-types";
import type {
  D1Database,
  R2Bucket,
  KVNamespace,
  ScheduledEvent,
  ExecutionContext,
  AnalyticsEngineDataset,
} from "@cloudflare/workers-types";

interface Env {
  DB: D1Database;
  BACKUP_STORAGE: R2Bucket;
  BACKUP_KV: KVNamespace;
  ANALYTICS: AnalyticsEngineDataset;
  ENCRYPTION_KEY?: string;
}

type RestoreDrillEnvironment = "development" | "production";

export interface RestoreDrillOptions {
  environment: RestoreDrillEnvironment;
  backupFile: string;
  restoreDatabase: string;
  dryRun?: boolean;
  validationTables?: string[];
  remote?: boolean;
  productionApproval?: string;
}

export interface RestoreDrillCommand {
  name: string;
  command: string;
}

export interface RestoreDrillPlan {
  mode: "dry-run" | "ready";
  environment: RestoreDrillEnvironment;
  restoreDatabase: string;
  evidenceKey: string;
  validationTables: string[];
  commands: RestoreDrillCommand[];
}

export interface RestoreDrillExecutionResult extends Omit<
  RestoreDrillPlan,
  "mode"
> {
  mode: "dry-run" | "executed";
  commandResults: Array<{
    name: string;
    command: string;
    stdout?: string;
    stderr?: string;
  }>;
}

type RestoreDrillExecutor = (
  command: string,
  step: RestoreDrillCommand,
) => Promise<{ stdout?: string; stderr?: string }>;

const DEFAULT_RESTORE_DRILL_TABLES = [
  "restaurants",
  "users",
  "menu_items",
  "orders",
] as const;
const PRODUCTION_RESTORE_DRILL_APPROVAL = "RESTORE DRILL APPROVED";

function assertSafeIdentifier(identifier: string, label: string): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(identifier)) {
    throw new Error(`Invalid ${label}: ${identifier}`);
  }
}

function assertSafeDatabaseName(databaseName: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(databaseName)) {
    throw new Error(`Invalid restore database name: ${databaseName}`);
  }
}

function shellArg(value: string): string {
  if (/^[A-Za-z0-9_./:-]+$/.test(value)) return value;
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function buildRestoreDrillPlan(
  options: RestoreDrillOptions,
): RestoreDrillPlan {
  if (!options.backupFile.trim()) {
    throw new Error("backupFile is required");
  }
  assertSafeDatabaseName(options.restoreDatabase);

  const validationTables =
    options.validationTables && options.validationTables.length > 0
      ? options.validationTables
      : [...DEFAULT_RESTORE_DRILL_TABLES];
  for (const table of validationTables) {
    assertSafeIdentifier(table, "validation table");
  }

  const remote = options.remote ?? options.environment !== "development";
  const locationFlag = remote ? "--remote" : "--local";
  const restoreDatabase = shellArg(options.restoreDatabase);
  const backupFile = shellArg(options.backupFile);
  const commands: RestoreDrillCommand[] = [
    {
      name: "create_restore_database",
      command: `pnpm exec wrangler d1 create ${restoreDatabase}`,
    },
    {
      name: "import_backup",
      command: `pnpm exec wrangler d1 execute ${restoreDatabase} ${locationFlag} --file ${backupFile}`,
    },
    ...validationTables.map((table) => ({
      name: `validate_${table}`,
      command: `pnpm exec wrangler d1 execute ${restoreDatabase} ${locationFlag} --command "SELECT COUNT(*) AS count FROM ${table};"`,
    })),
  ];

  return {
    mode: options.dryRun === false ? "ready" : "dry-run",
    environment: options.environment,
    restoreDatabase: options.restoreDatabase,
    evidenceKey: `restore-drills/${options.environment}/${options.restoreDatabase}`,
    validationTables,
    commands,
  };
}

export async function executeRestoreDrill(
  options: RestoreDrillOptions,
  executor: RestoreDrillExecutor,
): Promise<RestoreDrillExecutionResult> {
  if (
    options.environment === "production" &&
    options.dryRun === false &&
    options.productionApproval !== PRODUCTION_RESTORE_DRILL_APPROVAL
  ) {
    throw new Error(
      "Production restore drills require productionApproval before execution",
    );
  }

  const plan = buildRestoreDrillPlan(options);
  if (plan.mode === "dry-run") {
    return {
      ...plan,
      mode: "dry-run",
      commandResults: [],
    };
  }

  const commandResults: RestoreDrillExecutionResult["commandResults"] = [];
  for (const step of plan.commands) {
    const result = await executor(step.command, step);
    commandResults.push({
      name: step.name,
      command: step.command,
      stdout: result.stdout,
      stderr: result.stderr,
    });
  }

  return {
    ...plan,
    mode: "executed",
    commandResults,
  };
}

export default {
  async scheduled(
    event: ScheduledEvent,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    const trigger = event.cron;
    console.log(`Backup scheduler triggered: ${trigger}`);

    try {
      const backupService = new BackupService(
        env.DB,
        env.BACKUP_STORAGE,
        env.BACKUP_KV,
        env.ENCRYPTION_KEY,
      );

      if (cronMatches(trigger, "*/5 * * * *")) {
        await handleHealthCheck(backupService, env, env.ANALYTICS);
      } else if (
        cronMatches(trigger, "0 */6 * * *") ||
        cronMatches(trigger, "* * * * *")
      ) {
        await handleScheduledBackups(
          backupService,
          env,
          new Date(event.scheduledTime),
          cronMatches(trigger, "* * * * *") ? 1 : 360,
        );
      } else if (cronMatches(trigger, "0 2 * * *")) {
        await handleDailyMaintenance(backupService, env, env.ANALYTICS);
      } else if (cronMatches(trigger, "0 0 * * SUN")) {
        await handleWeeklyReports(backupService, env, env.ANALYTICS);
      } else {
        console.log(`Unknown cron trigger: ${trigger}`);
      }
    } catch (error: unknown) {
      console.error("Backup scheduler error:", error);

      // Track error in analytics
      env.ANALYTICS?.writeDataPoint({
        blobs: [
          "backup_scheduler_error",
          error instanceof Error
            ? error.message
            : String(error) || "Unknown error",
        ],
        doubles: [Date.now()],
        indexes: ["error"],
      });

      throw error;
    }
  },
};

/**
 * Health Check - Monitor system health and running backups
 */

// The health cron fires every 5 minutes; throttle persisted system alerts so
// a sustained outage produces one alert per window instead of 288 per day.
const HEALTH_ALERT_THROTTLE_KEY_PREFIX = "backup-health:last-system-alert";
const HEALTH_ALERT_THROTTLE_SECONDS = 3600;

async function handleHealthCheck(
  backupService: BackupService,
  env: Env,
  analytics?: AnalyticsEngineDataset,
): Promise<void> {
  try {
    console.log("Running backup system health check...");

    await expireStaleBackups(env.DB);

    // Get system health
    const health = await backupService.getSystemHealth();

    // Check for critical issues
    const criticalIssues =
      health.alerts_summary.critical + health.failed_backups_24h;
    const warningIssues =
      health.alerts_summary.high + health.alerts_summary.medium;

    // Log health metrics
    analytics?.writeDataPoint({
      blobs: ["backup_health_check", health.overall_status],
      doubles: [
        Date.now(),
        health.running_backups,
        health.failed_backups_24h,
        criticalIssues,
        warningIssues,
      ],
      indexes: ["health"],
    });

    // Create alerts when the system is degraded or unhealthy
    const needsCriticalAlert =
      health.overall_status === "critical" || criticalIssues > 5;
    const needsWarningAlert = health.overall_status === "warning";

    if (needsCriticalAlert || needsWarningAlert) {
      const alertSeverity = needsCriticalAlert ? "critical" : "high";
      const throttleKey = `${HEALTH_ALERT_THROTTLE_KEY_PREFIX}:${alertSeverity}`;
      const lastAlertAt = await env.BACKUP_KV.get(throttleKey);
      if (!lastAlertAt) {
        await createSystemAlert(backupService, {
          severity: alertSeverity,
          title: needsCriticalAlert
            ? "Backup System Unhealthy"
            : "Backup System Degraded",
          message: `Backup system status: ${health.overall_status}. ${health.failed_backups_24h} failed backups in the last 24 hours, ${health.running_backups} running, success rate ${health.performance_metrics.average_success_rate_percentage.toFixed(1)}%`,
          alert_type: needsCriticalAlert
            ? "backup_failed"
            : "performance_degraded",
        });
        await env.BACKUP_KV.put(throttleKey, new Date().toISOString(), {
          expirationTtl: HEALTH_ALERT_THROTTLE_SECONDS,
        });
      }
    }

    console.log(
      `Health check completed - Status: ${health.overall_status}, Running: ${health.running_backups}, Failed 24h: ${health.failed_backups_24h}, Success rate: ${health.performance_metrics.average_success_rate_percentage.toFixed(1)}%, Last success: ${health.last_successful_backup_at ?? "never"}`,
    );
  } catch (error: unknown) {
    console.error("Health check failed:", error);
    throw error;
  }
}

/**
 * Process Scheduled Backups - Execute automated backups based on configurations
 */
async function handleScheduledBackups(
  backupService: BackupService,
  env: Env,
  now: Date,
  pollMinutes: number,
): Promise<void> {
  try {
    console.log("Processing scheduled backups...");

    let processedCount = 0;
    let errorCount = 0;

    // Get all restaurants with scheduled backup configurations
    const scheduledConfigs = await getScheduledConfigurations(env.DB);

    for (const config of scheduledConfigs) {
      try {
        // Check if backup should run now
        for (const due of scheduledBackupSlots(config, now, pollMinutes)) {
          if (!(await rememberDueSlot(env.DB, config, due))) continue;
          console.log(
            `Starting scheduled backup for restaurant ${config.restaurant_id}, config: ${config.name}`,
          );

          const backupRequest = {
            restaurant_id: config.restaurant_id,
            configuration_id: config.id,
            name: `Scheduled_${config.name}_${due.toISOString().split("T")[0]}`,
            description: `Automated backup created by scheduler`,
            backup_type: config.backup_type,
            // The backup service reads table filters from the configuration by ID.
            force_immediate: true,
          };

          const scheduledId = namespacedUUID(
            JSON.stringify([config.id, due.toISOString()]),
            namespacedUUID.URL,
          );
          const existing = await backupService.getBackupById(scheduledId);
          if (
            existing?.status === "completed" ||
            existing?.status === "cancelled"
          ) {
            // A terminal slot can outlive the Worker that would advance its cursor.
            await updateScheduleLastRun(env.DB, config, due);
            continue;
          }
          if (existing && existing.status !== "failed") {
            const expired = await expireStaleBackups(env.DB, [
              "id",
              scheduledId,
            ]);
            if (!expired) break;
          }
          const response = await backupService.createBackup(
            backupRequest,
            "system",
            scheduledId,
          );

          if (response.alreadyScheduled) break;

          // Update schedule's last run time
          await updateScheduleLastRun(env.DB, config, due);

          processedCount++;

          // Track successful scheduling
          env.ANALYTICS?.writeDataPoint({
            blobs: [
              "scheduled_backup_created",
              config.restaurant_id,
              response.backup_id,
            ],
            doubles: [Date.now()],
            indexes: ["scheduled_backup"],
          });
        }
      } catch (error: unknown) {
        errorCount++;
        console.error(
          `Failed to process scheduled backup for ${config.restaurant_id}:`,
          error,
        );

        // Create alert for failed scheduled backup
        await createRestaurantAlert(backupService, config.restaurant_id, {
          severity: "high",
          title: "Scheduled Backup Failed",
          message: `Failed to start scheduled backup "${config.name}": ${error instanceof Error ? error.message : String(error)}`,
          alert_type: "schedule_missed",
        });

        // Update consecutive failures count
        await updateConsecutiveFailures(env.DB, config.id);
      }
    }

    console.log(
      `Scheduled backups processed: ${processedCount} successful, ${errorCount} failed`,
    );
  } catch (error: unknown) {
    console.error("Failed to process scheduled backups:", error);
    throw error;
  }
}

/**
 * Daily Maintenance - Cleanup expired backups and update metrics
 */
async function handleDailyMaintenance(
  backupService: BackupService,
  env: Env,
  analytics?: AnalyticsEngineDataset,
): Promise<void> {
  console.log("Running daily maintenance...");

  let cleanupCount = 0;
  let auditCleanupCount = 0;
  let alertCleanupCount = 0;
  let errorCount = 0;

  const runStep = async <T>(
    step: string,
    action: () => Promise<T>,
    fallback: T,
  ): Promise<T> => {
    try {
      return await action();
    } catch (error: unknown) {
      errorCount++;
      console.error(`Daily maintenance step failed: ${step}`, error);
      return fallback;
    }
  };

  await runStep(
    "expired_backup_cleanup",
    async () => {
      // Clean up expired backups
      const expiredBackups = await getExpiredBackups(env.DB);

      for (const backup of expiredBackups) {
        try {
          await backupService.deleteBackup(backup.id, "system");
          cleanupCount++;

          console.log(
            `Cleaned up expired backup: ${backup.name} (${backup.id})`,
          );
        } catch (error: unknown) {
          errorCount++;
          console.error(`Failed to cleanup backup ${backup.id}:`, error);
        }
      }

      return cleanupCount;
    },
    0,
  );

  await runStep(
    "aggregate_daily_metrics",
    async () => {
      // Aggregate daily metrics for all restaurants
      await aggregateDailyMetrics(env.DB, analytics);
      return undefined;
    },
    undefined,
  );

  auditCleanupCount = await runStep(
    "audit_log_cleanup",
    () => cleanupOldAuditLogs(env.DB),
    0,
  );

  alertCleanupCount = await runStep(
    "alert_cleanup",
    () => cleanupOldAlerts(env.DB),
    0,
  );

  // Track maintenance metrics
  analytics?.writeDataPoint({
    blobs: ["daily_maintenance_completed"],
    doubles: [
      Date.now(),
      cleanupCount,
      auditCleanupCount,
      alertCleanupCount,
      errorCount,
    ],
    indexes: ["maintenance"],
  });

  console.log(
    `Daily maintenance completed: ${cleanupCount} backups cleaned, ${auditCleanupCount} audit logs cleaned, ${alertCleanupCount} alerts cleaned, ${errorCount} errors`,
  );
}

/**
 * Weekly Reports - Generate summary reports and performance analysis
 */
async function handleWeeklyReports(
  backupService: BackupService,
  env: Env,
  analytics?: AnalyticsEngineDataset,
): Promise<void> {
  try {
    console.log("Generating weekly reports...");

    // Get weekly statistics for all restaurants
    const weeklyStats = await getWeeklyStatistics(env.DB);

    // Check for restaurants with concerning backup patterns
    for (const stat of weeklyStats) {
      const successRate =
        (stat.successful_backups / Math.max(stat.total_backups, 1)) * 100;

      if (successRate < 80 && stat.total_backups > 0) {
        // Create alert for poor backup performance
        await createRestaurantAlert(backupService, stat.restaurant_id, {
          severity: "medium",
          title: "Poor Backup Performance",
          message: `Backup success rate this week: ${successRate.toFixed(1)}% (${stat.successful_backups}/${stat.total_backups})`,
          alert_type: "performance_degraded",
        });
      }
    }

    // Track weekly report generation
    analytics?.writeDataPoint({
      blobs: ["weekly_report_generated"],
      doubles: [Date.now(), weeklyStats.length],
      indexes: ["weekly_report"],
    });

    console.log(
      `Weekly reports generated for ${weeklyStats.length} restaurants`,
    );
  } catch (error: unknown) {
    console.error("Weekly report generation failed:", error);
    throw error;
  }
}

// Helper Functions

async function getScheduledConfigurations(db: D1Database) {
  const result = await db
    .prepare(
      `
    SELECT bc.id, bc.restaurant_id, bc.name, bc.backup_type, bc.schedule_cron,
           MAX(COALESCE(bs.last_run_at_ms, unixepoch(bs.last_run_at) * 1000)) AS last_run_at,
           (SELECT next_run_at_ms FROM backup_schedules
            WHERE configuration_id = bc.id AND cron_expression = bc.schedule_cron ORDER BY id LIMIT 1) AS next_run_at_ms
    FROM backup_configurations bc
    LEFT JOIN backup_schedules bs ON bc.id = bs.configuration_id
    WHERE bc.schedule_enabled = true
    GROUP BY bc.id
  `,
    )
    .all<
      Pick<
        BackupConfiguration,
        "id" | "restaurant_id" | "name" | "backup_type"
      > &
        ScheduleTiming
    >();

  return result.results || [];
}

type ScheduleTiming = Pick<BackupConfiguration, "schedule_cron"> & {
  last_run_at?: string | number | null;
  next_run_at_ms?: number | null;
};

function scheduledBackupSlots(
  config: ScheduleTiming,
  now: Date,
  pollMinutes: number,
): Date[] {
  const matches = parseBackupCron(config.schedule_cron ?? "");
  const last =
    config.last_run_at == null
      ? -Infinity
      : new Date(config.last_run_at).getTime();
  const slots: Date[] = [];
  const pending = config.next_run_at_ms;
  if (pending != null && pending > last) {
    if (pending > now.getTime()) return slots;
    slots.push(new Date(pending));
  }

  const minute = 60_000;
  const end = Math.floor(now.getTime() / minute) * minute;
  const cutoff = Math.max(
    last,
    pending ?? -Infinity,
    end - pollMinutes * minute,
  );
  let current: Date | undefined;
  for (let time = end; time > cutoff; time -= minute) {
    const slot = new Date(time);
    if (!matches(slot)) continue;
    if (current) {
      throw new Error(
        "Schedule has multiple backups in a polling window. Configure the every-minute backup trigger.",
      );
    }
    current = slot;
  }
  if (current) slots.push(current);
  return slots;
}

export function shouldRunBackup(config: ScheduleTiming, now: Date): boolean {
  return scheduledBackupSlots(config, now, 360).length > 0;
}

async function rememberDueSlot(
  db: D1Database,
  config: Pick<BackupConfiguration, "id" | "restaurant_id" | "schedule_cron">,
  timestamp: Date,
) {
  // Persist the slot before starting work. The next delivery can then recover
  // it even after the polling window closes or the Worker is interrupted.
  const result = await db
    .prepare(
      `
    INSERT INTO backup_schedules (id, configuration_id, restaurant_id, cron_expression, next_run_at_ms)
    VALUES (COALESCE((SELECT id FROM backup_schedules WHERE configuration_id = ? ORDER BY id LIMIT 1), ?), ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET next_run_at_ms = excluded.next_run_at_ms,
      cron_expression = excluded.cron_expression
    WHERE COALESCE(last_run_at_ms, unixepoch(last_run_at) * 1000, 0) < excluded.next_run_at_ms
      AND (next_run_at_ms IS NULL OR next_run_at_ms = excluded.next_run_at_ms
        OR next_run_at_ms <= COALESCE(last_run_at_ms, unixepoch(last_run_at) * 1000)
        OR cron_expression <> excluded.cron_expression)
  `,
    )
    .bind(
      config.id,
      generateUUID(),
      config.id,
      config.restaurant_id,
      config.schedule_cron,
      timestamp.getTime(),
    )
    .run();
  return result.meta.changes > 0;
}

async function updateScheduleLastRun(
  db: D1Database,
  config: Pick<BackupConfiguration, "id">,
  timestamp: Date,
) {
  await db
    .prepare(
      `
    UPDATE backup_schedules SET last_run_at = ?, last_run_at_ms = ?,
      next_run_at_ms = NULL, next_run_at = NULL, consecutive_failures = 0
    WHERE configuration_id = ? AND next_run_at_ms = ?
  `,
    )
    .bind(
      timestamp.toISOString(),
      timestamp.getTime(),
      config.id,
      timestamp.getTime(),
    )
    .run();
}

async function updateConsecutiveFailures(db: D1Database, configId: string) {
  await db
    .prepare(
      `
    UPDATE backup_schedules
    SET consecutive_failures = consecutive_failures + 1
    WHERE configuration_id = ?
  `,
    )
    .bind(configId)
    .run();
}

async function getExpiredBackups(db: D1Database) {
  const result = await db
    .prepare(
      `
    SELECT br.id, br.name
    FROM backup_records br
    LEFT JOIN backup_configurations bc ON bc.id = br.configuration_id
    WHERE COALESCE(br.started_at_ms, unixepoch(br.started_at) * 1000)
        + COALESCE(bc.retention_days, 30) * 86400000 < unixepoch('now') * 1000
      AND br.status = 'completed'
      -- Never expire the last restore point: a newer completed backup must exist.
      AND EXISTS (
        SELECT 1 FROM backup_records newer
        WHERE newer.restaurant_id = br.restaurant_id
          AND newer.configuration_id IS br.configuration_id
          AND newer.status = 'completed'
          AND COALESCE(newer.started_at_ms, unixepoch(newer.started_at) * 1000)
            > COALESCE(br.started_at_ms, unixepoch(br.started_at) * 1000)
      )
  `,
    )
    .all<{ id: string; name: string }>();

  return result.results || [];
}

async function aggregateDailyMetrics(
  db: D1Database,
  analytics?: AnalyticsEngineDataset,
) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const dateStr = yesterday.toISOString().split("T")[0];

  const result = await db
    .prepare(
      `
    SELECT
      restaurant_id,
      COUNT(*) as total_backups,
      COUNT(CASE WHEN status = 'completed' THEN 1 END) as successful_backups,
      COUNT(CASE WHEN status = 'failed' THEN 1 END) as failed_backups,
      SUM(COALESCE(file_size, 0)) as total_size_bytes,
      AVG((COALESCE(completed_at_ms, unixepoch(completed_at) * 1000)
        - COALESCE(started_at_ms, unixepoch(started_at) * 1000)) / 1000.0) as average_duration_seconds
    FROM backup_records
    WHERE date(COALESCE(started_at_ms / 1000, unixepoch(started_at)), 'unixepoch') = ?
    GROUP BY restaurant_id
  `,
    )
    .bind(dateStr)
    .all<{
      restaurant_id: string;
      total_backups: number;
      successful_backups: number;
      failed_backups: number;
      total_size_bytes: number | null;
      average_duration_seconds: number | null;
    }>();

  for (const metric of result.results || []) {
    analytics?.writeDataPoint({
      blobs: ["backup_daily_metrics", metric.restaurant_id, dateStr],
      doubles: [
        Date.now(),
        metric.total_backups,
        metric.successful_backups,
        metric.failed_backups,
        metric.total_size_bytes ?? 0,
        metric.average_duration_seconds ?? 0,
      ],
      indexes: ["backup_daily_metrics"],
    });
  }
}

async function cleanupOldAuditLogs(db: D1Database): Promise<number> {
  const result = await db
    .prepare(
      `
    DELETE FROM backup_audit_logs
    WHERE COALESCE(timestamp_ms, unixepoch(timestamp) * 1000) < unixepoch('now', '-90 days') * 1000
  `,
    )
    .run();

  return result.meta.changes || 0;
}

async function cleanupOldAlerts(db: D1Database): Promise<number> {
  const result = await db
    .prepare(
      `
    DELETE FROM backup_alerts
    WHERE resolved = true AND COALESCE(resolved_at_ms, unixepoch(resolved_at) * 1000) < unixepoch('now', '-30 days') * 1000
  `,
    )
    .run();

  return result.meta.changes || 0;
}

async function getWeeklyStatistics(db: D1Database) {
  const result = await db
    .prepare(
      `
    SELECT
      restaurant_id,
      COUNT(*) as total_backups,
      COUNT(CASE WHEN status = 'completed' THEN 1 END) as successful_backups,
      COUNT(CASE WHEN status = 'failed' THEN 1 END) as failed_backups,
      AVG(CASE WHEN file_size > 0 THEN file_size END) as avg_size
    FROM backup_records
    WHERE COALESCE(started_at_ms, unixepoch(started_at) * 1000) >= unixepoch('now', '-7 days') * 1000
    GROUP BY restaurant_id
  `,
    )
    .all<{
      restaurant_id: string;
      total_backups: number;
      successful_backups: number;
      failed_backups: number;
      avg_size: number;
    }>();

  return result.results || [];
}

async function createSystemAlert(
  backupService: BackupService,
  alert: {
    alert_type:
      | "backup_failed"
      | "storage_quota_exceeded"
      | "schedule_missed"
      | "restoration_completed"
      | "performance_degraded";
    severity: "low" | "medium" | "high" | "critical";
    title: string;
    message: string;
    related_backup_id?: string;
  },
) {
  // Create system-wide alert (restaurant_id = 'system')
  await backupService.createAlert({
    ...alert,
    restaurant_id: "system",
  });
}

async function createRestaurantAlert(
  backupService: BackupService,
  restaurantId: string,
  alert: {
    alert_type:
      | "backup_failed"
      | "storage_quota_exceeded"
      | "schedule_missed"
      | "restoration_completed"
      | "performance_degraded";
    severity: "low" | "medium" | "high" | "critical";
    title: string;
    message: string;
    related_backup_id?: string;
  },
) {
  await backupService.createAlert({
    ...alert,
    restaurant_id: restaurantId,
  });
}
