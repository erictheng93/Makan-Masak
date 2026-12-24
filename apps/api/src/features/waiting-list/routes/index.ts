/**
 * Waiting List Routes
 * API routes for waiting list/queue management system
 */

import { Hono, type Context } from "hono";
import {
  authMiddleware,
  optionalAuth,
  optionalCanonicalCustomerAuthMiddleware,
  requireRole,
} from "../../../middleware/auth";
import {
  issueWaitingTicketToken,
  requireWaitingTicketAccess,
  requireVerifiedWaitingPhone,
  requireWaitingRestaurantScope,
} from "../../../shared/services/waiting-ticket-access";
import { moduleGate } from "../../../middleware/moduleGate";
import { resolveRestaurantIdFromJsonBody } from "../../../shared/utils/request-restaurant";
import { WaitingListService } from "@makanmasak/database";
import type { Env } from "../../../types/env";
import type { AuthUser } from "../../../middleware/auth";
import {
  WaitingStatus,
  type JoinWaitingListRequest,
  type WaitingListFilters,
  type CallWaitingRequest,
} from "@makanmasak/shared-types";
import {
  notFound,
  forbidden,
  badRequest,
  conflict,
  ApiError,
} from "../../../shared/utils/api-error";
import { ephemeralStore } from "../../../shared/utils/ephemeral-store";
import { strictRateLimit } from "../../../middleware/rateLimit";

const app = new Hono<{ Bindings: Env; Variables: { user: AuthUser } }>();

/** Fetch entry and verify the user has access to its restaurant. */
async function requireEntryAccess(
  service: WaitingListService,
  id: string,
  user: AuthUser,
) {
  const entry = await service.getWaitingListEntryById(id);
  if (!entry) throw notFound("找不到此候位記錄");
  if (user.role !== 0 && entry.restaurantId !== user.restaurantId!.toString()) {
    throw forbidden("無權限操作此候位");
  }
  return entry;
}

async function waitUntilBackgroundTasks(
  c: { executionCtx?: { waitUntil?(promise: Promise<unknown>): void } },
  service: WaitingListService,
): Promise<void> {
  const tasks = service.drainBackgroundTasks();
  if (tasks.length === 0) return;
  const drained = Promise.allSettled(tasks).then(() => undefined);
  if (c.executionCtx?.waitUntil) {
    c.executionCtx.waitUntil(drained);
    return;
  }
  await drained;
}

/**
 * Every join can send a billable SMS to whatever number the caller typed. The
 * join itself is limited per address, generously because a shop's Wi-Fi puts
 * many diners behind one. The SMS budgets only suppress the message: refusing
 * the join would let anyone lock a stranger's number out of every queue.
 */
const JOIN_IP_BUDGET = { limit: 20, windowSeconds: 60 * 60 };
const SMS_PHONE_BUDGET = { limit: 5, windowSeconds: 24 * 60 * 60 };
const SMS_RESTAURANT_BUDGET = { limit: 500, windowSeconds: 24 * 60 * 60 };

/** Seconds until the budget renews when it is spent, otherwise null. */
async function spendBudget(
  env: Env,
  key: string,
  budget: { limit: number; windowSeconds: number },
): Promise<number | null> {
  const now = Date.now();
  const windowMs = budget.windowSeconds * 1000;
  const count = await ephemeralStore(env).increment(
    `${key}:${Math.floor(now / windowMs)}`,
    { limit: budget.limit, expirationTtl: budget.windowSeconds },
  );
  return count === null
    ? Math.ceil((windowMs - (now % windowMs)) / 1000)
    : null;
}

/** One IPv6 subscriber holds a whole /64, so count that rather than an address. */
function addressKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const after = tail ? tail.split(":").length : 0;
    while (groups.length + after < 8) groups.push("0");
  }
  return groups
    .slice(0, 4)
    .map((group) => group.toLowerCase().replace(/^0+(?=.)/, ""))
    .join(":");
}

async function enforceJoinLimit(
  c: Context<{ Bindings: Env; Variables: { user: AuthUser } }>,
  restaurantId: string,
): Promise<void> {
  // Staff add walk-ins through this route from one address.
  const user = c.get("user");
  const isStaff =
    !!user &&
    [0, 1, 3, 4].includes(user.role) &&
    (user.role === 0 || String(user.restaurantId) === restaurantId);
  const ip = c.req.header("CF-Connecting-IP");
  if (!ip || isStaff) return;

  const retryAfter = await spendBudget(
    c.env,
    `waiting_join_ip:${addressKey(ip)}`,
    JOIN_IP_BUDGET,
  );
  if (retryAfter !== null) {
    c.header("Retry-After", String(retryAfter));
    throw new ApiError(
      "WAITING_LIST_RATE_LIMITED",
      "Too many waiting list requests. Please try again later.",
      429,
      { retryAfter },
    );
  }
}

