import "@/tests/load-locales";
import { describe, it, expect } from "vitest";
import { i18n, switchLanguage, SUPPORTED_LANGUAGES } from "@/i18n";
import type { SupportedLanguage } from "@/i18n";

type FlattenedMessage = {
  key: string;
  value: unknown;
};

type MessageTree = Record<string, unknown>;

const isMessageTree = (value: unknown): value is MessageTree =>
  typeof value === "object" && value !== null;

const flattenMessages = (obj: MessageTree, prefix = ""): FlattenedMessage[] => {
  let messages: FlattenedMessage[] = [];
  Object.keys(obj).forEach((key) => {
    const newKey = prefix ? `${prefix}.${key}` : key;
    if (isMessageTree(obj[key])) {
      messages = messages.concat(flattenMessages(obj[key], newKey));
    } else {
      messages.push({ key: newKey, value: obj[key] });
    }
  });
  return messages;
};

const flattenKeys = (obj: MessageTree, prefix = ""): string[] => {
  return flattenMessages(obj, prefix).map(({ key }) => key);
};

const localeMessages = (code: string): MessageTree => {
  const messages = i18n.global.getLocaleMessage(code);
  if (!isMessageTree(messages)) {
    throw new Error(`Locale ${code} did not return a message object`);
  }
  return messages;
};

type I18nGlobal = {
  t: (key: string) => string;
};

const testI18n = i18n.global as unknown as I18nGlobal;

describe("Locale Consistency", () => {
  it("should have all 6 locales loaded", () => {
    expect(SUPPORTED_LANGUAGES).toHaveLength(6);
    const codes = SUPPORTED_LANGUAGES.map((l) => l.code);
    expect(codes).toContain("zh-TW");
    expect(codes).toContain("zh-CN");
    expect(codes).toContain("en-US");
    expect(codes).toContain("vi-VN");
    expect(codes).toContain("ms-MY");
    expect(codes).toContain("id-ID");
  });

  it("should have identical key count across all 6 locales", () => {
    const keyCounts: Record<string, number> = {};
    SUPPORTED_LANGUAGES.forEach(({ code }) => {
      const messages = localeMessages(code);
      keyCounts[code] = flattenKeys(messages).length;
    });
    const counts = Object.values(keyCounts);
    counts.forEach((count) => {
      expect(count, `Key counts: ${JSON.stringify(keyCounts)}`).toBe(counts[0]);
    });
  });

  it("should have identical key names across all 6 locales", () => {
    const keysByLocale: Record<string, string[]> = {};
    SUPPORTED_LANGUAGES.forEach(({ code }) => {
      const messages = localeMessages(code);
      keysByLocale[code] = flattenKeys(messages).sort();
    });
    const referenceKeys = keysByLocale["zh-TW"];
    SUPPORTED_LANGUAGES.forEach(({ code }) => {
      if (code !== "zh-TW") {
        const missingInLocale = referenceKeys.filter(
          (k) => !keysByLocale[code].includes(k),
        );
        const extraInLocale = keysByLocale[code].filter(
          (k) => !referenceKeys.includes(k),
        );
        expect(missingInLocale, `Keys missing in ${code}`).toEqual([]);
        expect(extraInLocale, `Extra keys in ${code}`).toEqual([]);
      }
    });
  });

  it("should have no empty translation values in any locale", () => {
    SUPPORTED_LANGUAGES.forEach(({ code }) => {
      const messages = localeMessages(code);
      const flattened = flattenMessages(messages);
      flattened.forEach(({ key, value }) => {
        expect(value, `Empty value for ${key} in ${code}`).toBeTruthy();
      });
    });
  });

  it("should have non-trivial translations (not just returning the key path)", () => {
    // Spot-check across all locales that translations resolve to real values
    const spotCheckKeys = [
      "common.confirm",
      "home.title",
      "menu.title",
      "cart.title",
      "order.title",
      "auth.login",
      "errors.general",
      "navigation.home",
    ];

    SUPPORTED_LANGUAGES.forEach(({ code }) => {
      switchLanguage(code as SupportedLanguage);
      spotCheckKeys.forEach((key) => {
        const val = testI18n.t(key);
        expect(val, `${key} returned key path in ${code}`).not.toBe(key);
      });
    });
  });

  // vue-i18n interpolates `{name}`. Two messages were authored with the
  // shell-style `${name}` instead: vue-i18n consumed the `{name}` part and left
  // the bare `$` behind, so the add-to-cart button rendered "加入購物車 · $"
  // with no total, and the coupon toast rendered "節省 $NT$50" with a doubled
  // currency symbol. A `$` immediately before `{` is always this mistake.
  it("has no shell-style ${...} placeholders in any locale", () => {
    const offenders: string[] = [];

    SUPPORTED_LANGUAGES.forEach(({ code }) => {
      const messages = localeMessages(code);
      flattenMessages(messages).forEach(({ key, value }) => {
        if (typeof value === "string" && /\$\{[^}]+\}/.test(value)) {
          offenders.push(`${code}: ${key} = ${value}`);
        }
      });
    });

    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  // `@` starts a linked message in vue-i18n, so "your@email.com" does not
  // compile and `t()` throws. That took down /register and /forgot-password.
  // Write a literal `@` as `{'@'}`.
  it("compiles every message in every locale", async () => {
    const offenders: string[] = [];

    for (const { code } of SUPPORTED_LANGUAGES) {
      await switchLanguage(code as SupportedLanguage);
      for (const key of flattenKeys(localeMessages(code))) {
        try {
          testI18n.t(key);
        } catch {
          offenders.push(`${code}: ${key}`);
        }
      }
    }

    expect(offenders).toEqual([]);
    expect(testI18n.t("auth.emailPlaceholderForgot")).toBe("your@email.com");
  });

  it("renders the add-to-cart total instead of a bare currency symbol", () => {
    SUPPORTED_LANGUAGES.forEach(({ code }) => {
      switchLanguage(code as SupportedLanguage);
      const rendered = (
        i18n.global as unknown as {
          t: (key: string, named: Record<string, unknown>) => string;
        }
      ).t("menuItemModal.addToCart", { price: "NT$150" });

      expect(rendered, `${code} dropped the price`).toContain("NT$150");
      expect(rendered, `${code} kept a stray $ before the price`).not.toContain(
        "$NT$150",
      );
    });
  });

  it("should have each locale with at least 700 translation keys", () => {
    SUPPORTED_LANGUAGES.forEach(({ code }) => {
      const messages = localeMessages(code);
      const keyCount = flattenKeys(messages).length;
      expect(
        keyCount,
        `${code} has too few keys: ${keyCount}`,
      ).toBeGreaterThanOrEqual(700);
    });
  });
});
