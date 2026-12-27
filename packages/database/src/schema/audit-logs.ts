import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";
import { users } from "./users";
import { restaurants } from "./restaurants";

// 操作類型定義
export const AUDIT_ACTIONS = {
  // 認證相關
  LOGIN: "login",
  LOGOUT: "logout",
  REGISTER: "register",
  PASSWORD_CHANGE: "password_change",
  USER_ROLE_CHANGE: "user_role_change",

  // 員工資料：resource 為 users。密碼重設另記 password_change
  USER_CREATE: "user_create",
  USER_UPDATE: "user_update",
  USER_ARCHIVE: "user_archive",
  USER_RESTORE: "user_restore",

  // 登入與帳號安全：resource 為 logins，resourceId 為帳號 id，保留 90 天。
  // 查無此帳號的失敗只記 IP，不記輸入的帳號（可能是誤打的密碼）；
  // 登入成功與登出沿用上面的 login / logout
  LOGIN_FAILED: "login_failed",
  ACCOUNT_LOCKED: "account_locked",
  PASSWORD_RESET_REQUESTED: "password_reset_requested",
  PASSWORD_RESET_COMPLETED: "password_reset_completed",
  EMAIL_VERIFIED: "email_verified",
  OAUTH_IDENTITY_LINKED: "oauth_identity_linked",
  OAUTH_IDENTITY_UNLINKED: "oauth_identity_unlinked",

  // 其他設定（桌位、優惠券、收款帳號、收銀機、排班…）：由 resource 區分
  RECORD_CREATE: "record_create",
  RECORD_UPDATE: "record_update",
  RECORD_DELETE: "record_delete",
  RECORD_RESTORE: "record_restore",

  // 訂單相關
  ORDER_CREATE: "order_create",
  ORDER_UPDATE: "order_update",
  ORDER_CANCEL: "order_cancel",
  ORDER_CONFIRM: "order_confirm",
  ORDER_COMPLETE: "order_complete",

  // 菜單相關
  MENU_CREATE: "menu_create",
  MENU_UPDATE: "menu_update",
  MENU_DELETE: "menu_delete",
  MENU_RESTORE: "menu_restore",
  MENU_VIEW: "menu_view",

  // 餐廳資料與設定：resource 為 restaurants 或 restaurant_service_items。
  // 永久刪除另寫 restaurant_delete。
  RESTAURANT_UPDATE: "restaurant_update",

  // 會員相關（issue #299 §9.2）
  // 揭露顧客完整聯絡資料（PII）：resource 為 restaurant_customers，
  // resourceId 一律是租戶端的 member id，永不寫入 customers.id 或原始 PII。
  CUSTOMER_PII_REVEAL: "customer_pii_reveal",
  // 匯出會員名單。與下方的 DATA_EXPORT 分開，因為那個太籠統，
  // 會把備份匯出混進顧客資料匯出的稽核查詢裡。
  CUSTOMER_DATA_EXPORT: "customer_data_export",
  // 會員封鎖標記的切換（issue #299 A3, spec Q-2）：resource 仍是
  // restaurant_customers、resourceId 仍是 member id。只有 isBlocked 的
  // 切換會寫這個動作 —— tags/note 編輯故意不稽核，見
  // TenantMemberDirectoryService.update() 的註解。這是「標記」動作本身
  // 被記錄，不是訂單／訂位的強制阻擋（本規格明確不做那個）。
  MEMBER_BLOCK_STATUS_CHANGE: "member_block_status_change",

  // 方案自助變更（請求、取消、套用）：resource 為 shop_subscriptions，
  // 細節在 changes.metadata.event；金額相關稽核另寫 payment_audit_log。
  PLAN_CHANGE: "plan_change",
  // 平台開通方案、開關模組、停用或恢復整家店：resource 為 shop_subscriptions
  SUBSCRIPTION_UPDATE: "subscription_update",

  // 系統相關
  SYSTEM_CONFIG: "system_config",
  DATA_EXPORT: "data_export",
  DATA_IMPORT: "data_import",

  // 其他
  OTHER: "other",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),

    // 關聯資訊
    userId: text("user_id").references(() => users.id), // 可為空（系統操作）
    // Manager-delegation gate (M1): when a proxy actor (e.g. a manager
    // standing in for the owner) performs the action, userId records the
    // actual actor and onBehalfOfUserId records the delegating user.
    onBehalfOfUserId: text("on_behalf_of_user_id").references(() => users.id),
    restaurantId: text("restaurant_id"), // 引用 restaurants.public_id (TEXT)，可為空（全局操作）

    // 操作資訊
    action: text("action").notNull(),
    resource: text("resource").notNull(), // 操作的資源類型 (orders, menu_items, users 等)
    resourceId: text("resource_id"), // 操作的資源 ID

    // 操作詳情
    description: text("description").notNull(), // 操作描述
    changes: text("changes", { mode: "json" }).$type<{
      before?: Record<string, unknown>; // 變更前的值
      after?: Record<string, unknown>; // 變更後的值
      metadata?: Record<string, unknown>; // 額外的元數據
    }>(),

    // 請求資訊
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),

    // 結果資訊
    success: integer("success", { mode: "boolean" }).notNull().default(true),
    errorMessage: text("error_message"),

    // 效能資訊
    executionTimeMs: integer("execution_time_ms"), // 執行時間（毫秒）

    // 時間戳記
    createdAt: integer("created_at_ms", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    // 索引優化
    userActionIdx: index("audit_logs_user_action_idx").on(
      table.userId,
      table.action,
      table.createdAt,
    ),
    restaurantActionIdx: index("audit_logs_restaurant_action_idx").on(
      table.restaurantId,
      table.action,
      table.createdAt,
    ),
    resourceIdx: index("audit_logs_resource_idx").on(
      table.resource,
      table.resourceId,
      table.createdAt,
    ),
    timeIdx: index("audit_logs_time_idx").on(table.createdAt),
    onBehalfOfIdx: index("audit_logs_on_behalf_of_idx").on(
      table.onBehalfOfUserId,
      table.createdAt,
    ),
  }),
);

export const auditLogRelations = relations(auditLogs, ({ one }) => ({
  user: one(users, {
    fields: [auditLogs.userId],
    references: [users.id],
  }),
  restaurant: one(restaurants, {
    fields: [auditLogs.restaurantId],
    references: [restaurants.id], // UUID v7 關聯
  }),
}));
