import { expect, it, vi } from "vitest";
import { VersionSyncService } from "./VersionSyncService";

it("stops the rollout and persists a returned canary deployment failure", async () => {
  const values = new Map([
    [
      "update_plan:verification",
      JSON.stringify({
        id: "verification",
        targetVersion: "1.2.0",
        strategy: "canary",
        tenantIds: ["tenant-1", "tenant-2"],
        status: "planned",
      }),
    ],
  ]);
  const deployToTenant = vi.fn(async () => ({
    success: false,
    deploymentId: "deployment-1",
    error: "Bundle not found",
  }));
  const service = new VersionSyncService({
    CACHE_KV: {
      get: async (key: string) => values.get(key) ?? null,
      put: async (key: string, value: string) => values.set(key, value),
    },
    MANAGEMENT_DB: {
      prepare: () => ({
        bind: () => ({
          all: async () => ({
            results: [
              { id: "tenant-1", business_name: "Demo", status: "active" },
              { id: "tenant-2", business_name: "Second", status: "active" },
            ],
          }),
        }),
      }),
    },
  } as never);
  Object.assign(service, { provisioningService: { deployToTenant } });

  const progress = await service.executeBatchUpdatePlan("verification");

  expect(deployToTenant).toHaveBeenCalledOnce();
  expect(deployToTenant).toHaveBeenCalledWith("tenant-1", "1.2.0");
  expect(progress).toMatchObject({
    completedTenants: 0,
    failedTenants: 1,
    pendingTenants: 1,
    results: [
      {
        tenantId: "tenant-1",
        deploymentId: "deployment-1",
        error: "Bundle not found",
        status: "failed",
      },
      { tenantId: "tenant-2", status: "pending" },
    ],
  });
  expect(JSON.parse(values.get("update_plan:verification")!)).toMatchObject({
    status: "failed",
  });
  expect(await service.getUpdatePlanProgress("verification")).toEqual(progress);
});
