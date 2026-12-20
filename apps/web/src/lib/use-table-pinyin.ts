import { useEffect, useRef, useState } from "react";
import { tableSearchTerms, tableSearchValues, type TableField, type TableRecord } from "@edgeever/shared";
import type { SearchRequest, SearchResult } from "./pinyin-search";

export function pinyinTerms(query: string) {
  // As in the original search, require two Latin letters per keyword to avoid matching every single initial.
  return tableSearchTerms(query).filter(term => /[a-z].*[a-z]/u.test(term));
}

export function useTablePinyin(query: string, rows: TableRecord[], fields?: TableField[]) {
  const worker = useRef<Worker | null>(null);
  const indexed = useRef<TableRecord[] | null>(null);
  const serial = useRef(0);
  const [result, setResult] = useState<(SearchResult & { rows: TableRecord[]; query: string }) | null>(null);

  useEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
    indexed.current = null;
  }, []);

  useEffect(() => {
    const terms = pinyinTerms(query);
    if (!terms.length || !fields) return;
    let texts: string[] | undefined;
    if (indexed.current !== rows) {
      const unique = new Set<string>();
      for (const row of rows) {
        for (const text of tableSearchValues(fields, row)) {
          if (/\p{Script=Han}/u.test(text)) unique.add(text);
        }
      }
      if (!unique.size) return;
      texts = [...unique];
    }
    const id = ++serial.current;
    const client = worker.current ??= new Worker(new URL("./pinyin-search.worker.ts", import.meta.url), { type: "module" });
    client.onmessage = ({ data }: MessageEvent<SearchResult>) => {
      if (data.id === id) setResult({ ...data, rows, query });
    };
    client.postMessage({ id, terms, texts } satisfies SearchRequest);
    indexed.current = rows;
    return () => { client.onmessage = null; };
  }, [rows, fields, query]);

  return result?.rows === rows && result.query === query ? result.matches : undefined;
}
