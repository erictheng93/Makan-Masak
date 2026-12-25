import { createI18n } from "vue-i18n";
import type { App } from "vue";
import { LocaleManager } from "@makanmasak/i18n/locale-manager";
import {
  SUPPORTED_LOCALES,
  type SupportedLocale,
  type LocaleInfo,
} from "@makanmasak/i18n/types";
import english from "@/locales/en";
import traditionalChinese from "@/locales/zh-TW";

type I18nInstance = ReturnType<typeof createI18n> & {
  global: ReturnType<typeof createI18n>["global"] & {
    locale: { value: SupportedLanguage };
  };
};

const loaders = {
  "zh-CN": () => import("@/locales/zh-CN"),
  "ms-MY": () => import("@/locales/ms-MY"),
  "id-ID": () => import("@/locales/id-ID"),
  "vi-VN": () => import("@/locales/vi-VN"),
};

// Supported languages for this app
export const SUPPORTED_LANGUAGES = SUPPORTED_LOCALES;

export type SupportedLanguage = SupportedLocale;

export const DEFAULT_LANGUAGE: SupportedLanguage = "zh-TW";

// Create i18n instance
export const i18n = createI18n({
  legacy: false,
  locale: "en-US",
  fallbackLocale: "en-US",
  globalInjection: true,
  // Most diners read zh-TW: bundling it saves a request before first paint.
  messages: { "en-US": english, "zh-TW": traditionalChinese } as never,
}) as I18nInstance;

export async function loadLanguage(language: SupportedLanguage) {
  if (language === "en-US" || language === "zh-TW") return;
  if (i18n.global.availableLocales.includes(language)) return;
  const messages = await loaders[language]();
  i18n.global.setLocaleMessage(language, messages.default as never);
}

export async function setupI18n(app: App) {
  app.use(i18n);
  const language = LocaleManager.getStoredLocale();
  try {
    await loadLanguage(language);
    i18n.global.locale.value = language;
  } catch (error) {
    console.error("Could not load saved language", error);
  }
}

let requested: SupportedLanguage;
export async function switchLanguage(language: SupportedLanguage) {
  requested = language;
  if (!i18n.global.availableLocales.includes(language))
    await loadLanguage(language);
  if (requested !== language) return;
  i18n.global.locale.value = language;
  LocaleManager.setLocale(language);
}

// Get current language info
export function getLanguageInfo(locale: SupportedLanguage): LocaleInfo {
  return LocaleManager.getLocaleInfo(locale);
}
