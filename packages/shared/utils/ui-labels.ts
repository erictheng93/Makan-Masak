import { inject, type InjectionKey, type Ref } from "vue";

/** Wording for the controls that live in this package. */
export const UI_LABELS = {
  "zh-TW": {
    cancel: "取消",
    close: "關閉",
    darkMode: "深色模式",
    language: "語言",
    retry: "重試",
  },
  "zh-CN": {
    cancel: "取消",
    close: "关闭",
    darkMode: "深色模式",
    language: "语言",
    retry: "重试",
  },
  "en-US": {
    cancel: "Cancel",
    close: "Close",
    darkMode: "Dark mode",
    language: "Language",
    retry: "Try again",
  },
  "ja-JP": {
    cancel: "キャンセル",
    close: "閉じる",
    darkMode: "ダークモード",
    language: "言語",
    retry: "再試行",
  },
  "vi-VN": {
    cancel: "Hủy",
    close: "Đóng",
    darkMode: "Chế độ tối",
    language: "Ngôn ngữ",
    retry: "Thử lại",
  },
  "ms-MY": {
    cancel: "Batal",
    close: "Tutup",
    darkMode: "Mod gelap",
    language: "Bahasa",
    retry: "Cuba semula",
  },
  "id-ID": {
    cancel: "Batal",
    close: "Tutup",
    darkMode: "Mode gelap",
    language: "Bahasa",
    retry: "Coba lagi",
  },
} as const;

export type UiLabel = keyof (typeof UI_LABELS)["zh-TW"];

/** Each App.vue provides its current locale under this key. */
export const uiLocaleKey: InjectionKey<Ref<string>> = Symbol("ui-locale");

export function useUiLabels() {
  const locale = inject(uiLocaleKey, undefined);
  return (label: UiLabel): string =>
    (UI_LABELS[locale?.value as keyof typeof UI_LABELS] ?? UI_LABELS["zh-TW"])[
      label
    ];
}
