import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  formatValidationError,
  parseJsonMessage,
  validateAdvancedClientMessage,
  validateBasicClientMessage,
} from "./messageValidation";

describe("basic realtime client message validation", () => {
  it("accepts existing ping and subscription message shapes", () => {
    expect(
      validateBasicClientMessage({ type: "ping", timestamp: Date.now() })
        .success,
    ).toBe(true);

    expect(
      validateBasicClientMessage({
        type: "subscribe",
        channel: "orders",
        data: { eventTypes: ["new_order"] },
        timestamp: Date.now(),
      }).success,
    ).toBe(true);
  });

  it("rejects malformed basic messages before dispatch", () => {
    const result = validateBasicClientMessage({
      type: "ping",
      timestamp: "now",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["timestamp"]);
    expect(
      validateBasicClientMessage({ type: "ping", extra: true }).success,
    ).toBe(false);
    expect(validateBasicClientMessage({ type: "broadcast" }).success).toBe(
      false,
    );
  });

  it("parses string and ArrayBuffer websocket frames", () => {
    expect(parseJsonMessage('{"type":"ping"}')).toEqual({ type: "ping" });

    const encoded = new TextEncoder().encode('{"type":"unsubscribe"}').buffer;
    expect(parseJsonMessage(encoded)).toEqual({ type: "unsubscribe" });
  });

  it("formats root-level validation issues as message errors", () => {
    const error = new z.ZodError([
      {
        code: "custom",
        message: "Invalid websocket payload",
        path: [],
      },
    ]);

    expect(formatValidationError(error)).toBe(
      "message: Invalid websocket payload",
    );
  });
});

describe("advanced realtime client message validation", () => {
  it("accepts valid group order cart messages", () => {
    const result = validateAdvancedClientMessage({
      type: "add_cart_item",
      data: {
        groupOrderId: "group-1",
        memberId: "member-1",
        menuItemId: 10,
        menuItemName: "Nasi Lemak",
        quantity: 2,
        unitPrice: 120,
      },
    });

    expect(result.success).toBe(true);
  });

  it("rejects invalid group order payloads", () => {
    const result = validateAdvancedClientMessage({
      type: "add_cart_item",
      data: {
        groupOrderId: "group-1",
        memberId: "member-1",
        menuItemId: 10,
        menuItemName: "Nasi Lemak",
        quantity: 0,
        unitPrice: 120,
      },
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "data.quantity",
    ]);
  });

  it("rejects non-positive payment amounts and unknown order states", () => {
    const payment = (amount: number) =>
      validateAdvancedClientMessage({
        type: "process_payment",
        data: {
          groupOrderId: "group-1",
          memberId: "member-1",
          paymentMethod: "cash",
          amount,
        },
      });
    expect(payment(100).success).toBe(true);
    expect(payment(0).success).toBe(false);
    expect(payment(-5).success).toBe(false);

    expect(
      validateAdvancedClientMessage({
        type: "order_state_change",
        data: { orderId: "o1", newState: "teleported" },
      }).success,
    ).toBe(false);
  });

  it("rejects unknown advanced message types", () => {
    const result = validateAdvancedClientMessage({
      type: "DROP_TABLES",
      data: {},
    });

    expect(result.success).toBe(false);
  });
});
