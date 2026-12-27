import { useI18n } from "@/i18n";

type DateInput = Date | string | number;

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value);
}

/** A date input's day in the viewer's own timezone, not UTC midnight. */
export function dayEdge(
  value: string,
  edge: (date: Date) => Date,
): Date | undefined {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return undefined;
  return edge(new Date(year, month - 1, day));
}

/**
 * Date Formatter Composable
 * Provides date formatting utilities
 */
export function useDateFormatter() {
  const { locale, t } = useI18n();

  const getWeekdayName = (
    date: Date,
    format: "short" | "long" = "short",
  ): string => {
    const weekdayKeys = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ];
    const dayIndex = date.getDay();
    const key = `weekdays.${format}.${weekdayKeys[dayIndex]}`;

    return t(key);
  };

  const formatDate = (
    date: DateInput,
    includeWeekday: boolean = false,
  ): string => {
    const dateObj = toDate(date);

    if (isNaN(dateObj.getTime())) {
      return "Invalid Date";
    }

    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, "0");
    const day = String(dateObj.getDate()).padStart(2, "0");

    let formatted: string;

    switch (locale.value) {
      case "zh-TW":
      case "zh-CN":
        formatted = `${year}年${parseInt(month)}月${parseInt(day)}日`;
        break;
      case "ja-JP":
        formatted = `${year}年${parseInt(month)}月${parseInt(day)}日`;
        break;
      case "en-US":
        formatted = `${month}/${day}/${year}`;
        break;
      default:
        formatted = `${year}-${month}-${day}`;
    }

    if (includeWeekday) {
      formatted = `${formatted} (${getWeekdayName(dateObj, "short")})`;
    }

    return formatted;
  };

  const formatShortDate = (date: DateInput): string => {
    const dateObj = toDate(date);

    if (isNaN(dateObj.getTime())) {
      return "Invalid Date";
    }

    const month = String(dateObj.getMonth() + 1).padStart(2, "0");
    const day = String(dateObj.getDate()).padStart(2, "0");

    switch (locale.value) {
      case "zh-TW":
      case "zh-CN":
        return `${parseInt(month)}月${parseInt(day)}日`;
      case "ja-JP":
        return `${parseInt(month)}月${parseInt(day)}日`;
      case "en-US":
        return `${month}/${day}`;
      default:
        return `${month}-${day}`;
    }
  };

  const formatTime = (date: DateInput): string => {
    let hours: number;
    let minutes: number;

    if (typeof date === "string") {
      // A string is read as an "HH:mm" time of day here, not as a datetime.
      const parts = date.split(":");
      hours = parseInt(parts[0]);
      minutes = parseInt(parts[1]);
    } else {
      const dateObj = toDate(date);
      hours = dateObj.getHours();
      minutes = dateObj.getMinutes();
    }

    // Every other formatter here reports an unusable input as "Invalid Date".
    // Without this, padStart formats the NaNs and the caller renders "NaN:NaN",
    // which reads as a broken clock rather than as missing data.
    if (isNaN(hours) || isNaN(minutes)) {
      return "Invalid Date";
    }

    if (locale.value === "en-US") {
      const period = hours >= 12 ? "PM" : "AM";
      const displayHours = hours % 12 || 12;
      return `${displayHours}:${String(minutes).padStart(2, "0")} ${period}`;
    } else {
      return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
    }
  };

  const formatDateTime = (date: DateInput): string => {
    const dateObj = toDate(date);

    if (isNaN(dateObj.getTime())) {
      return "Invalid Date";
    }

    const datePart = formatDate(dateObj, false);
    const timePart = formatTime(dateObj);

    return `${datePart} ${timePart}`;
  };

  const formatShortDateTime = (date: DateInput): string => {
    const dateObj = toDate(date);

    if (isNaN(dateObj.getTime())) {
      return "Invalid Date";
    }

    // Pass the Date through — formatTime treats a string as an "HH:mm"
    // time-of-day, not an ISO datetime.
    return `${formatShortDate(dateObj)} ${formatTime(dateObj)}`;
  };

  const formatTimeWithSeconds = (date: DateInput): string => {
    const dateObj = toDate(date);

    if (isNaN(dateObj.getTime())) {
      return "Invalid Date";
    }

    const hours = dateObj.getHours();
    const minutes = String(dateObj.getMinutes()).padStart(2, "0");
    const seconds = String(dateObj.getSeconds()).padStart(2, "0");

    switch (locale.value) {
      case "en-US": {
        const period = hours >= 12 ? "PM" : "AM";
        const displayHours = hours % 12 || 12;
        return `${displayHours}:${minutes}:${seconds} ${period}`;
      }
      case "zh-TW":
      case "zh-CN":
      case "ja-JP":
      default:
        return `${String(hours).padStart(2, "0")}:${minutes}:${seconds}`;
    }
  };

  const formatRelativeTime = (date: DateInput): string => {
    const dateObj = toDate(date);
    const now = new Date();
    const diffMs = now.getTime() - dateObj.getTime();
    const diffSecs = Math.floor(diffMs / 1000);
    const diffMins = Math.floor(diffSecs / 60);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffSecs < 60) {
      return t("datetime.justNow");
    } else if (diffMins < 60) {
      return t(diffMins > 1 ? "datetime.minutesAgo" : "datetime.minuteAgo", {
        count: diffMins,
      });
    } else if (diffHours < 24) {
      return t(diffHours > 1 ? "datetime.hoursAgo" : "datetime.hourAgo", {
        count: diffHours,
      });
    } else if (diffDays < 7) {
      return t(diffDays > 1 ? "datetime.daysAgo" : "datetime.dayAgo", {
        count: diffDays,
      });
    } else {
      return formatDate(dateObj, false);
    }
  };

  const formatDateRange = (
    startDate: DateInput,
    endDate: DateInput,
  ): string => {
    const start = formatDate(startDate, false);
    const end = formatDate(endDate, false);

    return `${start} ${t("datetime.rangeSeparator")} ${end}`;
  };

  const getMonthName = (
    monthIndex: number,
    format: "short" | "long" = "long",
  ): string => {
    const date = new Date(2000, monthIndex, 1);

    const options: Intl.DateTimeFormatOptions = {
      month: format,
    };

    return new Intl.DateTimeFormat(locale.value, options).format(date);
  };

  const formatMonthYear = (date: DateInput): string => {
    const dateObj = toDate(date);

    if (isNaN(dateObj.getTime())) {
      return "Invalid Date";
    }

    const year = dateObj.getFullYear();
    const monthIndex = dateObj.getMonth();

    switch (locale.value) {
      case "zh-TW":
      case "zh-CN":
      case "ja-JP":
        return `${year}年${monthIndex + 1}月`;
      case "en-US":
      default:
        return `${getMonthName(monthIndex, "long")} ${year}`;
    }
  };

  const toISOString = (date: DateInput): string => {
    const dateObj = toDate(date);
    return dateObj.toISOString();
  };

  const fromISOString = (isoString: string): Date => {
    return new Date(isoString);
  };

  const formatDuration = (minutes: number): string => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;

    if (hours > 0 && mins > 0) {
      return t("datetime.durationHoursMinutes", { hours, minutes: mins });
    } else if (hours > 0) {
      return t("datetime.durationHours", { hours });
    } else {
      return t("datetime.durationMinutes", { minutes: mins });
    }
  };

  const calculateWorkHours = (startTime: string, endTime: string): number => {
    const [startHour, startMin] = startTime.split(":").map(Number);
    const [endHour, endMin] = endTime.split(":").map(Number);

    const startMinutes = startHour * 60 + startMin;
    const endMinutes = endHour * 60 + endMin;

    let diffMinutes = endMinutes - startMinutes;

    if (diffMinutes < 0) {
      diffMinutes += 24 * 60;
    }

    return diffMinutes / 60;
  };

  const formatWorkHours = (hours: number): string => {
    return t("datetime.workHours", { hours: hours.toFixed(1) });
  };

  const getToday = (): Date => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today;
  };

  const isToday = (date: DateInput): boolean => {
    const dateObj = toDate(date);
    const today = getToday();

    return (
      dateObj.getFullYear() === today.getFullYear() &&
      dateObj.getMonth() === today.getMonth() &&
      dateObj.getDate() === today.getDate()
    );
  };

  const isThisWeek = (date: DateInput): boolean => {
    const dateObj = toDate(date);
    const today = getToday();

    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - today.getDay());

    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);
    weekEnd.setHours(23, 59, 59, 999);

    return dateObj >= weekStart && dateObj <= weekEnd;
  };

  const startOfDay = (date: DateInput): Date => {
    const dateObj = new Date(toDate(date));
    dateObj.setHours(0, 0, 0, 0);
    return dateObj;
  };

  const endOfDay = (date: DateInput): Date => {
    const dateObj = new Date(toDate(date));
    dateObj.setHours(23, 59, 59, 999);
    return dateObj;
  };

  const addDays = (date: DateInput, days: number): Date => {
    const dateObj = new Date(toDate(date));
    dateObj.setDate(dateObj.getDate() + days);
    return dateObj;
  };

  const toInputDate = (date: DateInput): string => {
    const dateObj = toDate(date);
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, "0");
    const day = String(dateObj.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  return {
    formatDate,
    formatShortDate,
    formatTime,
    formatDateTime,
    formatShortDateTime,
    formatTimeWithSeconds,
    formatMonthYear,
    formatRelativeTime,
    formatDateRange,
    formatDuration,
    formatWorkHours,
    getWeekdayName,
    getMonthName,
    calculateWorkHours,
    toISOString,
    fromISOString,
    getToday,
    isToday,
    isThisWeek,
    startOfDay,
    endOfDay,
    addDays,
    toInputDate,
  };
}
