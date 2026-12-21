import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import {
  batchUpdateTableRecords,
  duplicateTableRecord,
  removeTableRecords,
  TABLE_RECORD_LIMIT,
  type NamedTableView,
  type TableCellValue,
  type TableDocument,
  type TableRecord,
} from "@edgeever/shared";

export type ToggleSelectRecordOptions = {
  shiftKey?: boolean;
  orderedIds?: readonly string[];
};

export function applyTableRowSelection(
  current: ReadonlySet<string>,
  recordId: string,
  checked: boolean,
  orderedIds: readonly string[],
  anchorId: string | null,
  shiftKey = false,
): Set<string> {
  const next = new Set(current);
  if (shiftKey && anchorId) {
    const startIndex = orderedIds.indexOf(anchorId);
    const endIndex = orderedIds.indexOf(recordId);
    if (startIndex >= 0 && endIndex >= 0) {
      const from = Math.min(startIndex, endIndex);
      const to = Math.max(startIndex, endIndex);
      for (let index = from; index <= to; index += 1) {
        const id = orderedIds[index]!;
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    }
  }
  if (checked) next.add(recordId);
  else next.delete(recordId);
  return next;
}

type UseTableSelectionModeParams = {
  memoId: string;
  readOnly: boolean;
  document: TableDocument | null;
  activeView: NamedTableView | undefined;
  visibleRecords: readonly TableRecord[];
  editingRef: MutableRefObject<{ recordId: string; fieldId: string } | null>;
  escapeBlocked: boolean;
  editRecord: (apply: (current: TableDocument) => TableDocument) => boolean;
  confirmDelete: (count: number) => boolean;
};

export function useTableSelectionMode({
  memoId,
  readOnly,
  document,
  activeView,
  visibleRecords,
  editingRef,
  escapeBlocked,
  editRecord,
  confirmDelete,
}: UseTableSelectionModeParams) {
  const [selectedRecordIds, setSelectedRecordIds] = useState<Set<string>>(() => new Set());
  const lastSelectedIdRef = useRef<string | null>(null);

  const clearSelection = useCallback(() => {
    lastSelectedIdRef.current = null;
    setSelectedRecordIds((current) => (current.size === 0 ? current : new Set()));
  }, []);

  useEffect(() => {
    clearSelection();
  }, [clearSelection, memoId, readOnly, activeView?.id, activeView?.layout?.type]);

  useEffect(() => {
    if (document && document.records.length === 0) {
      clearSelection();
    }
  }, [clearSelection, document]);

  const activeSelectedIds = useMemo(() => {
    if (!document || selectedRecordIds.size === 0) return new Set<string>();
    const existing = new Set(document.records.map((row) => row.id));
    const next = new Set<string>();
    for (const id of selectedRecordIds) {
      if (existing.has(id)) next.add(id);
    }
    return next;
  }, [document, selectedRecordIds]);

  const hasSelection = activeSelectedIds.size > 0;

  useEffect(() => {
    if (!hasSelection) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (editingRef.current || escapeBlocked) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (window.document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) {
        return;
      }
      event.preventDefault();
      clearSelection();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearSelection, editingRef, escapeBlocked, hasSelection]);

  const toggleSelectRecord = useCallback((recordId: string, checked: boolean, options?: ToggleSelectRecordOptions) => {
    const orderedIds = options?.orderedIds ?? visibleRecords.map((row) => row.id);
    const anchorId = lastSelectedIdRef.current;
    setSelectedRecordIds((current) =>
      applyTableRowSelection(current, recordId, checked, orderedIds, anchorId, options?.shiftKey),
    );
    lastSelectedIdRef.current = recordId;
  }, [visibleRecords]);

  const toggleSelectAllVisible = useCallback((checked: boolean) => {
    lastSelectedIdRef.current = null;
    setSelectedRecordIds((current) => {
      const next = new Set(current);
      for (const row of visibleRecords) {
        if (checked) next.add(row.id);
        else next.delete(row.id);
      }
      return next;
    });
  }, [visibleRecords]);

  const removeSelectedRecord = useCallback((recordId: string) => {
    if (lastSelectedIdRef.current === recordId) lastSelectedIdRef.current = null;
    setSelectedRecordIds((current) => {
      if (!current.has(recordId)) return current;
      const next = new Set(current);
      next.delete(recordId);
      return next;
    });
  }, []);

  const batchDuplicateSelected = useCallback(() => {
    if (!document) return;
    const ids = document.records.filter((row) => activeSelectedIds.has(row.id)).map((row) => row.id);
    if (!ids.length) return;
    editRecord((table) => {
      let next = table;
      for (const id of ids) {
        if (next.records.length >= TABLE_RECORD_LIMIT) break;
        next = duplicateTableRecord(next, id);
      }
      return next;
    });
    clearSelection();
  }, [activeSelectedIds, clearSelection, document, editRecord]);

  const batchDeleteSelected = useCallback(() => {
    const ids = [...activeSelectedIds];
    if (!ids.length || !confirmDelete(ids.length)) return;
    editRecord((table) => removeTableRecords(table, ids));
    clearSelection();
  }, [activeSelectedIds, clearSelection, confirmDelete, editRecord]);

  const batchEditSelected = useCallback((fieldId: string, value: TableCellValue) => {
    const ids = [...activeSelectedIds];
    if (!ids.length) return;
    editRecord((table) => batchUpdateTableRecords(table, ids, { [fieldId]: value }));
  }, [activeSelectedIds, editRecord]);

  return {
    hasSelection,
    setSelectedRecordIds,
    activeSelectedIds,
    toggleSelectRecord,
    toggleSelectAllVisible,
    clearSelection,
    removeSelectedRecord,
    batchDuplicateSelected,
    batchDeleteSelected,
    batchEditSelected,
  };
}
