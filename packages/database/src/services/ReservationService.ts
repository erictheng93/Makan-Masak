import type { D1Database } from "@cloudflare/workers-types";
import { ReservationStatus } from "@makanmasak/shared-types";
import type {
  AvailabilityRequest,
  AvailabilityResponse,
  BatchCreateSlotsRequest,
  CreateReservationRequest,
  CreateSlotRequest,
  Reservation,
  ReservationFilters,
  ReservationResponse,
  ReservationSlot,
  ReservationStats,
  TableAssignmentRequest,
  TableAssignmentResult,
  TimeSlotAvailability,
  UpdateReservationRequest,
} from "@makanmasak/shared-types";
import { z } from "zod";
import { badRequest, conflict, normalizeE164Phone } from "@makanmasak/utils";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias } from "drizzle-orm/sqlite-core";
import { orders } from "../schema/orders";
import type { NewReservation } from "../schema/reservations";
import { reservations, reservationSlots } from "../schema/reservations";
import { restaurants } from "../schema/restaurants";
import { tables } from "../schema/tables";
import { BusinessTimezoneResolver } from "../utils/business-timezone";
import { BaseService, type CloudflareEnv } from "./base";
import {
  ReservationNotificationService,
  type ReservationNotificationType,
  type ReservationNotifier,
} from "./ReservationNotificationService";
import { DEFAULT_TABLE_OCCUPANCY_MS } from "./table-state";
import { assertReservationTransition } from "./ticket-primitives/reservation-state-machine";

// Match the service-booking batch ceiling, including both ends of the date range.
const MAX_BATCH_SLOTS = 1000;
const slotBatchSchema = z.object({
  restaurantId: z.string().min(1),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  timeSlots: z
    .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
    .min(1)
    .max(MAX_BATCH_SLOTS),
  maxCapacity: z.number().int().positive(),
  maxTables: z.number().int().positive(),
});

interface ReservationDbRow {
  id: string;
  restaurant_id: string;
  customer_id?: string | null;
  customer_name: string;
  customer_phone: string;
  customer_email?: string | null;
  party_size: number;
  reservation_date: string;
  reservation_time: string;
  duration_minutes: number;
  table_id?: number | null;
  special_requests?: string | null;
  status: ReservationStatus;
  confirmation_code?: string | null;
  notes?: string | null;
  created_at: number;
  confirmed_at?: number | null;
  reminded_at?: number | null;
  arrived_at?: number | null;
  seated_at?: number | null;
  completed_at?: number | null;
  cancelled_at?: number | null;
  no_show_at?: number | null;
  updated_at: number;
  table?: string | null;
  customer?: string | null;
}

const nullToUndefined = <T>(value: T | null | undefined): T | undefined =>
  value ?? undefined;

// D1 reports how many rows a mutation touched. A conditional UPDATE that
// matched nothing is how we detect a replay, so the count has to be read
// defensively rather than assumed present.
const getMutationChanges = (result: unknown): number => {
  if (typeof result !== "object" || result === null || !("meta" in result)) {
    return 0;
  }
  const meta = (result as { meta?: { changes?: unknown } }).meta;
  return typeof meta?.changes === "number" ? meta.changes : 0;
};

const DEFAULT_RESERVATION_DURATION_MINUTES = 90;

const timeToMinutes = (time?: string): number | null => {
  const match = time?.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
};

/** UTC instant of a wall-clock date and time at the restaurant. */
const localToMs = (date: string, time: string, offsetMinutes: number) =>
  Date.parse(`${date}T${time}:00Z`) - offsetMinutes * 60_000;

// Statuses whose booking still holds its table and slot capacity.
const ACTIVE_STATUSES = ["pending", "confirmed", "arrived", "seated"];

const otherReservation = alias(reservations, "other");

/** True when no other active booking overlaps this window on `tableId`. */
const tableIsFree = (
  restaurantId: string,
  tableId: SQL | number,
  date: string,
  time: string,
  durationMinutes: number,
  excludeId?: string,
): SQL => {
  const start = timeToMinutes(time)!;
  const otherStart = sql`(CAST(substr(${otherReservation.reservationTime}, 1, 2) AS INTEGER) * 60
    + CAST(substr(${otherReservation.reservationTime}, 4, 2) AS INTEGER))`;
  return sql`NOT EXISTS (
    SELECT 1 FROM ${reservations} AS "other"
    WHERE ${otherReservation.restaurantId} = ${restaurantId}
      AND ${otherReservation.tableId} = ${tableId}
      AND ${otherReservation.reservationDate} = ${date}
      AND ${otherReservation.status} IN ('pending', 'confirmed', 'arrived', 'seated')
      AND ${otherStart} < ${start + durationMinutes}
      AND ${otherStart} + ${otherReservation.durationMinutes} > ${start}
      ${excludeId ? sql`AND ${otherReservation.id} != ${excludeId}` : sql``}
  )`;
};

type ReservationTableAssignmentRequest = TableAssignmentRequest & {
  reservationDate?: string;
  durationMinutes?: number;
  excludeReservationId?: string;
};

export type ReservationServiceOptions = CloudflareEnv & {
  reservationNotifier?: ReservationNotifier;
};

/**
 * 訂位系統服務
 * 負責訂位管理、時段容量管理、智能桌位分配
 */
export class ReservationService extends BaseService {
  private reservationNotifier: ReservationNotifier;
  private readonly businessTimezone = new BusinessTimezoneResolver(this.db);

  constructor(d1: D1Database, options: ReservationServiceOptions) {
    super(d1, options);
    this.reservationNotifier =
      options.reservationNotifier ??
      new ReservationNotificationService(d1, options);
  }

  // ==========================================
  // 訂位管理 (Reservation Management)
  // ==========================================