async function mayTextJoiner(
  env: Env,
  body: JoinWaitingListRequest,
): Promise<boolean> {
  // The phone budget spans restaurants. Hashed: keys must not hold numbers.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(String(body.customerPhone).replace(/[-\s]/g, "")),
  );
  const phoneHash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  // Phone first, so a spent number does not use up the restaurant's budget.
  return (
    (await spendBudget(
      env,
      `waiting_sms_phone:${phoneHash}`,
      SMS_PHONE_BUDGET,
    )) === null &&
    (await spendBudget(
      env,
      `waiting_sms_shop:${body.restaurantId}`,
      SMS_RESTAURANT_BUDGET,
    )) === null
  );
}

/**
 * POST /waiting-list
 * 加入候位列表
 */
// Joining and the queue snapshot shown before joining need the `reservations`
// module; a shop without it has no screen to call the ticket. Lookup, history,
// read, cancel and confirm stay open so an existing ticket is never stranded.
app.post(
  "/",
  optionalCanonicalCustomerAuthMiddleware,
  moduleGate("reservations", resolveRestaurantIdFromJsonBody),
  // After the gate, which would otherwise check a staff caller's own shop.
  optionalAuth,
  async (c) => {
    const body = await c.req.json<JoinWaitingListRequest>();
    const customer = c.get("customer");
    const service = new WaitingListService(c.env.DB, c.env);

    // 驗證必填欄位
    if (
      !body.restaurantId ||
      !body.customerName ||
      !body.customerPhone ||
      !body.partySize
    ) {
      throw badRequest("缺少必填欄位");
    }

    requireWaitingRestaurantScope(c.env, body.restaurantId);
    await enforceJoinLimit(c, body.restaurantId);
    const entry = await service.joinWaitingList(
      { ...body, customerId: customer?.id },
      { maySendSms: () => mayTextJoiner(c.env, body) },
    );
    if (entry.alreadyJoined) await requireWaitingTicketAccess(c, entry);
    await waitUntilBackgroundTasks(c, service);

    return c.json(
      {
        success: true,
        data: { ...entry, waitingToken: issueWaitingTicketToken(c.env, entry) },
        message: `已加入候位，號碼 ${entry.queueDisplay}`,
      },
      201,
    );
  },
);

/**
 * GET /waiting-list/lookup?restaurantId=&phone=
 * Recover an active ticket after canonical customer phone verification.
 *     僅回 status in (waiting | called | confirmed) 的票；終態票一律
 *     視為「無 active 票」回 404，避免洩漏歷史。
 *
 * IMPORTANT: must be registered BEFORE GET /:id, otherwise Hono routes
 * `/lookup` to the parametric handler with id="lookup".
 */
app.get(
  "/lookup",
  optionalCanonicalCustomerAuthMiddleware,
  strictRateLimit,
  async (c) => {
    const restaurantId = c.req.query("restaurantId");
    const phoneRaw = c.req.query("phone");

    if (!restaurantId) {
      throw badRequest("缺少 restaurantId 參數", "MISSING_RESTAURANT_ID");
    }
    if (!phoneRaw) {
      throw badRequest("缺少 phone 參數", "MISSING_PHONE");
    }

    // 與 service 層 validateWaitingListData 一致的台灣手機格式
    const phone = phoneRaw.replace(/[-\s]/g, "");
    if (!/^09\d{8}$/.test(phone)) {
      throw badRequest("電話格式錯誤", "INVALID_PHONE_FORMAT");
    }

    requireWaitingRestaurantScope(c.env, restaurantId);
    await requireVerifiedWaitingPhone(c, phone);
    const service = new WaitingListService(c.env.DB, c.env);
    const entry = await service.findActiveTicketByPhone(restaurantId, phone);

    if (!entry) {
      throw notFound("當日無 active 候位記錄", "NO_ACTIVE_TICKET");
    }

    return c.json({
      success: true,
      data: { ...entry, waitingToken: issueWaitingTicketToken(c.env, entry) },
    });
  },
);

/**
 * GET /waiting-list/history?restaurantId=&phone=&limit=
 * History requires a canonical customer with verified ownership of the phone.
 */
