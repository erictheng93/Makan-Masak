import { describe, expect, it } from "vitest";
import { RAMPS, uiPreset } from "../../design-tokens.js";
import admin from "../../apps/admin-dashboard/tailwind.config.js";
import customer from "../../apps/customer-app/tailwind.config.js";
import kitchen from "../../apps/kitchen-display/tailwind.config.js";
import portal from "../../apps/management-portal/tailwind.config.js";
import onboarding from "../../apps/onboarding-app/tailwind.config.js";

type Vars = Record<string, string>;

/** The variables a preset writes, per theme. */
function themesOf(preset: ReturnType<typeof uiPreset>) {
  let base: Record<string, any> = {};
  preset.plugins[0]({ addBase: (css: typeof base) => (base = css) });
  const light: Vars = base[":root"];
  return { light, dark: { ...light, ...base["@media screen"][".dark"] } };
}

function contrast(a: string, b: string) {
  const luminance = (rgb: string) => {
    const [r, g, bl] = rgb.split(" ").map((c) => {
      const v = Number(c) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const apps = { admin, customer, kitchen, portal, onboarding };

describe.each(Object.entries(apps))("%s theme", (_app, config) => {
  const themes = themesOf(config.presets?.[0] as ReturnType<typeof uiPreset>);

  it.each(Object.entries(themes))(
    "keeps every text colour readable in %s",
    (_theme, vars) => {
      const neutral = ["white", "ios-raised", "ios-bg", "gray-50", "gray-100"];
      const pairs: Array<[string, string]> = [];
      for (const fg of [
        ...["ios-text", "ios-secondary", "ios-tertiary"],
        ...[400, 500, 600, 700, 800, 900].map((step) => `gray-${step}`),
      ])
        for (const bg of neutral) pairs.push([fg, bg]);
      for (const hue of ["blue", "green", "orange", "red", "teal"])
        for (const fg of [
          `ios-${hue}`,
          ...[700, 800, 900].map((s) => `${hue}-${s}`),
        ])
          for (const bg of [
            ...neutral,
            `${hue}-50`,
            `${hue}-100`,
            `ios-${hue}-soft`,
          ])
            pairs.push([fg, bg]);
      for (const step of [700, 800, 900])
        for (const bg of [...neutral, "primary-50", "primary-100"])
          pairs.push([`primary-${step}`, bg]);

      const failing = pairs
        .map(([fg, bg]) => ({
          pair: `${fg} on ${bg}`,
          ratio: contrast(vars[`--fg-${fg}`], vars[`--bg-${bg}`]),
        }))
        .filter(({ ratio }) => ratio < 4.5)
        .map(({ pair, ratio }) => `${pair}: ${ratio.toFixed(2)}`);
      expect(failing).toEqual([]);
    },
  );

  it.each(Object.entries(themes))(
    "keeps the accent readable in %s",
    (_theme, vars) => {
      const white = "255 255 255";
      expect(contrast(white, vars["--accent"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(white, vars["--accent-hover"])).toBeGreaterThanOrEqual(
        4.5,
      );
      for (const bg of ["white", "ios-raised", "ios-bg"])
        expect(
          contrast(vars["--accent-ink"], vars[`--bg-${bg}`]),
          `accent ink on ${bg}`,
        ).toBeGreaterThanOrEqual(4.5);
    },
  );
});

it("gives every themed colour both a light and a dark value", () => {
  let base: Record<string, any> = {};
  uiPreset({ primary: RAMPS.blue, accent: 600 }).plugins[0]({
    addBase: (css: typeof base) => (base = css),
  });
  expect(Object.keys(base["@media screen"][".dark"]).sort()).toEqual(
    Object.keys(base[":root"]).sort(),
  );
});
