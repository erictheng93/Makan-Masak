import {
  ensureManagementAuthToken,
  managementApi,
  unwrapApiPayload,
} from "@/services/api";

export const TENANT_STATUSES = [
  "active",
  "pending",
  "provisioning",
  "suspended",
  "terminated",
] as const;

export type TenantStatus = (typeof TENANT_STATUSES)[number];

export interface PlatformTenant {
  id: string;
  businessName: string;
  contactEmail: string;
  contactPhone?: string | null;
  status: TenantStatus;
  platformRestaurantId?: string | null;
  ownerUsername?: string | null;
  createdAt: string;
}

export interface PlatformTenantList {
  tenants: PlatformTenant[];
  total: number;
  totalPages: number;
}

export const platformTenantsService = {
  async list(params: {
    page: number;
    limit: number;
    search?: string;
    status?: TenantStatus;
  }): Promise<PlatformTenantList> {
    await ensureManagementAuthToken();
    const response = await managementApi.get<PlatformTenant[]>(
      "/tenants",
      params,
    );
    // `pagination` sits beside `data` in this envelope, not inside it.
    const { pagination } = response.data as unknown as {
      pagination: { total: number; totalPages: number };
    };
    return {
      tenants: unwrapApiPayload<PlatformTenant[]>(response.data),
      total: pagination.total,
      totalPages: pagination.totalPages,
    };
  },
};
