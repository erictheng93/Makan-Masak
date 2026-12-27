import { describe, expect, it, vi } from "vitest";
import { menuApi } from "@/services/menuApi";
import { prepareMenu } from "@/services/prefetchMenu";

/** Page files fetched, in order. */
const downloaded = vi.hoisted(() => [] as string[]);

vi.mock("@/services/api", () => ({ apiClient: {} }));
vi.mock("@/services/menuApi", () => ({
  menuApi: {
    getMenu: vi.fn(async () => ({})),
    getRestaurant: vi.fn(async () => ({})),
    validateTable: vi.fn(async () => ({ isValid: true })),
  },
}));
vi.mock("@/views/MenuView.vue", () => {
  downloaded.push("MenuView");
  return { default: {} };
});
vi.mock("@/views/ShopMenuView.vue", () => {
  downloaded.push("ShopMenuView");
  return { default: {} };
});

describe("prepareMenu", () => {
  it("fetches a table's menu page along with its data", async () => {
    prepareMenu("restaurant-1", 3);

    await vi.waitFor(() => expect(downloaded).toEqual(["MenuView"]));
    expect(menuApi.getMenu).toHaveBeenCalledExactlyOnceWith("restaurant-1", 3);
    expect(menuApi.validateTable).toHaveBeenCalledExactlyOnceWith(
      "restaurant-1",
      3,
    );
  });

  it("fetches the takeaway menu page when there is no table", async () => {
    downloaded.length = 0;
    prepareMenu("restaurant-2");

    await vi.waitFor(() => expect(downloaded).toEqual(["ShopMenuView"]));
    expect(menuApi.getMenu).toHaveBeenLastCalledWith("restaurant-2", undefined);
    expect(menuApi.getRestaurant).toHaveBeenLastCalledWith("restaurant-2");
  });
});
