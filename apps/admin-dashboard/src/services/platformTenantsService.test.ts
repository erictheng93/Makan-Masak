import { beforeEach, describe, expect, it, vi } from "vitest";
import { ensureManagementAuthToken, managementApi } from "@/services/api";
import { platformTenantsService } from "./platformTenantsService";

vi.mock("@/services/api", () => ({
  managementApi: { get: vi.fn() },
  ensureManagementAuthToken: vi.fn(),
  unwrapApiPayload: (payload: { data?: unknown }) => payload.data ?? payload,
}));

describe("platformTenantsService", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads the pagination that sits beside data", async () => {
    vi.mocked(managementApi.get).mockResolvedValueOnce({
      data: {
        success: true,
        data: [{ id: "T-1" }],
        pagination: { page: 2, limit: 20, total: 21, totalPages: 2 },
      },
    } as never);

    const result = await platformTenantsService.list({
      page: 2,
      limit: 20,
      search: "laksa",
    });

    expect(ensureManagementAuthToken).toHaveBeenCalledOnce();
    expect(managementApi.get).toHaveBeenCalledWith(
      "/tenants",
      expect.objectContaining({ page: 2, limit: 20, search: "laksa" }),
    );
    expect(result).toEqual({
      tenants: [{ id: "T-1" }],
      total: 21,
      totalPages: 2,
    });
  });
});
