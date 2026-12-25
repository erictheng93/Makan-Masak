import { uiPreset } from "../../design-tokens.js";

// Cloudflare orange (#F38020) at 500. Text on white uses 700+, since #F38020 is
// only 2.65:1 against white. Large display text (wordmark, hero line) and icons
// use 500; small text, links and button fills stay on 700.
const primary = {
  50: "#fef4ea",
  100: "#feead7",
  200: "#fac999",
  300: "#f7ac66",
  400: "#f5963f",
  500: "#f38020",
  600: "#e06d10",
  700: "#b04f09",
  800: "#8f430c",
  900: "#6e350d",
};

/** @type {import('tailwindcss').Config} */
export default {
  presets: [uiPreset({ primary, accent: 700 })],
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
    "../../packages/shared/components/**/*.vue",
  ],
  plugins: [],
};
