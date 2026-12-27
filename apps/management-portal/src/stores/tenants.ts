/**
 * Tenants Store
 * 租戶狀態管理
 */

import { defineStore } from "pinia";
import { ref, computed } from "vue";
import {
  tenantsApi,
  deploymentsApi,
  healthApi,
  licensesApi,
} from "@/services/api";
import type {
  Tenant,
  TenantResource,
  DeploymentLog,
  DeploymentType,
  HealthCheck,
  License,
  OperatorOnboardingRequest,
  UpdateTenantRequest,
  TenantStatus,
} from "@/types";

type TenantHealthSummaryPayload = {
  recentChecks?: Array<{
    id?: string;
    tenantId?: string;
    status?: HealthCheck["status"];
    responseTimeMs?: number | null;
    checkedAt?: string;
    details?: HealthCheck["details"];
  }>;
};

type TenantLicenseSummaryPayload = {
  id?: string;
  tenantId?: string;
  licenseKey?: string;
  tier?: License["tier"];
  expiresAt?: string;
  revokedAt?: string;
  revokeReason?: string;
  createdAt?: string;
};

function normalizeTenantHealthChecks(
  tenantId: string,
  payload: HealthCheck[] | TenantHealthSummaryPayload,
): HealthCheck[] {
  if (Array.isArray(payload)) return payload;

  return (payload.recentChecks ?? [])
    .filter((check) => check.status && check.checkedAt)
    .map((check, index) => ({
      id: check.id ?? `${tenantId}-health-${index}`,
      tenantId: check.tenantId ?? tenantId,
      status: check.status!,
      responseTimeMs: check.responseTimeMs ?? undefined,
      checkedAt: check.checkedAt!,
      details: check.details,
    }));
}

function normalizeTenantLicenses(
  tenantId: string,
  payload: License[] | TenantLicenseSummaryPayload,
): License[] {
  if (Array.isArray(payload)) return payload;
  if (!payload.licenseKey || !payload.tier) return [];

  return [
    {
      id: payload.id ?? `${tenantId}-license`,
      tenantId: payload.tenantId ?? tenantId,
      licenseKey: payload.licenseKey,
      tier: payload.tier,
      expiresAt: payload.expiresAt,
      revokedAt: payload.revokedAt,
      revokeReason: payload.revokeReason,
      createdAt:
        payload.createdAt ?? payload.expiresAt ?? new Date(0).toISOString(),
    },
  ];
}

