import type { PinyinMatches } from "./pinyin-search";
import type { TableField, TableRecord } from "@edgeever/shared";

export function tableSearchPattern(query: string) {
  const term = query.trim();
  return term ? new RegExp("(" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "iu") : null;
}

export function tableDateTimeText(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${String(date.getFullYear()).padStart(4, "0")}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function someCellText(row: TableRecord, fields: TableField[], matches: (text: string) => boolean) {
  return fields.some(field => {
    const value = row.cells[field.id];
    if (value == null || value === "") return false;
    if (Array.isArray(value)) return value.some(file => matches(file.filename));
    return matches(field.type === "datetime" ? tableDateTimeText(String(value)) : String(value));
  });
}

export function pinyinTerm(query: string) {
  const term = query.toLowerCase().replace(/\s+/gu, "");
  return /[a-z].*[a-z]/u.test(term) ? term : "";
}

export function tableChineseTexts(rows: TableRecord[], fields: TableField[]) {
  const texts = new Set<string>();
  for (const row of rows) someCellText(row, fields, text => {
    if (/\p{Script=Han}/u.test(text)) texts.add(text);
    return false;
  });
  return [...texts];
}

// Search the full set of displayed values, including fields hidden by this view.
export function searchTableRows(rows: TableRecord[], fields: TableField[], pattern: RegExp | null, matches?: PinyinMatches) {
  if (!pattern) return rows;
  const found = (text: string) => pattern.test(text) || !!matches?.has(text);
  return rows.filter(row => someCellText(row, fields, found));
}
