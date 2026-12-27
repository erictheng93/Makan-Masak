/**
 * Group Order System Schema
 *
 * Tables:
 * - group_orders: 群組訂單管理
 * - group_members: 群組成員管理
 * - group_cart_items: 群組購物車項目
 * - split_bills: 分帳管理
 * - share_codes: 分享代碼管理
 * - group_activity_logs: 群組活動日誌
 */

import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";
import { restaurants } from "./restaurants";
import { users } from "./users";
import { tables } from "./tables";
import { menuItems } from "./menu-items";
import type {
  GroupOrderSettings,
  GroupMemberPermissions,
  SelectedCustomizations,
  SplitBillItem,
  ShareCodeMetadata,
  GroupActivityMetadata,
} from "@makanmasak/shared-types";

// ==========================================
// 群組訂單表 (Group Orders)
// ==========================================

export const groupOrders = sqliteTable(
  "group_orders",
  {
    id: text("id").primaryKey(), // UUID
    shareCode: text("share_code").notNull().unique(),
    masterOrderId: text("master_order_id"), // 關聯到主訂單（最終下單時創建）
    createdBy: text("created_by").references(() => users.id),
    recoveryCode: text("recovery_code").notNull().unique(),
    restaurantId: text("restaurant_id").notNull(), // 引用 restaurants.public_id (TEXT)
    tableId: integer("table_id").references(() => tables.id),

    // 訂單狀態
    status: text("status").notNull().default("active"), // active, finalizing, finalizing_failed, checkout, completed, cancelled
    splitType: text("split_type").notNull().default("individual"), // equal, proportional, individual, custom

    // 金額資訊
    totalAmountCents: integer("total_amount_cents"),
    taxAmountCents: integer("tax_amount_cents"),
    serviceChargeCents: integer("service_charge_cents"),
    finalAmountCents: integer("final_amount_cents"),

    // 時間資訊 (milliseconds)
    expiresAt: integer("expires_at_ms", { mode: "timestamp_ms" }).notNull(),
    lockedAt: integer("locked_at_ms", { mode: "timestamp_ms" }),
    completedAt: integer("completed_at_ms", { mode: "timestamp_ms" }),

    // 設定與備註
    settings: text("settings", { mode: "json" })
      .$type<GroupOrderSettings>()
      .notNull()
      .default({}),
    notes: text("notes"),

    // 時間戳 (milliseconds)
    createdAt: integer("created_at_ms", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at_ms", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => ({
    restaurantStatusIdx: index("idx_group_orders_restaurant_status").on(
      table.restaurantId,
      table.status,
    ),
    statusCreatedIdx: index("idx_group_orders_status_created").on(
      table.status,
      table.createdAt,
    ),
    tableIdx: index("idx_group_orders_table").on(table.tableId),
    expiresIdx: index("idx_group_orders_expires").on(table.expiresAt),
  }),
);

// ==========================================
// 群組成員表 (Group Members)
// ==========================================

export const groupMembers = sqliteTable(
  "group_members",
  {
    id: text("id").primaryKey(), // UUID
    groupOrderId: text("group_order_id")
      .notNull()
      .references(() => groupOrders.id),
    userId: text("user_id").references(() => users.id), // 關聯到註冊用戶（可選）
    sessionId: text("session_id").notNull(), // 用於匿名用戶識別

    // 成員資訊
    name: text("name").notNull(),
    phone: text("phone"),
    email: text("email"),
    avatarUrl: text("avatar_url"),

    // 角色與權限
    role: text("role").notNull().default("member"), // creator, admin, member
    permissions: text("permissions", { mode: "json" })
      .$type<GroupMemberPermissions>()
      .notNull()
      .default({}),

    // 狀態與時間 (milliseconds)
    joinedAt: integer("joined_at_ms", { mode: "timestamp_ms" }).notNull(),
    lastActiveAt: integer("last_active_at_ms", {
      mode: "timestamp_ms",
    }).notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    leftAt: integer("left_at_ms", { mode: "timestamp_ms" }),
  },
  (table) => ({
    groupOrderIdx: index("idx_group_members_group_order").on(
      table.groupOrderId,
    ),
    sessionIdx: index("idx_group_members_session").on(table.sessionId),
    userIdx: index("idx_group_members_user").on(table.userId),
    activeIdx: index("idx_group_members_active").on(
      table.groupOrderId,
      table.isActive,
    ),
  }),
);

