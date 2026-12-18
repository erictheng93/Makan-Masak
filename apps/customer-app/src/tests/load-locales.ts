import { beforeAll } from "vitest";
import { loadLanguage, SUPPORTED_LANGUAGES as languages } from "@/i18n";
beforeAll(async () => {
  await Promise.all(languages.map(({ code }) => loadLanguage(code)));
});
