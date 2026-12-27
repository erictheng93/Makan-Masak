import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Router } from "vue-router";

vi.mock("@/stores/auth", () => ({
  useAuthStore: () => ({ isAuthenticated: false, checkAuth: vi.fn() }),
}));

describe("scroll position between pages", () => {
  let router: Router;
  beforeAll(async () => {
    ({ default: router } = await import("@/router"));
  }, 30_000);

  const scroll = (to: string, from: string) =>
    router.options.scrollBehavior!(
      router.resolve(to) as never,
      router.resolve(from) as never,
      null,
    );

  it("stays where it is when only the filters in the address change", () => {
    expect(
      scroll(
        "/markets/fengjia?vendorQ=雞排",
        "/markets/fengjia#market-vendors",
      ),
    ).toBe(false);
  });

  it("starts another page at its top", () => {
    expect(scroll("/markets/raohe", "/markets/fengjia")).toEqual({ top: 0 });
  });

  it("follows a link to a section of the same page", () => {
    expect(
      scroll("/markets/fengjia#market-maps", "/markets/fengjia"),
    ).toMatchObject({ el: "#market-maps" });
  });
});
