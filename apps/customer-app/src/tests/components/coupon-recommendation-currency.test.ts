import { mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { describe, expect, it, vi } from "vitest";
import CouponRecommendation from "@/components/CouponRecommendation.vue";

vi.mock("@/composables/useI18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    tWithParams: (key: string) => key,
    currentLanguage: ref("zh-TW"),
  }),
}));
const currency = vi.hoisted(() => ({ code: "TWD" }));

// TWD prints no decimals; the formatter owns that, the component does not.
vi.mock("@/composables/useCurrency", () => ({
  useCurrency: () => ({
    formatPrice: (value: number) =>
      currency.code === "MYR" ? `RM ${value.toFixed(2)}` : `NT$${value}`,
    currencySymbol: computed(() => (currency.code === "MYR" ? "RM" : "NT$")),
    currencyCode: computed(() => currency.code),
  }),
}));

describe("CouponRecommendation currency precision", () => {
  function mountWith(
    code: string,
    orderAmount: number,
    coupon: Record<string, unknown>,
  ) {
    currency.code = code;
    return mount(CouponRecommendation, {
      props: {
        coupons: [
          {
            id: 1,
            code: "PCT",
            name: "Percent off",
            discountType: "percentage",
            ...coupon,
          } as never,
        ],
        orderAmount,
      },
    });
  }

  it("keeps sen like the server: 10% of RM23.50 saves RM2.35", () => {
    const wrapper = mountWith("MYR", 23.5, { discountValue: 10 });
    expect(wrapper.text()).toContain("RM 2.35");
    wrapper.unmount();
  });

  it("rounds to whole TWD like the server: 15% of NT$155 saves NT$23", () => {
    const wrapper = mountWith("TWD", 155, { discountValue: 15 });
    expect(wrapper.text()).toContain("NT$23");
    expect(wrapper.text()).not.toContain("NT$23.25");
    wrapper.unmount();
  });

  it("rounds first, then caps", () => {
    const wrapper = mountWith("TWD", 155, {
      discountValue: 15,
      maxDiscountAmount: 20,
    });
    expect(wrapper.text()).toContain("NT$20");
    wrapper.unmount();
  });

  it("leaves the decimal places to the formatter", () => {
    currency.code = "TWD";
    const wrapper = mount(CouponRecommendation, {
      props: {
        coupons: [
          {
            id: 1,
            code: "TWENTY",
            name: "Twenty off",
            discountType: "fixed",
            discountValue: 20,
          },
        ],
        orderAmount: 100,
      },
    });

    // The badge and the potential-saving line both show the discount.
    expect(wrapper.text().split("NT$20")).toHaveLength(3);
    expect(wrapper.text()).not.toContain("NT$20.00");
    wrapper.unmount();
  });
});

describe("CouponRecommendation list", () => {
  const coupon = (id: number, over: Record<string, unknown>) =>
    ({
      id,
      code: `C${id}`,
      name: `Coupon ${id}`,
      discountType: "fixed",
      discountValue: 10,
      ...over,
    }) as never;
  const list = (props: Record<string, unknown> = {}) => {
    currency.code = "TWD";
    return mount(CouponRecommendation, {
      props: {
        coupons: [
          coupon(1, { discountValue: 90, minOrderAmount: 500 }),
          coupon(2, { discountValue: 10 }),
          coupon(3, { discountValue: 30 }),
        ],
        orderAmount: 100,
        ...props,
      },
    });
  };

  it("puts the best saving first and what this order cannot use last", () => {
    const rows = list().findAll("label");
    expect(rows.map((row) => row.text().match(/Coupon \d/)?.[0])).toEqual([
      "Coupon 3",
      "Coupon 2",
      "Coupon 1",
    ]);
    const [best, , unusable] = rows;
    expect(best.get("input").attributes("disabled")).toBeUndefined();
    expect(unusable.get("input").attributes("disabled")).toBeDefined();
    expect(unusable.text()).toContain("NT$500");
    // Nothing is saved with it, so nothing may say so.
    expect(unusable.text()).not.toContain("cart.potentialSaving");
  });

  it("lets a chosen coupon be taken back once it no longer applies", async () => {
    const wrapper = list({ selected: ["C1"] });
    const box = wrapper
      .findAll("label")
      .find((row) => row.text().includes("Coupon 1"))!
      .get<HTMLInputElement>("input");
    expect(box.element.checked).toBe(true);
    expect(box.attributes("disabled")).toBeUndefined();

    await box.setValue(false);
    expect(wrapper.emitted("select-coupon")).toEqual([
      [expect.objectContaining({ code: "C1" })],
    ]);
  });

  it("waits while the last choice is being checked", () => {
    const boxes = list({ busy: true }).findAll("input");
    expect(boxes).toHaveLength(3);
    expect(boxes.every((box) => box.attributes("disabled") !== undefined)).toBe(
      true,
    );
  });
});
