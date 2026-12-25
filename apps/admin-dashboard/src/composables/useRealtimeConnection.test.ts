// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { RealtimeEventType } from "@makanmasak/shared-types";
import { useRealtimeConnection } from "./useRealtimeConnection";

const mocks = vi.hoisted(() => ({
  subscribe: vi.fn(
    (_types: unknown, _handler: (event: unknown) => void) => "sub",
  ),
  refetchOrders: vi.fn(),
  applyOrderStatusEvent: vi.fn(() => false),
}));

vi.mock("@/services/websocketService", () => ({
  useWebSocketService: () => ({
    subscribe: mocks.subscribe,
    connect: vi.fn(),
    isConnected: { value: false },
    status: { value: "disconnected" },
  }),
}));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({
    isAuthenticated: true,
    restaurantId: "restaurant-1",
    token: "token",
    userRole: 4,
  }),
}));
vi.mock("@/stores/order", () => ({
  useOrderStore: () => ({
    refetchOrders: mocks.refetchOrders,
    applyOrderStatusEvent: mocks.applyOrderStatusEvent,
  }),
}));
vi.mock("@/stores/notification", () => ({
  useNotificationStore: () => ({ addNotification: vi.fn() }),
}));
vi.mock("@makanmasak/utils/token", () => ({ isTokenExpired: () => false }));
vi.mock("@makanmasak/utils", () => ({ isTokenExpired: () => false }));

describe("useRealtimeConnection", () => {
  it("leaves refetching a new order to the open view", async () => {
    await useRealtimeConnection().connect();
    const handler = mocks.subscribe.mock.calls[0][1];

    handler({ type: RealtimeEventType.NEW_ORDER, data: { id: "order-1" } });

    expect(mocks.applyOrderStatusEvent).toHaveBeenCalledWith(
      "order-1",
      undefined,
    );
    expect(mocks.refetchOrders).not.toHaveBeenCalled();
  });
});
