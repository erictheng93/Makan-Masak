import type { Env } from "../types/env";
import { withD1ReadRetry } from "@makanmasak/utils";
import type {
  RealtimeAuthPayload,
  RealtimeEvent,
  ConnectionAckEvent,
  HeartbeatEvent,
  ErrorEvent,
} from "@makanmasak/shared-types";
import {
  isValidRealtimeEvent,
  RealtimeEventType,
} from "@makanmasak/shared-types";
import {
  verifyWebSocketToken,
  extractTokenFromUrl,
  tokenRoomIdMatches,
} from "../utils/jwtVerifier";
import {
  formatValidationError,
  parseJsonMessage,
  validateBasicClientMessage,
} from "../utils/messageValidation";

export interface ConnectionInfo {
  id: string;
  type: "customer" | "admin" | "kitchen" | "menu";
  roomId: string;
  connectedAt: number;
  lastActivity: number;
  auth?: RealtimeAuthPayload; // 認證資訊
  metadata?: Record<string, unknown>;
}

const ROOM_INFO_STORAGE_KEY = "roomInfo";

const HEARTBEAT_REQUEST = "ping";
const HEARTBEAT_RESPONSE = "pong";
// 1008 (policy violation) is what every client in this repo already treats as
// "re-authenticate, then reconnect" — customer-app's useWebSocket maps it to
// its onAuthFailure path, and the admin/kitchen clients re-mint a token on any
// close that is not 1000/1001.
const TOKEN_EXPIRED_CLOSE_CODE = 1008;

