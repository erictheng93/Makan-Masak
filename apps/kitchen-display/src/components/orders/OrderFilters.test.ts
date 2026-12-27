import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import OrderFilters from "./OrderFilters.vue";
import { useOrderManagementStore } from "@/stores/orderManagement";

const mountFilters = () =>
  mount(OrderFilters, { props: { orders: [], filteredCount: 0 } });

describe("OrderFilters", () => {
  beforeEach(() => setActivePinia(createPinia()));

  // The view is unmounted when the board takes over; the filter stays applied.
  it("shows the filter that is still applied when it comes back", () => {
    useOrderManagementStore().setFilter("searchText", "laksa");

    const wrapper = mountFilters();

    expect(
      (wrapper.get('input[type="search"]').element as HTMLInputElement).value,
    ).toBe("laksa");
  });

  it("drops a wait-time limit whose field was emptied", async () => {
    const store = useOrderManagementStore();
    const wrapper = mountFilters();
    await wrapper.get('[data-testid="filters-more"]').trigger("click");
    const max = wrapper.get("#filter-max-wait");

    await max.setValue("20");
    expect(store.filters.maxElapsedTime).toBe(20);
    await max.setValue("");
    expect(store.filters.maxElapsedTime).toBeUndefined();
  });
});
