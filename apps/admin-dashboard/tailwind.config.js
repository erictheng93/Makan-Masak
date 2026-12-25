import { uiPreset } from "../../design-tokens.js";

const primary = {
  50: "#fef7ee",
  100: "#fdecd3",
  200: "#fad5a5",
  300: "#f6b76d",
  400: "#f19332",
  500: "#ed760e",
  600: "#de5c09",
  700: "#b7440a",
  800: "#92370e",
  900: "#762f0f",
};

/** @type {import('tailwindcss').Config} */
export default {
  presets: [uiPreset({ primary, accent: 700 })],
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
    "../../packages/shared/components/**/*.vue",
  ],
  theme: {
    extend: {
      animation: {
        "fade-in": "fadeIn 0.3s ease-in-out",
        "slide-up": "slideUp 0.3s ease-out",
        "pulse-slow": "pulse 3s infinite",
      },
      keyframes: {
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        slideUp: {
          "0%": { transform: "translateY(10px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
      },
    },
  },
  plugins: [],
};
