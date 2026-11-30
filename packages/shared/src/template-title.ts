export type RenderTemplateTitleOptions = {
  now?: Date;
  locale?: string | null;
  timeZone?: string | null;
  templateName?: string | null;
};

type CalendarParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const pad2 = (value: number) => String(value).padStart(2, "0");

const resolveTimeZone = (timeZone?: string | null): string | undefined => {
  const candidate = timeZone?.trim();
  if (!candidate) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return undefined;
  }
};

const getCalendarParts = (now: Date, timeZone?: string): CalendarParts => {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes, fallback: number) => {
    const raw = parts.find((part) => part.type === type)?.value;
    const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  return {
    year: read("year", now.getFullYear()),
    month: read("month", now.getMonth() + 1),
    day: read("day", now.getDate()),
    hour: read("hour", now.getHours()),
    minute: read("minute", now.getMinutes()),
    second: read("second", now.getSeconds()),
  };
};

const getIsoWeekNumber = (year: number, month: number, day: number): number => {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
};

const formatDatePattern = (pattern: string, parts: CalendarParts): string =>
  pattern.replace(/YYYY|YY|MM|M|DD|D|HH|H|mm|m|ss|s/g, (token) => {
    switch (token) {
      case "YYYY":
        return String(parts.year);
      case "YY":
        return String(parts.year).slice(-2);
      case "MM":
        return pad2(parts.month);
      case "M":
        return String(parts.month);
      case "DD":
        return pad2(parts.day);
      case "D":
        return String(parts.day);
      case "HH":
        return pad2(parts.hour);
      case "H":
        return String(parts.hour);
      case "mm":
        return pad2(parts.minute);
      case "m":
        return String(parts.minute);
      case "ss":
        return pad2(parts.second);
      case "s":
        return String(parts.second);
      default:
        return token;
    }
  });

const formatWeekday = (now: Date, locale: string, timeZone?: string): string => {
  try {
    return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(now);
  }
};

export const getBrowserTimeZone = (): string | undefined => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

/**
 * Replaces supported template title placeholders ({{date}}, {{date:FORMAT}},
 * {{time}}, {{weekday}}, {{title}}, {{周次}}) in a single pass while leaving
 * unknown placeholders intact.
 */
export const renderTemplateTitle = (
  title: string | null | undefined,
  options: RenderTemplateTitleOptions = {},
): string => {
  if (!title) return "";
  if (!title.includes("{{")) return title;

  const now = options.now ?? new Date();
  const locale = options.locale?.trim() || "zh-CN";
  const timeZone = resolveTimeZone(options.timeZone);
  const parts = getCalendarParts(now, timeZone);

  return title.replace(/\{\{([^{}]+)\}\}/g, (raw, token: string) => {
    if (token === "date") {
      return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
    }
    if (token.startsWith("date:")) {
      const format = token.slice(5);
      return format ? formatDatePattern(format, parts) : raw;
    }
    if (token === "time") {
      return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
    }
    if (token === "weekday") {
      return formatWeekday(now, locale, timeZone);
    }
    if (token === "title") {
      return options.templateName ?? "";
    }
    if (token === "周次") {
      return String(getIsoWeekNumber(parts.year, parts.month, parts.day));
    }
    return raw;
  });
};