// ==========================================
// 群組購物車項目表 (Group Cart Items)
// ==========================================

export const groupCartItems = sqliteTable(
  "group_cart_items",
  {
    id: text("id").primaryKey(), // UUID
    groupOrderId: text("group_order_id")
      .notNull()
      .references(() => groupOrders.id),
    memberId: text("member_id")
      .notNull()
      .references(() => groupMembers.id),
    menuItemId: integer("menu_item_id")
      .notNull()
      .references(() => menuItems.id),

    // 數量與價格
    quantity: integer("quantity").notNull(),
    unitPriceCents: integer("unit_price_cents"),
    totalPriceCents: integer("total_price_cents"),

    // 客製化
    customizations: text("customizations", { mode: "json" })
      .$type<SelectedCustomizations>()
      .notNull()
      .default({}),
    specialInstructions: text("special_instructions"),

    // 狀態
    // staging = inserted but not yet published; every reader selects only
    // "active", so a staged row is invisible until the conditional write in
    // GroupOrdersService.addCartItem proves the group still accepts changes.
    status: text("status").notNull().default("active"), // staging, active, removed, ordered

    // 時間戳 (milliseconds)
    addedAt: integer("added_at_ms", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at_ms", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => ({
    groupOrderIdx: index("idx_group_cart_items_group_order").on(
      table.groupOrderId,
    ),
    memberIdx: index("idx_group_cart_items_member").on(table.memberId),
    statusIdx: index("idx_group_cart_items_status").on(
      table.groupOrderId,
      table.status,
    ),
  }),
);

// ==========================================
// 分帳表 (Split Bills)
// ==========================================

export const splitBills = sqliteTable(
  "split_bills",
  {
    id: text("id").primaryKey(), // UUID
    groupOrderId: text("group_order_id")
      .notNull()
      .references(() => groupOrders.id),
    memberId: text("member_id")
      .notNull()
      .references(() => groupMembers.id),

    // 金額細分
    subtotalCents: integer("subtotal_cents"),
    taxAmountCents: integer("tax_amount_cents"),
    serviceChargeCents: integer("service_charge_cents"),
    discountAmountCents: integer("discount_amount_cents"),
    tipAmountCents: integer("tip_amount_cents"),
    totalAmountCents: integer("total_amount_cents"),

    // 項目清單
    items: text("items", { mode: "json" })
      .$type<SplitBillItem[]>()
      .notNull()
      .default([]),

    // 支付資訊 (milliseconds)
    /**
     * pending, processing, paid, failed, refunded.
     *
     * "paid" on its own does not mean the restaurant received money — see
     * `settledBy` for whose word it is.
     */
    paymentStatus: text("payment_status").notNull().default("pending"),
    /**
     * Whose word this settlement is.
     *
     * `self` — a diner said they sorted their own share out. Peer bookkeeping
     * between friends; the restaurant is not in that loop and must never count
     * it as takings. `staff` — someone at the restaurant confirmed it.
     * `provider` — a payment processor confirmed it.
     *
     * NULL while the bill is still pending: nobody has said anything yet.
     * Revenue queries must filter on staff/provider — `paymentStatus` alone
     * cannot tell them apart. See `isRevenueRecognisedSettlement`.
     */
    settledBy: text("settled_by", { enum: ["self", "staff", "provider"] }),
    paymentMethod: text("payment_method"),
    paymentReference: text("payment_reference"),
    paidAt: integer("paid_at_ms", { mode: "timestamp_ms" }),

    // 時間戳 (milliseconds)
    createdAt: integer("created_at_ms", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at_ms", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => ({
    groupOrderIdx: index("idx_split_bills_group_order").on(table.groupOrderId),
    memberIdx: index("idx_split_bills_member").on(table.memberId),
    paymentStatusIdx: index("idx_split_bills_payment_status").on(
      table.groupOrderId,
      table.paymentStatus,
    ),
    groupOrderMemberUniqueIdx: uniqueIndex(
      "idx_split_bills_group_order_member_unique",
    ).on(table.groupOrderId, table.memberId),
  }),
);

// ==========================================
// 分享代碼表 (Share Codes)
// ==========================================

