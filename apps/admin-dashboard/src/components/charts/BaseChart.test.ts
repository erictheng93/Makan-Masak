// @vitest-environment jsdom

import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import BaseChart from "./BaseChart.vue";

const { create, destroy } = vi.hoisted(() => ({
  create: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock("@/utils/chartRegistry", () => ({}));
vi.mock("chart.js", () => ({
  Chart: class {
    destroy = destroy;
    constructor(canvas: unknown, config: unknown) {
      create(canvas, config);
    }
  },
}));
vi.mock("@/i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

const data = (values: number[]) => ({
  labels: values.map((_, i) => `d${i}`),
  datasets: [{ label: "Hours", data: values }],
});

describe("BaseChart", () => {
  beforeEach(() => vi.clearAllMocks());

  it("draws with Chart.js and releases the chart on unmount", async () => {
    const wrapper = mount(BaseChart, {
      props: { type: "line", data: data([1, 2]) },
    });
    await flushPromises();

    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "line" }),
    );

    wrapper.unmount();
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("says there is no data instead of drawing all zeros", () => {
    const wrapper = mount(BaseChart, {
      props: { type: "bar", data: data([0, 0]) },
    });

    expect(create).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("common.noData");
  });

  it("announces a load error", () => {
    const wrapper = mount(BaseChart, {
      props: { type: "bar", data: data([]), error: "boom" },
    });

    expect(wrapper.get('[role="alert"]').text()).toContain("boom");
    expect(create).not.toHaveBeenCalled();
  });
});
