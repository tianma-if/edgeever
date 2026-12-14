const DATE_INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const parseLocalDate = (value: string) => {
  const match = DATE_INPUT_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year
    || date.getMonth() !== month - 1
    || date.getDate() !== day
  ) {
    return null;
  }
  return date;
};

export const getSharedAssetDateRangeParams = (sharedFrom: string, sharedTo: string) => {
  const start = parseLocalDate(sharedFrom);
  const end = parseLocalDate(sharedTo);
  return {
    sharedFrom: start?.toISOString() ?? null,
    sharedTo: end
      ? new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1).toISOString()
      : null,
  };
};

export const formatSharedAssetTimestamp = (value: string, locale: string) => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};
