/**
 * License Management Routes
 *
 * Handles license generation and validation for independent deployments
 */

import { Hono } from "hono";
import { z } from "zod";
import {
  ApiError,
  badRequest,
  conflict,
  generateUUID,
  notFound,
} from "@makanmasak/utils";
import type { ManagementEnv, LicenseTier, LicenseFeatures } from "../types";
import { generateLicenseKey } from "../utils/random";

const router = new Hono<{ Bindings: ManagementEnv }>();

/**
 * Public licenses router — routes that must be reachable WITHOUT a management
 * Bearer token because they authenticate via the request payload itself.
 * Mounted in index.ts on the public API prefix, ahead of the Bearer-protected
 * `/licenses/*` block, so these routes win by registration order.
 */
export const publicLicensesRouter = new Hono<{ Bindings: ManagementEnv }>();

// ============================================================
// License Features by Tier
// ============================================================

const LICENSE_FEATURES: Record<LicenseTier, LicenseFeatures> = {
  standard: {
    maxRestaurants: 1,
    aiAnalytics: false,
    advancedScheduling: true,
    leaveManagement: true,
    partnerships: false,
    customBranding: false,
    prioritySupport: false,
    apiAccess: false,
  },
  professional: {
    maxRestaurants: 3,
    aiAnalytics: true,
    advancedScheduling: true,
    leaveManagement: true,
    partnerships: true,
    customBranding: true,
    prioritySupport: true,
    apiAccess: false,
  },
  enterprise: {
    maxRestaurants: 10,
    aiAnalytics: true,
    advancedScheduling: true,
    leaveManagement: true,
    partnerships: true,
    customBranding: true,
    prioritySupport: true,
    apiAccess: true,
  },
};

// ============================================================
// Validation Schemas
// ============================================================

const validityMonthsSchema = z.number().int().min(1).max(36).default(12);

const generateLicenseSchema = z.object({
  tenantId: z.string().min(1),
  tier: z.enum(["standard", "professional", "enterprise"]),
  validityMonths: validityMonthsSchema,
});

const verifyLicenseSchema = z.object({
  tenantId: z.string().min(1),
  licenseKey: z.string().min(1),
  version: z.string(),
  timestamp: z.number(),
});

// ============================================================
// Helper Functions
// ============================================================

/**
 * Calculate expiration date
 */
function calculateExpirationDate(validityMonths: number): string {
  const date = new Date();
  date.setMonth(date.getMonth() + validityMonths);
  return date.toISOString();
}

// ============================================================
// Routes
// ============================================================

// Run in the same batch as the rotation. A failed compare-and-set must
// not create a history row for a key that was never activated.
function recordCurrentLicense(
  db: D1Database,
  tenantId: string,
  key: string,
  id: string,
  now: string,
) {
  return db
    .prepare(
      `INSERT INTO licenses (id, tenant_id, license_key, tier, expires_at, created_at)
    SELECT ?, id, license_key, license_tier, license_expires_at, ?
    FROM tenants WHERE id = ? AND license_key = ?`,
    )
    .bind(id, now, tenantId, key);
}

/**
 * Generate new license for tenant
 * POST /api/v1/licenses/generate
 */