  /**
   * 建立新訂位
   */
  async createReservation(
    data: CreateReservationRequest,
    // Staff bookings: a time with no slot row has no capacity limit. An
    // existing row (closed or full) is still enforced.
    { allowMissingSlot = false } = {},
  ): Promise<ReservationResponse> {
    try {
      const now = Date.now();
      data = {
        ...data,
        customerPhone: normalizeE164Phone(data.customerPhone),
      };

      // 1. 驗證輸入
      this.validateReservationData(
        data,
        await this.businessTimezone.offsetMinutes(data.restaurantId),
      );

      // 2. 檢查時段容量（僅為了給出具體的失敗原因；真正的保證在步驟 4 的原子扣位）
      const slotAvailable = await this.checkSlotAvailability(
        data.restaurantId,
        data.reservationDate,
        data.reservationTime,
        data.partySize,
      );

      const unlimited = allowMissingSlot && slotAvailable.missing === true;
      if (!slotAvailable.available && !unlimited) {
        throw conflict(
          `該時段不可用: ${slotAvailable.reason}`,
          slotAvailable.code,
        );
      }

      // 3. 智能桌位分配
      const candidates = await this.rankTables({
        restaurantId: data.restaurantId,
        partySize: data.partySize,
        reservationDate: data.reservationDate,
        reservationTime: data.reservationTime,
        durationMinutes:
          data.durationMinutes ?? DEFAULT_RESERVATION_DURATION_MINUTES,
        specialRequests: data.specialRequests,
      });

      if (candidates.length === 0) {
        throw conflict("無法分配合適的桌位", "NO_TABLE_AVAILABLE");
      }

      // 4. 原子扣減時段容量。上限檢查寫在 UPDATE 的 WHERE 裡，所以同時
      //    通過步驟 2 讀取的併發請求，只有容量真的還夠的那些會成功。
      const claimed =
        !unlimited &&
        (await this.claimSlotCapacity(
          data.restaurantId,
          data.reservationDate,
          data.reservationTime,
          data.partySize,
        ));

      if (!unlimited && !claimed) {
        throw conflict("該時段不可用: 容量不足", "SLOT_FULL");
      }

      // 5. 生成確認碼
      const confirmationCode = this.generateConfirmationCode();

      // 6. 建立訂位記錄
      const reservation: Partial<Reservation> = {
        id: this.generateUUID(),
        restaurantId: data.restaurantId,
        customerId: data.customerId,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        customerEmail: data.customerEmail,
        partySize: data.partySize,
        reservationDate: data.reservationDate,
        reservationTime: data.reservationTime,
        durationMinutes:
          data.durationMinutes ?? DEFAULT_RESERVATION_DURATION_MINUTES,
        specialRequests: data.specialRequests,
        status: "pending" as ReservationStatus,
        confirmationCode,
        createdAt: now,
        updatedAt: now,
      };

      try {
        // 7. 寫入資料庫。桌位衝突檢查與插入是同一個敘述：併發訂位搶到同一張
        //    桌時，只有一筆插得進去，輸家改試下一張。
        let inserted = false;
        for (const { tableId } of candidates) {
          const result = await this.db.run(sql`
            INSERT INTO reservations (
              id, restaurant_id, customer_id, customer_name, customer_phone, customer_email,
              party_size, reservation_date, reservation_time, duration_minutes,
              table_id, special_requests, status, confirmation_code, created_at, updated_at
            )
            SELECT
              ${reservation.id}, ${reservation.restaurantId}, ${reservation.customerId ?? null},
              ${reservation.customerName}, ${reservation.customerPhone}, ${reservation.customerEmail ?? null},
              ${reservation.partySize}, ${reservation.reservationDate}, ${reservation.reservationTime},
              ${reservation.durationMinutes}, ${tableId}, ${reservation.specialRequests ?? null},
              ${reservation.status}, ${reservation.confirmationCode}, ${reservation.createdAt},
              ${reservation.updatedAt}
            WHERE ${tableIsFree(
              data.restaurantId,
              tableId,
              data.reservationDate,
              data.reservationTime,
              reservation.durationMinutes!,
            )}
          `);
          if (getMutationChanges(result) > 0) {
            inserted = true;
            break;
          }
        }
        if (!inserted) {
          throw conflict("無法分配合適的桌位", "NO_TABLE_AVAILABLE");
        }
      } catch (error) {
        // 容量已經扣掉了，插入失敗就得還回去，否則這個時段會永久少一個位子。
        if (claimed) {
          await this.releaseSlotCapacity(
            data.restaurantId,
            data.reservationDate,
            data.reservationTime,
            data.partySize,
          );
        }
        throw error;
      }

      // 8. 自動確認訂位
      await this.confirmReservation(reservation.id as string);

      // 9. 返回完整資料
      return this.getReservationById(
        reservation.id as string,
      ) as Promise<ReservationResponse>;
    } catch (error) {
      console.error("Error creating reservation:", error);
      throw error;
    }
  }

  /**
   * 根據 ID 查詢訂位
   */
  async getReservationById(id: string): Promise<ReservationResponse | null> {
    try {
      const result = await this.db.get<ReservationDbRow>(sql`
        SELECT
          r.*,
          json_object(
            'id', t.id,
            'number', t.number,
            'capacity', t.capacity,
            'location', t.location
          ) as "table",
          json_object(
            'id', u.id,
            'fullName', u.full_name,
            'email', u.email,
            'phone', u.phone
          ) as "customer"
        FROM reservations r
        LEFT JOIN tables t ON r.table_id = t.id
        LEFT JOIN users u ON r.customer_id = u.id
        WHERE r.id = ${id}
      `);

      if (!result) return null;

      return this.formatReservationResponse(result);
    } catch (error) {
      console.error("Error getting reservation:", error);
      throw error;
    }
  }

  /**
   * 根據確認碼查詢訂位
   */
  async getReservationByCode(
    confirmationCode: string,
  ): Promise<ReservationResponse | null> {
    try {
      const result = await this.db.get<ReservationDbRow>(sql`
        SELECT
          r.*,
          json_object(
            'id', t.id,
            'number', t.number,
            'capacity', t.capacity
          ) as "table"
        FROM reservations r
        LEFT JOIN tables t ON r.table_id = t.id
        WHERE r.confirmation_code = ${confirmationCode}
      `);

      if (!result) return null;

      return this.formatReservationResponse(result);
    } catch (error) {
      console.error("Error getting reservation by code:", error);
      throw error;
    }
  }

