import { parseBackupCron } from "../../../utils/cron";
/**
 * Backup Validation Service - Handles all validation logic for backup operations
 * Migrated to Drizzle ORM
 */

import { Context } from "hono";
import type { D1Database } from "@cloudflare/workers-types";
import { drizzle } from "drizzle-orm/d1";
import { eq, and, sql, count, inArray } from "drizzle-orm";
import { backupRecords } from "@makanmasak/database";
import { forbidden } from "../../../shared/utils/api-error";
import type {
  CreateBackupRequest,
  RestoreBackupRequest,
  BackupConfiguration,
} from "@makanmasak/shared-types";

// One hour without activity exceeds the lifetime of a scheduled invocation.
export async function expireStaleBackups(
  db: D1Database,
  scope?: [column: "restaurant_id" | "id", value: string],
): Promise<number> {
  const now = new Date();
  // Legacy rows may only carry the pre-ms TEXT columns, which the schema no longer maps.
  const lastActivity = sql`MAX(
    COALESCE(${backupRecords.updatedAt}, unixepoch(${sql.identifier("updated_at")}) * 1000, 0),
    COALESCE(${backupRecords.startedAt}, unixepoch(${sql.identifier("started_at")}) * 1000, 0))`;
  const result = await drizzle(db)
    .update(backupRecords)
    .set({
      status: "failed",
      errorMessage: "Backup interrupted before completion",
      completedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        inArray(backupRecords.status, ["pending", "in_progress"]),
        scope &&
          eq(
            scope[0] === "id" ? backupRecords.id : backupRecords.restaurantId,
            scope[1],
          ),
        sql`${lastActivity} <= ${now.getTime() - 3_600_000}`,
      ),
    )
    .run();
  return result.meta.changes;
}

export class BackupValidationService {
  private db;

  constructor(private readonly d1: D1Database) {
    this.db = drizzle(d1);
  }

  /**
   * Validate create backup request
   */
  async validateCreateBackupRequest(
    request: CreateBackupRequest,
  ): Promise<void> {
    if (!request.restaurant_id || !this.isValidUUID(request.restaurant_id)) {
      throw new Error("Valid restaurant ID is required");
    }

    if (!request.name || request.name.trim().length === 0) {
      throw new Error("Backup name is required");
    }

    if (request.name.length > 100) {
      throw new Error("Backup name must be 100 characters or less");
    }

    if (request.description && request.description.length > 500) {
      throw new Error("Backup description must be 500 characters or less");
    }

    if (
      request.backup_type &&
      !["full", "incremental", "differential"].includes(request.backup_type)
    ) {
      throw new Error("Invalid backup type");
    }

    if (
      request.configuration_id &&
      !this.isValidUUID(request.configuration_id)
    ) {
      throw new Error("Invalid configuration ID");
    }
  }

  /**
   * Validate restore backup request
   */
  async validateRestoreRequest(request: RestoreBackupRequest): Promise<void> {
    if (!request.restaurant_id || !this.isValidUUID(request.restaurant_id)) {
      throw new Error("Valid restaurant ID is required");
    }

    if (!request.backup_id || !this.isValidUUID(request.backup_id)) {
      throw new Error("Valid backup ID is required");
    }

    if (!["full", "selective"].includes(request.restore_type)) {
      throw new Error("Invalid restore type");
    }

    if (!request.safety_confirmation) {
      throw new Error("Safety confirmation is required");
    }

    if (
      request.safety_confirmation.confirmation_phrase !==
      "I understand the risks"
    ) {
      throw new Error("Safety confirmation phrase is incorrect");
    }

    if (!request.safety_confirmation.backup_integrity_verified) {
      throw new Error("Backup integrity must be verified before restore");
    }

    if (!request.safety_confirmation.data_loss_risk_acknowledged) {
      throw new Error("Data loss risk must be acknowledged before restore");
    }

    if (
      request.restore_type === "selective" &&
      (!request.target_tables || request.target_tables.length === 0)
    ) {
      throw new Error("Target tables must be specified for selective restore");
    }
  }

  /**
   * Validate backup configuration request
   */
  async validateConfigurationRequest(
    config: Partial<BackupConfiguration>,
  ): Promise<void> {
    if (!config.restaurant_id || !this.isValidUUID(config.restaurant_id)) {
      throw new Error("Valid restaurant ID is required");
    }

    if (!config.name || config.name.trim().length === 0) {
      throw new Error("Configuration name is required");
    }

    if (config.name.length > 100) {
      throw new Error("Configuration name must be 100 characters or less");
    }

    if (config.description && config.description.length > 500) {
      throw new Error(
        "Configuration description must be 500 characters or less",
      );
    }

    if (
      config.backup_type &&
      !["full", "incremental", "differential"].includes(config.backup_type)
    ) {
      throw new Error("Invalid backup type");
    }

    if (
      config.retention_days !== undefined &&
      (config.retention_days < 1 || config.retention_days > 365)
    ) {
      throw new Error("Retention days must be between 1 and 365");
    }

    if (
      config.max_parallel_backups !== undefined &&
      (config.max_parallel_backups < 1 || config.max_parallel_backups > 10)
    ) {
      throw new Error("Max parallel backups must be between 1 and 10");
    }

    if (
      config.schedule_enabled &&
      (!config.id || config.schedule_cron !== undefined)
    ) {
      parseBackupCron(config.schedule_cron ?? "");
    }

    if (
      config.notification_channels &&
      config.notification_channels.length > 0
    ) {
      const validChannels = ["email", "slack", "discord", "webhook"];
      const invalidChannels = config.notification_channels.filter(
        (channel) => !validChannels.includes(channel),
      );
      if (invalidChannels.length > 0) {
        throw new Error(
          `Invalid notification channels: ${invalidChannels.join(", ")}`,
        );
      }
    }
  }

