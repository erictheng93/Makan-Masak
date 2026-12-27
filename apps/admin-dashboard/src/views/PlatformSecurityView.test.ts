// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Component } from "vue";
import type { SecurityEvent } from "@/services/securityEventsService";

const list = vi.hoisted(() => vi.fn());

// `@/i18n` is not mocked, so a missing translation shows up as a raw key.
vi.mock("@/services/securityEventsService", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  securityEventsService: { list },
}));

let PlatformSecurityView: Component;

const event = (overrides: Partial<SecurityEvent> = {}): SecurityEvent => ({
  type: "ACCOUNT_LOCKED",
  severity: "HIGH",
  username: "chef",
  restaurantName: "Lucky Noodles",
  ipAddress: "203.0.113.7",
  userAgent: "Safari",
  timestamp: "2026-12-26T14:05:00.000Z",
  ...overrides,
});

async function mountView(): Promise<VueWrapper> {
  const wrapper = mount(PlatformSecurityView);
  await flushPromises();
  return wrapper;
}

const rows = (wrapper: VueWrapper) =>
  wrapper.findAll('[data-testid="security-event"]');

describe("PlatformSecurityView", () => {
  beforeAll(async () => {
    list.mockResolvedValue([]);
    PlatformSecurityView = (await import("./PlatformSecurityView.vue")).default;
    (await mountView()).unmount();
  }, 30_000);

  beforeEach(() => {
    vi.clearAllMocks();
    list.mockResolvedValue([event()]);
  });

  it("shows what happened, to which shop's account, and from which IP", async () => {
    const [row] = rows(await mountView());

    expect(row.attributes("data-type")).toBe("ACCOUNT_LOCKED");
    for (const text of ["帳號鎖定", "chef", "Lucky Noodles", "203.0.113.7"]) {
      expect(row.text()).toContain(text);
    }
  });

  it("says so when the attempt matched no account", async () => {
    list.mockResolvedValue([
      event({
        type: "LOGIN_FAILED",
        username: undefined,
        restaurantName: undefined,
      }),
    ]);

    expect(rows(await mountView())[0].text()).toContain("查無此帳號");
  });

  it("does not claim a lockout by IP was an unknown account", async () => {
    list.mockResolvedValue([
      event({ username: undefined, restaurantName: undefined }),
    ]);

    expect(rows(await mountView())[0].text()).not.toContain("查無此帳號");
  });

  it("asks for the picked type and whole days in the viewer's timezone", async () => {
    const wrapper = await mountView();
    await wrapper.get('[data-testid="security-type"]').setValue("LOGIN_FAILED");
    await wrapper.get('[data-testid="security-from"]').setValue("2026-12-26");
    await wrapper.get('[data-testid="security-to"]').setValue("2026-12-26");
    await flushPromises();

    expect(list).toHaveBeenLastCalledWith({
      page: 1,
      limit: 50,
      type: "LOGIN_FAILED",
      startDate: new Date(2026, 11, 26).toISOString(),
      endDate: new Date(2026, 11, 26, 23, 59, 59, 999).toISOString(),
    });
  });

  it("pages only while a full page came back", async () => {
    list.mockResolvedValue(Array.from({ length: 50 }, () => event()));
    const wrapper = await mountView();
    list.mockResolvedValue([event()]);
    await wrapper.get('[data-testid="security-next"]').trigger("click");
    await flushPromises();

    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    expect(
      wrapper.get('[data-testid="security-next"]').attributes("disabled"),
    ).toBeDefined();
  });

  it("offers a retry after a failure and an empty state without events", async () => {
    list.mockRejectedValueOnce(new Error("down"));
    const wrapper = await mountView();
    expect(wrapper.find('[data-testid="security-error"]').exists()).toBe(true);

    list.mockResolvedValue([]);
    await wrapper.get('[data-testid="security-error"] button').trigger("click");
    await flushPromises();
    expect(wrapper.find('[data-testid="security-empty"]').exists()).toBe(true);
  });
});
