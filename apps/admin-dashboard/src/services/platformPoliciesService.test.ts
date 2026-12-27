import { beforeEach, describe, expect, it, vi } from "vitest";
import { ensureManagementAuthToken, managementApi } from "@/services/api";
import { platformPoliciesService } from "./platformPoliciesService";

vi.mock("@/services/api", () => ({
  managementApi: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
  ensureManagementAuthToken: vi.fn(),
  unwrapApiPayload: (payload: { data?: unknown }) => payload.data ?? payload,
}));

describe("platformPoliciesService", () => {
  beforeEach(() => vi.clearAllMocks());

  it("sends the acknowledged count only when there is one", async () => {
    const scope = { type: "country", id: "TW" } as const;
    await platformPoliciesService.set(scope, "modules.disabled", ["pos"]);
    await platformPoliciesService.set(scope, "modules.disabled", ["pos"], 3);

    const path = "/admin/policies/country/TW/modules.disabled";
    expect(ensureManagementAuthToken).toHaveBeenCalledTimes(2);
    expect(managementApi.put).toHaveBeenNthCalledWith(1, path, {
      value: ["pos"],
    });
    expect(managementApi.put).toHaveBeenNthCalledWith(2, path, {
      value: ["pos"],
      acknowledgeRestaurantsWithoutCountry: 3,
    });
  });

  it("walks every page of markets", async () => {
    vi.mocked(managementApi.get)
      .mockResolvedValueOnce({
        data: { data: { markets: [{ id: "m-1" }], total: 2 } },
      } as never)
      .mockResolvedValueOnce({
        data: { data: { markets: [{ id: "m-101" }], total: 2 } },
      } as never);

    const markets = await platformPoliciesService.listMarkets();

    expect(markets.map((market) => market.id)).toEqual(["m-1", "m-101"]);
    expect(managementApi.get).toHaveBeenLastCalledWith("/markets", {
      limit: 100,
      page: 2,
    });
  });
});