  /**
   * Verify restaurant access for the current user.
   *
   * NOTE: this previously queried a `restaurant_users` join table that does
   * not exist anywhere in the schema (`packages/database/src/schema/`) and
   * was never created in production D1 — every non-admin call threw, and
   * the backup feature was unusable for shop owners. Restaurant membership
   * in this codebase is expressed as a single `restaurantId` column on
   * `users` (see `packages/database/src/schema/users.ts`), which is exactly
   * how the canonical `requireRestaurantAccess` middleware
   * (`apps/api/src/middleware/auth.ts`) checks it. This mirrors that
   * pattern instead of inventing a new one.
   */
  async verifyRestaurantAccess(
    c: Context,
    restaurantId: string,
  ): Promise<void> {
    const user = c.get("user");

    // Admin users (role 0) have access to all restaurants
    if (user.role === 0) {
      return;
    }

    // A completed backup is a full database export (orders, users, payment
    // metadata, etc.), and restore/delete are destructive. Backup
    // management is a restaurant-management concern, not something every
    // authenticated staff member needs: restrict it to the restaurant's
    // owner (role 1) in addition to admins. Chef/service-crew/cashier/
    // customer (roles 2-5) are denied even when the restaurant matches —
    // previously any authenticated non-admin that happened to pass the
    // (broken) access check could create, download, restore, or delete
    // backups for their restaurant.
    if (user.role !== 1) {
      throw forbidden(
        "Backup access is restricted to restaurant owners and administrators",
        "BACKUP_ROLE_FORBIDDEN",
      );
    }

    if (!user.restaurantId || String(user.restaurantId) !== restaurantId) {
      throw forbidden(
        "Access denied: You do not have permission to access this restaurant",
        "FORBIDDEN",
      );
    }
  }

  /**
   * Validate UUID format
   */
  isValidUUID(str: string): boolean {
    // Accepts UUID v1–v8. The project-wide ID strategy is UUID v7
    // (see CLAUDE.md + packages/utils/src/uuid.ts), so the historical
    // `[1-5]` version-nibble check rejected every real restaurant ID
    // like `019469a0-0001-7000-8000-000000000001` and blocked the A6
    // backup release gate with "Valid restaurant ID is required".
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    return uuidRegex.test(str);
  }

  /**
   * Check if backup operation is allowed (rate limiting, concurrent backups, etc.)
   */
  async checkBackupLimits(restaurantId: string): Promise<void> {
    // Check for concurrent backups
    const activeCount = this.db
      .select({ total: count() })
      .from(backupRecords)
      .where(
        and(
          eq(backupRecords.restaurantId, restaurantId),
          inArray(backupRecords.status, ["pending", "in_progress"]),
        ),
      );

    if ((await activeCount)[0].total >= 3) {
      await expireStaleBackups(this.d1, ["restaurant_id", restaurantId]);
      if ((await activeCount)[0].total >= 3) {
        throw new Error(
          "Maximum number of concurrent backups reached. Please wait for existing backups to complete.",
        );
      }
    }

    // Check for recent backup attempts (prevent spam)
    const recentResult = await this.db
      .select({ total: count() })
      .from(backupRecords)
      .where(
        and(
          eq(backupRecords.restaurantId, restaurantId),
          sql`COALESCE(${backupRecords.startedAt},
            ROUND(unixepoch(${sql.identifier("started_at")}, 'subsec') * 1000))
            > ${Date.now() - 3_600_000}`,
        ),
      );

    if ((recentResult[0]?.total || 0) >= 10) {
      throw new Error(
        "Too many backup attempts in the last hour. Please wait before creating more backups.",
      );
    }
  }

  /**
   * Validate table names for backup/restore operations
   */
  async validateTableNames(tables: string[]): Promise<void> {
    const validTables = [
      "orders",
      "menus",
      "order_items",
      "menu_items",
      "categories",
      "tables",
      "users",
      "restaurants",
      "audit_logs",
      "sessions",
      "qr_codes",
      "images",
    ];

    const invalidTables = tables.filter(
      (table) => !validTables.includes(table),
    );
    if (invalidTables.length > 0) {
      throw new Error(`Invalid table names: ${invalidTables.join(", ")}`);
    }
  }

  /**
   * Check storage quota before backup
   */
  async checkStorageQuota(restaurantId: string): Promise<void> {
    // Get current storage usage for the restaurant
    const storageResult = await this.db
      .select({
        totalSize: sql<number>`COALESCE(SUM(${backupRecords.fileSize}), 0)`,
      })
      .from(backupRecords)
      .where(
        and(
          eq(backupRecords.restaurantId, restaurantId),
          eq(backupRecords.status, "completed"),
        ),
      );

    const totalSizeBytes = storageResult[0]?.totalSize || 0;
    const maxStorageBytes = 10 * 1024 * 1024 * 1024; // 10GB limit per restaurant

    if (totalSizeBytes >= maxStorageBytes) {
      throw new Error(
        "Storage quota exceeded. Please delete old backups or contact support to increase your quota.",
      );
    }
  }
}