  /**
   * 查詢訂位列表（支援篩選）
   */
  async listReservations(
    filters: ReservationFilters,
  ): Promise<{ data: ReservationResponse[]; total: number }> {
    try {
      const conditions: SQL[] = [];

      if (filters.restaurantId)
        conditions.push(
          sql`${reservations.restaurantId} = ${filters.restaurantId}`,
        );
      if (filters.customerId)
        conditions.push(
          sql`${reservations.customerId} = ${filters.customerId}`,
        );
      if (filters.customerPhone) {
        // Stored as E.164, typed as 0912…, +886… or only a part of it: match
        // the digits without the trunk zero anywhere in the number.
        const typed = filters.customerPhone.trim();
        const digits = /^\+?[\d\s\-().]+$/.test(typed)
          ? typed.replace(/\D/g, "").replace(/^0+/, "")
          : "";
        conditions.push(
          digits
            ? sql`instr(${reservations.customerPhone}, ${digits}) > 0`
            : sql`${reservations.customerPhone} = ${typed}`,
        );
      }
      if (filters.status) {
        if (Array.isArray(filters.status)) {
          const list = sql.join(
            filters.status.map((s) => sql`${s}`),
            sql`, `,
          );
          conditions.push(sql`${reservations.status} IN (${list})`);
        } else {
          conditions.push(sql`${reservations.status} = ${filters.status}`);
        }
      }
      if (filters.reservationDate)
        conditions.push(
          sql`${reservations.reservationDate} = ${filters.reservationDate}`,
        );
      if (filters.startDate && filters.endDate)
        conditions.push(
          sql`${reservations.reservationDate} BETWEEN ${filters.startDate} AND ${filters.endDate}`,
        );
      if (filters.tableId)
        conditions.push(sql`${reservations.tableId} = ${filters.tableId}`);
      if (filters.confirmationCode)
        conditions.push(
          sql`${reservations.confirmationCode} = ${filters.confirmationCode}`,
        );

      const whereExpr =
        conditions.length > 0 ? sql.join(conditions, sql` AND `) : sql`1 = 1`;

      // Allowlist: maps the public sortBy keys (and the historical snake_case
      // default that older callers pass) to schema columns. Anything outside
      // this map silently falls back to created_at — never interpolated.
      const sortColMap = {
        createdAt: reservations.createdAt,
        created_at: reservations.createdAt,
        reservationDate: reservations.reservationDate,
        reservation_date: reservations.reservationDate,
        reservationTime: reservations.reservationTime,
        reservation_time: reservations.reservationTime,
      } as const;
      const sortKey = (filters.sortBy ??
        "createdAt") as keyof typeof sortColMap;
      const sortCol = sortColMap[sortKey] ?? reservations.createdAt;
      const sortDir = filters.sortOrder === "asc" ? sql`ASC` : sql`DESC`;

      const page = filters.page || 1;
      const limit = filters.limit || 20;
      const offset = (page - 1) * limit;

      const countRow = await this.db.get<{ total: number }>(sql`
        SELECT COUNT(*) as total FROM ${reservations} WHERE ${whereExpr}
      `);
      const total = countRow?.total ?? 0;

      const rows = await this.db.all<ReservationDbRow>(sql`
        SELECT
          ${reservations}.*,
          json_object(
            'id', ${tables}.id,
            'number', ${tables}.number,
            'capacity', ${tables}.capacity
          ) as "table"
        FROM ${reservations}
        LEFT JOIN ${tables} ON ${reservations.tableId} = ${tables.id}
        WHERE ${whereExpr}
        ORDER BY ${sortCol} ${sortDir}
        LIMIT ${limit} OFFSET ${offset}
      `);

      const data = rows.map((r) => this.formatReservationResponse(r));

      return { data, total };
    } catch (error) {
      console.error("Error listing reservations:", error);
      throw error;
    }
  }

  /**
   * 更新訂位
   */
  async updateReservation(
    id: string,
    data: UpdateReservationRequest,
  ): Promise<ReservationResponse> {
    try {
      const existing = await this.getReservationById(id);
      if (!existing) {
        throw new Error("訂位不存在");
      }

      const updateSet: Partial<NewReservation> = {
        updatedAt: Date.now(),
      };

      if (data.customerName) updateSet.customerName = data.customerName;
      if (data.customerPhone) updateSet.customerPhone = data.customerPhone;
      if (data.customerEmail !== undefined)
        updateSet.customerEmail = data.customerEmail;
      if (data.partySize) updateSet.partySize = data.partySize;
      if (data.reservationDate)
        updateSet.reservationDate = data.reservationDate;
      if (data.reservationTime)
        updateSet.reservationTime = data.reservationTime;
      if (data.durationMinutes)
        updateSet.durationMinutes = data.durationMinutes;
      if (data.tableId !== undefined) {
        const table = await this.db.get(sql`
          SELECT ${tables.id} as id FROM ${tables}
          WHERE ${tables.id} = ${data.tableId}
            AND ${tables.restaurantId} = ${existing.restaurantId}
        `);
        if (!table) {
          throw new Error("桌位不存在");
        }
        updateSet.tableId = data.tableId;
      }
      if (data.specialRequests !== undefined)
        updateSet.specialRequests = data.specialRequests;
      if (data.notes !== undefined) updateSet.notes = data.notes;

      await this.writeReservationUpdate(existing, data, updateSet);

      return this.getReservationById(id) as Promise<ReservationResponse>;
    } catch (error) {
      console.error("Error updating reservation:", error);
      throw error;
    }
  }

