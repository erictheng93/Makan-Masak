import { uiPreset } from "../../design-tokens.js";

const primary = {
  50: "#f0fdf4",
  100: "#dcfce7",
  200: "#bbf7d0",
  300: "#86efac",
  400: "#4ade80",
  500: "#22c55e",
  600: "#16a34a",
  700: "#157e3c",
  800: "#166534",
  900: "#14532d",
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
