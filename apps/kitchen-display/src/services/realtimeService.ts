import { computed, ref } from "vue";
import {
  RealtimeEventType,
  type RealtimeAuthTokenResponse,
  type RealtimeEvent,
} from "@makanmasak/shared-types";
import { apiClient } from "@/services/authApi";

export type KitchenRealtimeConnectionStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error";

// A connection has to stay up this long before the backoff starts over.
// Resetting on open let "connect, drop at once" loop forever, re-minting a
// token and waking the room's Durable Object on every lap.
const STABLE_CONNECTION_MS = 30_000;
const RECONNECT_DELAY_MS = 3_000;
const MAX_RECONNECT_DELAY_MS = 30_000;
// The server auto-answers the literal text "ping" without waking the room, so
// this is free. It is what makes "connected" trustworthy: the dashboard stops
// polling while connected, and a half-open socket would otherwise show a stale
// board with no error.
const HEARTBEAT_INTERVAL_MS = 30_000;
const HEARTBEAT_TIMEOUT_MS = 10_000;
const HEARTBEAT_TIMEOUT_CLOSE_CODE = 4000;

export interface KitchenRealtimeSubscription {
  id: string;
  eventTypes: RealtimeEventType[];
  callback: (event: RealtimeEvent) => void;
}

class KitchenRealtimeService {
  private ws: WebSocket | null = null;
  private generation = 0;
  private statusValue = ref<KitchenRealtimeConnectionStatus>("disconnected");
  private subscriptions = new Map<string, KitchenRealtimeSubscription>();
  private subscriptionCounter = 0;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stableTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private restaurantId: string | null = null;

  get status() {
    return computed(() => this.statusValue.value);
  }

  get isConnected() {
    return computed(() => this.statusValue.value === "connected");
  }

  async connect(restaurantId: string): Promise<void> {
    if (this.restaurantId && this.restaurantId !== restaurantId) {
      this.disconnect();
    }
    if (this.ws || this.statusValue.value === "connecting") return;
    const generation = ++this.generation;

    this.restaurantId = restaurantId;
    this.statusValue.value = "connecting";
    this.clearReconnectTimer();
    window.addEventListener("online", this.reconnectNow);
    document.addEventListener("visibilitychange", this.reconnectNow);

    try {
      const auth = await this.getWebSocketToken(restaurantId);
      if (generation !== this.generation) return;
      this.ws = new WebSocket(auth.wsUrl);
      this.ws.onopen = () => {
        this.statusValue.value = "connected";
        this.startHeartbeat();
        this.clearStableTimer();
        this.stableTimer = setTimeout(() => {
          this.reconnectAttempts = 0;
          this.stableTimer = null;
        }, STABLE_CONNECTION_MS);
      };
      this.ws.onmessage = (message) => {
        if (message.data === "pong") {
          this.clearPongTimer();
          return;
        }
        try {
          this.handleMessage(JSON.parse(message.data) as RealtimeEvent);
        } catch (error) {
          console.error("Failed to parse kitchen realtime message:", error);
        }
      };
      this.ws.onerror = (error) => {
        console.error("Kitchen realtime WebSocket error:", error);
        this.statusValue.value = "error";
      };
      // disconnect() detaches this first, so every close seen here was not
      // asked for and is retried, whatever its code.
      this.ws.onclose = () => {
        this.ws = null;
        this.stopHeartbeat();
        this.clearStableTimer();
        this.scheduleReconnect();
      };
    } catch (error) {
      if (generation !== this.generation) return;
      console.error("Failed to connect kitchen realtime WebSocket:", error);
      this.statusValue.value = "error";
      if (this.isAuthRejection(error)) this.stopRetrying();
      else this.scheduleReconnect();
    }
  }

  disconnect(): void {
    this.generation++;
    this.stopRetrying();
    this.stopHeartbeat();
    this.clearStableTimer();
    if (this.ws) {
      // close fires asynchronously, possibly after the next board has connected.
      this.ws.onopen = null;
      this.ws.onclose = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.close(1000, "Kitchen display disconnect");
      this.ws = null;
    }
    this.statusValue.value = "disconnected";
    this.reconnectAttempts = 0;
  }

