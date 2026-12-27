// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { themeBootSource, THEME_STORAGE_KEY } from "../utils/theme-boot";
import { initTheme, isDark, toggleTheme } from "./useTheme";

let systemDark = false;
let systemChanged: ((event: { matches: boolean }) => void) | undefined;

beforeEach(() => {
  systemDark = false;
  localStorage.clear();
  document.documentElement.className = "";
  document.head.innerHTML = '<meta name="theme-color" content="old" />';
  document.documentElement.style.setProperty("--ui-canvas", "rgb(1 2 3)");
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return systemDark;
    },
    addEventListener: (_type: string, listener: typeof systemChanged) => {
      systemChanged = listener;
    },
  }));
});

afterEach(() => vi.unstubAllGlobals());

const boot = () => window.eval(themeBootSource);
const hasDarkClass = () => document.documentElement.classList.contains("dark");

describe("theme before the app loads", () => {
  it("follows the system when nothing was chosen", () => {
    boot();
    expect(hasDarkClass()).toBe(false);
    systemDark = true;
    boot();
    expect(hasDarkClass()).toBe(true);
  });

  it("puts the saved choice before the system", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    boot();
    expect(hasDarkClass()).toBe(true);
    systemDark = true;
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    boot();
    expect(hasDarkClass()).toBe(false);
  });

  it("still loads the page when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(boot).not.toThrow();
  });
});

describe("theme in the running app", () => {
  it("picks up what the page already shows", () => {
    document.documentElement.classList.add("dark");
    initTheme();
    expect(isDark.value).toBe(true);
  });

  it("switches the page, the browser colour and remembers the choice", () => {
    initTheme();
    toggleTheme();
    expect(isDark.value).toBe(true);
    expect(hasDarkClass()).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute("content"),
    ).toBe("rgb(1 2 3)");
  });

  it("goes back to following the system once the choice matches it", () => {
    initTheme();
    toggleTheme();
    toggleTheme();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    systemChanged?.({ matches: true });
    expect(isDark.value).toBe(true);
  });

  it("ignores system changes while a choice is saved", () => {
    initTheme();
    toggleTheme();
    systemChanged?.({ matches: false });
    expect(isDark.value).toBe(true);
  });

  it("switches even when the choice cannot be saved", () => {
    initTheme();
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("blocked");
      },
    });
    toggleTheme();
    expect(isDark.value).toBe(true);
  });
});
