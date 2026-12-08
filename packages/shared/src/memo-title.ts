/** Kept free of imports so server entry points loaded by Node can use it. */

export const DEFAULT_MEMO_TITLE = "无标题笔记";

/**
 * Title to show for a note. Untitled notes are stored with the zh-CN default
 * title, so it is replaced by the reader's localized label like an empty one.
 */
export const getMemoDisplayTitle = (title: string | null | undefined, untitledLabel: string) => {
  const trimmed = title?.trim() ?? "";
  return trimmed && trimmed !== DEFAULT_MEMO_TITLE ? trimmed : untitledLabel;
};

/**
 * Creation date-and-time label for an untitled note, formatted with the
 * viewer's locale and time zone. Seconds are included so notes created
 * within the same minute still read differently. Returns null when the
 * timestamp is missing or invalid.
 */
export const formatMemoCreatedAtLabel = (
  createdAt: string | null | undefined,
  locale: string,
): string | null => {
  if (!createdAt) {
    return null;
  }

  const date = new Date(createdAt);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
};

/**
 * Title to show for a note in the private workspace lists and pickers.
 * Untitled notes fall back to their creation date and time, then to the
 * localized untitled label when no valid creation time is available.
 * Display only; the stored title is never changed.
 */
export const getMemoDisplayTitleWithCreatedAt = (
  title: string | null | undefined,
  createdAt: string | null | undefined,
  untitledLabel: string,
  locale: string,
) => {
  const trimmed = title?.trim() ?? "";

  if (trimmed && trimmed !== DEFAULT_MEMO_TITLE) {
    return trimmed;
  }

  return formatMemoCreatedAtLabel(createdAt, locale) ?? untitledLabel;
};

// Mirrors memo_title_keys in migration 0113. Only a leading section number
// is significant, so digits in ordinary prose keep their literal ordering.
export function memoTitleSortKey(title: string | null | undefined): string {
  const text = (title || DEFAULT_MEMO_TITLE).replace(/[A-Z]/g, c => c.toLowerCase());
  const normalized = text.replace(/^(?:第([一二三四五六七八九十\d]+)章|（([一二三四五六七八九十\d]+)）|([一二三四五六七八九十\d]+)、)/,
    (marker, chapter, parenthesized, ordinal) => {
      const n: string = chapter ?? parenthesized ?? ordinal;
      if (/^\d+$/.test(n)) return n + ".";
      const digits = "一二三四五六七八九";
      if (n.length === 1 && digits.includes(n)) return (digits.indexOf(n) + 1) + ".";
      if (!/^(?:十[一二三四五六七八九]?|[二三四五六七八九]十[一二三四五六七八九]?)$/.test(n)) return marker;
      const [tens, ones] = n.split("十");
      return (10 * (tens ? digits.indexOf(tens) + 1 : 1) + (ones ? digits.indexOf(ones) + 1 : 0)) + ".";
    });
  return normalized.replace(/^\d+(?:\.\d+)*/, prefix => prefix.replace(/\d+/g, segment => {
    const significant = segment.replace(/^0+/, "");
    return "0" + String(significant.length).padStart(8, "0") + significant;
  }));
}

function compareSqliteText(left: string, right: string): number {
  let i = 0;
  while (i < left.length && i < right.length) {
    const a = left.codePointAt(i)!;
    const b = right.codePointAt(i)!;
    if (a !== b) return a - b;
    i += a > 0xffff ? 2 : 1;
  }
  return left.length - right.length;
}

export function compareMemoTitleOrder(
  left: { title: string | null; updatedAt: string; id: string },
  right: typeof left,
  sort: "title-asc" | "title-desc",
) {
  const cmp = compareSqliteText(memoTitleSortKey(left.title), memoTitleSortKey(right.title));
  return (sort === "title-desc" ? -cmp : cmp)
    || compareSqliteText(right.updatedAt, left.updatedAt) || compareSqliteText(right.id, left.id);
}