  subscribe(
    eventTypes: RealtimeEventType[],
    callback: (event: RealtimeEvent) => void,
  ): string {
    const id = `kitchen_sub_${++this.subscriptionCounter}`;
    this.subscriptions.set(id, { id, eventTypes, callback });
    return id;
  }

  unsubscribe(id: string): void {
    this.subscriptions.delete(id);
  }

  private async getWebSocketToken(
    restaurantId: string,
  ): Promise<RealtimeAuthTokenResponse> {
    const sessionId = apiClient.tokens.getToken();
    if (!sessionId) {
      throw new Error("No kitchen session token found");
    }

    const response = await apiClient.instance.post<{
      success?: boolean;
      data?: RealtimeAuthTokenResponse;
    }>("/realtime/auth/token", {
      roomType: "kitchen",
      roomId: restaurantId,
      restaurantId,
      sessionId,
    });

    const tokenResponse = response.data?.data;
    if (!tokenResponse?.token || !tokenResponse.wsUrl) {
      throw new Error("Realtime auth response missing token or wsUrl");
    }
    return tokenResponse;
  }

  private readonly reconnectNow = (): void => {
    if (document.hidden || !this.restaurantId || this.ws) return;
    void this.connect(this.restaurantId);
  };

  /**
   * A refused session cannot heal by retrying. A 401 whose token survived is a
   * refresh that could not be reached, and CSRF rejections rotate, so both are
   * retried.
   */
  private isAuthRejection(error: unknown): boolean {
    if (!apiClient.tokens.getToken()) return true;
    const response = (
      error as {
        response?: { status?: number; data?: { error?: { code?: string } } };
      }
    ).response;
    return (
      response?.status === 403 &&
      !response.data?.error?.code?.startsWith("CSRF_")
    );
  }

  private stopRetrying(): void {
    this.restaurantId = null;
    this.clearReconnectTimer();
    window.removeEventListener("online", this.reconnectNow);
    document.removeEventListener("visibilitychange", this.reconnectNow);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private handleMessage(event: RealtimeEvent): void {
    if (
      event.type === RealtimeEventType.HEARTBEAT ||
      event.type === RealtimeEventType.CONNECTION_ACK ||
      event.type === RealtimeEventType.ERROR
    ) {
      return;
    }

    this.subscriptions.forEach((subscription) => {
      if (subscription.eventTypes.includes(event.type as RealtimeEventType)) {
        subscription.callback(event);
      }
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      const ws = this.ws;
      if (ws?.readyState !== WebSocket.OPEN) return;
      ws.send("ping");
      this.clearPongTimer();
      // A non-1000 close code sends onclose down the reconnect path.
      this.pongTimer = setTimeout(
        () => ws.close(HEARTBEAT_TIMEOUT_CLOSE_CODE, "Heartbeat timeout"),
        HEARTBEAT_TIMEOUT_MS,
      );
    }, HEARTBEAT_INTERVAL_MS);
  }

  private clearPongTimer(): void {
    if (this.pongTimer) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private stopHeartbeat(): void {
    this.clearPongTimer();
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearStableTimer(): void {
    if (this.stableTimer) {
      clearTimeout(this.stableTimer);
      this.stableTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.restaurantId) return;

    this.statusValue.value = "reconnecting";
    this.reconnectAttempts += 1;
    // Exponential with jitter, so every kitchen screen dropped by one deploy
    // does not reconnect in lockstep: half the step is fixed, half is random.
    const step = Math.min(
      RECONNECT_DELAY_MS * 2 ** (this.reconnectAttempts - 1),
      MAX_RECONNECT_DELAY_MS,
    );
    const delay = Math.round(step / 2 + (Math.random() * step) / 2);
    this.reconnectTimer = setTimeout(() => {
      if (this.restaurantId) void this.connect(this.restaurantId);
    }, delay);
  }
}

export { KitchenRealtimeService };

let instance: KitchenRealtimeService | null = null;

export function useKitchenRealtimeService() {
  if (!instance) {
    instance = new KitchenRealtimeService();
  }
  return instance;
}
