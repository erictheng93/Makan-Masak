import { describe, expect, it } from "vitest";
import { orderItemStatusUpdateSchema } from "./validation";

// Only orderItemStatusUpdateSchema is wired into a route (PUT
// /:restaurantId/orders/:orderId/items/:itemId). restaurantIdSchema,
// orderItemParamsSchema and kitchenOrdersQuerySchema are exported but no route
// uses them: restaurant ids are strings, and GET /orders bounds `limit` with
// parseKitchenOrdersLimit (1-500), not with this schema's 200 cap.
describe("kitchen validation schemas", () => {
  it("applies status update defaults", () => {
    expect(orderItemStatusUpdateSchema.parse({ status: "ready" })).toEqual({
      status: "ready",
      notes: "",
    });

    expect(() =>
      orderItemStatusUpdateSchema.parse({ status: "cancelled" }),
    ).toThrow();
  });

  it.each(["pending", "preparing", "ready", "completed"])(
    "accepts the kitchen item status %s",
    (status) => {
      expect(orderItemStatusUpdateSchema.parse({ status })).toMatchObject({
        status,
      });
    },
  );
});
