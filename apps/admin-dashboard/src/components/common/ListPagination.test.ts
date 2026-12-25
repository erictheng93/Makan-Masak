// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import ListPagination from "./ListPagination.vue";

vi.mock("@/i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key} ${Object.values(params).join("/")}` : key,
  }),
}));

const build = (props: { page: number; pages: number; total: number }) =>
  mount(ListPagination, { props: { ...props, testId: "orders" } });

describe("ListPagination", () => {
  it("asks for the neighbouring page", async () => {
    const wrapper = build({ page: 2, pages: 4, total: 78 });
    expect(wrapper.text()).toContain("78/2/4");

    await wrapper.get('[data-testid="orders-previous-page"]').trigger("click");
    await wrapper.get('[data-testid="orders-next-page"]').trigger("click");

    expect(wrapper.emitted("change")).toEqual([[1], [3]]);
  });

  it("stops at both ends", () => {
    const first = build({ page: 1, pages: 2, total: 30 });
    const last = build({ page: 2, pages: 2, total: 30 });
    const disabled = (w: typeof first, side: string) =>
      w.get(`[data-testid="orders-${side}-page"]`).attributes("disabled");

    expect(disabled(first, "previous")).toBeDefined();
    expect(disabled(first, "next")).toBeUndefined();
    expect(disabled(last, "previous")).toBeUndefined();
    expect(disabled(last, "next")).toBeDefined();
  });

  it("stays away when everything fits on one page", () => {
    expect(build({ page: 1, pages: 1, total: 8 }).find("nav").exists()).toBe(
      false,
    );
  });
});
