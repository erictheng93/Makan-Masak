import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it } from "vitest";
import OrderCard from "./OrderCard.vue";
import type { KitchenOrder, KitchenOrderItem } from "@/types";

const buildItem = (
  id: number,
  status: KitchenOrderItem["status"],
): KitchenOrderItem => ({
  id,
  name: `Dish ${id}`,
  quantity: 1,
  status,
  priority: "normal",
});

function mountCard(
  statusType: "pending" | "preparing" | "ready",
  items: KitchenOrderItem[],
  overrides: Partial<KitchenOrder> = {},
) {
  const pinia = createPinia();
  setActivePinia(pinia);
  return mount(OrderCard, {
    props: {
      statusType,
      order: {
        id: 1,
        orderNumber: "A001",
        status: statusType === "pending" ? "confirmed" : statusType,
        items,
        createdAt: "2026-05-25T12:00:00.000Z",
        totalItems: items.length,
        priority: "normal",
        elapsedTime: 40,
        ...overrides,
      },
    },
    global: { plugins: [pinia] },
  });
}

describe("OrderCard states", () => {
  it("finishes pending and preparing dishes together", async () => {
    const wrapper = mountCard("preparing", [
      buildItem(1, "pending"),
      buildItem(2, "preparing"),
      buildItem(3, "ready"),
    ]);

    await wrapper.get('[data-testid="kitchen-order-ready-1"]').trigger("click");

    expect(wrapper.emitted("mark-ready")).toEqual([
      [1, 1],
      [1, 2],
    ]);
  });

  it("resends a ready dish when nothing is left, so the order can move on", async () => {
    const wrapper = mountCard("preparing", [buildItem(3, "ready")]);

    await wrapper.get('[data-testid="kitchen-order-ready-1"]').trigger("click");

    expect(wrapper.emitted("mark-ready")).toEqual([[1, 3]]);
  });

  it("shows waiting for pickup, with no dish buttons, when ready", () => {
    const wrapper = mountCard("ready", [
      buildItem(1, "pending"),
      buildItem(2, "preparing"),
    ]);

    expect(wrapper.find('[data-testid^="kitchen-item-"]').exists()).toBe(false);
    expect(wrapper.get('[data-status="awaiting-pickup"]').text()).toBe(
      "待取餐",
    );
  });

  it("labels urgent cards in the display language and shows no key hint", () => {
    const wrapper = mountCard("preparing", [buildItem(1, "preparing")], {
      priority: "urgent",
    });

    expect(wrapper.text()).toContain("緊急");
    expect(wrapper.text()).not.toContain("URGENT");
    expect(wrapper.text()).not.toContain("Space");
    expect(wrapper.text()).not.toContain("✓");
  });
});
