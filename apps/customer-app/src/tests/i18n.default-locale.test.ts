import { describe, expect, it } from "vitest";
import { DEFAULT_LANGUAGE, i18n } from "@/i18n";

describe("default locale", () => {
  it("ships with the entry bundle, next to the English fallback", () => {
    expect(i18n.global.availableLocales).toEqual(
      expect.arrayContaining([DEFAULT_LANGUAGE, "en-US"]),
    );
  });
});