export class RealtimeSession implements DurableObject {
  private state: DurableObjectState;
  private env: Env;
  private roomInfo: { type: string; id: string } | null = null;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    // Local dev only, see D1_READ_RETRY in package.json's dev script.
    this.env =
      env.D1_READ_RETRY === "true"
        ? { ...env, DB: withD1ReadRetry(env.DB) }
        : env;
    this.state.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(HEARTBEAT_REQUEST, HEARTBEAT_RESPONSE),
    );
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const upgradeHeader = request.headers.get("Upgrade");

    // Handle WebSocket upgrade
    if (upgradeHeader === "websocket") {
      return this.handleWebSocketUpgrade(request);
    }

    // Handle HTTP requests
    switch (url.pathname) {
      case "/broadcast":
        return this.handleBroadcast(request);
      case "/stats":
        return this.handleStats(request);
      default:
        return new Response("Not found", { status: 404 });
    }
  }

  private async handleWebSocketUpgrade(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const [, roomType, roomId] = url.pathname.split("/");

    if (!roomType || !roomId) {
      return new Response("Invalid room parameters", { status: 400 });
    }

    // 🔒 認證：提取並驗證 JWT token
    const token = extractTokenFromUrl(url);
    if (!token) {
      console.warn("WebSocket connection rejected: No token provided");
      return new Response("Unauthorized: Token required", { status: 401 });
    }

    // 驗證 token（包含黑名單檢查 - 使用專用 TOKEN_BLACKLIST 命名空間）
    const jwtSecret = this.env.REALTIME_JWT_SECRET || this.env.JWT_SECRET || "";
    if (!jwtSecret) {
      console.error("REALTIME_JWT_SECRET is not configured");
      return new Response("Server configuration error", { status: 500 });
    }

    const verification = await verifyWebSocketToken(
      token,
      jwtSecret,
      this.env.TOKEN_BLACKLIST,
    );

    if (!verification.valid) {
      console.warn(
        "WebSocket connection rejected: Invalid token",
        verification.error,
      );
      return new Response(`Unauthorized: ${verification.error}`, {
        status: 401,
      });
    }

    const authPayload = verification.payload!;

    // ========== ROOM ACCESS VALIDATION ==========

    // 1. 驗證 roomId 與 token 是否匹配
    if (!tokenRoomIdMatches(authPayload, roomId)) {
      console.warn("WebSocket connection rejected: Room ID mismatch", {
        tokenRoomId: authPayload.roomId,
        requestedRoomId: roomId,
      });
      return new Response("Forbidden: Room ID does not match token", {
        status: 403,
      });
    }

    // 2. 驗證 roomType 與 token 是否匹配
    if (authPayload.roomType !== roomType) {
      console.warn("WebSocket connection rejected: Room type mismatch", {
        tokenRoomType: authPayload.roomType,
        requestedRoomType: roomType,
      });
      return new Response("Forbidden: Room type does not match token", {
        status: 403,
      });
    }

    // 3. 驗證用戶角色與房間類型的權限匹配
    const roleRoomValidation = this.validateRoleRoomAccess(
      authPayload.role,
      roomType,
    );
    if (!roleRoomValidation.valid) {
      console.warn("WebSocket connection rejected: Role-room mismatch", {
        role: authPayload.role,
        roomType,
        reason: roleRoomValidation.error,
      });
      return new Response(`Forbidden: ${roleRoomValidation.error}`, {
        status: 403,
      });
    }

    if (authPayload.guestFlag) {
      if (roomType !== "customer" || authPayload.role !== "customer") {
        return new Response("Forbidden: Guest tokens are customer-room only", {
          status: 403,
        });
      }
    }

    // 4. 驗證餐廳訪問權限（對於staff和admin）
    if (authPayload.role !== "customer") {
      const restaurantValidation =
        await this.validateRestaurantAccess(authPayload);
      if (!restaurantValidation.valid) {
        console.warn(
          "WebSocket connection rejected: Restaurant access denied",
          {
            userId: authPayload.userId,
            restaurantId: authPayload.restaurantId,
            reason: restaurantValidation.error,
          },
        );
        return new Response(`Forbidden: ${restaurantValidation.error}`, {
          status: 403,
        });
      }
    }

    // 5. 驗證桌號/座位訪問權限（對於customer房間）
    if (roomType === "customer") {
      // Customer rooms accept guest-scoped tokens only. verifyWebSocketToken
      // pins a guestFlag payload to `order:{orderId}` or `customer:{tableId}`,
      // so requiring the flag is what binds the room to something that was
      // actually verified when the token was minted. A plain customer-role
      // token carries no such binding.
      if (!authPayload.guestFlag) {
        console.warn(
          "WebSocket connection rejected: customer room requires a guest-scoped token",
          {
            roomId,
            restaurantId: authPayload.restaurantId,
          },
        );
        return new Response(
          "Forbidden: Customer rooms require a guest-scoped token",
          { status: 403 },
        );
      }

      const tableValidation = await this.validateTableAccess(authPayload);
      if (!tableValidation.valid) {
        console.warn(
          "WebSocket connection rejected: Table/seat access denied",
          {
            tableId: authPayload.tableId,
            seatId: authPayload.seatId,
            restaurantId: authPayload.restaurantId,
            reason: tableValidation.error,
          },
        );
        return new Response(`Forbidden: ${tableValidation.error}`, {
          status: 403,
        });
      }
    }

    await this.ensureRoomInfo(roomType, roomId);

    if (this.state.getWebSockets().length >= 500) {
      return new Response("Room capacity reached", { status: 429 });
    }
    const webSocketPair = new WebSocketPair();
    const [client, server] = Object.values(webSocketPair);

    // Generate unique connection ID
    const connectionId = `${roomType}_${roomId}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const connectionInfo: ConnectionInfo = {
      id: connectionId,
      type: roomType as ConnectionInfo["type"],
      roomId: roomId,
      connectedAt: Date.now(),
      lastActivity: Date.now(),
      auth: authPayload, // 儲存認證資訊
    };

    server.serializeAttachment(connectionInfo);
    this.state.acceptWebSocket(server, [roomType, roomId]);

    // Send connection acknowledgment with auth info
    const ackEvent: ConnectionAckEvent = {
      type: RealtimeEventType.CONNECTION_ACK,
      eventId: this.generateEventId(),
      timestamp: Date.now(),
      restaurantId: authPayload.restaurantId,
      data: {
        connectionId,
        roomType: authPayload.roomType,
        roomId: authPayload.roomId,
        connectedAt: Date.now(),
        activeConnections: this.getConnectionEntries().length,
      },
    };
    this.sendEvent(server, ackEvent);

    // Successfully established authenticated connection
    // Connection acknowledged with connectionId: ${connectionId}

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const connectionInfo = this.getConnectionInfo(socket);
    if (!connectionInfo) {
      socket.close(1008, "Missing connection metadata");
      return;
    }

    if (this.isAuthExpired(connectionInfo)) {
      this.closeExpiredConnection(socket);
      return;
    }

    await this.handleMessage(socket, message, connectionInfo);
  }

  async webSocketClose(
    socket: WebSocket,
    _code: number,
    _reason: string,
    _wasClean: boolean,
  ) {
    socket.serializeAttachment(null);
  }

  async webSocketError(socket: WebSocket, error: unknown) {
    console.error("WebSocket error:", error);
    socket.serializeAttachment(null);
    socket.close(1011, "WebSocket error");
  }

  private recordActivity(socket: WebSocket, info: ConnectionInfo) {
    const now = Date.now();
    if (now - info.lastActivity < 60000) return;
    info.lastActivity = now;
    socket.serializeAttachment(info);
  }

  private async handleMessage(
    socket: WebSocket,
    data: string | ArrayBuffer,
    connectionInfo: ConnectionInfo,
  ): Promise<void> {
    try {
      if (data === HEARTBEAT_REQUEST) {
        this.recordActivity(socket, connectionInfo);
        const heartbeatEvent: HeartbeatEvent = {
          type: RealtimeEventType.HEARTBEAT,
          eventId: this.generateEventId(),
          timestamp: Date.now(),
          restaurantId: connectionInfo.auth?.restaurantId || "",
          data: {
            serverTime: Date.now(),
          },
        };
        this.sendEvent(socket, heartbeatEvent);
        return;
      }

      const parsedMessage = parseJsonMessage(data);
      const validation = validateBasicClientMessage(parsedMessage);
      if (!validation.success) {
        this.sendErrorEvent(
          socket,
          connectionInfo,
          "INVALID_MESSAGE",
          formatValidationError(validation.error),
        );
        return;
      }
      const message = validation.data;

      // Update last activity
      this.recordActivity(socket, connectionInfo);

      // Message received and validated

      switch (message.type) {
        case "ping": {
          // 心跳響應
          const heartbeatEvent: HeartbeatEvent = {
            type: RealtimeEventType.HEARTBEAT,
            eventId: this.generateEventId(),
            timestamp: Date.now(),
            restaurantId: connectionInfo.auth?.restaurantId || "",
            data: {
              serverTime: Date.now(),
            },
          };
          this.sendEvent(socket, heartbeatEvent);
          break;
        }

        case "subscribe":
          if (connectionInfo.type === "menu") {
            this.sendErrorEvent(
              socket,
              connectionInfo,
              "FORBIDDEN",
              "Menu subscriptions cannot change channels",
            );
            return;
          }
          // 訂閱特定事件類型（未來擴展）
          // Subscription processed
          break;

        case "unsubscribe":
          // 取消訂閱（未來擴展）
          // Unsubscription processed
          break;
      }
    } catch (error) {
      console.error(`Error handling message from ${connectionInfo.id}:`, error);
      this.sendErrorEvent(
        socket,
        connectionInfo,
        "MESSAGE_PARSE_ERROR",
        "Failed to parse message",
      );
    }
  }

  private async handleBroadcast(request: Request): Promise<Response> {
    try {
      const event: RealtimeEvent = await request.json();

      // 驗證事件格式
      if (!isValidRealtimeEvent(event)) {
        return Response.json(
          { success: false, error: "Invalid event format" },
          { status: 400 },
        );
      }

      // 路由事件到相關的連線
      const sentCount = this.routeEvent(event);

      // Event successfully routed to connections

      return Response.json({
        success: true,
        message: "Event broadcast",
        eventId: event.eventId,
        recipientCount: sentCount,
      });
    } catch (error) {
      console.error("Broadcast error:", error);
      return Response.json(
        { success: false, error: "Failed to broadcast event" },
        { status: 500 },
      );
    }
  }

  private async handleStats(_request: Request): Promise<Response> {
    const connections = this.getConnectionEntries();
    const roomInfo = await this.loadRoomInfo();
    const stats = {
      roomInfo,
      connectionCount: connections.length,
      connections: connections.map(([, conn]) => ({
        id: conn.id,
        type: conn.type,
        role: conn.auth?.role,
        connectedAt: new Date(conn.connectedAt).toISOString(),
        lastActivity: new Date(conn.lastActivity).toISOString(),
      })),
      uptime:
        Date.now() -
        (connections.length > 0
          ? Math.min(
              ...connections.map(([, connection]) => connection.connectedAt),
            )
          : Date.now()),
    };

    return Response.json(stats);
  }

  /**
   * 發送事件到指定的 WebSocket
   */
  private sendEvent(socket: WebSocket, event: RealtimeEvent | string): boolean {
    if (socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(typeof event === "string" ? event : JSON.stringify(event));
        return true;
      } catch (error) {
        console.error("Failed to send event:", error);
      }
    }
    return false;
  }

  /**
   * 發送錯誤事件
   */
  private sendErrorEvent(
    socket: WebSocket,
    connectionInfo: ConnectionInfo,
    code: string,
    message: string,
  ): void {
    const errorEvent: ErrorEvent = {
      type: RealtimeEventType.ERROR,
      eventId: this.generateEventId(),
      timestamp: Date.now(),
      restaurantId: connectionInfo.auth?.restaurantId || "",
      data: {
        code,
        message,
        details: {},
      },
    };
    this.sendEvent(socket, errorEvent);
  }

  /**
   * 路由事件到相關的連線（核心路由邏輯）
   */
  private routeEvent(event: RealtimeEvent): number {
    let sentCount = 0;
    let payload: string | undefined;
    const nowSeconds = Math.floor(Date.now() / 1000);

    for (const [socket, connectionInfo] of this.getConnectionEntries()) {
      // Fan-out is the moment that matters for a passive listener: an attacker
      // holding a revoked token need never send us anything, so checking only
      // on inbound messages would leave the feed flowing. The object is
      // already awake here, so this costs nothing extra.
      if (this.isAuthExpired(connectionInfo, nowSeconds)) {
        this.closeExpiredConnection(socket);
        continue;
      }

      // 檢查是否應該發送此事件到此連線
      if (this.shouldSendEventToConnection(event, connectionInfo)) {
        payload ??= JSON.stringify(event);
        if (this.sendEvent(socket, payload)) sentCount++;
      }
    }

    return sentCount;
  }

  /**
   * 判斷是否應該發送事件到特定連線（訊息路由核心邏輯）
   */
  private shouldSendEventToConnection(
    event: RealtimeEvent,
    connectionInfo: ConnectionInfo,
  ): boolean {
    if (connectionInfo.type === "menu") {
      return (
        connectionInfo.auth?.scope === "menu-realtime" &&
        event.restaurantId === connectionInfo.auth.restaurantId &&
        event.type === RealtimeEventType.MENU_ITEM_UPDATE
      );
    }
    const eventType = event.type;

    // 群組訂單事件：房間（DO 實例）本身即以 groupOrderId 隔離
    // （customer:{groupOrderId}），房間內的每個連線都是同一筆群組訂單的
    // 參與者，因此直接投遞給房間內所有連線，不套用 restaurantId 過濾
    // ——部分群組事件的 payload 並未帶 restaurantId（bug-inventory #2）。
    switch (eventType) {
      case RealtimeEventType.GROUP_ORDER_CREATED:
      case RealtimeEventType.GROUP_MEMBER_JOINED:
      case RealtimeEventType.GROUP_MEMBER_LEFT:
      case RealtimeEventType.GROUP_CART_ITEM_ADDED:
      case RealtimeEventType.GROUP_CART_ITEM_UPDATED:
      case RealtimeEventType.GROUP_CART_ITEM_REMOVED:
      case RealtimeEventType.GROUP_ORDER_COMPLETED:
      case RealtimeEventType.GROUP_ORDER_SETTINGS_UPDATED:
        return true;
    }

    // 驗證餐廳 ID 匹配
    if (event.restaurantId !== connectionInfo.auth?.restaurantId) {
      return false;
    }

    const role = connectionInfo.auth?.role || "customer";

    // 根據事件類型和連線角色決定是否發送
    switch (eventType) {
      case RealtimeEventType.NEW_ORDER:
      case RealtimeEventType.ORDER_CANCELLED:
      case RealtimeEventType.ORDER_STATUS_UPDATE:
      case RealtimeEventType.ORDER_ITEM_STATUS_UPDATE: {
        if (role !== "customer") return role === "staff" || role === "admin";
        const auth = connectionInfo.auth;
        const data = event.data;
        if (!auth || !data || typeof data !== "object") return false;
        // Order tokens must never fall back to a wider seat/table match.
        if (auth.orderId)
          return "orderId" in data && auth.orderId === String(data.orderId);
        if (
          !auth.tableId ||
          !("tableId" in data) ||
          auth.tableId !== String(data.tableId)
        )
          return false;
        if (auth.seatId)
          return "seatId" in data && auth.seatId === String(data.seatId);
        // A table QR does not grant access to seat-specific orders.
        return (
          eventType === RealtimeEventType.ORDER_STATUS_UPDATE &&
          (!("seatId" in data) || data.seatId == null)
        );
      }

      // 廚房與送菜事件 - 只有員工和管理員接收
      case RealtimeEventType.KITCHEN_ITEM_STATUS:
      case RealtimeEventType.KITCHEN_QUEUE_UPDATE:
      case RealtimeEventType.ORDER_DELIVERY_CLAIMED:
        return role === "staff" || role === "admin";

      // 桌台事件 - 所有角色接收
      case RealtimeEventType.TABLE_STATUS_UPDATE:
      case RealtimeEventType.TABLE_CALL_SERVICE:
        return true;

      // 菜單事件 - 所有角色接收
      case RealtimeEventType.MENU_AVAILABILITY_UPDATE:
      case RealtimeEventType.MENU_ITEM_UPDATE:
        return true;

      // 系統事件 - 所有角色接收
      case RealtimeEventType.SYSTEM_NOTIFICATION:
      case RealtimeEventType.RESTAURANT_STATUS_UPDATE:
        return true;

      // 連線和心跳事件 - 不通過 broadcast（直接發送）
      case RealtimeEventType.CONNECTION_ACK:
      case RealtimeEventType.HEARTBEAT:
      case RealtimeEventType.ERROR:
        return false;

      default:
        // 未知事件類型 - 只發送給管理員
        return role === "admin";
    }
  }

  private async loadRoomInfo(): Promise<{ type: string; id: string } | null> {
    if (this.roomInfo) return this.roomInfo;

    this.roomInfo =
      (await this.state.storage.get<{ type: string; id: string }>(
        ROOM_INFO_STORAGE_KEY,
      )) ?? null;
    return this.roomInfo;
  }

  private async ensureRoomInfo(
    roomType: string,
    roomId: string,
  ): Promise<{ type: string; id: string }> {
    const existingRoomInfo = await this.loadRoomInfo();
    if (existingRoomInfo) return existingRoomInfo;

    this.roomInfo = { type: roomType, id: roomId };
    await this.state.storage.put(ROOM_INFO_STORAGE_KEY, this.roomInfo);
    return this.roomInfo;
  }

  private getConnectionInfo(socket: WebSocket): ConnectionInfo | null {
    return socket.deserializeAttachment() as ConnectionInfo | null;
  }

  /**
   * The upgrade handshake was the only place a token's claims were ever read,
   * so a connection outlived every revocation its expiry is supposed to
   * enforce: a demoted or dismissed admin kept a cross-restaurant feed open
   * indefinitely, and re-checking role or restaurant at upgrade time alone
   * cannot reach an already-open socket. Expiry is the one claim we can
   * re-evaluate without a DB round trip, and the tokens are short (5 minutes
   * for staff, 15 for guests), so closing on it is what turns a revocation
   * into a disconnection.
   *
   * Deliberately evaluated only where the object is already awake — an inbound
   * message or a broadcast fan-out. No alarm is scheduled, because waking a
   * hibernating object on a schedule is exactly the cost hibernation was
   * enabled to avoid.
   */
  private isAuthExpired(
    connectionInfo: ConnectionInfo,
    nowSeconds: number = Math.floor(Date.now() / 1000),
  ): boolean {
    const exp = connectionInfo.auth?.exp;
    // Every minting path in RealtimeAuthService stamps `exp`, and
    // verifyWebSocketToken rejects a token whose exp has passed. A connection
    // with no exp therefore came from nowhere legitimate: treat it as expired
    // rather than as eternal.
    if (typeof exp !== "number" || !Number.isFinite(exp)) return true;
    return exp <= nowSeconds;
  }

  private closeExpiredConnection(socket: WebSocket): void {
    socket.close(TOKEN_EXPIRED_CLOSE_CODE, "Token expired");
    socket.serializeAttachment(null);
  }

  private getConnectionEntries(): Array<[WebSocket, ConnectionInfo]> {
    const entries: Array<[WebSocket, ConnectionInfo]> = [];
    for (const socket of this.state.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const info = this.getConnectionInfo(socket);
      if (info) entries.push([socket, info]);
    }
    return entries;
  }

  /**
   * 生成唯一的事件 ID
   */
  private generateEventId(): string {
    return `evt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 驗證用戶角色與房間類型的權限匹配
   */
  private validateRoleRoomAccess(
    role: "customer" | "staff" | "admin",
    roomType: string,
  ): { valid: boolean; error?: string } {
    // 定義角色允許訪問的房間類型
    const roleRoomMap: Record<string, string[]> = {
      customer: ["customer", "menu"],
      staff: ["kitchen"],
      admin: ["admin", "kitchen"],
    };

    const allowedRooms = roleRoomMap[role] || [];
    if (!allowedRooms.includes(roomType)) {
      return {
        valid: false,
        error: `Role "${role}" is not authorized to access "${roomType}" rooms`,
      };
    }

    return { valid: true };
  }

  /**
   * 驗證餐廳訪問權限（對於staff和admin）
   */
  private async validateRestaurantAccess(
    authPayload: RealtimeAuthPayload,
  ): Promise<{ valid: boolean; error?: string }> {
    // 必須提供 userId
    if (!authPayload.userId) {
      return {
        valid: false,
        error: "User ID is required for staff/admin access",
      };
    }

    // 驗證用戶是否屬於該餐廳
    try {
      // 查詢數據庫驗證用戶的 restaurantId
      const stmt = this.env.DB.prepare(
        `SELECT restaurant_id, role, token_version, EXISTS (
          SELECT 1 FROM sessions WHERE id = ? AND user_id = users.id AND is_active = 1 AND expires_at_ms > ?
        ) AS session_valid FROM users WHERE id = ? AND is_active = 1 AND deleted_at_ms IS NULL`,
      );
      const result = (await stmt
        .bind(
          typeof authPayload.sid === "string" ? authPayload.sid : null,
          Date.now(),
          authPayload.userId,
        )
        .first()) as {
        session_valid: number;
        restaurant_id: string | null;
        role: number;
        token_version: number | null;
      } | null;

      if (!result) {
        return {
          valid: false,
          error: "User not found or inactive",
        };
      }

      if (
        typeof authPayload.sid !== "string" ||
        authPayload.tv !== (result.token_version ?? 1) ||
        authPayload.appRole !== Number(result.role)
      ) {
        return { valid: false, error: "Staff token has been invalidated" };
      }
      if (result.session_valid !== 1)
        return { valid: false, error: "Session has been invalidated" };

      // Platform admins can select and monitor any restaurant from the admin
      // dashboard. Other staff must be bound to the requested restaurant.
      if (Number(result.role) === 0) {
        return { valid: true };
      }

      // 驗證 restaurantId 匹配
      if (result.restaurant_id !== authPayload.restaurantId) {
        return {
          valid: false,
          error: "User does not belong to this restaurant",
        };
      }

      return { valid: true };
    } catch (error) {
      console.error("Restaurant access validation error:", error);
      return {
        valid: false,
        error: "Failed to validate restaurant access",
      };
    }
  }

  /**
   * 驗證桌號/座位訪問權限（對於customer房間）
   */
  private async validateTableAccess(
    authPayload: RealtimeAuthPayload,
  ): Promise<{ valid: boolean; error?: string }> {
    // 沒有 tableId 時，唯一可接受的情況是訂單範圍的訪客 token
    // （scope=guest-realtime + orderId），該 token 的 roomId 已綁定 order:{orderId}。
    // 過去這裡直接 return valid，等於「沒帶 tableId 就當店鋪模式放行」，
    // 讓任何 customer token 都能進入任意房間。
    if (!authPayload.tableId) {
      if (authPayload.scope === "guest-realtime" && authPayload.orderId) {
        return { valid: true };
      }
      // 群組訂單房間沒有桌號：授權來自成員憑證，roomId 已綁定 groupOrderId。
      if (
        authPayload.scope === "group-order-realtime" &&
        authPayload.groupOrderId
      ) {
        return { valid: true };
      }
      return {
        valid: false,
        error:
          "Customer rooms require a table/seat, an order-scoped, or a group-order-scoped token",
      };
    }

    try {
      if (authPayload.seatId) {
        // 單一查詢同時驗證桌號與座位，減少 D1 往返次數
        const row = (await this.env.DB.prepare(
          `SELECT t.id, t.restaurant_id, s.id AS seat_id, s.table_id AS seat_table_id
             FROM tables t
             LEFT JOIN seats s ON s.id = ? AND s.is_active = 1
            WHERE t.id = ? AND t.is_active = 1`,
        )
          .bind(authPayload.seatId, authPayload.tableId)
          .first()) as {
          id: number;
          restaurant_id: string;
          seat_id: number | null;
          seat_table_id: number | null;
        } | null;

        if (!row) {
          return {
            valid: false,
            error: "Table not found or inactive",
          };
        }

        if (row.restaurant_id !== authPayload.restaurantId) {
          return {
            valid: false,
            error: "Table does not belong to this restaurant",
          };
        }

        if (row.seat_id == null) {
          return {
            valid: false,
            error: "Seat not found or inactive",
          };
        }

        if (row.seat_table_id !== row.id) {
          return {
            valid: false,
            error: "Seat does not belong to this table",
          };
        }

        return { valid: true };
      }

      // 驗證桌號是否屬於該餐廳
      const stmt = this.env.DB.prepare(
        "SELECT id, restaurant_id FROM tables WHERE id = ? AND is_active = 1",
      );
      const table = (await stmt.bind(authPayload.tableId).first()) as {
        id: number;
        restaurant_id: string;
      } | null;

      if (!table) {
        return {
          valid: false,
          error: "Table not found or inactive",
        };
      }

      if (table.restaurant_id !== authPayload.restaurantId) {
        return {
          valid: false,
          error: "Table does not belong to this restaurant",
        };
      }

      return { valid: true };
    } catch (error) {
      console.error("Table access validation error:", error);
      return {
        valid: false,
        error: "Failed to validate table access",
      };
    }
  }
}
