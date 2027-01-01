// @vitest-environment jsdom

import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Component } from "vue";
import type { AuditLog } from "@/services/auditLogService";

const list = vi.hoisted(() => vi.fn());
const authState = vi.hoisted(() => ({
  restaurantId: "shop-1" as string | null,
}));

// `@/i18n` is not mocked, so a missing translation shows up as a raw key.
vi.mock("@/stores/auth", () => ({ useAuthStore: () => authState }));
vi.mock("@/services/auditLogService", () => ({ auditLogService: { list } }));

let AuditLogView: Component;

function log(overrides: Partial<AuditLog> = {}): AuditLog {
  return {
    id: 1,
    action: "menu_update",
    resource: "menu_items",
    resourceId: "5",
    resourceLabel: null,
    changes: {
      before: { priceCents: 12000 },
      after: { priceCents: 15000 },
      metadata: { name: "牛肉麵" },
    },
    createdAt: Date.UTC(2026, 11, 22),
    actor: { name: "阿明", role: 1 },
    ...overrides,
  };
}

const answer = (logs: AuditLog[], hasMore = false) =>
  list.mockResolvedValue({ logs, page: 1, hasMore });

async function mountView(): Promise<VueWrapper> {
  const wrapper = mount(AuditLogView);
  await flushPromises();
  return wrapper;
}

const changes = (wrapper: VueWrapper) =>
  wrapper
    .findAll('[data-testid="audit-change"]')
    .map((row) => row.text().replace(/\s+/g, " "));

