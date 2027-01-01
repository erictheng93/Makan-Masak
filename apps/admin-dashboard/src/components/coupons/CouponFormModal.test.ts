// @vitest-environment jsdom

import { mount, flushPromises } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import CouponFormModal from "./CouponFormModal.vue";
import {
  clearRestaurantCurrency,
  setRestaurantCurrency,
} from "@/composables/useCurrency";

vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/composables/useCurrency", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/composables/useCurrency")>();
  return {
    ...actual,
    // Real step/placeholder helpers, which follow setRestaurantCurrency.
    useCurrency: () => ({
      ...actual.useCurrency(),
      formatPrice: (value: number) => String(value),
    }),
  };
});
vi.mock("@/composables/useDateFormatter", () => ({
  useDateFormatter: () => ({ formatDate: (value: string) => value }),
}));

const apiGet = vi.hoisted(() => vi.fn());
vi.mock("@/services/api", () => ({ api: { get: apiGet } }));
apiGet.mockResolvedValue({ data: { data: [], pagination: { total: 0 } } });

// AppDialog teleports to <body>.
const global = { stubs: { teleport: true } };

const confirm = vi.hoisted(() => vi.fn());
vi.mock("@makanmasak/shared/composables/useConfirmModal", () => ({
  useConfirmModal: () => ({ confirm }),
}));

function coupon() {
  return {
    id: 1,
    code: "SAVE10",
    name: "Save 10",
    description: "",
    discountType: "percentage" as const,
    discountValue: 10,
    maxDiscountAmount: 20,
    minOrderAmount: 0,
    usageLimit: 5,
    usageLimitPerUser: 2,
    validFrom: "2026-08-01T00:00:00.000Z",
    validTo: "2026-09-01T00:00:00.000Z",
    isActive: true,
    isVisible: true,
  };
}

