import { api, unwrapApiPayload } from "@/services/api";

export const SECURITY_EVENT_TYPES = [
  "LOGIN",
  "LOGIN_FAILED",
  "ACCOUNT_LOCKED",
  "LOGOUT",
  "PASSWORD_CHANGED",
  "PASSWORD_RESET_REQUESTED",
  "PASSWORD_RESET_COMPLETED",
  "EMAIL_VERIFIED",
  "OAUTH_IDENTITY_LINKED",
  "OAUTH_IDENTITY_UNLINKED",
] as const;

export type SecurityEventType = (typeof SECURITY_EVENT_TYPES)[number];

export interface SecurityEvent {
  type: SecurityEventType;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  /** Missing when the attempt matched no account. */
  username?: string;
  restaurantName?: string;
  ipAddress?: string;
  userAgent?: string;
  /** ISO 8601. */
  timestamp: string;
}

export interface SecurityEventParams {
  page: number;
  limit: number;
  type?: SecurityEventType;
  /** ISO 8601, inclusive. */
  startDate?: string;
  /** ISO 8601, inclusive. */
  endDate?: string;
}

export const securityEventsService = {
  /** GET /api/v1/auth/security-events, newest first. Platform admins only. */
  async list(params: SecurityEventParams): Promise<SecurityEvent[]> {
    const response = await api.get<SecurityEvent[]>(
      "/auth/security-events",
      params,
    );
    return unwrapApiPayload<SecurityEvent[]>(response.data);
  },
};
