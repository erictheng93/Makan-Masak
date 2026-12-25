import { RAMPS, uiPreset } from "../../design-tokens.js";

/** @type {import('tailwindcss').Config} */
export default {
  presets: [uiPreset({ primary: RAMPS.blue, accent: 600 })],
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
    "../../packages/shared/components/**/*.vue",
  ],
  theme: {
    extend: {
      borderRadius: {
        ios: "20px",
        "ios-lg": "24px",
      },
      fontSize: {
        "kitchen-stats": ["2rem", { lineHeight: "1.2", fontWeight: "800" }],
        "kitchen-order": ["1.375rem", { lineHeight: "1.3", fontWeight: "800" }],
        "kitchen-table": ["1.125rem", { lineHeight: "1.3", fontWeight: "700" }],
      },
      keyframes: {
        "urgent-pulse": {
          "0%, 100%": { backgroundColor: "rgb(var(--bg-red-50))" },
          "50%": { backgroundColor: "rgb(var(--bg-red-100))" },
        },
      },
      animation: {
        "urgent-pulse": "urgent-pulse 2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
