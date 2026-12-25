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

// `@/i18n` is deliberately not mocked: a key-echo stub hides missing keys.
vi.mock("@/services/subscriptionService", () => ({
  subscriptionService: { create, getAll, changePlan },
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

  it("filters by shop name, plan and status", async () => {
    const wrapper = await mountView();
    const rows = () => wrapper.findAll('[data-testid="subscription-row"]');

    await wrapper.get('input[type="search"]').setValue("kopi");
    expect(rows()).toHaveLength(1);
    expect(rows()[0].text()).toContain("Kopi Corner");

    await wrapper.get('input[type="search"]').setValue("");
    const [plan, status] = wrapper.findAll(".ui-panel > select");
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
    await wrapper
      .findAll("button")
      .find((b) => b.text() === "建立訂閱")!
      .trigger("click");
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
});