router.post("/generate", async (c) => {
  try {
    const body = await c.req.json();
    const validated = generateLicenseSchema.parse(body);

    // Generate unique code from tenant ID
    const licenseKey = generateLicenseKey(validated.tier);
    const expiresAt = calculateExpirationDate(validated.validityMonths);

    const licenseId = generateUUID();
    const db = c.env.MANAGEMENT_DB;
    const now = new Date().toISOString();
    const [updated] = await db.batch([
      db
        .prepare(
          `UPDATE tenants SET license_key = ?, license_tier = ?,
        license_expires_at = ?, updated_at = ? WHERE id = ?`,
        )
        .bind(licenseKey, validated.tier, expiresAt, now, validated.tenantId),
      recordCurrentLicense(db, validated.tenantId, licenseKey, licenseId, now),
    ]);
    if (!updated.meta.changes) throw notFound("Tenant not found", "NOT_FOUND");

    return c.json({
      success: true,
      data: {
        licenseId,
        licenseKey,
        tier: validated.tier,
        features: LICENSE_FEATURES[validated.tier],
        expiresAt,
      },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw badRequest("Validation failed", "VALIDATION_ERROR", error.issues);
    }
    if (error instanceof ApiError) throw error;

    console.error("[Licenses] Generate error:", error);
    throw new ApiError("GENERATE_FAILED", "Failed to generate license", 500);
  }
});

/**
 * Verify license (called by independent deployments)
 * POST /api/v1/licenses/verify
 *
 * PUBLIC endpoint (no management Bearer token): cross-service callers
 * authenticate by presenting a valid tenantId + licenseKey in the body, which
 * this handler validates against the database. It is therefore registered on
 * `publicLicensesRouter`, not the Bearer-protected `router`.
 *
 * NOTE: This endpoint intentionally keeps its own `{ valid, error }` response
 * contract — it is consumed by independent deployments' LicenseService
 * (apps/api/src/services/LicenseService.ts), not by the management portal.
 * Do not convert it to the `{ success, error: { code, message } }` format.
 */
publicLicensesRouter.post("/verify", async (c) => {
  try {
    const body = await c.req.json();
    const validated = verifyLicenseSchema.parse(body);

    // Query license from database
    const result = await c.env.MANAGEMENT_DB.prepare(
      `
      SELECT t.id, t.license_key, t.license_tier, t.license_expires_at, t.status
      FROM tenants t
      WHERE t.id = ? AND t.license_key = ?
    `,
    )
      .bind(validated.tenantId, validated.licenseKey)
      .first<{
        id: string;
        license_key: string;
        license_tier: LicenseTier;
        license_expires_at: string;
        status: string;
      }>();

    if (!result) {
      return c.json({
        valid: false,
        error: "Invalid license key or tenant ID",
      });
    }

    // Check tenant status
    if (result.status !== "active") {
      return c.json({
        valid: false,
        error: `Tenant is ${result.status}`,
      });
    }

    // Check expiration
    if (result.license_expires_at) {
      const expiryDate = new Date(result.license_expires_at);
      if (expiryDate < new Date()) {
        return c.json({
          valid: false,
          error: "License has expired",
          expiresAt: result.license_expires_at,
        });
      }
    }

    // License is valid
    return c.json({
      valid: true,
      tier: result.license_tier,
      features: LICENSE_FEATURES[result.license_tier],
      expiresAt: result.license_expires_at,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return c.json(
        {
          valid: false,
          error: "Invalid request format",
        },
        400,
      );
    }

    console.error("[Licenses] Verify error:", error);
    return c.json(
      {
        valid: false,
        error: "Verification failed",
      },
      500,
    );
  }
});

/**
 * Get license info for tenant
 * GET /api/v1/licenses/:tenantId
 */
router.get("/:tenantId", async (c) => {
  const tenantId = c.req.param("tenantId");

  try {
    const result = await c.env.MANAGEMENT_DB.prepare(
      `
      SELECT id, license_key, license_tier, license_expires_at, status
      FROM tenants
      WHERE id = ?
    `,
    )
      .bind(tenantId)
      .first<{
        id: string;
        license_key: string;
        license_tier: LicenseTier;
        license_expires_at: string;
        status: string;
      }>();

    if (!result) {
      throw notFound("Tenant not found", "NOT_FOUND");
    }

    const isExpired = result.license_expires_at
      ? new Date(result.license_expires_at) < new Date()
      : false;

    return c.json({
      success: true,
      data: {
        tenantId: result.id,
        licenseKey: result.license_key,
        tier: result.license_tier,
        features: LICENSE_FEATURES[result.license_tier],
        expiresAt: result.license_expires_at,
        status: result.status,
        isExpired,
      },
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;

    console.error("[Licenses] Get error:", error);
    throw new ApiError("GET_FAILED", "Failed to get license info", 500);
  }
});

/**
 * Renew license
 * POST /api/v1/licenses/:tenantId/renew
 */
router.post("/:tenantId/renew", async (c) => {
  const tenantId = c.req.param("tenantId");

  try {
    const body = await c.req.json<{ validityMonths?: unknown } | null>();
    const parsed = validityMonthsSchema.safeParse(body?.validityMonths);
    if (!parsed.success)
      throw badRequest("Invalid validity months", "VALIDATION_ERROR");
    const validityMonths = parsed.data;

    // Get current tenant
    const tenant = await c.env.MANAGEMENT_DB.prepare(
      `
      SELECT id, license_tier, license_key, license_expires_at FROM tenants WHERE id = ?
    `,
    )
      .bind(tenantId)
      .first<{
        id: string;
        license_tier: LicenseTier;
        license_key: string;
        license_expires_at: string;
      }>();

    if (!tenant) {
      throw notFound("Tenant not found", "NOT_FOUND");
    }

    // Calculate new expiration (from current expiry or now, whichever is later)
    const currentExpiry = tenant.license_expires_at
      ? new Date(tenant.license_expires_at)
      : new Date();
    const baseDate = currentExpiry > new Date() ? currentExpiry : new Date();
    baseDate.setMonth(baseDate.getMonth() + validityMonths);
    const newExpiresAt = baseDate.toISOString();

    const db = c.env.MANAGEMENT_DB;
    const [updated] = await db.batch([
      db
        .prepare(
          `UPDATE tenants SET license_expires_at = ?, updated_at = ?
        WHERE id = ? AND license_key = ? AND license_expires_at IS ?`,
        )
        .bind(
          newExpiresAt,
          new Date().toISOString(),
          tenantId,
          tenant.license_key,
          tenant.license_expires_at,
        ),
      db
        .prepare(
          `UPDATE licenses SET expires_at = (
        SELECT license_expires_at FROM tenants WHERE id = ?
      ) WHERE license_key = (SELECT license_key FROM tenants WHERE id = ?)`,
        )
        .bind(tenantId, tenantId),
    ]);
    if (!updated.meta.changes)
      throw conflict("License changed, retry", "LICENSE_CHANGED");

    return c.json({
      success: true,
      data: {
        tenantId,
        tier: tenant.license_tier,
        newExpiresAt,
        addedMonths: validityMonths,
      },
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;

    console.error("[Licenses] Renew error:", error);
    throw new ApiError("RENEW_FAILED", "Failed to renew license", 500);
  }
});

/**
 * Upgrade license tier
 * POST /api/v1/licenses/:tenantId/upgrade
 */
router.post("/:tenantId/upgrade", async (c) => {
  const tenantId = c.req.param("tenantId");

  try {
    const body = await c.req.json<{ tier?: unknown }>();
    const newTier = body.tier as LicenseTier;

    if (!["standard", "professional", "enterprise"].includes(newTier)) {
      throw badRequest("Invalid tier", "VALIDATION_ERROR");
    }

    // Get current tenant
    const tenant = await c.env.MANAGEMENT_DB.prepare(
      `
      SELECT id, license_key, license_tier FROM tenants WHERE id = ?
    `,
    )
      .bind(tenantId)
      .first<{
        id: string;
        license_tier: LicenseTier;
        license_key: string;
      }>();

    if (!tenant) {
      throw notFound("Tenant not found", "NOT_FOUND");
    }

    // Generate new license key for new tier
    const newLicenseKey = generateLicenseKey(newTier);

    const db = c.env.MANAGEMENT_DB;
    const now = new Date().toISOString();
    const [updated] = await db.batch([
      db
        .prepare(
          `UPDATE tenants SET license_tier = ?, license_key = ?, updated_at = ?
        WHERE id = ? AND license_key = ? AND license_tier = ?`,
        )
        .bind(
          newTier,
          newLicenseKey,
          now,
          tenantId,
          tenant.license_key,
          tenant.license_tier,
        ),
      recordCurrentLicense(db, tenantId, newLicenseKey, generateUUID(), now),
    ]);
    if (!updated.meta.changes)
      throw conflict("License changed, retry", "LICENSE_CHANGED");

    return c.json({
      success: true,
      data: {
        tenantId,
        previousTier: tenant.license_tier,
        newTier,
        newLicenseKey,
        features: LICENSE_FEATURES[newTier],
      },
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;

    console.error("[Licenses] Upgrade error:", error);
    throw new ApiError("UPGRADE_FAILED", "Failed to upgrade license", 500);
  }
});

export default router;
