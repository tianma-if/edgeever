import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  applyTableView,
  calculationFields,
  filterTableRecordsBySearch,
  formulaUsesToday,
  getTableViewColumns,
  getTableViews,
  introducedTableCapabilities,
  isTableViewExtendedLayoutType,
  parseTableDocumentJson,
  tableDisplayRecord,
  tableViewLayoutRequiredFieldIds,
  type TableDocument,
  type TableViewExtendedLayoutType,
} from "@edgeever/shared";
import { useTablePinyin } from "@/lib/use-table-pinyin";
import { tableSearchPattern } from "./TableMatch";
import { api, getConfiguredDesktopApiBaseUrl } from "@/lib/api";

const viewSelectionKey = (id: string) => `edgeever.table-view.v1:${id}`;
const readTableViewSelection = (id: string) => {
  try { return window.localStorage.getItem(viewSelectionKey(id)); } catch { return null; }
};

import { withLookups } from "./TableRelations";
type UseTableViewStateOptions = {
  targets: Parameters<typeof withLookups>[2];
  memoId: string;
  document: TableDocument | null;
  documentRef: MutableRefObject<TableDocument | null>;
  readOnly: boolean;
  requestedViewId?: string | null;
  onSelectViewId?: (viewId: string | null, options?: { userInitiated?: boolean }) => void;
  changeDocument: (next: TableDocument, preserveUndo?: boolean) => void;
};

