// @vitest-environment jsdom

import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import StatCard from "./StatCard.vue";

describe("StatCard", () => {
  it("renders the metric content", () => {
    const wrapper = mount(StatCard, {
      props: {
        title: "Open orders",
        value: 12,
        icon: "QueueListIcon",
        color: "green",
        subtitle: "4 need attention",
      },
    });

    expect(wrapper.text()).toContain("Open orders");
    expect(wrapper.text()).toContain("12");
    expect(wrapper.text()).toContain("4 need attention");
    expect(wrapper.find("svg").exists()).toBe(true);
  });

  it("renders a distinct indicator for each trend and none without one", () => {
    const base = {
      title: "Revenue",
      value: "$1,240",
      icon: "CurrencyDollarIcon",
    };
    const baseSvgs = mount(StatCard, { props: base }).findAll("svg").length;
    const shapes = (["up", "down", "stable"] as const).map((trend) => {
      const svgs = mount(StatCard, { props: { ...base, trend } }).findAll(
        "svg",
      );
      expect(svgs).toHaveLength(baseSvgs + 1);
      return svgs[svgs.length - 1].html().replace(/class="[^"]*"/, "");
    });

    expect(new Set(shapes).size).toBe(3);
  });

  it("caps the progress bar width while keeping the original label", () => {
    const wrapper = mount(StatCard, {
      props: {
        title: "Table usage",
        value: "Full",
        icon: "TableCellsIcon",
        color: "red",
        progress: 125,
      },
    });

    // 125 must be clamped to a 100% inline width, not rendered as 125%.
    const widths = wrapper
      .findAll("[style]")
      .map((element) => element.attributes("style") ?? "");
    expect(widths.some((style) => style.includes("width: 100%"))).toBe(true);
    expect(widths.some((style) => style.includes("125%"))).toBe(false);
    expect(wrapper.text()).toContain("125%");
  });

  it("falls back to the chart icon and renders extra slot content", () => {
    const wrapper = mount(StatCard, {
      props: {
        title: "Unknown metric",
        value: "N/A",
        icon: "MissingIcon",
      },
      slots: {
        extra: "<button>Review details</button>",
      },
    });

    expect(wrapper.find("svg").exists()).toBe(true);
    expect(wrapper.text()).toContain("Review details");
    expect(wrapper.find("button").text()).toBe("Review details");
  });
});