app.get(
  "/history",
  optionalCanonicalCustomerAuthMiddleware,
  strictRateLimit,
  async (c) => {
    const restaurantId = c.req.query("restaurantId");
    const phoneRaw = c.req.query("phone");
    const limit = Number.parseInt(c.req.query("limit") || "20", 10);

    if (!restaurantId) {
      throw badRequest("缺少 restaurantId 參數", "MISSING_RESTAURANT_ID");
    }
    if (!phoneRaw) {
      throw badRequest("缺少 phone 參數", "MISSING_PHONE");
    }

    const phone = phoneRaw.replace(/[-\s]/g, "");
    if (!/^09\d{8}$/.test(phone)) {
      throw badRequest("電話格式錯誤", "INVALID_PHONE_FORMAT");
    }

    requireWaitingRestaurantScope(c.env, restaurantId);
    await requireVerifiedWaitingPhone(c, phone);
    const service = new WaitingListService(c.env.DB, c.env);
    const history = await service.listWaitingListHistoryByPhone(
      restaurantId,
      phone,
      Number.isFinite(limit) ? limit : 20,
    );

    return c.json({
      success: true,
      data: history.map((entry) => ({
        ...entry,
        waitingToken: issueWaitingTicketToken(c.env, entry),
      })),
    });
  },
);

/**
 * GET /waiting-list/:id
 * 查詢候位記錄詳情
 */
app.get(
  "/:id",
  optionalCanonicalCustomerAuthMiddleware,
  optionalAuth,
  async (c) => {
    const id = c.req.param("id");
    if (!id) throw badRequest("Missing id parameter", "MISSING_PARAM");
    const service = new WaitingListService(c.env.DB, c.env);

    const entry = await service.getWaitingListEntryById(id);

    if (!entry) {
      throw notFound("找不到此候位記錄");
    }

    await requireWaitingTicketAccess(c, entry);
    return c.json({
      success: true,
      data: entry,
    });
  },
);

/**
 * GET /waiting-list/queue-status/:restaurantId
 * 查詢餐廳候位狀態
 */
app.get(
  "/queue-status/:restaurantId",
  moduleGate("reservations", (c) => c.req.param("restaurantId")),
  async (c) => {
    const restaurantId = c.req.param("restaurantId") ?? "";
    const service = new WaitingListService(c.env.DB, c.env);

    const status = await service.getQueueStatus(restaurantId);

    return c.json({
      success: true,
      data: status,
    });
  },
);

/**
 * GET /waiting-list/estimate-wait/:restaurantId
 * 估算等待時間（公開）
 */
app.get(
  "/estimate-wait/:restaurantId",
  moduleGate("reservations", (c) => c.req.param("restaurantId")),
  async (c) => {
    const restaurantId = c.req.param("restaurantId") ?? "";
    const partySize = parseInt(c.req.query("partySize") || "2");
    const service = new WaitingListService(c.env.DB, c.env);

    const estimate = await service.estimateWaitTime({
      restaurantId,
      partySize,
    });

    return c.json({
      success: true,
      data: estimate,
    });
  },
);

/**
 * DELETE /waiting-list/:id
 * Cancel with the guest capability, canonical ownership, or scoped staff auth.
 */
app.delete(
  "/:id",
  optionalCanonicalCustomerAuthMiddleware,
  optionalAuth,
  async (c) => {
    const id = c.req.param("id");
    if (!id) throw badRequest("Missing id parameter", "MISSING_PARAM");
    const service = new WaitingListService(c.env.DB, c.env);

    // Establish ownership before mutating the ticket.
    const entry = await service.getWaitingListEntryById(id);
    if (!entry) throw notFound("找不到此候位記錄");
    await requireWaitingTicketAccess(c, entry);

    const cancelled = await service.cancelWaiting(id);
    await waitUntilBackgroundTasks(c, service);

    return c.json({
      success: true,
      data: cancelled,
      message: "候位已取消",
    });
  },
);

/**
 * POST /waiting-list/:id/confirm
 * Confirm with the same ownership proof used for reads and cancellation.
 */
app.post(
  "/:id/confirm",
  optionalCanonicalCustomerAuthMiddleware,
  optionalAuth,
  async (c) => {
    const id = c.req.param("id");
    if (!id) throw badRequest("Missing id parameter", "MISSING_PARAM");

    const service = new WaitingListService(c.env.DB, c.env);

    const entry = await service.getWaitingListEntryById(id);
    if (!entry) {
      throw notFound("找不到此候位記錄", "ENTRY_NOT_FOUND");
    }
    await requireWaitingTicketAccess(c, entry);

    const confirmed = await service.confirmWaiting(id);
    await waitUntilBackgroundTasks(c, service);

    return c.json({
      success: true,
      data: confirmed,
      message: "已確認，請盡快入座",
    });
  },
);

app.use("/*", authMiddleware);
app.use("/*", moduleGate("reservations"));

/**
 * GET /waiting-list
 * 查詢候位列表
 */
app.get("/", requireRole([0, 1, 3, 4]), async (c) => {
  const user = c.get("user");
  const service = new WaitingListService(c.env.DB, c.env);

  // 建構過濾條件
  const filters: WaitingListFilters = {
    restaurantId:
      user.role === 0
        ? c.req.query("restaurantId")
        : user.restaurantId!.toString(),
    status: c.req.query("status") as WaitingStatus,
    customerPhone: c.req.query("phone"),
    date: c.req.query("date"),
    page: parseInt(c.req.query("page") || "1"),
    limit: parseInt(c.req.query("limit") || "50"),
  };

  const result = await service.listWaitingList(filters);

  return c.json({
    success: true,
    data: result.data,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total: result.total,
      totalPages: Math.ceil(result.total / (filters.limit || 50)),
    },
  });
});

