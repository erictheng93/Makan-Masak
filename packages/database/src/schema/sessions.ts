import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { relations } from "drizzle-orm";
import { users } from "./users";

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(), // Session ID (UUID)
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    // Session 資訊
    token: text("token").notNull().unique(), // JWT Token 或 Session Token
    refreshToken: text("refresh_token").unique(), // Refresh Token

    // 裝置和瀏覽器資訊
    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),
    deviceInfo: text("device_info", { mode: "json" }).$type<{
      platform?: string; // ios, android, web
      deviceType?: string; // mobile, tablet, desktop
      browser?: string; // chrome, safari, firefox
      version?: string; // 版本資訊
    }>(),

    // 地理位置（可選）
    location: text("location", { mode: "json" }).$type<{
      country?: string;
      city?: string;
      coordinates?: {
        lat: number;
        lng: number;
      };
    }>(),

    // 狀態
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),

    // 時間資訊
    lastAccessedAt: integer("last_accessed_at_ms", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch('now') * 1000)`),
    expiresAt: integer("expires_at_ms", { mode: "timestamp_ms" }).notNull(),

    // 時間戳記
    createdAt: integer("created_at_ms", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch('now') * 1000)`),
    updatedAt: integer("updated_at_ms", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch('now') * 1000)`),
  },
  (table) => ({
    // 索引優化
    userActiveIdx: index("sessions_user_active_idx").on(
      table.userId,
      table.isActive,
    ),
    expiresIdx: index("sessions_expires_idx").on(table.expiresAt),
  }),
);

export const sessionRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));