  /**
   * Apply an update and move the slot claims with it, all or nothing. In the
   * batch each statement runs only when the one before it changed a row.
   */
  private async writeReservationUpdate(
    existing: ReservationResponse,
    data: UpdateReservationRequest,
    updateSet: Partial<NewReservation>,
  ): Promise<void> {
    const { id, restaurantId } = existing;
    const date = data.reservationDate || existing.reservationDate;
    const time = data.reservationTime || existing.reservationTime;
    const partySize = data.partySize || existing.partySize;
    const duration = data.durationMinutes || existing.durationMinutes;
    const moved =
      date !== existing.reservationDate || time !== existing.reservationTime;
    const resized = partySize !== existing.partySize;
    const rescheduled =
      moved || resized || duration !== existing.durationMinutes;
    const retabled =
      data.tableId !== undefined && data.tableId !== existing.tableId;

    const active = ACTIVE_STATUSES.includes(existing.status);
    if (rescheduled && !active) {
      throw conflict("訂位已結束，無法變更時間或人數");
    }
    if (!active || (!rescheduled && !retabled)) {
      await this.db
        .update(reservations)
        .set(updateSet)
        .where(eq(reservations.id, id));
      return;
    }

    if (
      moved &&
      localToMs(
        date,
        time,
        await this.businessTimezone.offsetMinutes(restaurantId),
      ) < Date.now()
    ) {
      throw badRequest("無法訂位過去的時間", "RESERVATION_TIME_PAST");
    }

    let tableId = data.tableId ?? existing.tableId;
    const free = (candidate: number) =>
      tableIsFree(restaurantId, candidate, date, time, duration, id);
    // Keep the current table while it still fits; otherwise pick another.
    if (rescheduled && data.tableId === undefined && tableId !== undefined) {
      const kept = await this.db.get(sql`
        SELECT ${tables.id} as id FROM ${tables}
        WHERE ${tables.id} = ${tableId}
          AND ${tables.capacity} >= ${partySize}
          AND ${free(tableId)}
      `);
      if (!kept) {
        const [next] = await this.rankTables({
          restaurantId,
          partySize,
          reservationDate: date,
          reservationTime: time,
          durationMinutes: duration,
          specialRequests: existing.specialRequests,
          excludeReservationId: id,
        });
        if (!next) throw conflict("無法分配合適的桌位");
        tableId = next.tableId;
        updateSet.tableId = tableId;
      }
    }

    const unchanged = and(
      eq(reservations.id, id),
      eq(reservations.status, existing.status),
      eq(reservations.reservationDate, existing.reservationDate),
      eq(reservations.reservationTime, existing.reservationTime),
      eq(reservations.partySize, existing.partySize),
      tableId === undefined ? undefined : free(tableId),
    )!;
    const slots = reservationSlots;
    const slotWhere = (slotDate: string, slotTime: string) =>
      and(
        eq(slots.restaurantId, restaurantId),
        eq(slots.date, slotDate),
        eq(slots.timeSlot, slotTime),
      );
    const stillUnchanged = sql`EXISTS (SELECT 1 FROM ${reservations} WHERE ${unchanged})`;
    const now = Date.now();
    const writes: BatchItem<"sqlite">[] = [];

    const delta = partySize - existing.partySize;
    // A booking without a slot row (nothing was ever claimed) has none to move.
    const resizesInPlace =
      !moved &&
      resized &&
      (
        await this.db
          .select({ id: slots.id })
          .from(slots)
          .where(slotWhere(date, time))
          .limit(1)
      ).length > 0;
    if (moved) {
      writes.push(
        this.db
          .update(slots)
          .set({
            currentReservations: sql`${slots.currentReservations} + 1`,
            currentCapacity: sql`${slots.currentCapacity} + ${partySize}`,
            updatedAt: now,
          })
          .where(
            and(
              slotWhere(date, time),
              eq(slots.isAvailable, 1),
              sql`${slots.currentCapacity} + ${partySize} <= ${slots.maxCapacity}`,
              sql`${slots.currentReservations} < ${slots.maxTables}`,
              stillUnchanged,
            ),
          ),
      );
    } else if (resizesInPlace) {
      writes.push(
        this.db
          .update(slots)
          .set({
            currentCapacity: sql`MAX(0, ${slots.currentCapacity} + ${delta})`,
            updatedAt: now,
          })
          .where(
            and(
              slotWhere(date, time),
              sql`(${delta} <= 0 OR ${slots.currentCapacity} + ${delta} <= ${slots.maxCapacity})`,
              stillUnchanged,
            ),
          ),
      );
    }

    const claims = writes.length;
    writes.push(
      this.db
        .update(reservations)
        .set(updateSet)
        .where(claims ? and(unchanged, sql`changes() = 1`) : unchanged),
    );
    if (moved) {
      writes.push(
        this.db
          .update(slots)
          .set({
            currentReservations: sql`MAX(0, ${slots.currentReservations} - 1)`,
            currentCapacity: sql`MAX(0, ${slots.currentCapacity} - ${existing.partySize})`,
            updatedAt: now,
          })
          .where(
            and(
              slotWhere(existing.reservationDate, existing.reservationTime),
              sql`changes() = 1`,
            ),
          ),
      );
    }

    const results = await this.db.batch(
      writes as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
    );
    if (getMutationChanges(results[claims]) !== 1) {
      throw conflict("該時段或桌位不可用");
    }
  }

  /**
   * 租戶條件。呼叫端已授權的 restaurantId 會直接併進 WHERE，讓寫入本身
   * 保證租戶隔離，而不是只靠呼叫端在前面做過一次檢查（check-then-act）。
   * 省略時代表平台管理員的跨店操作。
   */
  private tenantScope(restaurantId?: string): SQL {
    return restaurantId
      ? sql` AND restaurant_id = ${restaurantId}`
      : sql.empty();
  }

  /**
   * 讀取訂位並確認它屬於呼叫端已授權的餐廳。跨租戶一律回報成「不存在」，
   * 不讓錯誤訊息洩漏別家餐廳確實有這筆訂位。
   */
  private async requireReservation(
    id: string,
    restaurantId?: string,
  ): Promise<ReservationResponse> {
    const reservation = await this.getReservationById(id);

    if (
      !reservation ||
      (restaurantId && reservation.restaurantId !== restaurantId)
    ) {
      throw new Error("訂位不存在");
    }

    return reservation;
  }

  /**
   * 確認訂位
   */
  async confirmReservation(
    id: string,
    restaurantId?: string,
  ): Promise<ReservationResponse> {
    try {
      const now = Date.now();
      const reservation = await this.requireReservation(id, restaurantId);
      assertReservationTransition(
        reservation.status,
        ReservationStatus.CONFIRMED,
      );

      const transition = await this.db.run(sql`
        UPDATE reservations
        SET status = 'confirmed',
            confirmed_at = ${now},
            updated_at = ${now}
        WHERE id = ${id}${this.tenantScope(restaurantId)}
          AND status = ${reservation.status}
      `);

      if (getMutationChanges(transition) !== 1) {
        return (await this.getReservationById(id)) as ReservationResponse;
      }

      const updated = await this.getReservationById(id);
      if (updated) {
        await this.dispatchReservationNotification("confirmed", updated);
      }

      return updated as ReservationResponse;
    } catch (error) {
      console.error("Error confirming reservation:", error);
      throw error;
    }
  }

  /**
   * 標記到店
   */
  async markArrived(
    id: string,
    restaurantId?: string,
  ): Promise<ReservationResponse> {
    try {
      const now = Date.now();
      const reservation = await this.requireReservation(id, restaurantId);
      assertReservationTransition(
        reservation.status,
        ReservationStatus.ARRIVED,
      );

      const transition = await this.db.run(sql`
        UPDATE reservations
        SET status = 'arrived',
            arrived_at = ${now},
            updated_at = ${now}
        WHERE id = ${id}${this.tenantScope(restaurantId)}
          AND status = ${reservation.status}
      `);

      if (getMutationChanges(transition) !== 1) {
        return (await this.getReservationById(id)) as ReservationResponse;
      }

      return this.getReservationById(id) as Promise<ReservationResponse>;
    } catch (error) {
      console.error("Error marking arrived:", error);
      throw error;
    }
  }

  /**
   * 標記入座
   */
  async markSeated(
    id: string,
    restaurantId?: string,
  ): Promise<ReservationResponse> {
    try {
      const now = Date.now();
      const reservation = await this.requireReservation(id, restaurantId);
      assertReservationTransition(reservation.status, ReservationStatus.SEATED);

      const transition = await this.db.run(sql`
        UPDATE reservations
        SET status = 'seated',
            seated_at = ${now},
            updated_at = ${now}
        WHERE id = ${id}${this.tenantScope(restaurantId)}
          AND status = ${reservation.status}
      `);

      if (getMutationChanges(transition) !== 1) {
        return (await this.getReservationById(id)) as ReservationResponse;
      }

      // 更新桌位狀態為 occupied
      if (reservation.tableId) {
        await this.occupyTable(
          reservation.tableId,
          reservation.restaurantId,
          new Date(now),
        );
      }

      // TODO: 自動建立訂單記錄

      return this.getReservationById(id) as Promise<ReservationResponse>;
    } catch (error) {
      console.error("Error marking seated:", error);
      throw error;
    }
  }

