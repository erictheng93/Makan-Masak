// @vitest-environment jsdom

import { flushPromises, shallowMount } from "@vue/test-utils";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Component } from "vue";
import { api } from "@/services/api";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ restaurantId: "restaurant-1" }),
}));
vi.mock("@/services/api", () => ({ api: { get: vi.fn() } }));

let AnalyticsView: Component;

describe("AnalyticsView CSV export", () => {
  beforeAll(async () => {
    AnalyticsView = (await import("./AnalyticsView.vue")).default;
  }, 30_000);

  it("writes money as plain numbers, so no cell splits in two", async () => {
    const money = (amountCents: number) => [{ currency: "TWD", amountCents }];
    vi.mocked(api.get).mockImplementation(
      async (url: string) =>
        ({
          data: {
            success: url.includes("revenue"),
            data: [
              {
                date: "2026-06-01",
                orderCount: 2,
                revenue: money(123_400_00),
                averageOrderValue: money(61_700_00),
              },
            ],
          },
        }) as never,
    );
    let blob!: Blob;
    URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), "blob:x"));
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const wrapper = shallowMount(AnalyticsView);
    await flushPromises();
    (wrapper.vm as unknown as { exportReport: () => void }).exportReport();

    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blob);
    });
    expect(text).toContain("2026-06-01,2,123400,61700");
  });
});
