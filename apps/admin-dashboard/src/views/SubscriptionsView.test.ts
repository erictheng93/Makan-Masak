// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Component } from "vue";
import type { Subscription } from "@/services/subscriptionService";

const create = vi.hoisted(() => vi.fn());
const getAll = vi.hoisted(() => vi.fn());
const changePlan = vi.hoisted(() => vi.fn());
const getImpact = vi.hoisted(() => vi.fn());
const confirmModal = vi.hoisted(() => vi.fn());
const setActive = vi.hoisted(() => vi.fn());
const updateModules = vi.hoisted(() => vi.fn());

// `@/i18n` is deliberately not mocked: a key-echo stub hides missing keys.
vi.mock("@/services/subscriptionService", () => ({
  subscriptionService: {
    create,
    getAll,
    changePlan,
    setActive,
    updateModules,
  },
}));
vi.mock("@/services/planService", () => ({ planService: { getImpact } }));
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm: confirmModal }),
}));
vi.mock("vue-toastification", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/billing/UsageTab.vue", () => ({
  default: { template: "<div />" },
}));

const DAY_MS = 24 * 60 * 60 * 1000;

function buildSubscription(
  overrides: Partial<Subscription> = {},
): Subscription {
  return {
    id: "sub-1",
    restaurantId: "rest-1",
    planTier: "pro",
    moduleOverrides: {},
    isActive: true,
    trialEndsAt: null,
    billingCycleStartAt: null,
    billingCycleEndAt: null,
    pendingPlanTier: null,
    pendingEffectiveAt: null,
    notes: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    effectiveModules: {},
    ...overrides,
  };
}

let SubscriptionsView: Component;

async function mountView() {
  const wrapper = mount(SubscriptionsView, {
    global: { stubs: { Teleport: true } },
  });
  await flushPromises();
  return wrapper;
}