  /**
   * 完成訂位
   */
  async completeReservation(
    id: string,
    restaurantId?: string,
  ): Promise<ReservationResponse> {
    try {
      const now = Date.now();
      const reservation = await this.requireReservation(id, restaurantId);
      assertReservationTransition(
        reservation.status,
        ReservationStatus.COMPLETED,
      );

      const transition = await this.db.run(sql`
        UPDATE reservations
        SET status = 'completed',
            completed_at = ${now},
            updated_at = ${now}
        WHERE id = ${id}${this.tenantScope(restaurantId)}
          AND status = ${reservation.status}
      `);

      if (getMutationChanges(transition) !== 1) {
        return (await this.getReservationById(id)) as ReservationResponse;
      }

      // 釋放桌位
      if (reservation.tableId && reservation.seatedAt) {
        await this.releaseSeatedTable(
          reservation.tableId,
          reservation.restaurantId,
          new Date(reservation.seatedAt),
        );
      }

      return this.getReservationById(id) as Promise<ReservationResponse>;
    } catch (error) {
      console.error("Error completing reservation:", error);
      throw error;
    }
  }

  /**
   * 取消訂位
   */
  async cancelReservation(
    id: string,
    reason?: string,
    restaurantId?: string,
  ): Promise<ReservationResponse> {
    try {
      const now = Date.now();
      const reservation = await this.requireReservation(id, restaurantId);

      const cancellation = await this.db.run(sql`
        UPDATE reservations
        SET status = 'cancelled',
            cancelled_at = ${now},
            notes = COALESCE(notes || ' ', '') || ${`取消原因: ${reason || "顧客取消"}`},
            updated_at = ${now}
        WHERE id = ${id}${this.tenantScope(restaurantId)}
          AND status IN ('pending', 'confirmed')
      `);

      // 這次呼叫沒有真的發生轉換 — 不是重播（已經是終態），就是併發競賽輸
      // 的那一邊。兩種情況都不能再釋放一次容量。回傳重新讀取的狀態而不是動
      // 作前的快照：輸家讀到的 pending 在贏家寫入後就已經過期了。
      if ((cancellation.meta?.changes ?? 0) !== 1) {
        return (await this.getReservationById(id)) as ReservationResponse;
      }

      // 釋放時段容量
      await this.decrementSlotUsage(
        reservation.restaurantId,
        reservation.reservationDate,
        reservation.reservationTime,
        reservation.partySize,
      );

      const updated = await this.getReservationById(id);
      if (updated) {
        await this.dispatchReservationNotification(
          "cancelled",
          updated,
          reason,
        );
      }

      return updated as ReservationResponse;
    } catch (error) {
      console.error("Error cancelling reservation:", error);
      throw error;
    }
  }

  /**
   * 標記 No Show
   */
  async markNoShow(
    id: string,
    restaurantId?: string,
  ): Promise<ReservationResponse> {
    try {
      const now = Date.now();
      const reservation = await this.requireReservation(id, restaurantId);

      // 只從仍佔用容量的狀態轉出，且用受影響列數判斷這次是否真的轉換了。
      // 重放會匹配到零列，於是直接回傳現況而不再釋放一次容量。
      const transition = await this.db.run(sql`
        UPDATE reservations
        SET status = 'no_show',
            no_show_at = ${now},
            updated_at = ${now}
        WHERE id = ${id}${this.tenantScope(restaurantId)}
          AND status IN ('pending', 'confirmed', 'arrived')
      `);

      // 這次呼叫沒有真的發生轉換 — 不是重播（已經是終態），就是併發競賽輸
      // 的那一邊。兩種情況都不能再釋放一次容量。回傳重新讀取的狀態而不是動
      // 作前的快照：輸家讀到的 pending 在贏家寫入後就已經過期了。
      if (getMutationChanges(transition) !== 1) {
        return (await this.getReservationById(id)) as ReservationResponse;
      }

      // 釋放時段容量
      await this.decrementSlotUsage(
        reservation.restaurantId,
        reservation.reservationDate,
        reservation.reservationTime,
        reservation.partySize,
      );

      const updated = await this.getReservationById(id);
      if (updated) {
        await this.dispatchReservationNotification("no_show", updated);
      }

      return updated as ReservationResponse;
    } catch (error) {
      console.error("Error marking no show:", error);
      throw error;
    }
  }

  // ==========================================
  // 時段容量管理 (Slot Management)
  // ==========================================

  /**
   * 建立時段
   */
  async createSlot(data: CreateSlotRequest): Promise<ReservationSlot> {
    try {
      const id = this.generateUUID();
      const now = Date.now();

      await this.db.run(sql`
        INSERT INTO reservation_slots (
          id, restaurant_id, date, time_slot, max_capacity, max_tables,
          current_reservations, current_capacity, is_available, created_at, updated_at
        ) VALUES (
          ${id}, ${data.restaurantId}, ${data.date}, ${data.timeSlot},
          ${data.maxCapacity}, ${data.maxTables}, 0, 0,
          ${data.isAvailable !== false ? 1 : 0}, ${now}, ${now}
        )
      `);

      return this.getSlotById(id) as Promise<ReservationSlot>;
    } catch (error) {
      console.error("Error creating slot:", error);
      throw error;
    }
  }

  /**
   * 批次建立時段
   */
  async batchCreateSlots(data: BatchCreateSlotsRequest): Promise<number> {
    if (!slotBatchSchema.safeParse(data).success) {
      throw badRequest("預約時段參數格式不正確");
    }
    const start = Date.parse(data.startDate);
    const days = (Date.parse(data.endDate) - start) / 86400000 + 1;
    if (days < 1 || days > 366) {
      throw badRequest("預約日期範圍須為 1 至 366 天");
    }
    const times = [...new Set(data.timeSlots)];
    if (days * times.length > MAX_BATCH_SLOTS) {
      throw badRequest(`每批最多建立 ${MAX_BATCH_SLOTS} 個預約時段`);
    }
    try {
      const dates = Array.from({ length: days }, (_, i) =>
        new Date(start + i * 86400000).toISOString().slice(0, 10),
      );
      const slots = reservationSlots;
      const columns = [
        slots.id,
        slots.restaurantId,
        slots.date,
        slots.timeSlot,
        slots.maxCapacity,
        slots.maxTables,
        slots.createdAt,
        slots.updatedAt,
      ];
      const unique = [slots.restaurantId, slots.date, slots.timeSlot];
      // SQLite INSERT and ON CONFLICT require unqualified column names.
      const names = (fields: typeof columns) =>
        sql.join(
          fields.map((field) => sql.identifier(field.name)),
          sql`, `,
        );
      const now = Date.now();
      // Match generateUUID's 96-bit rsv_ IDs. Only the two input axes cross the wire.
      const result = await this.db.run(sql`
        INSERT INTO ${slots} (${names(columns)})
        SELECT 'rsv_' || lower(hex(randomblob(12))), ${data.restaurantId}, d.value, t.value,
               ${data.maxCapacity}, ${data.maxTables}, ${now}, ${now}
        FROM json_each(${JSON.stringify(dates)}) d CROSS JOIN json_each(${JSON.stringify(times)}) t WHERE true
        ON CONFLICT(${names(unique)}) DO NOTHING
      `);
      return result.meta.changes;
    } catch (error) {
      console.error("Error batch creating slots:", error);
      throw error;
    }
  }

