import { describe, expect, it, vi } from "vitest";
import { api } from "@/services/api";
import { useEmployeeData } from "./useEmployeeData";

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));
vi.mock("@/services/api", () => ({
  api: { get: vi.fn() },
  unwrapApiList: (payload: unknown) => payload,
}));
vi.mock("@/services/schedulingService", () => ({
  schedulingService: { getSchedules: vi.fn() },
}));

describe("useEmployeeData leave requests", () => {
  it("follows every page, so an old pending request is not cut off", async () => {
    vi.mocked(api.get).mockImplementation(async (url: string, params) => {
      if (url === "/leaves/balances") return { data: { data: [] } } as never;
      const { page } = params as { page: number };
      const length = page === 1 ? 100 : 1;
      return {
        data: { data: Array.from({ length }, (_, id) => ({ id })) },
      } as never;
    });
    const { fetchLeaveData, leaveRequests } = useEmployeeData(() => "user-a");

    await fetchLeaveData("user-a");

    expect(leaveRequests.value).toHaveLength(101);
  });
});
