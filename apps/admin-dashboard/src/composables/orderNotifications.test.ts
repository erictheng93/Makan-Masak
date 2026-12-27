// @vitest-environment jsdom

import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeEventType } from "@makanmasak/shared-types";
import { useNotificationStore } from "@/stores/notification";
import { useRealtimeConnection } from "./useRealtimeConnection";

const socket = vi.hoisted(() => ({
  send: undefined as undefined | ((event: unknown) => void),
}));

vi.mock("@/i18n", () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    [key, ...Object.values(params ?? {})].join(" ");
  return { t, useI18n: () => ({ t }) };
});
vi.mock("@/services/websocketService", () => ({
  useWebSocketService: () => ({
    isConnected: { value: true },
    status: { value: "connected" },
    connect: vi.fn(),
    disconnect: vi.fn(),
    unsubscribe: vi.fn(),
    subscribe: (_types: unknown, handler: (event: unknown) => void) => {
      socket.send = handler;
      return "subscription-1";
    },
  }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    isAuthenticated: true,
    restaurantId: "restaurant-1",
    userRole: 1,
    token: `x.${btoa(JSON.stringify({ exp: 4_000_000_000 }))}.x`,
  }),
}));
vi.mock("@/stores/order", () => ({
  useOrderStore: () => ({
    applyOrderStatusEvent: () => true,
    refetchOrders: vi.fn(),
  }),
}));

describe("order notifications", () => {
  let connection: ReturnType<typeof useRealtimeConnection>;

  beforeEach(async () => {
    vi.useFakeTimers();
    setActivePinia(createPinia());
    connection = useRealtimeConnection();
    await connection.connect();
  });
  afterEach(() => {
    connection.disconnect();
    vi.useRealTimers();
  });

  it("keeps a new order in the list, in the reader's language", () => {
    socket.send!({
      type: RealtimeEventType.NEW_ORDER,
      data: { orderId: "o1", orderNumber: "#A12", tableName: "B3" },
    });
    vi.advanceTimersByTime(60_000);

    expect(useNotificationStore().notifications).toEqual([
      expect.objectContaining({
        type: "order_new",
        title: "notification.newOrder",
        message: "notification.orderBadge A12 · notification.tableBadge B3",
      }),
    ]);
  });

  it("names no table for an order that has none", () => {
    socket.send!({
      type: RealtimeEventType.ORDER_STATUS_UPDATE,
      data: { orderId: "o1", orderNumber: "A12", status: "ready" },
    });

    expect(useNotificationStore().notifications[0]).toMatchObject({
      type: "order_ready",
      title: "notification.orderReady",
      message: "notification.orderBadge A12",
    });
  });
});