export function useTableViewState({
  targets,
  memoId,
  document,
  documentRef,
  readOnly,
  requestedViewId,
  onSelectViewId,
  changeDocument,
}: UseTableViewStateOptions) {
  const { t } = useTranslation();
  const [selectedViewId, setSelectedViewId] = useState<string | null>(() => requestedViewId ?? readTableViewSelection(memoId));
  const [searchQuery, setSearchQuery] = useState("");

  const views = useMemo(() => document ? getTableViews(document) : [], [document]);
  const activeView = views.find((view) => view.id === selectedViewId) ?? views[0];

  useEffect(() => {
    setSearchQuery("");
  }, [memoId, readOnly, activeView?.id]);

  const [weekRevision, refreshWeek] = useState(0);
  const relativeWeek = activeView?.filters.some((filter) => filter.operator === "thisWeek") ?? false;
  useEffect(() => {
    if (!relativeWeek) return;
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (7 - (now.getDay() + 6) % 7));
    const timer = window.setTimeout(() => refreshWeek((value) => value + 1), next.getTime() - now.getTime());
    return () => window.clearTimeout(timer);
  }, [weekRevision, relativeWeek]);

  const [dayRevision, refreshDay] = useState(0);
  const usesToday = useMemo(
    () => Object.values(document?.computed ?? {}).some(formulaUsesToday),
    [document?.computed],
  );
  useEffect(() => {
    if (!usesToday) return;
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = window.setTimeout(() => refreshDay((value) => value + 1), Math.max(1000, nextMidnight.getTime() - now.getTime()));
    return () => window.clearTimeout(timer);
  }, [dayRevision, usesToday]);

  const viewed = useMemo(() => {
    if (!document || !activeView) return [];
    const records = document.computed ? document.records.map(row => tableDisplayRecord(document, row)) : document.records;
    return applyTableView(document, withLookups(document, records, targets), activeView);
  }, [activeView, dayRevision, document, weekRevision, targets]);

  const matches = useTablePinyin(searchQuery, viewed, document?.fields);
  const highlight = useMemo(() => ({ pattern: tableSearchPattern(searchQuery), matches }), [searchQuery, matches]);
  const visibleRecords = useMemo(() => document && searchQuery.trim()
    ? filterTableRecordsBySearch(document.fields, viewed, searchQuery, matches)
    : viewed, [document, viewed, searchQuery, matches]);

  const previousRequestedViewIdRef = useRef<string | null | undefined>(requestedViewId);
  useEffect(() => {
    if (views.length === 0) return;
    const defaultViewId = views[0].id;
    if (previousRequestedViewIdRef.current !== requestedViewId) {
      previousRequestedViewIdRef.current = requestedViewId;
      const nextId = requestedViewId && views.some((view) => view.id === requestedViewId)
        ? requestedViewId
        : defaultViewId;
      setSelectedViewId(nextId);
      try { window.localStorage.setItem(viewSelectionKey(memoId), nextId); } catch { /* device preference only */ }
      const canonical = nextId !== defaultViewId ? nextId : null;
      if ((requestedViewId ?? null) !== canonical) {
        onSelectViewId?.(canonical, { userInitiated: false });
      }
      return;
    }
    const resolved = activeView?.id ?? defaultViewId;
    const canonical = resolved !== defaultViewId ? resolved : null;
    if ((requestedViewId ?? null) !== canonical) {
      onSelectViewId?.(canonical, { userInitiated: false });
    }
  }, [activeView?.id, memoId, onSelectViewId, requestedViewId, views]);

  const selectView = (id: string) => {
    setSelectedViewId(id);
    try { window.localStorage.setItem(viewSelectionKey(memoId), id); } catch { /* device preference only */ }
    const defaultViewId = views[0]?.id ?? null;
    const canonical = defaultViewId && id !== defaultViewId ? id : null;
    previousRequestedViewIdRef.current = canonical;
    onSelectViewId?.(canonical, { userInitiated: true });
  };

  const commitDefinition = async (next: TableDocument, selected: string) => {
    const current = documentRef.current;
    if (!current || readOnly) return false;
    if (!parseTableDocumentJson(JSON.stringify({ ...next, records: [] }), true)) throw new Error(t("calculations.invalid"));
    const currentLayouts = new Set(getTableViews(current).map(view => view.layout?.type).filter(Boolean));
    const introducedExtendedLayouts = [...new Set(
      getTableViews(next)
        .map(view => view.layout?.type)
        .filter((type): type is TableViewExtendedLayoutType => isTableViewExtendedLayoutType(type) && !currentLayouts.has(type)),
    )];
    const introducedCapabilities = introducedTableCapabilities(current, next);
    if ((current.schemaVersion !== next.schemaVersion || introducedExtendedLayouts.length > 0 || introducedCapabilities.length > 0)
      && (!window.edgeeverDesktop?.isAvailable || getConfiguredDesktopApiBaseUrl())) {
      const health = await api.getInstanceHealth().catch(() => null);
      if (!health) throw new Error(t("structuredTable.views.connectToUpgrade"));
      if ((health.tableSchemaVersion ?? 0) < next.schemaVersion) {
        throw new Error(t("structuredTable.views.upgradeServer"));
      }
      if (introducedExtendedLayouts.some(type => !(health.tableViewLayouts ?? []).includes(type))) {
        throw new Error(t("structuredTable.views.upgradeServer"));
      }
      if (introducedCapabilities.some(cap => !(health.tableCapabilities ?? []).includes(cap))) {
        throw new Error(t("structuredTable.views.upgradeServer"));
      }
      if (documentRef.current !== current) throw new Error(t("structuredTable.views.changed"));
    }
    changeDocument(next);
    selectView(selected);
    return true;
  };

  const allColumns = useMemo(() => getTableViewColumns(document?.fields ?? [], activeView), [document?.fields, activeView]);
  const columns = useMemo(() => allColumns.filter(column => !column.hidden), [allColumns]);
  const gridFields = useMemo(() => {
    const byId = new Map(document?.fields.map(field => [field.id, field]));
    return columns.map(column => byId.get(column.fieldId)!);
  }, [columns, document?.fields]);

  const boundFields = useMemo(() => {
    if (!document) return new Set<string>();
    const bound = calculationFields(document);
    for (const view of views) {
      for (const id of tableViewLayoutRequiredFieldIds(view.layout)) bound.add(id);
    }
    return bound;
  }, [document, views]);

  return {
    views,
    activeView,
    searchQuery,
    setSearchQuery,
    highlight,
    visibleRecords,
    selectView,
    commitDefinition,
    allColumns,
    columns,
    gridFields,
    boundFields,
  };
}
