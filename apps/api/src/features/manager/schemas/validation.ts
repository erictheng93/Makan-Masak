import { z } from "zod";
import {
  boundedLimitQuery,
  boundedPageQuery,
} from "../../../middleware/validation";

// Supported proxy actions. Start narrow and grow the enum deliberately;
// every addition needs a matching handler branch in ManagerActionsService.
const supportedActions = ["update_menu_availability"] as const;
const supportedResources = ["menu_item"] as const;

export const managerActionSchema = z.lazy(() =>
  z.object({
    restaurantId: z.string().min(1),
    action: z.enum(supportedActions),
    resource: z.enum(supportedResources),
    // Accept either string or number; the audit row stores a canonical string.
    resourceId: z
      .union([z.string().min(1), z.number().int().positive()])
      .transform((v) => String(v)),
    onBehalfOfUserId: z.string().trim().min(1).optional(),
    reason: z.string().max(500).optional(),
    // Free-form extension bag for action-specific arguments. The menu
    // availability handler reads { isAvailable: boolean } when present.
    payload: z.record(z.string(), z.any()).optional(),
  }),
);

export const auditLogQuerySchema = z.lazy(() =>
  z.object({
    resourceId: z.string().min(1).optional(),
    resource: z.string().min(1).optional(),
    actorId: z.string().trim().min(1).optional(),
    onBehalfOfUserId: z.string().trim().min(1).optional(),
    restaurantId: z.string().min(1).optional(),
    action: z.string().min(1).optional(),
    limit: boundedLimitQuery("50"),
    offset: z.string().regex(/^\d+$/).transform(Number).prefault("0"),
  }),
);

/** What a shop may see of its own trail, grouped the way the page filters it. */
export const SHOP_AUDIT_CATEGORIES = {
  orders: ["orders"],
  menu: [
    "menu_items",
    "menu_item",
    "categories",
    "option_groups",
    "option_choices",
    "menu_item_recipes",
  ],
  shop: [
    "restaurants",
    "restaurant_service_items",
    "platform_integrations",
    "cash_registers",
    "reservation_slots",
    "service_booking_slots",
  ],
  tables: ["tables", "seats"],
  coupons: ["coupons"],
  staff: [
    "users",
    "shift_templates",
    "employee_schedules",
    "leave_types",
    "employee_leave_balances",
  ],
  payments: ["shop_payment_credentials"],
  members: ["restaurant_customers"],
  logins: ["logins"],
} as const;

type ShopAuditCategory = keyof typeof SHOP_AUDIT_CATEGORIES;

const epochMsQuery = z
  .string()
  .regex(/^\d{1,15}$/)
  .transform(Number)
  .optional();

export const shopAuditLogParamSchema = z.lazy(() =>
  z.object({ restaurantId: z.string().trim().min(1) }),
);

export const shopAuditLogQuerySchema = z.lazy(() =>
  z.object({
    page: boundedPageQuery(),
    limit: boundedLimitQuery(),
    category: z
      .enum(Object.keys(SHOP_AUDIT_CATEGORIES) as [ShopAuditCategory])
      .optional(),
    from: epochMsQuery,
    to: epochMsQuery,
  }),
);

export type ShopAuditLogQuery = z.infer<typeof shopAuditLogQuerySchema>;

export type ManagerActionInput = z.infer<typeof managerActionSchema>;

/**
 * What `ManagerActionsService.execute` accepts. `action`/`resource` widen back
 * to `string` because the service re-checks the pair itself
 * (`assertActionResourcePair`) rather than trusting that validation ran — with
 * the zod-narrowed literals the mismatch branch would be unreachable, and the
 * guard is what stops a new entry in `supportedActions` from silently pairing
 * with the wrong resource. Routes pass `ManagerActionInput`, which is assignable.
 */
export type ManagerActionCommand = Omit<
  ManagerActionInput,
  "action" | "resource"
> & {
  action: string;
  resource: string;
};
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