  /**
   * 查詢可用時段
   */
  async getAvailableSlots(
    request: AvailabilityRequest,
  ): Promise<AvailabilityResponse> {
    try {
      const { restaurantId, date, partySize } = request;

      // 查詢該日所有時段
      const slots = (await this.db.all(sql`
        SELECT * FROM reservation_slots
        WHERE restaurant_id = ${restaurantId}
          AND date = ${date}
          AND is_available = 1
        ORDER BY time_slot ASC
      `)) as Array<{
        time_slot: string;
        max_capacity: number;
        current_capacity: number;
        max_tables: number;
        current_reservations: number;
      }>;

      const availability: TimeSlotAvailability[] = [];
      const offsetMinutes =
        await this.businessTimezone.offsetMinutes(restaurantId);
      const now = Date.now();

      for (const slot of slots) {
        if (localToMs(date, slot.time_slot, offsetMinutes) < now) continue;

        const remainingCapacity = slot.max_capacity - slot.current_capacity;
        const remainingTables = slot.max_tables - slot.current_reservations;
        const canAccommodate =
          remainingCapacity >= partySize && remainingTables > 0;

        availability.push({
          time: slot.time_slot,
          available: canAccommodate,
          remainingCapacity,
          remainingTables,
          occupancyRate: slot.current_capacity / slot.max_capacity,
          reason: canAccommodate
            ? undefined
            : remainingTables === 0
              ? "桌位已滿"
              : "容量不足",
        });
      }

      return {
        date,
        partySize,
        slots: availability,
      };
    } catch (error) {
      console.error("Error getting available slots:", error);
      throw error;
    }
  }

  // ==========================================
  // 智能桌位分配演算法 (Table Assignment Algorithm)
  // ==========================================

  /**
   * 智能桌位分配
   */
  async assignTable(
    request: ReservationTableAssignmentRequest,
  ): Promise<TableAssignmentResult | null> {
    const [best] = await this.rankTables(request);
    return best ?? null;
  }

  /** Tables that can take the booking, best first. */
  private async rankTables(
    request: ReservationTableAssignmentRequest,
  ): Promise<TableAssignmentResult[]> {
    try {
      const {
        restaurantId,
        partySize,
        reservationDate,
        reservationTime,
        durationMinutes = DEFAULT_RESERVATION_DURATION_MINUTES,
        specialRequests,
      } = request;
      const window =
        reservationDate && timeToMinutes(reservationTime) !== null
          ? { date: reservationDate, time: reservationTime! }
          : null;
      // Who is sitting there now only matters for a window that starts before
      // they can be expected to leave; a later booking ignores it.
      const needsFreeNow =
        !window ||
        localToMs(
          window.date,
          window.time,
          await this.businessTimezone.offsetMinutes(restaurantId),
        ) <
          Date.now() + DEFAULT_TABLE_OCCUPANCY_MS;

      // 1. 查詢可用桌位
      const availableTables = (await this.db.all(sql`
        SELECT
          ${tables.id} as id,
          ${tables.number} as number,
          ${tables.capacity} as capacity,
          ${tables.features} as features,
          COALESCE(
            (
              SELECT COUNT(*)
              FROM ${orders}
              WHERE ${orders.tableId} = ${tables.id}
                AND ${orders.restaurantId} = ${tables.restaurantId}
                AND ${orders.createdAt} >= unixepoch('now','start of day') * 1000
                AND ${orders.createdAt} < unixepoch('now','start of day','+1 day') * 1000
            ),
            0
          ) as turnover_count
        FROM ${tables}
        WHERE ${tables.restaurantId} = ${restaurantId}
          AND ${tables.isActive} = 1
          AND ${tables.isReservable} = 1
          ${needsFreeNow ? sql`AND ${tables.isOccupied} = 0` : sql``}
          AND ${tables.capacity} >= ${partySize}
          ${
            window
              ? sql`AND ${tableIsFree(
                  restaurantId,
                  sql`${tables.id}`,
                  window.date,
                  window.time,
                  durationMinutes,
                  request.excludeReservationId,
                )}`
              : sql``
          }
      `)) as Array<{
        id: string;
        number: string;
        capacity: number;
        features?: string;
        turnover_count?: number;
      }>;

      // 2. 計算每個桌位的評分
      const scoredTables = availableTables.map((table) => {
        let score = 0;

        // 容量匹配度 (40%)
        const capacityDiff = Math.abs(table.capacity - partySize);
        const capacityScore = Math.max(0, 100 - capacityDiff * 10);
        score += capacityScore * 0.4;

        // 空間利用率 (30%)
        const utilizationScore = (partySize / table.capacity) * 100;
        score += utilizationScore * 0.3;

        // 特殊需求匹配 (20%)
        let specialRequestScore = 0;
        if (specialRequests) {
          const features = table.features ? JSON.parse(table.features) : {};

          if (specialRequests.includes("靠窗") && features.hasView)
            specialRequestScore = 100;
          if (specialRequests.includes("無障礙") && features.isAccessible)
            specialRequestScore = 100;
          if (specialRequests.includes("安靜") && features.isQuietZone)
            specialRequestScore = 100;
        }
        score += specialRequestScore * 0.2;

        // 翻桌次數平衡 (10%)
        const turnoverScore = Math.max(
          0,
          100 - (table.turnover_count || 0) * 5,
        );
        score += turnoverScore * 0.1;

        return {
          table,
          score,
          reason: `容量匹配${capacityScore.toFixed(0)}% | 利用率${utilizationScore.toFixed(0)}% | 特殊需求${specialRequestScore}% | 翻桌平衡${turnoverScore.toFixed(0)}%`,
        };
      });

      // 3. 依分數排序
      scoredTables.sort((a, b) => b.score - a.score);

      return scoredTables.map(({ table, score, reason }) => ({
        tableId: typeof table.id === "string" ? parseInt(table.id) : table.id,
        tableNumber: table.number,
        confidence: score / 100,
        reason,
      }));
    } catch (error) {
      console.error("Error assigning table:", error);
      throw error;
    }
  }

