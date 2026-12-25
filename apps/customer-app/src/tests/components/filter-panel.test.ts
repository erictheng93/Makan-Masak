import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import FilterPanel from "@/components/discovery/FilterPanel.vue";

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string, params: Record<string, unknown>) =>
      `${key}:${Object.values(params).join(",")}`,
  }),
}));

describe("FilterPanel", () => {
  function mountPanel(filters = {}) {
    return mount(FilterPanel, {
      props: {
        filters: { city: "台中市", district: "西屯區", ...filters },
        areas: [
          { city: "台中市", districts: ["北區", "西屯區"] },
          { city: "台北市", districts: ["萬華區"] },
        ],
        categories: ["小吃", "飲品"],
        serviceTypes: [
          { serviceType: "delivery", count: 2 },
          { serviceType: "booking", count: 1 },
        ],
      },
      global: { stubs: { teleport: true } },
    });
  }

  async function openDialog(filters = {}) {
    const wrapper = mountPanel(filters);
    await wrapper
      .get('[data-testid="discovery-filter-toggle"]')
      .trigger("click");
    await flushPromises();
    return wrapper;
  }

  const apply = (wrapper: ReturnType<typeof mountPanel>) =>
    wrapper.get("form").trigger("submit");

  it("changes nothing until the choice is applied", async () => {
    const wrapper = await openDialog();

    await wrapper
      .get('[data-testid="discovery-city-select"]')
      .setValue("台北市");
    expect(wrapper.emitted("update:filters")).toBeUndefined();

    await apply(wrapper);

    expect(wrapper.emitted("update:filters")?.at(-1)?.[0]).toEqual({
      city: "台北市",
      district: undefined,
    });
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  });

  it("offers the districts of the city chosen in the dialog", async () => {
    const wrapper = await openDialog();
    const districts = () =>
      wrapper
        .findAll("#discovery-district option")
        .slice(1)
        .map((option) => option.text());
    expect(districts()).toEqual(["北區", "西屯區"]);

    const city = wrapper.get('[data-testid="discovery-city-select"]');
    await city.setValue("台北市");
    expect(districts()).toEqual(["萬華區"]);

    await city.setValue("");
    expect(districts()).toEqual(
      expect.arrayContaining(["北區", "西屯區", "萬華區"]),
    );
  });

  it("applies category, service type and open-now together", async () => {
    const wrapper = await openDialog();

    await wrapper
      .get('[data-testid="discovery-category-select"]')
      .setValue("飲品");
    await wrapper
      .get('[data-testid="discovery-service-type-select"]')
      .setValue("delivery");
    const openNow = wrapper
      .findAll('[role="dialog"] button')
      .find((button) => button.text() === "discovery.openNow")!;
    await openNow.trigger("click");
    expect(openNow.attributes("aria-pressed")).toBe("true");
    await apply(wrapper);

    expect(wrapper.emitted("update:filters")?.at(-1)?.[0]).toEqual({
      city: "台中市",
      district: "西屯區",
      categoryName: "飲品",
      serviceType: "delivery",
      openNow: true,
    });
    expect(wrapper.text()).not.toContain("general");
  });

  it("shows how many filters are on and removes one with its word", async () => {
    const wrapper = mountPanel({ takeaway: true });

    expect(
      wrapper.get('[data-testid="discovery-filter-toggle"]').text(),
    ).toContain("3");

    await wrapper
      .get('[data-testid="discovery-active-takeaway"]')
      .trigger("click");

    expect(wrapper.emitted("update:filters")?.at(-1)?.[0]).toEqual({
      city: "台中市",
      district: "西屯區",
      takeaway: undefined,
    });
  });

  it("clears every filter in the dialog", async () => {
    const wrapper = await openDialog({ takeaway: true });

    await wrapper
      .get('[data-testid="discovery-filter-reset"]')
      .trigger("click");
    await apply(wrapper);

    expect(wrapper.emitted("update:filters")?.at(-1)?.[0]).toEqual({
      city: undefined,
      district: undefined,
      takeaway: undefined,
    });
  });
});
