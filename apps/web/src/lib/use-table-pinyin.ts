import { useEffect, useMemo, useRef, useState } from "react";
import type { TableField, TableRecord } from "@edgeever/shared";
import type { SearchRequest, SearchResult } from "./pinyin-search";
import { pinyinTerm, tableChineseTexts } from "./table-search";

export function useTablePinyin(query: string, rows: TableRecord[], fields?: TableField[]) {
  const term = pinyinTerm(query);
  const source = useMemo(() => ({ rows, fields }), [rows, fields]);
  const worker = useRef<Worker | null>(null);
  const indexed = useRef<typeof source | null>(null);
  const serial = useRef(0);
  const [result, setResult] = useState<(SearchResult & { source: typeof source; term: string }) | null>(null);

  useEffect(() => () => {
    worker.current?.terminate();
    worker.current = null;
    indexed.current = null;
  }, []);

  useEffect(() => {
    if (!term || !source.fields) return;
    const id = ++serial.current;
    const timer = window.setTimeout(() => {
      const texts = indexed.current === source ? undefined : tableChineseTexts(source.rows, source.fields ?? []);
      if (texts?.length === 0 && !worker.current) return;
      try {
        const client = worker.current ??= new Worker(new URL("./pinyin-search.worker.ts", import.meta.url), { type: "module" });
        client.onerror = () => {
          client.terminate();
          worker.current = null;
          indexed.current = null;
        };
        client.onmessage = ({ data }: MessageEvent<SearchResult>) => {
          if (data.id === id) setResult({ ...data, source, term });
        };
        client.postMessage({ id, term, texts } satisfies SearchRequest);
        indexed.current = source;
      } catch {
        // Literal search remains available if browser policy blocks workers.
        worker.current?.terminate();
        worker.current = null;
        indexed.current = null;
      }
    }, 80);
    return () => {
      window.clearTimeout(timer);
      if (worker.current) worker.current.onmessage = null;
    };
  }, [source, term]);

  return result?.source === source && result.term === term ? result.matches : undefined;
}