describe("AuditLogView", () => {
  beforeAll(async () => {
    answer([log()]);
    AuditLogView = (await import("./AuditLogView.vue")).default;
    (await mountView()).unmount();
  }, 30_000);

  beforeEach(() => {
    vi.clearAllMocks();
    authState.restaurantId = "shop-1";
    answer([log()]);
  });

  it("shows who changed a price, from what, to what", async () => {
    const wrapper = await mountView();

    expect(list).toHaveBeenCalledWith(
      "shop-1",
      expect.objectContaining({ page: 1, category: undefined }),
    );
    expect(wrapper.text()).toContain("修改菜單品項「牛肉麵」");
    expect(wrapper.text()).toContain("阿明 · 店主");
    expect(changes(wrapper)).toEqual([
      expect.stringMatching(/^價格 ?NT\$ ?120 ?改為 ?NT\$ ?150$/),
    ]);
  });

  it("names order steps, automatic changes and platform admins", async () => {
    answer([
      log({
        id: 1,
        action: "order_confirm",
        resource: "orders",
        resourceLabel: "A-0007",
        changes: {
          before: { status: "pending" },
          after: { status: "confirmed" },
          metadata: { event: "ORDER_STATUS_CHANGED" },
        },
        actor: null,
      }),
      log({
        id: 2,
        action: "user_role_change",
        resource: "users",
        resourceLabel: "小華",
        changes: { before: { role: 3 }, after: { role: 4 } },
        actor: { name: null, role: 0 },
      }),
    ]);
    const wrapper = await mountView();
    const [order, role] = wrapper.findAll('[data-testid="audit-entry"]');

    expect(order.text()).toContain("訂單「A-0007」狀態變更");
    expect(order.text()).toContain("顧客或系統");
    expect(order.text()).toMatch(/待確認\s*改為\s*已確認/);
    expect(role.text()).toContain("變更員工「小華」的角色");
    expect(role.text()).toContain("平台管理員");
  });

  it("groups the entries under one heading per day", async () => {
    answer([
      log({ id: 1, createdAt: new Date(2026, 11, 22, 9).getTime() }),
      log({ id: 2, createdAt: new Date(2026, 11, 22, 18).getTime() }),
      log({ id: 3, createdAt: new Date(2026, 11, 21, 9).getTime() }),
    ]);
    const wrapper = await mountView();

    expect(wrapper.findAll('[data-testid="audit-day"]')).toHaveLength(2);
    expect(wrapper.findAll('[data-testid="audit-entry"]')).toHaveLength(3);
  });

  it("restarts from page one when the category changes", async () => {
    answer([log()], true);
    const wrapper = await mountView();
    await wrapper.find('[data-testid="audit-next"]').trigger("click");
    await flushPromises();
    expect(list).toHaveBeenLastCalledWith(
      "shop-1",
      expect.objectContaining({ page: 2 }),
    );

    await wrapper.find('[data-testid="audit-filter-orders"]').trigger("click");
    await flushPromises();
    expect(list).toHaveBeenLastCalledWith(
      "shop-1",
      expect.objectContaining({ page: 1, category: "orders" }),
    );
  });

  it("covers the whole picked day in local time", async () => {
    const wrapper = await mountView();
    await wrapper
      .find('[data-testid="audit-filter-from"]')
      .setValue("2026-12-22");
    await wrapper
      .find('[data-testid="audit-filter-to"]')
      .setValue("2026-12-22");
    await flushPromises();

    expect(list).toHaveBeenLastCalledWith(
      "shop-1",
      expect.objectContaining({
        from: new Date(2026, 11, 22).getTime(),
        to: new Date(2026, 11, 23).getTime() - 1,
      }),
    );
  });

  it("keeps the newest filter's answer when an older one arrives late", async () => {
    const wrapper = await mountView();
    let resolveSlow: (value: unknown) => void = () => {};
    list.mockReturnValueOnce(new Promise((done) => (resolveSlow = done)));
    await wrapper.find('[data-testid="audit-filter-menu"]').trigger("click");
    answer([]);
    await wrapper.find('[data-testid="audit-filter-staff"]').trigger("click");
    await flushPromises();
    resolveSlow({ logs: [log()], page: 1, hasMore: false });
    await flushPromises();

    expect(wrapper.find('[data-testid="audit-empty"]').exists()).toBe(true);
  });

  it("offers a retry when loading fails", async () => {
    list.mockRejectedValueOnce(new Error("offline"));
    const wrapper = await mountView();
    expect(wrapper.find('[data-testid="audit-error"]').text()).toContain(
      "無法載入操作紀錄",
    );

    await wrapper.find('[data-testid="load-error-retry"]').trigger("click");
    await flushPromises();
    expect(wrapper.findAll('[data-testid="audit-entry"]')).toHaveLength(1);
  });

  it("asks for a shop instead of loading without one", async () => {
    authState.restaurantId = null;
    const wrapper = await mountView();

    expect(wrapper.find('[data-testid="audit-no-restaurant"]').exists()).toBe(
      true,
    );
    expect(list).not.toHaveBeenCalled();
  });

  it("says a wage or key changed without a value, and names the target", async () => {
    answer([
      log({
        action: "user_update",
        resource: "users",
        resourceLabel: "小美",
        changes: {
          before: { hourlyRateCents: "***", isActive: true },
          after: { hourlyRateCents: "***", isActive: false },
        },
      }),
      log({
        id: 2,
        action: "record_update",
        resource: "shop_payment_credentials",
        changes: {
          before: { secret: "***" },
          after: { secret: "***" },
          metadata: { name: "grabpay" },
        },
      }),
    ]);
    const wrapper = await mountView();

    expect(wrapper.text()).toContain("小美");
    expect(wrapper.text()).toContain("GrabPay");
    expect(wrapper.text()).toContain("時薪");
    expect(wrapper.text()).toContain("金鑰");
    expect(wrapper.text()).not.toMatch(/\*\*\*|NaN|auditLog\./);
  });

  it("does not credit a failed sign-in to anyone", async () => {
    answer([
      log({
        action: "login_failed",
        resource: "logins",
        resourceLabel: "小美",
        changes: null,
        actor: null,
      }),
    ]);
    const wrapper = await mountView();

    expect(wrapper.text()).toContain("小美");
    expect(wrapper.text()).toContain("身分未驗證");
    expect(wrapper.text()).not.toContain("auditLog.");
  });

  it("marks the old rows busy while the next ones load", async () => {
    const wrapper = await mountView();
    list.mockReturnValueOnce(new Promise(() => {}));
    await wrapper.get('[data-testid="audit-filter-all"]').trigger("click");

    expect(
      wrapper.get('[data-testid="audit-list"]').attributes("aria-busy"),
    ).toBe("true");
  });
});