describe("CouponFormModal", () => {
  it("preserves exclusions across pages and lets the merchant remove them", async () => {
    apiGet.mockResolvedValueOnce({
      data: {
        data: [coupon(), { ...coupon(), id: 2, code: "OTHER" }],
        pagination: { total: 2 },
      },
    });
    const wrapper = mount(CouponFormModal, {
      global,
      props: {
        coupon: { ...coupon(), incompatibleCouponIds: [2, 99] },
        restaurantId: "shop",
      },
    });
    await flushPromises();
    expect(apiGet).toHaveBeenCalledWith(
      "/coupons",
      expect.objectContaining({ restaurantId: "shop" }),
    );
    expect(wrapper.find('[data-testid="incompatible-1"]').exists()).toBe(false);
    await wrapper.get('[data-testid="incompatible-2"]').setValue(false);
    await wrapper.find("form").trigger("submit");
    expect(wrapper.emitted("save")![0][0]).toMatchObject({
      incompatibleCouponIds: [99],
    });
  });
  it("can clear exclusions even when a referenced coupon is no longer listed", async () => {
    const wrapper = mount(CouponFormModal, {
      global,
      props: { coupon: { ...coupon(), incompatibleCouponIds: [99] } },
    });
    await flushPromises();
    await wrapper
      .get('[data-testid="clear-incompatible-coupons"]')
      .trigger("click");
    await wrapper.find("form").trigger("submit");
    expect(wrapper.emitted("save")![0][0]).toMatchObject({
      incompatibleCouponIds: [],
    });
  });

  it("says why it cannot save when the window ends before it starts", async () => {
    const wrapper = mount(CouponFormModal, {
      global,
      props: { coupon: coupon() },
    });
    await nextTick();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);

    await wrapper
      .get('[data-testid="coupon-valid-to"]')
      .setValue("2026-07-01T00:00");

    expect(wrapper.get('[role="alert"]').text()).toBe(
      "couponForm.endBeforeStart",
    );
    expect(
      wrapper.get('[data-testid="coupon-submit"]').attributes("disabled"),
    ).toBeDefined();
  });

  it("defaults a new coupon start time to now, not tomorrow", async () => {
    const before = Date.now() - 60_000;
    const wrapper = mount(CouponFormModal, { global });
    await nextTick();
    const start = wrapper.find('input[type="datetime-local"]')
      .element as HTMLInputElement;

    expect(new Date(start.value).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(start.value).getTime()).toBeLessThanOrEqual(
      Date.now() + 60_000,
    );
  });

  it("emits explicit nulls when an edited owner clears optional limits", async () => {
    const wrapper = mount(CouponFormModal, {
      global,
      props: { coupon: coupon() },
    });
    await nextTick();
    const numberInputs = wrapper.findAll('input[type="number"]');
    await numberInputs[1].setValue("");
    await numberInputs[3].setValue("");
    await numberInputs[4].setValue("");
    await wrapper.find("form").trigger("submit");

    const payload = wrapper.emitted("save")![0][0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      maxDiscountAmount: null,
      usageLimit: null,
      usageLimitPerUser: null,
    });
  });

  describe("money inputs follow the shop currency", () => {
    afterEach(clearRestaurantCurrency);

    it("TWD: whole-dollar steps and placeholders", async () => {
      clearRestaurantCurrency();
      const wrapper = mount(CouponFormModal, {
        global,
        props: { coupon: { ...coupon(), discountType: "fixed" as const } },
      });
      await nextTick();
      const value = wrapper.get('[data-testid="coupon-discount-value"]');
      expect(value.attributes("step")).toBe("1");
      expect(value.attributes("placeholder")).toBe("5");
      const minOrder = wrapper.get('[data-testid="coupon-min-order"]');
      expect(minOrder.attributes("step")).toBe("1");
      expect(minOrder.attributes("placeholder")).toBe("0");
    });

    it("MYR: sen steps, and a percentage keeps its own step", async () => {
      setRestaurantCurrency("MYR");
      const wrapper = mount(CouponFormModal, {
        global,
        props: { coupon: coupon() },
      });
      await nextTick();
      const maxDiscount = wrapper.get('[data-testid="coupon-max-discount"]');
      expect(maxDiscount.attributes("step")).toBe("0.01");
      expect(maxDiscount.attributes("placeholder")).toBe("50.00");
      expect(
        wrapper.get('[data-testid="coupon-discount-value"]').attributes("step"),
      ).toBe("0.01");
      expect(
        wrapper
          .get('[data-testid="coupon-min-order"]')
          .attributes("placeholder"),
      ).toBe("0.00");
    });
  });

  describe("which shops a new coupon is for", () => {
    const listed = [
      { ...coupon(), id: 2, code: "SHOP", restaurantId: "shop" },
      { ...coupon(), id: 3, code: "EVERYWHERE", restaurantId: null },
    ];

    async function mountNew(props: Record<string, unknown> = {}) {
      apiGet.mockResolvedValueOnce({
        data: { data: listed, pagination: { total: 2 } },
      });
      const wrapper = mount(CouponFormModal, {
        global,
        props: {
          restaurantId: "shop",
          restaurantName: "Noodle Bar",
          canChooseScope: true,
          ...props,
        },
      });
      await flushPromises();
      await wrapper.get('[data-testid="coupon-name"]').setValue("Ten off");
      await wrapper.get('[data-testid="coupon-code"]').setValue("TEN");
      await wrapper
        .get('[data-testid="coupon-discount-type"]')
        .setValue("percentage");
      await wrapper.get('[data-testid="coupon-discount-value"]').setValue(10);
      return wrapper;
    }

    it("defaults to the shop a platform admin is managing", async () => {
      const wrapper = await mountNew();
      await wrapper.find("form").trigger("submit");
      expect(wrapper.emitted("save")![0][0]).toMatchObject({
        restaurantId: "shop",
      });
    });

    it("covers every shop only when the admin picks that", async () => {
      const wrapper = await mountNew();
      await wrapper.get('[data-testid="incompatible-2"]').setValue(true);
      apiGet.mockResolvedValueOnce({
        data: { data: [listed[1]], pagination: { total: 1 } },
      });
      await wrapper.get('[data-testid="coupon-scope-all"]').setValue(true);
      await flushPromises();
      // The shop's own list never contains platform-wide coupons.
      expect(apiGet).toHaveBeenLastCalledWith("/coupons", {
        page: "1",
        limit: "20",
        scope: "platform",
      });
      expect(wrapper.find('[data-testid="incompatible-2"]').exists()).toBe(
        false,
      );
      expect(wrapper.find('[data-testid="incompatible-3"]').exists()).toBe(
        true,
      );
      await wrapper.find("form").trigger("submit");
      const saved = wrapper.emitted("save")![0][0];
      expect(saved).not.toHaveProperty("restaurantId");
      expect(saved).toMatchObject({ incompatibleCouponIds: [] });
    });

    it("makes an admin with no shop selected choose before saving", async () => {
      const wrapper = await mountNew({ restaurantId: undefined });
      await wrapper.find("form").trigger("submit");
      expect(wrapper.emitted("save")).toBeUndefined();
      await wrapper.get('[data-testid="coupon-scope-all"]').setValue(true);
      await wrapper.find("form").trigger("submit");
      expect(wrapper.emitted("save")).toHaveLength(1);
    });

    it("ignores a failed load for the scope the admin just left", async () => {
      const wrapper = await mountNew();
      let failShopLoad!: (error: Error) => void;
      apiGet.mockReturnValueOnce(
        new Promise((_, reject) => (failShopLoad = reject)),
      );
      await wrapper.get('[data-testid="coupon-scope-all"]').setValue(true);
      await wrapper.get('[data-testid="coupon-scope-shop"]').setValue(true);
      failShopLoad(new Error("offline"));
      await flushPromises();

      expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    });

    it("lists platform-wide coupons when editing one", async () => {
      await mountNew({ coupon: coupon(), restaurantId: undefined });
      expect(apiGet).toHaveBeenLastCalledWith(
        "/coupons",
        expect.objectContaining({ scope: "platform" }),
      );
    });

    it("does not offer the choice to owners or on an existing coupon", async () => {
      const owner = await mountNew({ canChooseScope: false });
      expect(owner.find('[data-testid="coupon-scope-all"]').exists()).toBe(
        false,
      );
      const editing = await mountNew({ coupon: coupon() });
      expect(editing.find('[data-testid="coupon-scope-all"]').exists()).toBe(
        false,
      );
      await editing.find("form").trigger("submit");
      expect(editing.emitted("save")![0][0]).not.toHaveProperty("restaurantId");
    });
  });
});

describe("CouponFormModal unsaved input", () => {
  it("says why it cannot be created and asks before discarding", async () => {
    confirm.mockResolvedValue(false);
    const wrapper = mount(CouponFormModal, {
      global,
      props: { restaurantId: "shop" },
    });
    await flushPromises();
    expect(wrapper.find('[data-testid="coupon-submit-hint"]').exists()).toBe(
      true,
    );
    const cancel = () =>
      wrapper
        .findAll("button")
        .find((b) => b.text() === "common.cancel")!
        .trigger("click");

    await wrapper.get('[data-testid="coupon-name"]').setValue("x");
    await cancel();
    await flushPromises();
    expect(confirm).toHaveBeenCalledOnce();
    expect(wrapper.emitted("close")).toBeUndefined();

    confirm.mockResolvedValue(true);
    await cancel();
    await flushPromises();
    expect(wrapper.emitted("close")).toHaveLength(1);
  });
});
