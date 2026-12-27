import { ref } from "vue";
import { THEME_STORAGE_KEY } from "../utils/theme-boot";

export const isDark = ref(false);

const systemTheme = () => window.matchMedia("(prefers-color-scheme: dark)");

function savedTheme() {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    // Storage can be blocked; treat it as "nothing chosen".
    return null;
  }
}

function show(dark: boolean) {
  const root = document.documentElement;
  isDark.value = dark;
  root.classList.toggle("dark", dark);
  const canvas = getComputedStyle(root).getPropertyValue("--ui-canvas").trim();
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", canvas));
}

/** Call once from main.ts; theme-boot.js has already set the class by then. */
export function initTheme() {
  show(document.documentElement.classList.contains("dark"));
  systemTheme().addEventListener("change", ({ matches }) => {
    if (!savedTheme()) show(matches);
  });
}

export function toggleTheme() {
  const dark = !isDark.value;
  show(dark);
  try {
    // Choosing what the system already shows means following the system again.
    if (dark === systemTheme().matches)
      localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  } catch {
    // Storage can be blocked; the choice then lasts until the page reloads.
  }
}
