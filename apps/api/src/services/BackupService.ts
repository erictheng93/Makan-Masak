/**
 * Multi-tenant Backup Service
 * Enhanced version based on RestaurentPOS backup implementation
 * Adds enterprise features and multi-tenant isolation
 */

import type {
  BackupConfiguration,
  BackupRecord,
  RestoreOperation,
  CreateBackupRequest,
  CreateBackupResponse,
  ListBackupsQuery,
  RestoreBackupRequest,
  BackupSystemHealth,
  BackupAlert,
} from "@makanmasak/shared-types";
import type {
  D1Database,
  R2Bucket,
  KVNamespace,
} from "@cloudflare/workers-types";
import { drizzle } from "drizzle-orm/d1";
import { and, count, desc, eq, gte, sum } from "drizzle-orm";
import {
  backupAlerts,
  backupConfigurations,
  backupRecords,
  systemAlerts,
} from "@makanmasak/database";
import { generateUUID } from "@makanmasak/utils";

import { BackupService as BackupOperations } from "../features/backup/services/BackupService";
import { BackupConfigService } from "../features/backup/services/BackupConfigService";
import { BackupStorageService } from "../features/backup/services/BackupStorageService";
import { BackupValidationService } from "../features/backup/services/BackupValidationService";

/**
 * System health derivation thresholds.
 * - Success rate is measured over the trailing window below and only
 *   influences status once enough backups exist to be meaningful.
 * - Status mapping: healthy → "healthy", degraded → "warning",
 *   unhealthy → "critical" (matches BackupSystemHealth.overall_status).
 */
const HEALTH_SUCCESS_RATE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const HEALTH_FAILED_24H_WARNING_THRESHOLD = 5; // > 5 failures/24h → warning
const HEALTH_FAILED_24H_CRITICAL_THRESHOLD = 10; // > 10 failures/24h → critical
const HEALTH_RUNNING_BACKUPS_WARNING_THRESHOLD = 20; // > 20 concurrent → warning
const HEALTH_SUCCESS_RATE_WARNING_PERCENTAGE = 80; // < 80% over window → warning
const HEALTH_SUCCESS_RATE_CRITICAL_PERCENTAGE = 50; // < 50% over window → critical
const HEALTH_MIN_WINDOW_BACKUPS_FOR_RATE_STATUS = 5; // rate needs ≥ 5 samples

/**
 * BackupSystemHealth plus the last successful backup timestamp, which the
 * shared type does not carry but monitoring consumers need.
 */
export type BackupSystemHealthReport = BackupSystemHealth & {
  last_successful_backup_at: string | null;
};

export class BackupService {
  private orm: ReturnType<typeof drizzle>;

  private operations: BackupOperations;

  constructor(
    db: D1Database,
    storage: R2Bucket,
    kv: KVNamespace,
    encryptionKey?: string,
  ) {
    this.orm = drizzle(db);
    this.operations = new BackupOperations(
      db,
      new BackupStorageService(storage, kv),
      new BackupConfigService(db),
      new BackupValidationService(db),
      encryptionKey,
    );
  }

  /**
   * Create a new backup for a specific restaurant
   */
  createBackup(
    request: CreateBackupRequest,
    userId: string,
    scheduledId?: string,
  ): Promise<CreateBackupResponse & { alreadyScheduled?: true }> {
    return this.operations.createBackup(request, userId, scheduledId);
  }

  /**
   * List backups for a restaurant with filtering and pagination
   */
  listBackups(query: ListBackupsQuery) {
    return this.operations.listBackups(query);
  }

