import { createContext, useContext, useEffect, useMemo } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseTableDocument, tableDisplayRecord, type MemoDetail, type TableDocument, type TableRecord } from "@edgeever/shared";
import { MEMO_SYNC_ACKNOWLEDGED_EVENT } from "@/lib/sync-events";
import type { EdgeEverRepository } from "@/lib/repository";

type Target = { fields: TableDocument["fields"]; rows: Map<string, TableRecord> };
type Relations = { repository?: EdgeEverRepository; targets: Map<string, Target>; tables: {id: string; title: string}[] };
export const TableRelations = createContext<Relations>({ targets: new Map(), tables: [] });
export const useRelations = () => useContext(TableRelations);

function indexRows(doc: TableDocument) {
  return { fields: doc.fields, rows: new Map(doc.records.map(row => [row.id, tableDisplayRecord(doc, row)])) };
}

const combineTargets = (queries: { data?: { id: string; doc: TableDocument | null } }[]) => queries.map(item => item.data);

export function useTableRelations(repository: EdgeEverRepository, memoId: string, title: string, doc: TableDocument | null, readOnly: boolean) {
  const client = useQueryClient();
  const ids = useMemo(() => [...new Set(doc?.fields.flatMap(f => f.link ? [f.link.targetMemoId] : []))], [doc?.fields]);
  const remote = useMemo(() => ids.filter(id => id !== memoId), [ids, memoId]);
  const refreshTargets = () => client.invalidateQueries({ queryKey: ["table-relation", memoId] });
  useEffect(() => {
    if (readOnly || !remote.length) return;
    // getMemo may return a cached row first. Pick up the subsequent remote
    // revision without writing projected lookup values back to this table.
    const refresh = (event: Event) => {
      const memo = (event as CustomEvent<MemoDetail>).detail;
      if (!memo || !remote.includes(memo.id)) return;
      const queryKey = ["table-relation", memoId, memo.id];
      if (event.type === MEMO_SYNC_ACKNOWLEDGED_EVENT) {
        void client.invalidateQueries({ queryKey });
        return;
      }
      // The repository already accepted this snapshot. Refetching here would
      // generate another refresh event even for an unchanged revision.
      client.setQueryData(queryKey, { id: memo.id, doc: memo.isDeleted ? null : parseTableDocument(memo.contentMarkdown) });
    };
    window.addEventListener("edgeever:memo-detail-refreshed", refresh);
    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, refresh);
    return () => {
      window.removeEventListener("edgeever:memo-detail-refreshed", refresh);
      window.removeEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, refresh);
    };
  }, [client, memoId, remote, readOnly]);
  const queries = useQueries({ combine: combineTargets, queries: remote.map(id => ({
    queryKey: ["table-relation", memoId, id],
    queryFn: async () => ({ id, doc: parseTableDocument((await repository.getMemo(id)).memo.contentMarkdown) }),
    enabled: !readOnly, retry: false,
  })) });
  const self = ids.includes(memoId) ? doc : null;
  const local = useMemo(() => self && indexRows(self), [self]);
  const targets = useMemo(() => {
    const result = new Map<string, Target>();
    if (local) result.set(memoId, local);
    if (!readOnly) queries.forEach(item => { if (item?.doc) result.set(item.id, indexRows(item.doc)); });
    return result;
  }, [local, memoId, readOnly, queries]);
  return { targets, refreshTargets, repository: readOnly ? undefined : repository, tables: [{ id: memoId, title }] };
}

export function useTargetFields(document: TableDocument, targetId: string) {
  const { repository, tables, targets } = useRelations();
  const memoId = tables[0]?.id;
  const loaded = targets.get(targetId);
  const preview = useQuery({
    queryKey: ["table-relation", memoId, targetId],
    queryFn: async () => ({ id: targetId, doc: parseTableDocument((await repository!.getMemo(targetId)).memo.contentMarkdown) }),
    enabled: Boolean(repository && targetId && targetId !== memoId && !loaded), retry: false,
  });
  return targetId === memoId ? document.fields : loaded?.fields ?? preview.data?.doc?.fields ?? [];
}

export function useRelationOptions(repository: EdgeEverRepository | undefined, memoId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["relation-options", memoId],
    queryFn: async () => {
      const items: { id: string; title: string }[] = [];
      let cursor: string | null = null;
      do {
        const page = await repository!.listMemos({ limit: 200, cursor: cursor ?? undefined });
        for (const m of page.memos) if (m.structuredTable && m.id !== memoId) items.push({ id: m.id, title: m.title ?? "" });
        cursor = page.nextCursor;
      } while (cursor);
      return items;
    },
    enabled: enabled && !!repository, staleTime: 30_000,
  }).data ?? [];
}

export function withLookups(doc: TableDocument, records: TableRecord[], targets: Relations["targets"]) {
  const lookups = doc.fields.flatMap(({ id, lookup }) => {
    if (!lookup) return [];
    const relation = doc.fields.find(f => f.id === lookup.relationFieldId)?.link;
    const target = relation && targets.get(relation.targetMemoId);
    return target ? [{ id, lookup, target }] : [];
  });
  if (!lookups.length) return records;
  return records.map(row => {
    const cells = { ...row.cells };
    for (const { id, lookup, target } of lookups) {
      const links = cells[lookup.relationFieldId];
      cells[id] = Array.isArray(links) ? links.flatMap(link => {
        const value = typeof link === "string" && target.rows.get(link)?.cells[lookup.targetFieldId];
        if (Array.isArray(value)) return value.map(item => typeof item === "string" ? item : item.filename);
        return value == null ? [] : [String(value)];
      }) : [];
    }
    return { ...row, cells };
  });
}
