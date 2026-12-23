import { api, unwrapApiPayload } from "@/services/api";

export type AuditCategory =
  | "orders"
  | "menu"
  | "shop"
  | "tables"
  | "coupons"
  | "staff"
  | "payments"
  | "members"
  | "logins";

export interface AuditChanges {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface AuditLog {
  id: number;
  action: string;
  resource: string;
  resourceId: string | null;
  /** Order number or staff name. */
  resourceLabel: string | null;
  changes: AuditChanges | null;
  /** Unix milliseconds. */
  createdAt: number;
  /** null: a guest, a delivery platform or the system. */
  actor: { name: string | null; role: number } | null;
}

export interface AuditLogPage {
  logs: AuditLog[];
  page: number;
  hasMore: boolean;
}

export interface AuditLogParams {
  page: number;
  category?: AuditCategory;
  /** Unix milliseconds, inclusive. */
  from?: number;
  /** Unix milliseconds, inclusive. */
  to?: number;
}

export const auditLogService = {
  /** GET /api/v1/audit-logs/restaurants/:restaurantId, newest first. */
  async list(
    restaurantId: string,
    params: AuditLogParams,
  ): Promise<AuditLogPage> {
    const response = await api.get<AuditLogPage>(
      `/audit-logs/restaurants/${encodeURIComponent(restaurantId)}`,
      params,
    );
    return unwrapApiPayload<AuditLogPage>(response.data);
  },
};