  // ==========================================
  // 統計與分析 (Statistics)
  // ==========================================

  /**
   * 取得訂位統計
   */
  async getReservationStats(
    restaurantId: string,
    date?: string,
  ): Promise<ReservationStats> {
    try {
      const conditions: SQL[] = [
        sql`${reservations.restaurantId} = ${restaurantId}`,
      ];
      if (date) conditions.push(sql`${reservations.reservationDate} = ${date}`);
      const whereExpr = sql.join(conditions, sql` AND `);

      const result = await this.db.get<{
        total_reservations: number;
        pending_count: number;
        confirmed_count: number;
        completed_count: number;
        no_show_count: number;
        cancelled_count: number;
        total_guests: number;
        no_show_rate: number;
        avg_party_size: number;
      }>(sql`
        SELECT
          COUNT(*) as total_reservations,
          SUM(CASE WHEN ${reservations.status} = 'pending' THEN 1 ELSE 0 END) as pending_count,
          SUM(CASE WHEN ${reservations.status} = 'confirmed' THEN 1 ELSE 0 END) as confirmed_count,
          SUM(CASE WHEN ${reservations.status} = 'completed' THEN 1 ELSE 0 END) as completed_count,
          SUM(CASE WHEN ${reservations.status} = 'no_show' THEN 1 ELSE 0 END) as no_show_count,
          SUM(CASE WHEN ${reservations.status} = 'cancelled' THEN 1 ELSE 0 END) as cancelled_count,
          SUM(${reservations.partySize}) as total_guests,
          ROUND(CAST(SUM(CASE WHEN ${reservations.status} = 'no_show' THEN 1 ELSE 0 END) AS REAL) / NULLIF(COUNT(*), 0) * 100, 2) as no_show_rate,
          ROUND(CAST(SUM(${reservations.partySize}) AS REAL) / NULLIF(COUNT(*), 0), 2) as avg_party_size
        FROM ${reservations}
        WHERE ${whereExpr}
      `);

      return {
        restaurantId,
        date,
        totalReservations: result?.total_reservations || 0,
        pendingCount: result?.pending_count || 0,
        confirmedCount: result?.confirmed_count || 0,
        completedCount: result?.completed_count || 0,
        noShowCount: result?.no_show_count || 0,
        cancelledCount: result?.cancelled_count || 0,
        totalGuests: result?.total_guests || 0,
        noShowRate: result?.no_show_rate || 0,
        averagePartySize: result?.avg_party_size || 0,
      };
    } catch (error) {
      console.error("Error getting reservation stats:", error);
      throw error;
    }
  }

  // ==========================================
  // 輔助方法 (Helper Methods)
  // ==========================================

  private async dispatchReservationNotification(
    type: ReservationNotificationType,
    reservation: ReservationResponse,
    reason?: string,
  ): Promise<void> {
    try {
      await this.reservationNotifier.send({
        type,
        reservationId: reservation.id,
        reservation,
        reason,
      });
    } catch (error) {
      console.error("Reservation notification dispatch failed:", error);
    }
  }

  /**
   * 驗證訂位資料
   */
  private validateReservationData(
    data: CreateReservationRequest,
    offsetMinutes: number,
  ): void {
    if (!data.customerName || data.customerName.trim().length === 0) {
      throw badRequest("顧客姓名為必填", "CUSTOMER_NAME_REQUIRED");
    }

    if (!data.customerPhone || !/^\+[1-9]\d{6,14}$/.test(data.customerPhone)) {
      throw badRequest("請提供有效的手機號碼", "INVALID_PHONE_FORMAT");
    }

    if (data.partySize < 1 || data.partySize > 20) {
      throw badRequest("用餐人數必須在 1-20 人之間", "INVALID_PARTY_SIZE");
    }

    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(data.reservationDate)) {
      throw badRequest(
        "日期格式錯誤，應為 YYYY-MM-DD",
        "INVALID_RESERVATION_DATE",
      );
    }

    const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
    if (!timeRegex.test(data.reservationTime)) {
      throw badRequest("時間格式錯誤，應為 HH:MM", "INVALID_RESERVATION_TIME");
    }

