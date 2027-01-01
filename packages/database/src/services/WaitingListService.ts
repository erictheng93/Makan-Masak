import type {
  CallWaitingRequest,
  JoinWaitingListRequest,
  NewOrderEvent,
  Order,
  QueueStatus,
  TableAssignmentResult,
  WaitingListEntry,
  WaitingListEvent,
  WaitingListFilters,
  WaitingListResponse,
  WaitingStats,
  WaitTimeEstimateRequest,
  WaitTimeEstimateResult,
} from "@makanmasak/shared-types";
import type { D1Database } from "@cloudflare/workers-types";
import { RealtimeEventType, WaitingStatus } from "@makanmasak/shared-types";
import { calculateWaitTime } from "./wait-time";
import {
  and,
  count,
  eq,
  isNotNull,
  lte,
  notInArray,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { v7 as uuidv7 } from "uuid";
import {
  conflict,
  dishChoiceNames,
  forbidden,
  badRequest,
} from "@makanmasak/utils";
import { restaurants } from "../schema/restaurants";
import { tables as restaurantTables } from "../schema/tables";
import { waitingList } from "../schema/waiting-list";
import {
  businessDateFromUnixMsSql,
  businessDateSql,
} from "../utils/business-day";
import {
  BusinessTimezoneResolver,
  PLATFORM_BUSINESS_TIMEZONE_OFFSET_MINUTES,
} from "../utils/business-timezone";
import { CustomerWebPushService } from "./CustomerWebPushService";
import { RealtimeBroadcastService } from "./RealtimeBroadcastService";
import { BaseService, type CloudflareEnv } from "./base";
import { HELD_PAYMENT_STATUSES, OrderService } from "./order";
import { DEFAULT_TABLE_OCCUPANCY_MS } from "./table-state";
import { assertWaitingTransition } from "./ticket-primitives";

/** Call timeout: 5 minutes */
const CALL_TIMEOUT_MS = 5 * 60 * 1000;
/** Default turnover estimate when no data: 45 minutes */
const DEFAULT_TURNOVER_MINUTES = 45;
/** Default wait estimate on error: 30 minutes */
const DEFAULT_WAIT_MINUTES = 30;

const WAITING_LIST_REALTIME_EVENT = {
  JOINED: "waiting_list_joined" as WaitingListEvent["type"],
  CALLED: "waiting_list_called" as WaitingListEvent["type"],
  CONFIRMED: "waiting_list_confirmed" as WaitingListEvent["type"],
  SEATED: "waiting_list_seated" as WaitingListEvent["type"],
  CANCELLED: "waiting_list_cancelled" as WaitingListEvent["type"],
  EXPIRED: "waiting_list_expired" as WaitingListEvent["type"],
} as const;

interface WaitingListDbRow {
  id: string;
  restaurant_id: string;
  customer_id?: string | null;
  customer_name: string;
  customer_phone: string;
  party_size: number;
  preferred_table_type?: string | null;
  queue_number: number;
  queue_letter?: string | null;
  queue_date?: string | null;
  priority: number;
  estimated_wait_minutes?: number | null;
  table_id?: number | null;
  status: WaitingStatus;
  notes?: string | null;
  created_at: number;
  called_at?: number | null;
  notified_at?: number | null;
  confirmed_at?: number | null;
  seated_at?: number | null;
  cancelled_at?: number | null;
  expired_at?: number | null;
  timeout_at?: number | null;
  updated_at: number;
  table_json?: string | null;
  has_paid_pre_order?: number | null;
}

/**
 * Cancelling or expiring a ticket leaves a paid pre-order untouched: the money
 * needs a refund, which only staff can give.
 */
function hasPaidPreOrderSql(ticketId: SQL): SQL {
  const held = sql.join(
    HELD_PAYMENT_STATUSES.map((status) => sql`${status}`),
    sql`, `,
  );
  return sql`EXISTS (
    SELECT 1 FROM orders o
    WHERE o.waiting_list_id = ${ticketId}
      AND o.payment_status IN (${held})
      AND o.status NOT IN ('cancelled', 'refunded')
  )`;
}

interface AvailableTableRow {
  id: number;
  table_number?: string | null;
  capacity: number;
}

interface WaitingStatsRow {
  total_waiting?: number | null;
  seated_count?: number | null;
  expired_count?: number | null;
  cancelled_count?: number | null;
  avg_wait_minutes?: number | null;
  expire_rate?: number | null;
}

interface QueueNumberRow {
  max_number?: number | null;
}

interface CountRow {
  count?: number | null;
}

interface TurnoverEstimateRow {
  avg_turnover_minutes?: number | null;
}

interface QueueStatusCountRow {
  total?: number | null;
  wait_2?: number | null;
  wait_4?: number | null;
  wait_6?: number | null;
}

const getMutationChanges = (result: unknown): number => {
  if (typeof result !== "object" || result === null || !("meta" in result)) {
    return 0;
  }

  const meta = (result as { meta?: { changes?: unknown } }).meta;
  return typeof meta?.changes === "number" ? meta.changes : 0;
};

export class WaitingListService extends BaseService {
  private readonly businessTimezone = new BusinessTimezoneResolver(this.db);

  /**
   * `queue_date` is a business day, so it has to be cut at the restaurant's
   * own midnight (#329): on a hardcoded +8 a GMT+9 shop's 00:30 walk-in was
   * filed under yesterday's queue and then invisible to every "today" lookup
   * that follows -- including the duplicate check and the queue numbering.
   */
  private async queueDateSql(restaurantId: string) {
    return businessDateSql(
      await this.businessTimezone.offsetMinutes(restaurantId),
    );
  }

  private backgroundTasks: Promise<void>[] = [];

  constructor(d1: D1Database, env: CloudflareEnv) {
    super(d1, env);
  }

  drainBackgroundTasks(): Promise<void>[] {
    const tasks = this.backgroundTasks;
    this.backgroundTasks = [];
    return tasks;
  }

  /**
   * 非阻塞發送候位通知（失敗不影響主流程）
   */
  private async sendWaitingNotification(
    phone: string,
    category:
      | "waiting_list_confirmed"
      | "waiting_list_called"
      | "waiting_list_expired",
    data: Record<string, string>,
    maySend?: () => Promise<boolean>,
  ): Promise<void> {
    try {
      const { createSmsProvider } = await import("./sms");
      const provider = createSmsProvider(this.env);
      if (provider.name === "noop") return; // SMS not configured, skip

      const { notificationTemplates } = await import("./NotificationService");
      const template = notificationTemplates[category];
      if (!template?.body) return;
      if (maySend && !(await maySend())) return;

      let body = template.body;
      for (const [key, value] of Object.entries(data)) {
        body = body.split(`{{${key}}}`).join(value);
      }

      await provider.sendSMS({ to: phone, body });
    } catch (error) {
      console.error(`Waiting list notification failed (${category}):`, error);
      // Intentionally swallowed — notification failure must not block operation
    }
  }

  /**
   * G1: Broadcast a waiting-list lifecycle event to admin-dashboard
   * via the realtime DO. Failures are swallowed by the broadcaster
   * itself; this never fails the originating mutation.
   *
   * Room: `admin:${restaurantId}` — that's where useRealtimeOrderStatus
   * already connects, so the dashboard receives it without any new
   * subscription wiring.
   */
  private async broadcastWaitingListEvent(
    eventType: WaitingListEvent["type"],
    entry: WaitingListResponse,
  ): Promise<void> {
    // Cast: CloudflareEnv (BaseService) is a superset of BroadcastEnv;
    // RealtimeBroadcastService only reads REALTIME_SESSION at runtime.
    const broadcaster = new RealtimeBroadcastService(
      this.env as unknown as ConstructorParameters<
        typeof RealtimeBroadcastService
      >[0],
    );
    const event: WaitingListEvent = {
      type: eventType,
      eventId: broadcaster.generateEventId(),
      timestamp: Date.now(),
      restaurantId: entry.restaurantId,
      data: {
        entryId: entry.id,
        queueDisplay: entry.queueDisplay,
        status: entry.status,
        partiesAhead: entry.partiesAhead,
        tableId: entry.tableId ?? null,
        customerName: entry.customerName,
      },
    };
    await broadcaster.broadcastEvent("admin", entry.restaurantId, event);
  }

  private async broadcastSeatedPreOrders(orders: Order[]): Promise<void> {
    if (orders.length === 0) {
      return;
    }

    const broadcaster = new RealtimeBroadcastService(
      this.env as unknown as ConstructorParameters<
        typeof RealtimeBroadcastService
      >[0],
    );

    await Promise.all(
      orders.map((order) => {
        const event: NewOrderEvent = {
          type: RealtimeEventType.NEW_ORDER,
          eventId: broadcaster.generateEventId(),
          timestamp: Date.now(),
          restaurantId: order.restaurantId,
          data: {
            orderId: order.id,
            orderNumber: order.orderNumber || `#${order.id}`,
            tableId: order.tableId ? String(order.tableId) : undefined,
            items: (order.items || []).map((item) => ({
              orderItemId: Number(item.id),
              menuItemId: item.menuItemId,
              menuItemName:
                item.menuItem?.name || item.itemSnapshot?.name || "",
              quantity: item.quantity,
              price: item.unitPrice,
              notes: item.notes,
              customizations: dishChoiceNames(item.customizations),
            })),
            totalAmount: order.totalAmount,
            notes: order.notes,
            customer: order.customerInfo
              ? {
                  name: order.customerInfo.name,
                  phone: order.customerInfo.phone,
                }
              : undefined,
          },
        };
        return broadcaster.broadcastNewOrder(event);
      }),
    );
  }

  /**
   * 加入候位列表
   */
  async joinWaitingList(
    data: JoinWaitingListRequest,
    /** Asked only when a confirmation is about to be sent; false skips it. */
    options: { maySendSms?: () => Promise<boolean> } = {},
  ): Promise<WaitingListResponse> {
    try {
      const now = Date.now();

      // 1. 驗證輸入
      this.validateWaitingListData(data);

      // 平台示範店（0033）不收候位：潛在店家可以逛，但不能真的排進隊伍。
      const demo = await this.db.get<{ isDemo: number }>(sql`
        SELECT ${restaurants.isDemo} AS isDemo FROM ${restaurants}
        WHERE ${restaurants.id} = ${data.restaurantId}
      `);
      if (demo?.isDemo) {
        throw forbidden(
          "This is a demo restaurant. Orders and bookings are not accepted.",
          "DEMO_RESTAURANT",
        );
      }

      const offsetMinutes = await this.businessTimezone.offsetMinutes(
        data.restaurantId,
      );
      const queueDate = businessDateSql(offsetMinutes);

      // 2. 檢查是否已在候位中——idempotent: 同手機同餐廳同日已有 active 票就回傳現有票
      const existingEntry = await this.db.get<{ id: string }>(sql`
        SELECT id FROM waiting_list
        WHERE restaurant_id = ${data.restaurantId}
          AND customer_phone = ${data.customerPhone}
          AND status IN ('waiting', 'called', 'confirmed')
          AND queue_date = ${queueDate}
      `);

      if (existingEntry) {
        const existing = await this.getWaitingListEntryById(existingEntry.id);
        if (existing) {
          // G4: don't reject — let the client see the ticket they already
          // own. `alreadyJoined: true` lets the UI distinguish "first
          // time" from "you already had a ticket open".
          return { ...existing, alreadyJoined: true };
        }
        // Race: dedup query saw it but full lookup didn't (cancelled/
        // expired between the two reads). Fall through and create a
        // fresh ticket.
      }

      // 3. 生成排隊號碼
      const queueInfo = await this.generateQueueNumber(
        data.restaurantId,
        data.partySize,
      );

      // 4. 預估等待時間
      const waitEstimate = await this.estimateWaitTime({
        restaurantId: data.restaurantId,
        partySize: data.partySize,
      });

      // 5. 建立候位記錄
      const id = this.generateUUID();
      const entry: Partial<WaitingListEntry> = {
        id,
        restaurantId: data.restaurantId,
        customerId: data.customerId,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        partySize: data.partySize,
        preferredTableType: data.preferredTableType,
        queueNumber: queueInfo.number,
        queueLetter: queueInfo.letter,
        priority: 0, // 默認優先級
        estimatedWaitMinutes: waitEstimate.estimatedWaitMinutes,
        status: "waiting" as WaitingStatus,
        notes: data.notes,
        createdAt: now,
        updatedAt: now,
      };

      await this.db.run(sql`
        INSERT INTO waiting_list (
          id, restaurant_id, customer_id, customer_name, customer_phone,
          party_size, preferred_table_type, queue_number, queue_letter,
          queue_date, priority, estimated_wait_minutes, status, notes,
          created_at, updated_at
        ) VALUES (
          ${entry.id}, ${entry.restaurantId}, ${entry.customerId ?? null}, ${entry.customerName},
          ${entry.customerPhone}, ${entry.partySize}, ${entry.preferredTableType ?? null},
          ${entry.queueNumber}, ${entry.queueLetter},
          ${businessDateFromUnixMsSql(entry.createdAt!, offsetMinutes)},
          ${entry.priority},
          ${entry.estimatedWaitMinutes}, ${entry.status}, ${entry.notes ?? null},
          ${entry.createdAt}, ${entry.updatedAt}
        )
      `);

      // 發送候位確認通知（非阻塞）
      this.queueBackgroundTask(
        this.sendWaitingNotification(
          data.customerPhone,
          "waiting_list_confirmed",
          {
            customerName: data.customerName,
            queueNumber: `${entry.queueLetter}${entry.queueNumber}`,
            estimatedWait: String(
              entry.estimatedWaitMinutes || DEFAULT_WAIT_MINUTES,
            ),
          },
          options.maySendSms,
        ),
      );

      // Construct response from local data to avoid a redundant DB round-trip
      const response: WaitingListResponse = {
        id: entry.id!,
        restaurantId: entry.restaurantId!,
        customerId: entry.customerId ?? undefined,
        customerName: entry.customerName!,
        customerPhone: entry.customerPhone!,
        partySize: entry.partySize!,
        preferredTableType: entry.preferredTableType ?? undefined,
        queueNumber: entry.queueNumber!,
        queueLetter: entry.queueLetter,
        queueDisplay: `${entry.queueLetter || ""}${String(entry.queueNumber).padStart(3, "0")}`,
        priority: entry.priority!,
        estimatedWaitMinutes: entry.estimatedWaitMinutes,
        status: entry.status!,
        notes: entry.notes ?? undefined,
        createdAt: entry.createdAt!,
        updatedAt: entry.updatedAt!,
        partiesAhead: waitEstimate.partiesAhead,
      } as WaitingListResponse;

      await this.broadcastWaitingListEvent(
        WAITING_LIST_REALTIME_EVENT.JOINED,
        response,
      );

      return response;
    } catch (error) {
      console.error("Error joining waiting list:", error);
      throw error;
    }
  }

  /**
   * G3: 依手機號碼找回當日 active 票（為客戶遺失 ticketId 後的 fallback）。
   * 只回傳 status in (waiting | called | confirmed)；終態票（cancelled /
   * seated / expired / no_show）一律視為「無 active 票」回 null，避免
   * 洩漏歷史資訊。配合 G4 冪等保證：同手機 + 同日 active 唯一。
   */
  async findActiveTicketByPhone(
    restaurantId: string,
    customerPhone: string,
  ): Promise<WaitingListResponse | null> {
    try {
      const result = await this.db.get<WaitingListDbRow>(sql`
        SELECT
          w.*,
          json_object(
            'id', t.id,
            'number', t.number,
            'capacity', t.capacity
          ) as table_json,
          ${hasPaidPreOrderSql(sql`w.id`)} as has_paid_pre_order
        FROM waiting_list w
        LEFT JOIN tables t ON w.table_id = t.id
        WHERE w.restaurant_id = ${restaurantId}
          AND w.customer_phone = ${customerPhone}
          AND w.status IN ('waiting', 'called', 'confirmed')
          AND w.queue_date = ${await this.queueDateSql(restaurantId)}
        LIMIT 1
      `);

      if (!result) return null;

      const partiesAhead = await this.getPartiesAhead(result);

      return this.formatWaitingListResponse(result, partiesAhead);
    } catch (error) {
      console.error("Error finding active ticket by phone:", error);
      throw error;
    }
  }

  async listWaitingListHistoryByPhone(
    restaurantId: string,
    customerPhone: string,
    limit = 20,
  ): Promise<WaitingListResponse[]> {
    try {
      const safeLimit = Math.min(Math.max(limit, 1), 50);
      const results = await this.db.all<WaitingListDbRow>(sql`
        SELECT
          w.*,
          json_object(
            'id', t.id,
            'number', t.number,
            'capacity', t.capacity
          ) as table_json,
          ${hasPaidPreOrderSql(sql`w.id`)} as has_paid_pre_order
        FROM waiting_list w
        LEFT JOIN tables t ON w.table_id = t.id
        WHERE w.restaurant_id = ${restaurantId}
          AND w.customer_phone = ${customerPhone}
        ORDER BY w.created_at DESC
        LIMIT ${safeLimit}
      `);

      return Promise.all(
        results.map(async (result) => {
          const partiesAhead =
            result.status === WaitingStatus.WAITING
              ? await this.getPartiesAhead(result)
              : 0;
          return this.formatWaitingListResponse(result, partiesAhead);
        }),
      );
    } catch (error) {
      console.error("Error listing waiting list history by phone:", error);
      throw error;
    }
  }

  /**
   * 根據 ID 查詢候位記錄
   */
  async getWaitingListEntryById(
    id: string,
  ): Promise<WaitingListResponse | null> {
    try {
      const result = await this.db.get<WaitingListDbRow>(sql`
        SELECT
          w.*,
          json_object(
            'id', t.id,
            'number', t.number,
            'capacity', t.capacity
          ) as table_json,
          ${hasPaidPreOrderSql(sql`w.id`)} as has_paid_pre_order
        FROM waiting_list w
        LEFT JOIN tables t ON w.table_id = t.id
        WHERE w.id = ${id}
      `);

      if (!result) return null;

      // 計算前方還有幾組
      const partiesAhead = await this.getPartiesAhead(result);

      return this.formatWaitingListResponse(result, partiesAhead);
    } catch (error) {
      console.error("Error getting waiting list entry:", error);
      throw error;
    }
  }

  /**
   * 查詢候位列表
   */
  async listWaitingList(
    filters: WaitingListFilters,
  ): Promise<{ data: WaitingListResponse[]; total: number }> {
    try {
      const conditions: SQL[] = [];

      if (filters.restaurantId) {
        conditions.push(
          sql`${waitingList.restaurantId} = ${filters.restaurantId}`,
        );
      }

      if (filters.status) {
        if (Array.isArray(filters.status)) {
          const statusList = sql.join(
            filters.status.map((status) => sql`${status}`),
            sql`, `,
          );
          conditions.push(sql`${waitingList.status} IN (${statusList})`);
        } else {
          conditions.push(sql`${waitingList.status} = ${filters.status}`);
        }
      }

      if (filters.customerPhone) {
        conditions.push(
          sql`${waitingList.customerPhone} = ${filters.customerPhone}`,
        );
      }

      if (filters.date) {
        conditions.push(sql`${waitingList.queueDate} = ${filters.date}`);
      } else {
        // 默認只顯示今天的。沒有指定餐廳時這份清單橫跨全平台，沒有哪一家店的
        // 午夜可以套用，所以用平台偏移量 (#329)。
        const today = filters.restaurantId
          ? await this.queueDateSql(filters.restaurantId)
          : businessDateSql(PLATFORM_BUSINESS_TIMEZONE_OFFSET_MINUTES);
        conditions.push(sql`${waitingList.queueDate} = ${today}`);
      }

      // 分頁
      const page = filters.page || 1;
      const limit = filters.limit || 50;
      const offset = (page - 1) * limit;
      const whereExpr =
        conditions.length > 0 ? sql.join(conditions, sql` AND `) : sql`1 = 1`;

      const countResult = await this.db.get<{ total: number }>(sql`
        SELECT COUNT(*) as total
        FROM ${waitingList}
        WHERE ${whereExpr}
      `);

      const total = countResult?.total || 0;

      // Same rule as getPartiesAhead, but in the list's own query: a lookup per
      // row made a queue of fifty cost fifty round trips on every refresh.
      const ahead = alias(waitingList, "ahead");
      const results = await this.db.all<
        WaitingListDbRow & { parties_ahead: number }
      >(sql`
        SELECT
          ${waitingList}.*,
          json_object(
            'id', ${restaurantTables.id},
            'number', ${restaurantTables.number},
            'capacity', ${restaurantTables.capacity}
          ) as table_json,
          ${hasPaidPreOrderSql(sql`${waitingList.id}`)} as has_paid_pre_order,
          (
            SELECT COUNT(*)
            FROM ${waitingList} AS ${ahead}
            WHERE ${ahead.restaurantId} = ${waitingList.restaurantId}
              AND ${ahead.status} = 'waiting'
              AND (${ahead.createdAt}, ${ahead.id}) < (${waitingList.createdAt}, ${waitingList.id})
              AND ${ahead.partySize} <= ${waitingList.partySize} + 2
              AND ${ahead.queueDate} = ${waitingList.queueDate}
          ) as parties_ahead
        FROM ${waitingList}
        LEFT JOIN ${restaurantTables}
          ON ${waitingList.tableId} = ${restaurantTables.id}
        WHERE ${whereExpr}
        ORDER BY
          CASE ${waitingList.status}
            WHEN 'waiting' THEN 1
            WHEN 'called' THEN 2
            ELSE 3
          END,
          ${waitingList.createdAt} ASC,
          ${waitingList.id} ASC
        LIMIT ${limit} OFFSET ${offset}
      `);

      const data = results.map((row) =>
        this.formatWaitingListResponse(row, row.parties_ahead),
      );

      return { data, total };
    } catch (error) {
      console.error("Error listing waiting list:", error);
      throw error;
    }
  }

  /**
   * 叫號
   */
  async callWaiting(
    id: string,
    request: CallWaitingRequest,
  ): Promise<WaitingListResponse> {
    try {
      const now = Date.now();
      const entry = await this.getWaitingListEntryById(id);

      if (!entry) {
        throw new Error("候位記錄不存在");
      }

      assertWaitingTransition(entry.status, WaitingStatus.CALLED);

      // Check the hold in the UPDATE itself. Two callers can both see an
      // available table before either has changed their own ticket.
      const available = sql`
        SELECT ${restaurantTables.capacity} AS capacity
        FROM ${restaurantTables}
        WHERE ${restaurantTables.id} = ${request.tableId}
          AND ${this.availableTableCondition(entry.restaurantId)}
      `;
      const timeoutAt = now + CALL_TIMEOUT_MS;

      // 更新候位記錄（樂觀鎖：WHERE 包含狀態條件防止並發衝突）
      const callResult = await this.db.run(sql`
        UPDATE waiting_list
        SET status = 'called',
            table_id = ${request.tableId},
            called_at = ${now},
            timeout_at = ${timeoutAt},
            updated_at = ${now}
        WHERE id = ${id} AND status = 'waiting'
          AND party_size <= (${available})
      `);
      if (getMutationChanges(callResult) === 0) {
        const table = await this.db.get<{ capacity: number }>(available);
        if (!table) throw conflict("桌位不可用", "TABLE_UNAVAILABLE");
        if (table.capacity < entry.partySize)
          throw conflict("桌位容量不足", "TABLE_CAPACITY_EXCEEDED");
        throw conflict(
          "叫號失敗：狀態已被其他操作更新，請刷新",
          "WAITING_LIST_CONFLICT",
        );
      }

      const updated = (await this.getWaitingListEntryById(
        id,
      )) as WaitingListResponse;
      // 發送叫號通知（非阻塞）
      if (entry.customerPhone) {
        this.queueBackgroundTask(
          this.sendWaitingNotification(
            entry.customerPhone,
            "waiting_list_called",
            {
              customerName: entry.customerName,
              tableNumber: updated.table?.number || `桌${request.tableId}`,
            },
          ),
        );
      }

      const pushResult = await new CustomerWebPushService(
        this.d1,
        this.env,
      ).sendWaitingCalled(updated);
      if (pushResult.sent > 0) {
        const notifiedAt = Date.now();
        await this.db.run(sql`
          UPDATE waiting_list
          SET notified_at = ${notifiedAt},
              updated_at = ${notifiedAt}
          WHERE id = ${id}
        `);
        updated.notifiedAt = notifiedAt;
        updated.updatedAt = notifiedAt;
      }
      await this.broadcastWaitingListEvent(
        WAITING_LIST_REALTIME_EVENT.CALLED,
        updated,
      );
      return updated;
    } catch (error) {
      console.error("Error calling waiting:", error);
      throw error;
    }
  }

  /**
   * 顧客確認（回應叫號）
   */
  async confirmWaiting(id: string): Promise<WaitingListResponse> {
    try {
      const now = Date.now();
      const entry = await this.getWaitingListEntryById(id);

      if (!entry) {
        throw new Error("候位記錄不存在");
      }

      assertWaitingTransition(entry.status, WaitingStatus.CONFIRMED);

      // 檢查是否超時
      if (entry.timeoutAt && now > entry.timeoutAt) {
        await this.expireWaiting(id);
        throw new Error("叫號已超時，請重新排隊");
      }

      const confirmResult = await this.db.run(sql`
        UPDATE waiting_list
        SET status = 'confirmed',
            confirmed_at = ${now},
            updated_at = ${now}
        WHERE id = ${id} AND status = 'called'
      `);
      if (getMutationChanges(confirmResult) === 0) {
        throw new Error("確認失敗：狀態已被其他操作更新，請刷新");
      }

      const updated = (await this.getWaitingListEntryById(
        id,
      )) as WaitingListResponse;
      await this.broadcastWaitingListEvent(
        WAITING_LIST_REALTIME_EVENT.CONFIRMED,
        updated,
      );
      return updated;
    } catch (error) {
      console.error("Error confirming waiting:", error);
      throw error;
    }
  }

  /**
   * 標記入座
   */
  async markSeated(id: string): Promise<WaitingListResponse> {
    try {
      const now = Date.now();
      const entry = await this.getWaitingListEntryById(id);

      if (!entry) {
        throw new Error("候位記錄不存在");
      }

      assertWaitingTransition(entry.status, WaitingStatus.SEATED);

      // The active ticket holds the table until isOccupied takes over.
      // Commit both changes together so another call never sees a free table.
      const seat = this.db
        .update(waitingList)
        .set({ status: WaitingStatus.SEATED, seatedAt: now, updatedAt: now })
        .where(
          and(
            eq(waitingList.id, id),
            sql`${waitingList.status} IN ('called', 'confirmed')`,
            entry.tableId
              ? sql`${waitingList.tableId} = ${entry.tableId} AND EXISTS (
                  SELECT 1 FROM ${restaurantTables}
                  WHERE ${restaurantTables.id} = ${entry.tableId}
                    AND ${this.availableTableCondition(entry.restaurantId, id)}
                )`
              : undefined,
          ),
        );
      const [seatResult] = entry.tableId
        ? await this.db.batch([
            seat,
            this.db
              .update(restaurantTables)
              .set({
                isOccupied: true,
                occupiedAt: new Date(now),
                estimatedFreeAt: new Date(now + DEFAULT_TABLE_OCCUPANCY_MS),
                updatedAt: new Date(now),
              })
              .where(
                and(eq(restaurantTables.id, entry.tableId), sql`changes() = 1`),
              ),
          ])
        : [await seat];
      if (getMutationChanges(seatResult) === 0) {
        throw conflict(
          "入座失敗：狀態已被其他操作更新，請刷新",
          "WAITING_LIST_CONFLICT",
        );
      }

      if (entry.tableId) {
        const orderService = new OrderService(this.d1, this.env);
        const confirmedOrders = await orderService.confirmWaitingListPreOrders(
          id,
          entry.tableId,
        );
        await this.broadcastSeatedPreOrders(confirmedOrders);
      }

      // 更新後續候位的等待時間
      await this.recalculateWaitTimes(entry.restaurantId);

      const updated = (await this.getWaitingListEntryById(
        id,
      )) as WaitingListResponse;
      await this.broadcastWaitingListEvent(
        WAITING_LIST_REALTIME_EVENT.SEATED,
        updated,
      );
      return updated;
    } catch (error) {
      console.error("Error marking seated:", error);
      throw error;
    }
  }

  /**
   * 取消候位
   */
  async cancelWaiting(id: string): Promise<WaitingListResponse> {
    try {
      const now = Date.now();
      const entry = await this.getWaitingListEntryById(id);

      if (!entry) {
        throw new Error("候位記錄不存在");
      }

      assertWaitingTransition(entry.status, WaitingStatus.CANCELLED);

      const cancelResult = await this.db.run(sql`
        UPDATE waiting_list
        SET status = 'cancelled',
            cancelled_at = ${now},
            updated_at = ${now}
        WHERE id = ${id} AND status IN ('waiting', 'called', 'confirmed')
      `);
      if (getMutationChanges(cancelResult) === 0) {
        throw new Error("取消失敗：狀態已被其他操作更新，請刷新");
      }

      const orderService = new OrderService(this.d1, this.env);
      await orderService.cancelWaitingListPreOrders(id);

      // 更新後續候位的等待時間
      await this.recalculateWaitTimes(entry.restaurantId);

      const updated = (await this.getWaitingListEntryById(
        id,
      )) as WaitingListResponse;
      await this.broadcastWaitingListEvent(
        WAITING_LIST_REALTIME_EVENT.CANCELLED,
        updated,
      );
      return updated;
    } catch (error) {
      console.error("Error cancelling waiting:", error);
      throw error;
    }
  }

  /**
   * 標記過號
   */
  async expireWaiting(id: string): Promise<WaitingListResponse> {
    try {
      const now = Date.now();
      const entry = await this.getWaitingListEntryById(id);

      if (!entry) {
        throw new Error("候位記錄不存在");
      }

      assertWaitingTransition(entry.status, WaitingStatus.EXPIRED);

      const expireResult = await this.db.run(sql`
        UPDATE waiting_list
        SET status = 'expired',
            expired_at = ${now},
            updated_at = ${now}
        WHERE id = ${id} AND status IN ('waiting', 'called', 'confirmed')
      `);
      if (getMutationChanges(expireResult) === 0) {
        throw new Error("過期標記失敗：狀態已被其他操作更新，請刷新");
      }

      const orderService = new OrderService(this.d1, this.env);
      await orderService.cancelWaitingListPreOrders(id);

      // 發送過號通知（非阻塞）
      if (entry.customerPhone) {
        this.queueBackgroundTask(
          this.sendWaitingNotification(
            entry.customerPhone,
            "waiting_list_expired",
            {
              customerName: entry.customerName,
              queueNumber: entry.queueLetter
                ? `${entry.queueLetter}${entry.queueNumber}`
                : String(entry.queueNumber),
            },
          ),
        );
      }

      // 更新後續候位的等待時間
      await this.recalculateWaitTimes(entry.restaurantId);

      const updated = (await this.getWaitingListEntryById(
        id,
      )) as WaitingListResponse;
      await this.broadcastWaitingListEvent(
        WAITING_LIST_REALTIME_EVENT.EXPIRED,
        updated,
      );
      return updated;
    } catch (error) {
      console.error("Error expiring waiting:", error);
      throw error;
    }
  }

  async listAvailableTables(
    restaurantId: string,
    partySize: number,
    excludeTableIds: number[] = [],
    firstOnly = false,
  ) {
    return this.db.all<AvailableTableRow>(sql`
      SELECT
        ${restaurantTables.id} as id,
        ${restaurantTables.number} as table_number,
        ${restaurantTables.capacity} as capacity
      FROM ${restaurantTables}
      WHERE ${this.availableTableCondition(restaurantId)}
        AND ${restaurantTables.capacity} >= ${partySize}
        ${excludeTableIds.length ? sql`AND ${notInArray(restaurantTables.id, excludeTableIds)}` : sql``}
      ORDER BY ${restaurantTables.capacity} ASC, ${restaurantTables.id} ASC
      ${firstOnly ? sql`LIMIT 1` : sql``}
    `);
  }

  /**
   * 自動尋找最適合的可用桌位（best-fit: 容量最小且 >= partySize）
   * 排除已占用或本批次已分配的桌位
   */
  async findAvailableTable(
    restaurantId: string,
    partySize: number,
    excludeTableIds: number[] = [],
  ): Promise<TableAssignmentResult | null> {
    const [table] = await this.listAvailableTables(
      restaurantId,
      partySize,
      excludeTableIds,
      true,
    );
    if (!table) return null;

    return {
      tableId: table.id,
      tableNumber: table.table_number || `T${table.id}`,
      confidence:
        table.capacity === partySize
          ? 1.0
          : Math.max(0.5, 1.0 - (table.capacity - partySize) * 0.1),
      reason: `自動分配：${table.capacity}人桌 (最佳匹配)`,
    };
  }

  /**
   * 批次叫號：自動為排隊中的客人分配桌位
   */
  async batchCallNext(
    restaurantId: string,
    count: number = 1,
  ): Promise<
    Array<{
      id: string;
      success: boolean;
      tableId?: number;
      tableNumber?: string;
      message: string;
      reason?: "NO_TABLE" | "CALL_FAILED";
      partySize: number;
      queueDisplay: string;
    }>
  > {
    // Look past `count`: a party no free table can take must not block the rest.
    const { data: waitingList } = await this.listWaitingList({
      restaurantId,
      status: WaitingStatus.WAITING,
      limit: 100,
    });

    const results = [];
    const assignedTableIds: number[] = [];
    // No table for N people means none for more, so each larger party is
    // skipped without another query.
    let noTableFrom = Infinity;

    for (const entry of waitingList) {
      if (assignedTableIds.length >= count || noTableFrom <= 1) break;
      const who = {
        id: entry.id,
        partySize: entry.partySize,
        queueDisplay: entry.queueDisplay,
      };
      const table =
        entry.partySize < noTableFrom
          ? await this.findAvailableTable(
              restaurantId,
              entry.partySize,
              assignedTableIds,
            )
          : null;
      if (!table) {
        noTableFrom = Math.min(noTableFrom, entry.partySize);
        results.push({
          ...who,
          success: false,
          reason: "NO_TABLE" as const,
          message: "無可用桌位",
        });
        continue;
      }

      try {
        await this.callWaiting(entry.id, { tableId: table.tableId });
        assignedTableIds.push(table.tableId);
        results.push({
          ...who,
          success: true,
          tableId: table.tableId,
          tableNumber: table.tableNumber,
          message: `已叫號，分配桌位 ${table.tableNumber}`,
        });
      } catch (error) {
        results.push({
          ...who,
          success: false,
          reason: "CALL_FAILED" as const,
          message: error instanceof Error ? error.message : "叫號失敗",
        });
      }
    }

    return results;
  }

  /**
   * 預估等待時間
   */
  async estimateWaitTime(
    request: WaitTimeEstimateRequest,
  ): Promise<WaitTimeEstimateResult> {
    try {
      const { restaurantId, partySize } = request;

      const now = new Date();
      const [conditions, [ahead]] = await Promise.all([
        this.waitConditions(restaurantId, now),
        this.db
          .select({ total: count() })
          .from(waitingList)
          .where(
            and(
              await this.waitingToday(restaurantId, now),
              lte(waitingList.partySize, partySize + 2),
            ),
          ),
      ]);
      return calculateWaitTime(
        partySize,
        ahead.total,
        conditions.tables,
        conditions.avgTurnover,
        now,
        await this.businessTimezone.offsetMinutes(restaurantId),
      );
    } catch (error) {
      console.error("Error estimating wait time:", error);
      return {
        estimatedWaitMinutes: DEFAULT_WAIT_MINUTES,
        partiesAhead: 0,
        availableTables: 0,
        confidence: 0.5,
      };
    }
  }

  /**
   * 取得排隊狀態
   */
  async getQueueStatus(restaurantId: string): Promise<QueueStatus> {
    try {
      // Run counts + all estimates in parallel (was 21 sequential queries)
      const [
        totalWaitingResult,
        availableTablesResult,
        estimate,
        ...sizeEstimates
      ] = await Promise.all([
        this.db.get<QueueStatusCountRow>(sql`
            SELECT
              COUNT(*) as total,
              SUM(CASE WHEN party_size <= 2 THEN 1 ELSE 0 END) as wait_2,
              SUM(CASE WHEN party_size <= 4 THEN 1 ELSE 0 END) as wait_4,
              SUM(CASE WHEN party_size <= 6 THEN 1 ELSE 0 END) as wait_6
            FROM waiting_list
            WHERE restaurant_id = ${restaurantId}
              AND status = 'waiting'
              AND queue_date = ${await this.queueDateSql(restaurantId)}
          `),
        this.db.get<CountRow>(sql`
            SELECT COUNT(*) as count
            FROM tables
            WHERE restaurant_id = ${restaurantId}
              AND is_active = 1
              AND is_occupied = 0
          `),
        this.estimateWaitTime({ restaurantId, partySize: 4 }),
        this.estimateWaitTime({ restaurantId, partySize: 2 }),
        this.estimateWaitTime({ restaurantId, partySize: 4 }),
        this.estimateWaitTime({ restaurantId, partySize: 6 }),
      ]);

      const totalWaiting = totalWaitingResult?.total || 0;
      const availableTables = availableTablesResult?.count || 0;

      const sizes = [2, 4, 6] as const;
      const waitCounts = [
        totalWaitingResult?.wait_2 || 0,
        totalWaitingResult?.wait_4 || 0,
        totalWaitingResult?.wait_6 || 0,
      ];
      const byTableType = sizes.map((size, i) => ({
        type: `${size}-person`,
        waiting: waitCounts[i],
        averageWait: sizeEstimates[i].estimatedWaitMinutes,
      }));

      return {
        restaurantId,
        totalWaiting,
        averageWaitMinutes: estimate.estimatedWaitMinutes,
        availableTables,
        byTableType,
      };
    } catch (error) {
      console.error("Error getting queue status:", error);
      throw error;
    }
  }

  /**
   * 取得候位統計
   */
  async getWaitingStats(
    restaurantId: string,
    date?: string,
  ): Promise<WaitingStats> {
    try {
      const conditions: SQL[] = [
        sql`${waitingList.restaurantId} = ${restaurantId}`,
      ];

      if (date) {
        conditions.push(sql`${waitingList.queueDate} = ${date}`);
      } else {
        conditions.push(
          sql`${waitingList.queueDate} = ${await this.queueDateSql(restaurantId)}`,
        );
      }

      const whereExpr = sql.join(conditions, sql` AND `);
      const result = await this.db.get<WaitingStatsRow>(sql`
        SELECT
          COUNT(*) as total_waiting,
          SUM(CASE WHEN ${waitingList.status} = 'seated' THEN 1 ELSE 0 END) as seated_count,
          SUM(CASE WHEN ${waitingList.status} = 'expired' THEN 1 ELSE 0 END) as expired_count,
          SUM(CASE WHEN ${waitingList.status} = 'cancelled' THEN 1 ELSE 0 END) as cancelled_count,
          AVG(CASE
            WHEN ${waitingList.seatedAt} IS NOT NULL
              AND ${waitingList.createdAt} IS NOT NULL
            THEN (${waitingList.seatedAt} - ${waitingList.createdAt}) / 60000.0
            ELSE NULL
          END) as avg_wait_minutes,
          ROUND(CAST(SUM(CASE WHEN ${waitingList.status} = 'expired' THEN 1 ELSE 0 END) AS REAL) / NULLIF(COUNT(*), 0) * 100, 2) as expire_rate
        FROM ${waitingList}
        WHERE ${whereExpr}
      `);

      return {
        restaurantId,
        date,
        totalWaiting: result?.total_waiting || 0,
        seatedCount: result?.seated_count || 0,
        expiredCount: result?.expired_count || 0,
        cancelledCount: result?.cancelled_count || 0,
        avgWaitMinutes: Math.round(result?.avg_wait_minutes || 0),
        expireRate: result?.expire_rate || 0,
      };
    } catch (error) {
      console.error("Error getting waiting stats:", error);
      throw error;
    }
  }

  /**
   * 驗證候位資料
   */
  private validateWaitingListData(data: JoinWaitingListRequest): void {
    if (!data.customerName || data.customerName.trim().length === 0) {
      throw badRequest("顧客姓名為必填", "CUSTOMER_NAME_REQUIRED");
    }

    if (
      !data.customerPhone ||
      !/^09\d{8}$/.test(data.customerPhone.replace(/[-\s]/g, ""))
    ) {
      throw badRequest("請提供有效的手機號碼", "INVALID_PHONE_FORMAT");
    }

    if (data.partySize < 1 || data.partySize > 20) {
      throw badRequest("用餐人數必須在 1-20 人之間", "INVALID_PARTY_SIZE");
    }
  }

  /**
   * 生成排隊號碼
   */
  private async generateQueueNumber(
    restaurantId: string,
    partySize: number,
  ): Promise<{ number: number; letter: string }> {
    try {
      // 根據人數決定前綴
      let letter = "A"; // 2人桌
      if (partySize >= 6) {
        letter = "C"; // 6人+桌
      } else if (partySize >= 4) {
        letter = "B"; // 4人桌
      }

      // 查詢今日該類型最大號碼
      const result = await this.db.get<QueueNumberRow>(sql`
        SELECT MAX(queue_number) as max_number
        FROM waiting_list
        WHERE restaurant_id = ${restaurantId}
          AND queue_letter = ${letter}
          AND queue_date = ${await this.queueDateSql(restaurantId)}
      `);

      const maxNumber = result?.max_number || 0;
      const nextNumber = maxNumber + 1;

      return { number: nextNumber, letter };
    } catch (error) {
      console.error("Error generating queue number:", error);
      return { number: 1, letter: "A" };
    }
  }

  /**
   * 計算前方還有幾組
   *
   * 依加入時間排序（id 作 tiebreak）。queue_number 在 A/B/C 各自從 1 起算，
   * 跨字母比較號碼會讓後到的 B001 排在先到的 A002 前面。
   */
  private async getPartiesAhead(
    ticket: Pick<
      WaitingListDbRow,
      "id" | "restaurant_id" | "created_at" | "party_size"
    >,
  ): Promise<number> {
    try {
      const result = await this.db.get<CountRow>(sql`
        SELECT COUNT(*) as count
        FROM waiting_list
        WHERE restaurant_id = ${ticket.restaurant_id}
          AND status = 'waiting'
          AND (created_at, id) < (${ticket.created_at}, ${ticket.id})
          AND party_size <= ${ticket.party_size + 2}
          AND queue_date = ${await this.queueDateSql(ticket.restaurant_id)}
      `);

      return result?.count || 0;
    } catch (error) {
      console.error("Error getting parties ahead:", error);
      return 0;
    }
  }

  private async waitingToday(restaurantId: string, now: Date) {
    const offset = await this.businessTimezone.offsetMinutes(restaurantId);
    return and(
      eq(waitingList.restaurantId, restaurantId),
      eq(waitingList.status, "waiting"),
      eq(
        waitingList.queueDate,
        businessDateFromUnixMsSql(now.getTime(), offset),
      ),
    );
  }

  private async waitConditions(restaurantId: string, now: Date) {
    const [tables, turnover] = await Promise.all([
      this.db
        .select({
          capacity: restaurantTables.capacity,
          isActive: restaurantTables.isActive,
          isOccupied: restaurantTables.isOccupied,
          estimatedFreeAt: restaurantTables.estimatedFreeAt,
        })
        .from(restaurantTables)
        .where(eq(restaurantTables.restaurantId, restaurantId)),
      this.db.get<TurnoverEstimateRow>(sql`
            SELECT AVG(
              CASE
                WHEN COALESCE(o.paid_at_ms, o.delivered_at_ms) IS NOT NULL
                  AND o.created_at_ms IS NOT NULL
                THEN (COALESCE(o.paid_at_ms, o.delivered_at_ms) - o.created_at_ms) / 60000.0
                ELSE NULL
              END
            ) as avg_turnover_minutes
            FROM orders o
            WHERE o.restaurant_id = ${restaurantId}
              AND COALESCE(o.paid_at_ms, o.delivered_at_ms) > ${now.getTime() - 2 * 60 * 60 * 1000}
              AND o.status IN ('delivered', 'paid')
          `),
    ]);
    return {
      tables,
      avgTurnover: turnover?.avg_turnover_minutes || DEFAULT_TURNOVER_MINUTES,
    };
  }

  private async recalculateWaitTimes(restaurantId: string): Promise<void> {
    try {
      const now = new Date();
      const waiting = await this.waitingToday(restaurantId, now);
      const entries = await this.db
        .select({
          id: waitingList.id,
          size: waitingList.partySize,
        })
        .from(waitingList)
        .where(waiting)
        .orderBy(waitingList.createdAt, waitingList.id);
      if (!entries.length) return;
      const { tables, avgTurnover } = await this.waitConditions(
        restaurantId,
        now,
      );
      const offsetMinutes =
        await this.businessTimezone.offsetMinutes(restaurantId);
      const counts = new Map<number, number>();
      const estimates = new Map<string, number>();
      for (const entry of entries) {
        let ahead = 0;
        for (const [size, total] of counts) {
          if (size <= entry.size + 2) ahead += total;
        }
        estimates.set(
          entry.id,
          calculateWaitTime(
            entry.size,
            ahead,
            tables,
            avgTurnover,
            now,
            offsetMinutes,
          ).estimatedWaitMinutes,
        );
        counts.set(entry.size, (counts.get(entry.size) ?? 0) + 1);
      }

      // Bind the snapshot as JSON to stay below D1's parameter limit.
      // Skip tickets added or removed while the estimates were being computed.
      const minutes = sql<number>`json_extract(${JSON.stringify(Object.fromEntries(estimates))}, '$."' || ${waitingList.id} || '"')`;
      await this.db
        .update(waitingList)
        .set({
          estimatedWaitMinutes: minutes,
          updatedAt: now.getTime(),
        })
        .where(and(waiting, isNotNull(minutes)));
    } catch (error) {
      console.error("Error recalculating wait times:", error);
    }
  }

  private availableTableCondition(restaurantId: string, ownTicket?: string) {
    return sql`
      ${restaurantTables.restaurantId} = ${restaurantId}
        AND ${restaurantTables.isActive} = 1
        AND ${restaurantTables.deletedAt} IS NULL
        AND ${restaurantTables.isOccupied} = 0
        AND NOT EXISTS (
          SELECT 1
          FROM ${waitingList}
          WHERE ${waitingList.restaurantId} = ${restaurantId}
            AND ${waitingList.tableId} = ${restaurantTables.id}
            AND ${waitingList.status} IN ('called', 'confirmed')
            ${ownTicket ? sql`AND ${waitingList.id} != ${ownTicket}` : sql``}
        )
    `;
  }

  /**
   * 生成 UUID
   */
  private generateUUID(): string {
    return `wait_${uuidv7()}`;
  }

  private queueBackgroundTask(task: Promise<void>): void {
    this.backgroundTasks.push(task);
  }

  /**
   * 格式化候位回應
   */
  private formatWaitingListResponse(
    data: WaitingListDbRow,
    partiesAhead: number,
  ): WaitingListResponse {
    return {
      id: data.id,
      restaurantId: data.restaurant_id,
      customerId: data.customer_id ?? undefined,
      customerName: data.customer_name,
      customerPhone: data.customer_phone,
      partySize: data.party_size,
      preferredTableType: data.preferred_table_type ?? undefined,
      queueNumber: data.queue_number,
      queueLetter: data.queue_letter ?? undefined,
      queueDisplay: `${data.queue_letter || ""}${String(data.queue_number).padStart(3, "0")}`,
      priority: data.priority,
      estimatedWaitMinutes: data.estimated_wait_minutes ?? undefined,
      tableId: data.table_id ?? undefined,
      status: data.status,
      notes: data.notes ?? undefined,
      createdAt: data.created_at,
      calledAt: data.called_at ?? undefined,
      notifiedAt: data.notified_at ?? undefined,
      confirmedAt: data.confirmed_at ?? undefined,
      seatedAt: data.seated_at ?? undefined,
      cancelledAt: data.cancelled_at ?? undefined,
      expiredAt: data.expired_at ?? undefined,
      timeoutAt: data.timeout_at ?? undefined,
      updatedAt: data.updated_at,
      partiesAhead,
      table: data.table_json ? JSON.parse(data.table_json) : undefined,
      hasPaidPreOrder: Boolean(data.has_paid_pre_order),
    };
  }
}
