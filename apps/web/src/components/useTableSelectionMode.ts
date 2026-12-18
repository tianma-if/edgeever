import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from "react";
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
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedRecordIds, setSelectedRecordIds] = useState<Set<string>>(() => new Set());

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedRecordIds(new Set());
  }, []);

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((current) => {
      if (current) {
        setSelectedRecordIds(new Set());
        return false;
      }
      return true;
    });
  }, []);

  useEffect(() => {
    exitSelectionMode();
  }, [exitSelectionMode, memoId, readOnly, activeView?.id, activeView?.layout?.type]);

  useEffect(() => {
    if (selectionMode && document && document.records.length === 0) {
      exitSelectionMode();
    }
  }, [document, exitSelectionMode, selectionMode]);

  useEffect(() => {
    if (!selectionMode) return;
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
      exitSelectionMode();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingRef, escapeBlocked, exitSelectionMode, selectionMode]);

  const activeSelectedIds = useMemo(() => {
    if (!document || selectedRecordIds.size === 0) return new Set<string>();
    const existing = new Set(document.records.map((row) => row.id));
    const next = new Set<string>();
    for (const id of selectedRecordIds) {
      if (existing.has(id)) next.add(id);
    }
    return next;
  }, [document, selectedRecordIds]);

  const toggleSelectRecord = useCallback((recordId: string, checked: boolean) => {
    setSelectedRecordIds((current) => {
      const next = new Set(current);
      if (checked) next.add(recordId);
      else next.delete(recordId);
      return next;
    });
  }, []);

  const toggleSelectAllVisible = useCallback((checked: boolean) => {
    setSelectedRecordIds((current) => {
      const next = new Set(current);
      for (const row of visibleRecords) {
        if (checked) next.add(row.id);
        else next.delete(row.id);
      }
      return next;
    });
  }, [visibleRecords]);

  const clearSelection = useCallback(() => {
    setSelectedRecordIds(new Set());
  }, []);

  const removeSelectedRecord = useCallback((recordId: string) => {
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
    exitSelectionMode();
  }, [activeSelectedIds, document, editRecord, exitSelectionMode]);

  const batchDeleteSelected = useCallback(() => {
    const ids = [...activeSelectedIds];
    if (!ids.length || !confirmDelete(ids.length)) return;
    editRecord((table) => removeTableRecords(table, ids));
    exitSelectionMode();
  }, [activeSelectedIds, confirmDelete, editRecord, exitSelectionMode]);

  const batchEditSelected = useCallback((fieldId: string, value: TableCellValue) => {
    const ids = [...activeSelectedIds];
    if (!ids.length) return;
    editRecord((table) => batchUpdateTableRecords(table, ids, { [fieldId]: value }));
  }, [activeSelectedIds, editRecord]);

  return {
    selectionMode,
    activeSelectedIds,
    exitSelectionMode,
    toggleSelectionMode,
    toggleSelectRecord,
    toggleSelectAllVisible,
    clearSelection,
    removeSelectedRecord,
    batchDuplicateSelected,
    batchDeleteSelected,
    batchEditSelected,
  };
}