describe("SubscriptionsView", () => {
  beforeAll(async () => {
    SubscriptionsView = (await import("./SubscriptionsView.vue")).default;
  }, 30_000);

  beforeEach(() => {
    vi.clearAllMocks();
    getAll.mockResolvedValue([
      buildSubscription({
        restaurantName: "阿明小吃",
        moduleOverrides: { pos: true },
        effectiveModules: { pos: true, menu_management: true, coupons: false },
        pendingPlanTier: "basic",
        pendingEffectiveAt: "2027-01-15T00:00:00.000Z",
      }),
      buildSubscription({
        id: "sub-2",
        restaurantName: "Kopi Corner",
        restaurantId: "rest-2",
        planTier: "trial",
        isActive: false,
        trialEndsAt: new Date(Date.now() + 3 * DAY_MS).toISOString(),
      }),
    ]);
    getImpact.mockResolvedValue({
      toTier: "basic",
      lostModules: [],
      items: [],
    });
  });

  it("summarises the list and shows names, trial and pending downgrade", async () => {
    const wrapper = await mountView();
    const stat = (key: string) =>
      wrapper.get(`[data-testid="subscription-stat-${key}"] dd`).text();

    expect(stat("total")).toBe("2");
    expect(stat("active")).toBe("1");
    expect(stat("trialEndingSoon")).toBe("1");
    expect(stat("pendingDowngrade")).toBe("1");
    expect(stat("inactive")).toBe("1");
    expect(wrapper.text()).toContain("阿明小吃");
    expect(
      wrapper.get('[data-testid="subscription-pending"]').text(),
    ).toContain("基礎版");
    expect(wrapper.text()).toContain("剩 3 天");
  });

  it("names what did not load above the reason", async () => {
    getAll.mockRejectedValueOnce({ response: { status: 500 } });
    const wrapper = await mountView();
    const problem = wrapper.get('[role="alert"]');
    expect(problem.get("h2").text()).toBe("載入訂閱資料失敗");
    expect(problem.text()).toContain("系統暫時無法處理");
  });

  it("filters by shop name, plan and status", async () => {
    const wrapper = await mountView();
    const rows = () => wrapper.findAll('[data-testid="subscription-row"]');

    await wrapper.get('input[type="search"]').setValue("kopi");
    expect(rows()).toHaveLength(1);
    expect(rows()[0].text()).toContain("Kopi Corner");

    await wrapper.get('input[type="search"]').setValue("");
    const plan = wrapper.get('[data-testid="subscription-filter-plan"]');
    const status = wrapper.get('[data-testid="subscription-filter-status"]');
    await plan.setValue("pro");
    expect(rows()).toHaveLength(1);
    await status.setValue("inactive");
    expect(rows()).toHaveLength(0);
    expect(wrapper.text()).toContain("沒有符合條件的訂閱");
  });

  it("omits a hidden trial date when creating a paid subscription", async () => {
    const wrapper = await mountView();
    await wrapper.get("button").trigger("click");
    await wrapper.get('input[type="text"]').setValue("rest-3");
    await wrapper.get('input[type="date"]').setValue("2027-01-01");
    await wrapper.findAll("select").at(-1)!.setValue("basic");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(create).toHaveBeenCalledWith({
      restaurantId: "rest-3",
      planTier: "basic",
    });
    expect(getAll).toHaveBeenCalledTimes(2);
  });

  it("asks for confirmation with the impact before changing a plan", async () => {
    const wrapper = await mountView();
    const select = wrapper.get('[data-testid="subscription-row"] select');

    confirmModal.mockResolvedValue(false);
    await select.setValue("basic");
    await flushPromises();

    expect(getImpact).toHaveBeenCalledWith("basic", "rest-1");
    expect(confirmModal).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "warning",
        sections: expect.arrayContaining([
          expect.objectContaining({ caution: true }),
        ]),
      }),
    );
    expect(changePlan).not.toHaveBeenCalled();
    expect((select.element as HTMLSelectElement).value).toBe("pro");

    confirmModal.mockResolvedValue(true);
    changePlan.mockResolvedValue(buildSubscription({ planTier: "basic" }));
    await select.setValue("basic");
    await flushPromises();

    expect(changePlan).toHaveBeenCalledWith("rest-1", "basic", "pro");
    expect((select.element as HTMLSelectElement).value).toBe("basic");
    expect(wrapper.text()).toContain("阿明小吃");
  });

  it("blocks the change while a cash shift is open", async () => {
    getImpact.mockResolvedValue({
      toTier: "basic",
      lostModules: ["pos"],
      items: [{ key: "open_cash_shift", count: 1, blocking: false }],
    });
    confirmModal.mockResolvedValue(false);
    const wrapper = await mountView();

    await wrapper
      .get('[data-testid="subscription-row"] select')
      .setValue("basic");
    await flushPromises();

    expect(confirmModal).toHaveBeenCalledWith(
      expect.objectContaining({ confirmDisabled: true }),
    );
  });

  it("asks before the kill switch, naming the shop", async () => {
    const wrapper = await mountView();
    const toggle = () =>
      wrapper.get('[data-testid="subscription-row"] input[role="switch"]');

    confirmModal.mockResolvedValue(false);
    await toggle().setValue(false);
    await flushPromises();

    expect(confirmModal).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "danger",
        message: expect.stringContaining("阿明小吃"),
      }),
    );
    expect(setActive).not.toHaveBeenCalled();
    expect((toggle().element as HTMLInputElement).checked).toBe(true);

    confirmModal.mockResolvedValue(true);
    setActive.mockResolvedValue(buildSubscription({ isActive: false }));
    await toggle().setValue(false);
    await flushPromises();

    expect(setActive).toHaveBeenCalledWith("rest-1", false);
    expect((toggle().element as HTMLInputElement).checked).toBe(false);
  });

  it("says in words where each module comes from and confirms an override", async () => {
    const wrapper = await mountView();
    await wrapper
      .get('[data-testid="subscription-modules-rest-1"]')
      .trigger("click");
    const row = (key: string) =>
      wrapper.get(`[data-testid="subscription-module-${key}"]`);

    expect(row("pos").text()).toContain("手動開啟");
    expect(row("menu_management").text()).toContain("方案內含");
    expect(row("coupons").text()).toContain("方案未含");

    confirmModal.mockResolvedValue(false);
    await row("menu_management").get("input").setValue(false);
    await flushPromises();

    expect(confirmModal).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringMatching(/阿明小吃.*菜單管理/),
      }),
    );
    expect(updateModules).not.toHaveBeenCalled();
    expect(
      (row("menu_management").get("input").element as HTMLInputElement).checked,
    ).toBe(true);

    confirmModal.mockResolvedValue(true);
    updateModules.mockResolvedValue(
      buildSubscription({
        moduleOverrides: { pos: true, menu_management: false },
        effectiveModules: { pos: true, menu_management: false },
      }),
    );
    await row("menu_management").get("input").setValue(false);
    await flushPromises();

    expect(updateModules).toHaveBeenCalledWith("rest-1", {
      pos: true,
      menu_management: false,
    });
    expect(row("menu_management").text()).toContain("手動關閉");
  });

  it("shows a module change at once and rolls back only that module on failure", async () => {
    let fail!: (error: Error) => void;
    updateModules.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    setActive.mockResolvedValue(
      buildSubscription({
        isActive: false,
        moduleOverrides: { pos: true },
        effectiveModules: { pos: true, menu_management: true },
      }),
    );
    confirmModal.mockResolvedValue(true);
    const wrapper = await mountView();
    await wrapper
      .get('[data-testid="subscription-modules-rest-1"]')
      .trigger("click");
    const row = () =>
      wrapper.get('[data-testid="subscription-module-menu_management"]');

    await row().get("input").setValue(false);
    await flushPromises();
    expect(row().text()).toContain("手動關閉");

    const kill = wrapper.get(
      '[data-testid="subscription-row"] input[role="switch"]',
    );
    await kill.setValue(false);
    await flushPromises();

    fail(new Error("offline"));
    await flushPromises();
    expect(row().text()).toContain("方案內含");
    expect((kill.element as HTMLInputElement).checked).toBe(false);
  });
});
