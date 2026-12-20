import type { TableField, TableRecord } from "./table";

export function tableSearchValues(fields: readonly TableField[], record: TableRecord): string[] {
  const values: string[] = [];
  for (const field of fields) {
    const value = record.cells[field.id];
    if (value == null || value === "") continue;
    if (Array.isArray(value)) {
      for (const item of value) values.push(typeof item === "string" ? item : item.filename);
    } else {
      values.push(String(field.type === "checkbox" ? value === true : value));
    }
  }
  return values;
}

export const tableSearchTerms = (query: string) => query.toLocaleLowerCase().split(/\s+/).filter(Boolean);

type ExtraMatches = ReadonlyMap<string, ReadonlyMap<string, unknown>>;

function matchesTerms(fields: readonly TableField[], record: TableRecord, terms: string[], matches?: ExtraMatches) {
  const values = tableSearchValues(fields, record);
  const haystack = values.join(" ").toLocaleLowerCase();
  return terms.every(term => haystack.includes(term) || matches && values.some(value => matches.get(value)?.has(term)));
}

export function matchesTableQuickSearch(
  fields: readonly TableField[],
  record: TableRecord,
  query: string,
  matches?: ExtraMatches,
): boolean {
  return matchesTerms(fields, record, tableSearchTerms(query), matches);
}

export function filterTableRecordsBySearch(
  fields: readonly TableField[],
  records: readonly TableRecord[],
  query: string,
  matches?: ExtraMatches,
): TableRecord[] {
  const terms = tableSearchTerms(query);
  if (!terms.length) return [...records];
  return records.filter(record => matchesTerms(fields, record, terms, matches));
}
