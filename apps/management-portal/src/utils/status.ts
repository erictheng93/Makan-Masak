import type { DeploymentStatus, HealthStatus, TenantStatus } from "@/types";

type Translate = (key: string) => string;

/** A status the locale files do not know yet is shown as the server sent it. */
function label(t: Translate, key: string, raw: string) {
  const text = t(key);
  return text === key ? raw : text;
}

const badge = (tone?: "info" | "success" | "warning" | "danger") =>
  tone ? `badge badge-${tone}` : "badge";

const TENANT_TONES = {
  pending: "warning",
  provisioning: "info",
  active: "success",
  suspended: "danger",
  terminated: undefined,
} as const;

export const tenantStatusBadge = (status: TenantStatus) =>
  badge(TENANT_TONES[status]);
export const tenantStatusLabel = (t: Translate, status: TenantStatus) =>
  label(t, `tenants.status.${status}`, status);

const HEALTH_TONES = {
  healthy: "success",
  degraded: "warning",
  down: "danger",
  unknown: undefined,
} as const;

export const healthStatusBadge = (status: HealthStatus) =>
  badge(HEALTH_TONES[status]);
export const healthStatusLabel = (t: Translate, status: HealthStatus) =>
  status === "unknown"
    ? t("common.unknown")
    : label(t, `health.status.${status}`, status);

const DEPLOYMENT = {
  pending: ["warning", "pending"],
  in_progress: ["info", "inProgress"],
  completed: ["success", "completed"],
  failed: ["danger", "failed"],
  rolled_back: [undefined, "rolledBack"],
} as const;

export const deploymentStatusBadge = (status: DeploymentStatus) =>
  badge(DEPLOYMENT[status]?.[0]);
export const deploymentStatusLabel = (t: Translate, status: DeploymentStatus) =>
  label(t, `deployments.status.${DEPLOYMENT[status]?.[1] ?? status}`, status);
