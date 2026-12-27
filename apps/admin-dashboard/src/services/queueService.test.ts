import { describe, expect, it, vi } from "vitest";
import { queueService } from "./queueService";
import { apiClient } from "./api";

vi.mock("./api", () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
  unwrapApiData: (response: { data: { data: unknown } }) => response.data.data,
}));

describe("queueService.getQueue", () => {
  it("treats a party that confirmed its call as called, not as still waiting", async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: {
        success: true,
        data: {
          queue: [
            {
              id: "w1",
              status: "confirmed",
              tableId: 3,
              hasPaidPreOrder: true,
            },
          ],
        },
      },
    } as never);

    expect(await queueService.getQueue("restaurant-1")).toEqual([
      expect.objectContaining({
        status: "called",
        assignedTableId: 3,
        hasPaidPreOrder: true,
      }),
    ]);
  });
});