app.get("/:id/tables", requireRole([0, 1, 3, 4]), async (c) => {
  const service = new WaitingListService(c.env.DB, c.env);
  const id = c.req.param("id");
  if (!id) throw badRequest("Missing id parameter", "MISSING_PARAM");
  const entry = await requireEntryAccess(service, id, c.get("user"));
  if (entry.status !== WaitingStatus.WAITING) {
    throw conflict("僅等待中的候位票可查詢桌位", "WAITING_TICKET_NOT_WAITING");
  }
  const tables = await service.listAvailableTables(
    entry.restaurantId,
    entry.partySize,
  );
  return c.json({
    success: true,
    data: tables.map(({ id, table_number, capacity }) => ({
      id,
      number: table_number || `T${id}`,
      capacity,
    })),
  });
});

/**
 * POST /waiting-list/:id/call
 * 叫號
 */
app.post("/:id/call", requireRole([0, 1, 3, 4]), async (c) => {
  const id = c.req.param("id");
  if (!id) throw badRequest("Missing id parameter", "MISSING_PARAM");
  const body = await c.req.json<CallWaitingRequest>();
  const service = new WaitingListService(c.env.DB, c.env);

  if (!body.tableId) {
    throw badRequest("需要指定桌位");
  }

  const user = c.get("user");
  await requireEntryAccess(service, id, user);

  const called = await service.callWaiting(id, body);
  await waitUntilBackgroundTasks(c, service);

  return c.json({
    success: true,
    data: called,
    message: "已叫號，通知已發送",
  });
});

/**
 * POST /waiting-list/:id/seat
 * 標記入座
 */
app.post("/:id/seat", requireRole([0, 1, 3, 4]), async (c) => {
  const id = c.req.param("id");
  if (!id) throw badRequest("Missing id parameter", "MISSING_PARAM");
  const service = new WaitingListService(c.env.DB, c.env);
  const user = c.get("user");
  await requireEntryAccess(service, id, user);

  const seated = await service.markSeated(id);
  await waitUntilBackgroundTasks(c, service);

  return c.json({
    success: true,
    data: seated,
    message: "已登記入座",
  });
});

/**
 * POST /waiting-list/:id/expire
 * 標記過期
 */
app.post("/:id/expire", requireRole([0, 1, 3, 4]), async (c) => {
  const id = c.req.param("id");
  if (!id) throw badRequest("Missing id parameter", "MISSING_PARAM");
  const service = new WaitingListService(c.env.DB, c.env);
  const user = c.get("user");
  await requireEntryAccess(service, id, user);

  const expired = await service.expireWaiting(id);
  await waitUntilBackgroundTasks(c, service);

  return c.json({
    success: true,
    data: expired,
    message: "已登記過期",
  });
});

/**
 * GET /waiting-list/stats/:restaurantId
 * 取得候位統計
 */
app.get("/stats/:restaurantId", requireRole([0, 1]), async (c) => {
  const restaurantId = c.req.param("restaurantId");
  if (!restaurantId)
    throw badRequest("Missing restaurantId parameter", "MISSING_PARAM");
  const date = c.req.query("date"); // YYYY-MM-DD
  const service = new WaitingListService(c.env.DB, c.env);

  // 權限檢查
  const user = c.get("user");
  if (user.role !== 0 && restaurantId !== user.restaurantId!.toString()) {
    throw forbidden("無權限查看此統計");
  }

  const stats = await service.getWaitingStats(restaurantId, date);

  return c.json({
    success: true,
    data: stats,
  });
});

/**
 * POST /waiting-list/batch-call
 * 批次叫號（自動叫下一組）
 */
app.post("/batch-call", requireRole([0, 1, 3, 4]), async (c) => {
  const { restaurantId, count = 1 } = await c.req.json<{
    restaurantId?: string;
    count?: number;
  }>();
  const user = c.get("user");

  // 權限檢查
  const targetRestaurantId =
    user.role === 0 ? restaurantId : user.restaurantId?.toString();
  if (!targetRestaurantId) {
    throw badRequest("需要指定餐廳ID");
  }

  const service = new WaitingListService(c.env.DB, c.env);
  const results = await service.batchCallNext(targetRestaurantId, count);
  await waitUntilBackgroundTasks(c, service);

  return c.json({
    success: true,
    data: results,
    message: `批次叫號完成：${results.filter((r) => r.success).length}/${results.length} 成功`,
  });
});

export default app;
