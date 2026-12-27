// @vitest-environment jsdom
import { nextTick } from "vue";
import { describe, expect, it, vi } from "vitest";
import { Chart } from "chart.js";
import { isDark } from "@makanmasak/shared/composables/useTheme";
import "./chartRegistry";

describe("chartRegistry", () => {
  it.each(["bar", "line", "doughnut"] as const)(
    "registers the %s controller used by new Chart()",
    (type) => {
      expect(() => Chart.registry.getController(type)).not.toThrow();
    },
  );

  it("repaints open charts in the page's colours when the theme changes", async () => {
    const chart = { update: vi.fn() };
    Chart.instances.onScreen = chart as unknown as Chart;
    const page = document.documentElement.style;
    page.setProperty("--ui-muted", "rgb(174 174 178)");
    page.setProperty("--ui-separator", "rgb(56 56 58)");

    isDark.value = !isDark.value;
    await nextTick();

    expect(Chart.defaults.color).toBe("rgb(174 174 178)");
    expect(Chart.defaults.borderColor).toBe("rgb(56 56 58)");
    expect(chart.update).toHaveBeenCalledWith("none");
    delete Chart.instances.onScreen;
  });
});
