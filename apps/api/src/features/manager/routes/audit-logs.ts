import { Hono } from "hono";
import type { Env } from "../../../types/env";
import { authMiddleware, requireRole } from "../../../middleware/auth";
import { validateParams, validateQuery } from "../../../shared/middleware";
import { forbidden } from "../../../shared/utils/api-error";
import { AuditLogService } from "../services/AuditLogService";
import {
  auditLogQuerySchema,
  shopAuditLogParamSchema,
  shopAuditLogQuerySchema,
  type AuditLogQuery,
  type ShopAuditLogQuery,
} from "../schemas/validation";

const app = new Hono<{ Bindings: Env }>();

/**
 * GET /api/v1/audit-logs
 * Admin-only read path. Filters: resourceId, resource, actorId,
 * onBehalfOfUserId, restaurantId, action.
 */
app.get(
  "/",
  authMiddleware,
  // Admin only — audit data is sensitive.
  requireRole([0]),
  validateQuery(auditLogQuerySchema),
  async (c) => {
    const query: AuditLogQuery = c.get("validatedQuery");
    const service = new AuditLogService(c.env);
    const result = await service.list(query);
    return c.json({ success: true, data: result }, 200);
  },
);

/**
 * GET /api/v1/audit-logs/restaurants/:restaurantId
 * One shop's trail for its owner, or for an admin working in that shop.
 */
app.get(
  "/restaurants/:restaurantId",
  authMiddleware,
  requireRole([0, 1]),
  validateParams(shopAuditLogParamSchema),
  validateQuery(shopAuditLogQuerySchema),
  async (c) => {
    const { restaurantId } = c.get("validatedParams") as {
      restaurantId: string;
    };
    const user = c.get("user");
    if (
      (user.role !== 0 && String(user.restaurantId ?? "") !== restaurantId) ||
      (c.env.DEPLOYMENT_MODE === "independent" &&
        restaurantId !== c.env.TENANT_ID)
    ) {
      throw forbidden("Access denied to this restaurant");
    }

    const query = c.get("validatedQuery") as ShopAuditLogQuery;
    const result = await new AuditLogService(c.env).listForRestaurant(
      restaurantId,
      query,
    );
    return c.json({ success: true, data: result }, 200);
  },
);

export default app;