    // 檢查是否訂位過去的時間
    if (
      localToMs(data.reservationDate, data.reservationTime, offsetMinutes) <
      Date.now()
    ) {
      throw badRequest("無法訂位過去的時間", "RESERVATION_TIME_PAST");
    }
  }

  /**
   * Resolve the minimum public-facing restaurant record before creating a
   * reservation. This intentionally returns no details for inactive,
   * unavailable, or deleted restaurants so guest callers cannot enumerate
   * their operational state.
   */
  async getPublicReservationRestaurant(
    restaurantId: string,
  ): Promise<{ id: string; isDemo: boolean } | null> {
    const [restaurant] = await this.db
      .select({ id: restaurants.id, isDemo: restaurants.isDemo })
      .from(restaurants)
      .where(
        and(
          eq(restaurants.id, restaurantId),
          eq(restaurants.isActive, true),
          eq(restaurants.isAvailable, true),
          isNull(restaurants.deletedAt),
        ),
      )
      .limit(1);

    return restaurant ?? null;
  }

  /**
   * 檢查時段可用性
   */
  private async checkSlotAvailability(
    restaurantId: string,
    date: string,
    timeSlot: string,
    partySize: number,
  ): Promise<{
    available: boolean;
    reason?: string;
    code?: string;
    missing?: boolean;
  }> {
    try {
      const slot = (await this.db.get(sql`
        SELECT * FROM reservation_slots
        WHERE restaurant_id = ${restaurantId}
          AND date = ${date}
          AND time_slot = ${timeSlot}
      `)) as
        | {
            is_available: number;
            block_reason?: string | null;
            max_capacity: number;
            current_capacity: number;
            max_tables: number;
            current_reservations: number;
          }
        | undefined;

      if (!slot) {
        return {
          available: false,
          reason: "時段不存在",
          code: "SLOT_NOT_FOUND",
          missing: true,
        };
      }

      if (!slot.is_available) {
        return {
          available: false,
          reason: slot.block_reason || "時段已關閉",
          code: "SLOT_CLOSED",
        };
      }

      const remainingCapacity = slot.max_capacity - slot.current_capacity;
      const remainingTables = slot.max_tables - slot.current_reservations;

      if (remainingTables === 0) {
        return { available: false, reason: "桌位已滿", code: "SLOT_FULL" };
      }

      if (remainingCapacity < partySize) {
        return { available: false, reason: "容量不足", code: "SLOT_FULL" };
      }

      return { available: true };
    } catch (error) {
      console.error("Error checking slot availability:", error);
      throw error;
    }
  }

  /**
   * 原子扣減時段容量。
   *
   * 上限檢查寫在 WHERE 裡，所以「檢查」與「扣減」是同一次 UPDATE：兩個併發
   * 請求不可能都通過。回傳 false 代表這次沒搶到位子（額滿或時段關閉），
   * 呼叫端必須據此中止，而不是繼續建立訂位。
   */
  private async claimSlotCapacity(
    restaurantId: string,
    date: string,
    timeSlot: string,
    partySize: number,
  ): Promise<boolean> {
    const result = await this.db.run(sql`
      UPDATE reservation_slots
      SET current_reservations = current_reservations + 1,
          current_capacity = current_capacity + ${partySize},
          updated_at = ${Date.now()}
      WHERE restaurant_id = ${restaurantId}
        AND date = ${date}
        AND time_slot = ${timeSlot}
        AND is_available = 1
        AND current_capacity + ${partySize} <= max_capacity
        AND current_reservations < max_tables
    `);
    return getMutationChanges(result) > 0;
  }

  /**
   * 歸還時段容量（claimSlotCapacity 的補償操作）。
   *
   * 用 MAX(0, ...) 夾住下界：補償路徑寧可少扣也不要把計數器扣成負數，
   * 負數會讓後續的上限檢查失效。
   */
  private async releaseSlotCapacity(
    restaurantId: string,
    date: string,
    timeSlot: string,
    partySize: number,
  ): Promise<void> {
    try {
      await this.db.run(sql`
        UPDATE reservation_slots
        SET current_reservations = MAX(0, current_reservations - 1),
            current_capacity = MAX(0, current_capacity - ${partySize}),
            updated_at = ${Date.now()}
        WHERE restaurant_id = ${restaurantId}
          AND date = ${date}
          AND time_slot = ${timeSlot}
      `);
    } catch (error) {
      console.error("Error releasing slot capacity:", error);
    }
  }

  /**
   * 減少時段使用量
   */
  private async decrementSlotUsage(
    restaurantId: string,
    date: string,
    timeSlot: string,
    partySize: number,
  ): Promise<void> {
    try {
      await this.db.run(sql`
        UPDATE reservation_slots
        SET current_reservations = MAX(0, current_reservations - 1),
            current_capacity = MAX(0, current_capacity - ${partySize}),
            updated_at = ${Date.now()}
        WHERE restaurant_id = ${restaurantId}
          AND date = ${date}
          AND time_slot = ${timeSlot}
      `);
    } catch (error) {
      console.error("Error decrementing slot usage:", error);
    }
  }

  private async occupyTable(
    tableId: number,
    restaurantId: string,
    occupiedAt: Date,
  ): Promise<void> {
    await this.db
      .update(tables)
      .set({
        isOccupied: true,
        occupiedAt,
        estimatedFreeAt: new Date(
          occupiedAt.getTime() + DEFAULT_TABLE_OCCUPANCY_MS,
        ),
        updatedAt: new Date(),
      })
      .where(
        and(eq(tables.id, tableId), eq(tables.restaurantId, restaurantId)),
      );
  }

  /**
   * Free the table only while it still holds this reservation's seating: the
   * occupancy stamp is the one markSeated wrote and no order has taken it over.
   */
  private async releaseSeatedTable(
    tableId: number,
    restaurantId: string,
    seatedAt: Date,
  ): Promise<void> {
    await this.db
      .update(tables)
      .set({
        isOccupied: false,
        occupiedAt: null,
        estimatedFreeAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(tables.id, tableId),
          eq(tables.restaurantId, restaurantId),
          eq(tables.occupiedAt, seatedAt),
          isNull(tables.currentOrderId),
        ),
      );
  }

  /**
   * 生成確認碼（6位數字）
   */
  private generateConfirmationCode(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  }

  /**
   * 生成 UUID
   */
  private generateUUID(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    return (
      "rsv_" +
      Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
    );
  }

  /**
   * 格式化訂位回應
   */
  private formatReservationResponse(
    data: ReservationDbRow,
  ): ReservationResponse {
    return {
      id: data.id,
      restaurantId: data.restaurant_id,
      customerId: nullToUndefined(data.customer_id),
      customerName: data.customer_name,
      customerPhone: data.customer_phone,
      customerEmail: nullToUndefined(data.customer_email),
      partySize: data.party_size,
      reservationDate: data.reservation_date,
      reservationTime: data.reservation_time,
      durationMinutes: data.duration_minutes,
      tableId: nullToUndefined(data.table_id),
      specialRequests: nullToUndefined(data.special_requests),
      status: data.status,
      confirmationCode: data.confirmation_code ?? "",
      notes: nullToUndefined(data.notes),
      createdAt: data.created_at,
      confirmedAt: nullToUndefined(data.confirmed_at),
      remindedAt: nullToUndefined(data.reminded_at),
      arrivedAt: nullToUndefined(data.arrived_at),
      seatedAt: nullToUndefined(data.seated_at),
      completedAt: nullToUndefined(data.completed_at),
      cancelledAt: nullToUndefined(data.cancelled_at),
      noShowAt: nullToUndefined(data.no_show_at),
      updatedAt: data.updated_at,
      table: data.table ? JSON.parse(data.table) : undefined,
      customer: data.customer ? JSON.parse(data.customer) : undefined,
    };
  }

  /**
   * 根據 ID 查詢時段
   */
  private async getSlotById(id: string): Promise<ReservationSlot | null> {
    try {
      const result = (await this.db.get(sql`
        SELECT * FROM reservation_slots WHERE id = ${id}
      `)) as
        | {
            id: string;
            restaurant_id: string;
            date: string;
            time_slot: string;
            max_capacity: number;
            max_tables: number;
            current_reservations: number;
            current_capacity: number;
            is_available: number;
            block_reason?: string | null;
            created_at: number;
            updated_at: number;
          }
        | undefined;

      if (!result) return null;

      return {
        id: result.id,
        restaurantId: result.restaurant_id,
        date: result.date,
        timeSlot: result.time_slot,
        maxCapacity: result.max_capacity,
        maxTables: result.max_tables,
        currentReservations: result.current_reservations,
        currentCapacity: result.current_capacity,
        isAvailable: result.is_available === 1,
        blockReason: result.block_reason ?? undefined,
        createdAt: result.created_at,
        updatedAt: result.updated_at,
      };
    } catch (error) {
      console.error("Error getting slot:", error);
      return null;
    }
  }
}