export const shareCodes = sqliteTable(
  "share_codes",
  {
    id: text("id").primaryKey(), // UUID
    code: text("code").notNull().unique(),
    type: text("type").notNull(), // group_order, table, event, etc.
    resourceId: text("resource_id").notNull(), // 關聯的資源ID

    // 創建者與過期時間 (milliseconds)
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    expiresAt: integer("expires_at_ms", { mode: "timestamp_ms" }).notNull(),

    // 使用統計
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    usageCount: integer("usage_count").notNull().default(0),
    usageLimit: integer("usage_limit"), // NULL = 無限制

    // 額外資訊
    metadata: text("metadata", { mode: "json" })
      .$type<ShareCodeMetadata>()
      .notNull()
      .default({}),

    // 時間戳 (milliseconds)
    createdAt: integer("created_at_ms", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => ({
    typeResourceIdx: index("idx_share_codes_type_resource").on(
      table.type,
      table.resourceId,
    ),
    activeExpiresIdx: index("idx_share_codes_active_expires").on(
      table.isActive,
      table.expiresAt,
    ),
  }),
);

// ==========================================
// 群組活動日誌表 (Group Activity Logs)
// ==========================================

export const groupActivityLogs = sqliteTable(
  "group_activity_logs",
  {
    id: text("id").primaryKey(), // UUID
    groupOrderId: text("group_order_id")
      .notNull()
      .references(() => groupOrders.id),
    memberId: text("member_id").references(() => groupMembers.id), // 可選：系統操作時為 NULL

    // 活動資訊
    action: text("action").notNull(), // joined, added_item, removed_item, split_initiated, payment_completed, etc.
    description: text("description").notNull(),
    metadata: text("metadata", { mode: "json" })
      .$type<GroupActivityMetadata>()
      .notNull()
      .default({}),

    // 時間戳 (milliseconds)
    createdAt: integer("created_at_ms", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => ({
    groupOrderIdx: index("idx_group_activity_logs_group_order").on(
      table.groupOrderId,
    ),
    actionIdx: index("idx_group_activity_logs_action").on(
      table.groupOrderId,
      table.action,
    ),
    createdAtIdx: index("idx_group_activity_logs_created").on(table.createdAt),
  }),
);

// ==========================================
// Relations 定義
// ==========================================

export const groupOrdersRelations = relations(groupOrders, ({ one, many }) => ({
  restaurant: one(restaurants, {
    fields: [groupOrders.restaurantId],
    references: [restaurants.id],
  }),
  table: one(tables, {
    fields: [groupOrders.tableId],
    references: [tables.id],
  }),
  creator: one(users, {
    fields: [groupOrders.createdBy],
    references: [users.id],
  }),
  members: many(groupMembers),
  cartItems: many(groupCartItems),
  splitBills: many(splitBills),
  activityLogs: many(groupActivityLogs),
}));

export const groupMembersRelations = relations(
  groupMembers,
  ({ one, many }) => ({
    groupOrder: one(groupOrders, {
      fields: [groupMembers.groupOrderId],
      references: [groupOrders.id],
    }),
    user: one(users, {
      fields: [groupMembers.userId],
      references: [users.id],
    }),
    cartItems: many(groupCartItems),
    splitBills: many(splitBills),
    activityLogs: many(groupActivityLogs),
  }),
);

export const groupCartItemsRelations = relations(groupCartItems, ({ one }) => ({
  groupOrder: one(groupOrders, {
    fields: [groupCartItems.groupOrderId],
    references: [groupOrders.id],
  }),
  member: one(groupMembers, {
    fields: [groupCartItems.memberId],
    references: [groupMembers.id],
  }),
  menuItem: one(menuItems, {
    fields: [groupCartItems.menuItemId],
    references: [menuItems.id],
  }),
}));

export const splitBillsRelations = relations(splitBills, ({ one }) => ({
  groupOrder: one(groupOrders, {
    fields: [splitBills.groupOrderId],
    references: [groupOrders.id],
  }),
  member: one(groupMembers, {
    fields: [splitBills.memberId],
    references: [groupMembers.id],
  }),
}));

export const shareCodesRelations = relations(shareCodes, ({ one }) => ({
  creator: one(users, {
    fields: [shareCodes.createdBy],
    references: [users.id],
  }),
}));

export const groupActivityLogsRelations = relations(
  groupActivityLogs,
  ({ one }) => ({
    groupOrder: one(groupOrders, {
      fields: [groupActivityLogs.groupOrderId],
      references: [groupOrders.id],
    }),
    member: one(groupMembers, {
      fields: [groupActivityLogs.memberId],
      references: [groupMembers.id],
    }),
  }),
);