export const useTenantsStore = defineStore("tenants", () => {
  // 狀態
  const tenants = ref<Tenant[]>([]);
  const currentTenant = ref<Tenant | null>(null);
  const currentResources = ref<TenantResource[]>([]);
  const currentDeployments = ref<DeploymentLog[]>([]);
  const currentHealthChecks = ref<HealthCheck[]>([]);
  const currentLicenses = ref<License[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  // 計算屬性
  const activeTenants = computed(() =>
    tenants.value.filter((t) => t.status === "active"),
  );

  const pendingTenants = computed(() =>
    tenants.value.filter(
      (t) => t.status === "pending" || t.status === "provisioning",
    ),
  );

  const totalTenants = computed(() => tenants.value.length);

  const statusCounts = computed(() => {
    const counts: Record<TenantStatus, number> = {
      pending: 0,
      provisioning: 0,
      active: 0,
      suspended: 0,
      terminated: 0,
    };
    tenants.value.forEach((t) => {
      counts[t.status]++;
    });
    return counts;
  });

  // 方法
  let listRequest = 0;
  async function fetchTenants() {
    const request = ++listRequest;
    loading.value = true;
    error.value = null;
    try {
      // The dashboard, search and bulk actions all use the complete list.
      const limit = 100;
      const first = await tenantsApi.list({ page: 1, limit });
      const rows = new Map(first.data.map((tenant) => [tenant.id, tenant]));
      for (let page = 2; page <= first.pagination.totalPages; page++) {
        if (request !== listRequest) return;
        const next = await tenantsApi.list({ page, limit });
        for (const tenant of next.data) rows.set(tenant.id, tenant);
      }
      if (request === listRequest) tenants.value = [...rows.values()];
    } catch (e) {
      if (request !== listRequest) return;
      error.value = e instanceof Error ? e.message : "獲取租戶列表失敗";
      throw e;
    } finally {
      if (request === listRequest) loading.value = false;
    }
  }

  let detailRequest = 0;
  async function fetchTenant(id: string) {
    clearCurrentTenant();
    const request = detailRequest;
    try {
      const [tenant, resources, deployments, health, licenses] =
        await Promise.all([
          tenantsApi.get(id),
          tenantsApi.getResources(id),
          deploymentsApi.getHistory(id),
          healthApi.getTenantStatus(id),
          licensesApi.getTenantLicense(id),
        ]);
      if (request !== detailRequest) return;
      currentResources.value = resources;
      currentDeployments.value = deployments;
      currentHealthChecks.value = normalizeTenantHealthChecks(id, health);
      currentLicenses.value = normalizeTenantLicenses(id, licenses);
      currentTenant.value = tenant;
    } catch (error) {
      if (request === detailRequest) throw error;
    }
  }

  async function refreshTenant(id: string) {
    if (currentTenant.value?.id !== id) return;
    const request = detailRequest;
    const tenant = await tenantsApi.get(id);
    if (request === detailRequest) currentTenant.value = tenant;
  }

  async function createTenant(data: OperatorOnboardingRequest) {
    loading.value = true;
    error.value = null;
    try {
      const result = await tenantsApi.create(data);
      // 核准後才有租戶列；重抓列表即可，申請本身不在租戶列表裡。
      // 列表重抓失敗不代表建立失敗：error 已記錄，列表頁會提供重試。
      if (result.approval) await fetchTenants().catch(() => {});
      return result;
    } catch (e) {
      error.value = e instanceof Error ? e.message : "創建租戶失敗";
      throw e;
    } finally {
      loading.value = false;
    }
  }

  async function updateTenant(id: string, data: UpdateTenantRequest) {
    loading.value = true;
    error.value = null;
    try {
      const tenant = await tenantsApi.update(id, data);
      const index = tenants.value.findIndex((t) => t.id === id);
      if (index !== -1) {
        tenants.value[index] = tenant;
      }
      if (currentTenant.value?.id === id) {
        currentTenant.value = tenant;
      }
      return tenant;
    } catch (e) {
      error.value = e instanceof Error ? e.message : "更新租戶失敗";
      throw e;
    } finally {
      loading.value = false;
    }
  }

  async function deleteTenant(id: string) {
    loading.value = true;
    error.value = null;
    try {
      await tenantsApi.delete(id);
      tenants.value = tenants.value.filter((t) => t.id !== id);
    } catch (e) {
      error.value = e instanceof Error ? e.message : "刪除租戶失敗";
      throw e;
    } finally {
      loading.value = false;
    }
  }

  async function provisionTenant(id: string) {
    const request = detailRequest;
    const resources = await deploymentsApi.provision(id);
    if (request === detailRequest) currentResources.value = resources;
    return resources;
  }

  async function deployTenant(
    id: string,
    targetVersion: string,
    deploymentType?: DeploymentType,
  ) {
    const request = detailRequest;
    const deployment = await deploymentsApi.deploy({
      tenantId: id,
      targetVersion,
      deploymentType,
    });
    if (request === detailRequest) currentDeployments.value.unshift(deployment);
    return deployment;
  }

  function clearCurrentTenant() {
    detailRequest++;
    currentTenant.value = null;
    currentResources.value = [];
    currentDeployments.value = [];
    currentHealthChecks.value = [];
    currentLicenses.value = [];
  }

  return {
    // 狀態
    tenants,
    currentTenant,
    currentResources,
    currentDeployments,
    currentHealthChecks,
    currentLicenses,
    loading,
    error,

    // 計算屬性
    activeTenants,
    pendingTenants,
    totalTenants,
    statusCounts,

    // 方法
    fetchTenants,
    fetchTenant,
    createTenant,
    updateTenant,
    deleteTenant,
    refreshTenant,
    provisionTenant,
    deployTenant,
    clearCurrentTenant,
  };
});