  /**
   * Restore from backup
   */
  async restoreBackup(
    request: RestoreBackupRequest,
    userId: string,
  ): Promise<{ operation_id: string }> {
    const operationId = generateUUID();

    try {
      if (
        request.safety_confirmation.confirmation_phrase !==
        "I understand the risks"
      ) {
        throw new Error("Safety confirmation phrase is incorrect");
      }

      const backup = await this.operations.getBackupById(request.backup_id);
      if (!backup || backup.restaurant_id !== request.restaurant_id) {
        throw new Error("Backup not found or access denied");
      }

      if (backup.status !== "completed") {
        throw new Error("Cannot restore from incomplete backup");
      }

      const operation: Partial<RestoreOperation> = {
        id: operationId,
        restaurant_id: request.restaurant_id,
        backup_id: request.backup_id,
        status: "pending",
        restore_type: request.restore_type,
        target_tables: request.target_tables,
        overwrite_existing: request.overwrite_existing,
        started_at: new Date().toISOString(),
        performed_by: userId,
        safety_checks: {
          backup_integrity_verified:
            request.safety_confirmation.backup_integrity_verified,
          target_compatibility_verified: true,
          data_loss_risk_acknowledged:
            request.safety_confirmation.data_loss_risk_acknowledged,
        },
      };

      await this.saveRestoreOperation(operation as RestoreOperation);

      this.executeRestore(operationId).catch((error) => {
        console.error(`Background restore failed for ${operationId}:`, error);
      });

      return { operation_id: operationId };
    } catch (error) {
      console.error("Error initiating restore:", error);
      throw new Error(
        `Failed to initiate restore: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }

  // Additional methods expected by backup routes
  async getBackupById(backupId: string): Promise<BackupRecord | null> {
    return this.operations.getBackupById(backupId);
  }

  async restoreFromBackup(
    request: RestoreBackupRequest,
    userId: string,
  ): Promise<string> {
    const result = await this.restoreBackup(request, userId);
    return result.operation_id;
  }

  deleteBackup(backupId: string, userId: string): Promise<void> {
    return this.operations.deleteBackup(backupId, userId);
  }

  async getBackupConfigurations(
    restaurantId: string,
  ): Promise<BackupConfiguration[]> {
    const defaultConfig = await this.getBackupConfiguration(restaurantId);
    return defaultConfig ? [defaultConfig] : [];
  }

  async createOrUpdateConfiguration(
    configInput: Omit<
      BackupConfiguration,
      "id" | "created_by" | "created_at" | "updated_at" | "storage_provider"
    >,
    userId: string,
  ): Promise<BackupConfiguration> {
    const config: BackupConfiguration = {
      id: generateUUID(),
      restaurant_id: configInput.restaurant_id,
      name: configInput.name,
      description: configInput.description,
      backup_type: configInput.backup_type,
      schedule_enabled: configInput.schedule_enabled,
      schedule_cron: configInput.schedule_cron,
      retention_days: configInput.retention_days,
      include_tables: configInput.include_tables,
      exclude_tables: configInput.exclude_tables,
      compression_enabled: configInput.compression_enabled,
      encryption_enabled: configInput.encryption_enabled,
      storage_provider: "r2",
      max_parallel_backups: configInput.max_parallel_backups,
      notifications_enabled: configInput.notifications_enabled,
      notification_channels: configInput.notification_channels,
      created_by: userId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    console.log("Creating/updating config:", config.id, "by user:", userId);
    return config;
  }

  async getSystemHealth(): Promise<BackupSystemHealthReport> {
    try {
      const now = Date.now();
      const since24h = new Date(now - 24 * 60 * 60 * 1000);
      const windowStart = new Date(now - HEALTH_SUCCESS_RATE_WINDOW_MS);

      const [runningRow] = await this.orm
        .select({ total: count() })
        .from(backupRecords)
        .where(eq(backupRecords.status, "in_progress"));

      const [failed24hRow] = await this.orm
        .select({ total: count() })
        .from(backupRecords)
        .where(
          and(
            eq(backupRecords.status, "failed"),
            gte(backupRecords.startedAt, since24h),
          ),
        );

      const [windowFailedRow] = await this.orm
        .select({ total: count() })
        .from(backupRecords)
        .where(
          and(
            eq(backupRecords.status, "failed"),
            gte(backupRecords.startedAt, windowStart),
          ),
        );

      const windowCompleted = await this.orm
        .select({
          startedAt: backupRecords.startedAt,
          completedAt: backupRecords.completedAt,
          fileSize: backupRecords.fileSize,
          compressedSize: backupRecords.compressedSize,
        })
        .from(backupRecords)
        .where(
          and(
            eq(backupRecords.status, "completed"),
            gte(backupRecords.startedAt, windowStart),
          ),
        );

      const [lastSuccessRow] = await this.orm
        .select({ completedAt: backupRecords.completedAt })
        .from(backupRecords)
        .where(eq(backupRecords.status, "completed"))
        .orderBy(desc(backupRecords.completedAt))
        .limit(1);

      const restaurantRows = await this.orm
        .selectDistinct({ restaurantId: backupRecords.restaurantId })
        .from(backupRecords);

      const [configRow] = await this.orm
        .select({ total: count() })
        .from(backupConfigurations);

      const [storageRow] = await this.orm
        .select({ totalBytes: sum(backupRecords.fileSize) })
        .from(backupRecords)
        .where(eq(backupRecords.status, "completed"));

      const unresolvedAlerts = await this.orm
        .select({ severity: backupAlerts.severity })
        .from(backupAlerts)
        .where(eq(backupAlerts.resolved, false));

      const runningBackups = runningRow?.total ?? 0;
      const failedBackups24h = failed24hRow?.total ?? 0;
      const windowFailed = windowFailedRow?.total ?? 0;
      const windowTotal = windowCompleted.length + windowFailed;
      // No backups in the window means an idle system, not a broken one.
      const successRate =
        windowTotal > 0 ? (windowCompleted.length / windowTotal) * 100 : 100;

      const durationsMs = windowCompleted
        .filter((row) => row.startedAt && row.completedAt)
        .map(
          (row) =>
            (row.completedAt as Date).getTime() -
            (row.startedAt as Date).getTime(),
        );
      const averageDurationMinutes =
        durationsMs.length > 0
          ? durationsMs.reduce((total, value) => total + value, 0) /
            durationsMs.length /
            60000
          : 0;

      const compressionRatios = windowCompleted
        .filter((row) => row.fileSize > 0 && row.compressedSize > 0)
        .map((row) => row.compressedSize / row.fileSize);
      const averageCompressionRatio =
        compressionRatios.length > 0
          ? compressionRatios.reduce((total, value) => total + value, 0) /
            compressionRatios.length
          : 1;

      const alertsSummary = { critical: 0, high: 0, medium: 0, low: 0 };
      for (const alert of unresolvedAlerts) {
        if (alert.severity in alertsSummary) {
          alertsSummary[alert.severity as keyof typeof alertsSummary]++;
        }
      }

      const hasRateSignal =
        windowTotal >= HEALTH_MIN_WINDOW_BACKUPS_FOR_RATE_STATUS;
      let overallStatus: BackupSystemHealth["overall_status"] = "healthy";
      if (
        failedBackups24h > HEALTH_FAILED_24H_CRITICAL_THRESHOLD ||
        (hasRateSignal && successRate < HEALTH_SUCCESS_RATE_CRITICAL_PERCENTAGE)
      ) {
        overallStatus = "critical";
      } else if (
        failedBackups24h > HEALTH_FAILED_24H_WARNING_THRESHOLD ||
        runningBackups > HEALTH_RUNNING_BACKUPS_WARNING_THRESHOLD ||
        (hasRateSignal && successRate < HEALTH_SUCCESS_RATE_WARNING_PERCENTAGE)
      ) {
        overallStatus = "warning";
      }

      return {
        overall_status: overallStatus,
        total_restaurants: restaurantRows.length,
        active_configurations: configRow?.total ?? 0,
        running_backups: runningBackups,
        failed_backups_24h: failedBackups24h,
        last_successful_backup_at: lastSuccessRow?.completedAt
          ? lastSuccessRow.completedAt.toISOString()
          : null,
        storage_usage: {
          total_bytes: Number(storageRow?.totalBytes ?? 0),
          // R2 has no fixed quota to report against.
          available_bytes: 0,
          usage_percentage: 0,
        },
        performance_metrics: {
          average_backup_duration_minutes: averageDurationMinutes,
          average_success_rate_percentage: successRate,
          average_compression_ratio: averageCompressionRatio,
        },
        alerts_summary: alertsSummary,
      };
    } catch (error) {
      console.error("Error getting backup system health:", error);
      throw new Error("Failed to get backup system health");
    }
  }

  async getRestaurantMetrics(
    restaurantId: string,
    timeframe?: string,
  ): Promise<Record<string, unknown>> {
    console.log(
      "Getting metrics for restaurant:",
      restaurantId,
      "timeframe:",
      timeframe,
    );
    return {};
  }

  async getRestaurantAlerts(
    restaurantId: string,
    filters?: Record<string, unknown>,
  ): Promise<BackupAlert[]> {
    console.log(
      "Getting alerts for restaurant:",
      restaurantId,
      "filters:",
      filters,
    );
    return [];
  }

  async createAlert(
    alert: Partial<BackupAlert>,
    context?: Record<string, unknown>,
  ): Promise<void> {
    const message = alert.message ?? alert.title ?? "Backup alert";
    const restaurantId = alert.restaurant_id;

    if (restaurantId && restaurantId !== "system") {
      // Restaurant-scoped alerts live in backup_alerts. The table has no
      // title/related_backup_id columns — carry them in details.
      await this.orm.insert(backupAlerts).values({
        id: generateUUID(),
        restaurantId,
        alertType: alert.alert_type ?? "backup_failed",
        severity: alert.severity ?? "medium",
        message,
        details: {
          ...(alert.title ? { title: alert.title } : {}),
          ...(alert.related_backup_id
            ? { related_backup_id: alert.related_backup_id }
            : {}),
          ...(context ?? {}),
        },
        acknowledged: false,
        resolved: false,
        triggeredAt: new Date(),
      });
      return;
    }

    // System-wide alerts (restaurant_id "system" or absent) cannot go into
    // backup_alerts: a DB trigger requires restaurant_id to reference a real
    // restaurants.id. Persist them to system_alerts, whose restaurant scope
    // is nullable by design.
    const contextPayload = {
      ...(alert.related_backup_id
        ? { related_backup_id: alert.related_backup_id }
        : {}),
      ...(context ?? {}),
    };
    await this.orm.insert(systemAlerts).values({
      title: alert.title ?? "Backup alert",
      description:
        Object.keys(contextPayload).length > 0
          ? `${message} | context: ${JSON.stringify(contextPayload)}`
          : message,
      severity: alert.severity ?? "medium",
      alertType: alert.alert_type ?? "backup_failed",
      restaurantId: null,
      affectedComponent: "backup",
      createdAt: new Date(),
    });
  }

  // Helper methods
  private async getBackupConfiguration(
    restaurantId: string,
    configId?: string,
  ): Promise<BackupConfiguration | null> {
    return {
      id: configId || "default",
      restaurant_id: restaurantId,
      name: "Default Configuration",
      backup_type: "full",
      schedule_enabled: false,
      retention_days: 30,
      compression_enabled: true,
      encryption_enabled: false,
      storage_provider: "r2",
      max_parallel_backups: 1,
      notifications_enabled: false,
      notification_channels: [],
      created_by: "system",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  private async saveRestoreOperation(
    operation: RestoreOperation,
  ): Promise<void> {
    console.log("Saving restore operation:", operation.id);
  }

  private async executeRestore(operationId: string): Promise<void> {
    console.log("Executing restore:", operationId);
  }
}
