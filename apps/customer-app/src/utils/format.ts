import { i18n } from "@/i18n";
import { translate as t } from "@/utils/i18n";

type DateInput = string | Date | number | null | undefined;
type DateFormat = "YYYY-MM-DD HH:mm" | "YYYY-MM-DD" | "HH:mm";

function parseDate(input: DateInput): Date | undefined {
  if (input == null || input === "") return;
  // Bare ISO dates represent a local calendar day in the customer UI.
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const date = new Date(input + "T00:00:00");
    return localDate(date) === input ? date : undefined;
  }
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

const pad = (value: number) => String(value).padStart(2, "0");

function localDate(date: Date): string {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join("-");
}

export const formatDateTime = (
  date: DateInput,
  format: DateFormat = "YYYY-MM-DD HH:mm",
): string => {
  const value = parseDate(date);
  if (!value) return "";
  if (format === "YYYY-MM-DD") return localDate(value);
  const time = pad(value.getHours()) + ":" + pad(value.getMinutes());
  return format === "HH:mm" ? time : localDate(value) + " " + time;
};

const relativeUnits = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
] as const;

export const formatRelativeTime = (date: DateInput): string => {
  const value = parseDate(date);
  if (!value) return "";
  const seconds = (value.getTime() - Date.now()) / 1000;
  const [unit, size] = relativeUnits.find(
    ([, size]) => Math.abs(seconds) >= size,
  ) ?? ["second", 1];
  const amount = Math.sign(seconds) * Math.round(Math.abs(seconds) / size);
  return new Intl.RelativeTimeFormat(i18n.global.locale.value, {
    numeric: "auto",
  }).format(amount, unit);
};

export const formatDate = (date: DateInput): string =>
  formatDateTime(date, "YYYY-MM-DD");

export const formatTime = (date: string | Date): string =>
  formatDateTime(date, "HH:mm");

/**
 * 格式化電話號碼
 * @param phone 電話號碼字串
 * @returns 格式化後的電話號碼
 */
export const formatPhone = (phone: string): string => {
  if (!phone) return "";

  // 移除所有非數字字符
  const numbers = phone.replace(/\D/g, "");

  // 台灣手機號碼格式化 (09XX-XXX-XXX)
  if (numbers.length === 10 && numbers.startsWith("09")) {
    return `${numbers.slice(0, 4)}-${numbers.slice(4, 7)}-${numbers.slice(7)}`;
  }

  // 台灣市話號碼格式化 (0X-XXXX-XXXX)
  if (numbers.length === 9 || numbers.length === 10) {
    if (numbers.length === 9) {
      return `${numbers.slice(0, 2)}-${numbers.slice(2, 6)}-${numbers.slice(6)}`;
    } else {
      return `${numbers.slice(0, 2)}-${numbers.slice(2, 6)}-${numbers.slice(6)}`;
    }
  }

  return phone;
};

/**
 * 格式化數量
 * @param count 數量
 * @param singular 單數形式
 * @param plural 複數形式（可選）
 * @returns 格式化後的數量字串
 */
export const formatCount = (
  count: number,
  singular: string,
  plural?: string,
): string => {
  if (count === 0) {
    return t("format.noItems", { item: singular });
  }

  if (count === 1) {
    return `1 ${singular}`;
  }

  return `${count.toLocaleString()} ${plural || singular}`;
};

/**
 * 格式化檔案大小
 * @param bytes 位元組數
 * @returns 格式化後的檔案大小字串
 */
export const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return "0 B";

  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
};

/**
 * 格式化百分比
 * @param value 數值 (0-1 之間)
 * @param decimals 小數位數
 * @returns 格式化後的百分比字串
 */
export const formatPercentage = (
  value: number,
  decimals: number = 1,
): string => {
  return `${(value * 100).toFixed(decimals)}%`;
};

/**
 * 截斷文字
 * @param text 原始文字
 * @param maxLength 最大長度
 * @param suffix 後綴，預設為 '...'
 * @returns 截斷後的文字
 */
export const truncateText = (
  text: string,
  maxLength: number,
  suffix: string = "...",
): string => {
  if (!text || text.length <= maxLength) {
    return text || "";
  }

  return text.slice(0, maxLength - suffix.length) + suffix;
};

/**
 * 格式化地址
 * @param address 地址物件或字串
 * @returns 格式化後的地址字串
 */
interface AddressParts {
  city?: string;
  district?: string;
  street?: string;
  number?: string;
}

export const formatAddress = (
  address: string | AddressParts | null | undefined,
): string => {
  if (typeof address === "string") {
    return address;
  }

  if (address) {
    const parts = [
      address.city,
      address.district,
      address.street,
      address.number,
    ].filter(Boolean);

    return parts.join("");
  }

  return "";
};

/**
 * 格式化營業時間
 * @param businessHours 營業時間物件
 * @returns 格式化後的營業時間字串
 */
export const formatBusinessHours = (businessHours: unknown): string => {
  if (!businessHours || typeof businessHours !== "object") {
    return t("format.businessHoursNotSet");
  }

  const dayNames = {
    monday: t("format.monday"),
    tuesday: t("format.tuesday"),
    wednesday: t("format.wednesday"),
    thursday: t("format.thursday"),
    friday: t("format.friday"),
    saturday: t("format.saturday"),
    sunday: t("format.sunday"),
  };

  const hours = Object.entries(businessHours)
    .map(([day, time]) => {
      const dayName = dayNames[day as keyof typeof dayNames];
      return dayName ? `${dayName}: ${time || t("format.closed")}` : null;
    })
    .filter(Boolean);

  return hours.join(", ");
};

/**
 * 格式化辣度級別
 * @param spiceLevel 辣度級別 (0-4)
 * @returns 辣度描述字串
 */
export const formatSpiceLevel = (spiceLevel: number): string => {
  const levels = [
    t("format.spiceNone"),
    t("format.spiceMild"),
    t("format.spiceLight"),
    t("format.spiceMedium"),
    t("format.spiceHot"),
  ];
  return levels[spiceLevel] || t("format.unknown");
};

/**
 * 格式化訂單狀態
 * @param status 訂單狀態代碼
 * @returns 狀態描述字串
 */
export const formatOrderStatus = (status: string): string => {
  const statuses: Record<string, string> = {
    pending: t("format.orderPending"),
    confirmed: t("format.orderConfirmed"),
    preparing: t("format.orderPreparing"),
    ready: t("format.orderReady"),
    delivered: t("format.orderDelivered"),
    paid: t("format.orderPaid"),
    cancelled: t("format.orderCancelled"),
    refunded: t("format.orderRefunded"),
  };

  return statuses[status] || t("format.unknownStatus");
};
