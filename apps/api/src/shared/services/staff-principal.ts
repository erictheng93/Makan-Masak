import { sessions } from "@makanmasak/database";
import { and, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { ApiError } from "../utils/api-error";

export type StaffPrincipalIdentifier = string | number;

export interface StaffPrincipalRow {
  id: string;
  username: string;
  role: number;
  restaurant_id: string | null;
  is_active: number | boolean;
  token_version: number | null;
  admin_tier?: string | null;
}

export interface StaffPrincipal {
  sessionValid?: boolean;
  id: string;
  publicUserId: string;
  username: string;
  role: number;
  restaurantId?: string;
  isActive: boolean;
  tokenVersion: number;
  /** Role 0 only: administrator | operator | support. */
  adminTier?: string;
}

export interface StaffPrincipalResolveOptions {
  sessionToken?: string;
  requireActive?: boolean;
}

export type StaffPrincipalLookupInput = { userId: string };

const UUID_V7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function toStaffPrincipalLookupInput(
  identifier: StaffPrincipalIdentifier,
): StaffPrincipalLookupInput {
  const lookupKey = String(identifier).trim();
  if (!lookupKey) {
    throw invalidPrincipal();
  }

  if (!UUID_V7_PATTERN.test(lookupKey)) {
    throw invalidPrincipal();
  }

  return { userId: lookupKey };
}

export async function resolveStaffPrincipal(
  db: D1Database,
  identifier: StaffPrincipalIdentifier,
  options: StaffPrincipalResolveOptions = {},
): Promise<StaffPrincipal> {
  const requireActive = options.requireActive ?? true;
  const lookup = toStaffPrincipalLookupInput(identifier);
  const fields =
    "id, username, role, restaurant_id, is_active, token_version, admin_tier";
  // EXISTS preserves the distinction between missing users and revoked sessions.
  const query =
    options.sessionToken === undefined
      ? db
          .prepare(`SELECT ${fields} FROM \`users\` WHERE \`id\` = ? LIMIT 1`)
          .bind(lookup.userId)
      : db
          .prepare(
            `SELECT ${fields}, EXISTS (
      SELECT 1 FROM sessions WHERE user_id = users.id AND token = ?
        AND is_active = 1 AND expires_at_ms > ?
    ) AS session_valid FROM \`users\` WHERE \`id\` = ? LIMIT 1`,
          )
          .bind(options.sessionToken, Date.now(), lookup.userId);
  const row = await query.first<
    StaffPrincipalRow & { session_valid?: number }
  >();

  if (!row) {
    throw new ApiError(
      "STAFF_PRINCIPAL_NOT_FOUND",
      "Staff principal not found",
      404,
    );
  }

  const principal = toStaffPrincipal(row);
  if (requireActive && !principal.isActive) {
    throw new ApiError(
      "STAFF_PRINCIPAL_INACTIVE",
      "Staff principal is inactive",
      403,
    );
  }

  if (options.sessionToken !== undefined)
    principal.sessionValid = row.session_valid === 1;
  return principal;
}

function toStaffPrincipal(row: StaffPrincipalRow): StaffPrincipal {
  return {
    id: row.id,
    publicUserId: row.id,
    username: String(row.username),
    role: Number(row.role),
    restaurantId: row.restaurant_id ?? undefined,
    isActive: row.is_active === true || Number(row.is_active) === 1,
    tokenVersion: Number(row.token_version ?? 1),
    adminTier:
      Number(row.role) === 0 ? (row.admin_tier ?? "operator") : undefined,
  };
}

function invalidPrincipal(): ApiError {
  return new ApiError(
    "STAFF_PRINCIPAL_INVALID",
    "Staff principal must be a UUID-v7 user id",
    400,
  );
}

export function findActiveStaffSession(
  db: D1Database,
  userId: string,
  lookup: { token: string } | { id: string },
) {
  return drizzle(db)
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, userId),
        "token" in lookup
          ? eq(sessions.token, lookup.token)
          : eq(sessions.id, lookup.id),
        eq(sessions.isActive, true),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .limit(1)
    .get();
}
