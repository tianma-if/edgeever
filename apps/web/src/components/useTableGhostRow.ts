import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type KeyboardEvent, type MutableRefObject, type SetStateAction } from "react";
import {
  addTableRecord,
  createTableId,
  getTablePageField,
  MemoCreateSchema,
  TABLE_ATTACHMENT_LIMIT,
  TABLE_RECORD_LIMIT,
  updateTableCell,
  type NamedTableView,
  type TableAttachment,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
} from "@edgeever/shared";
import { attachmentItems, type AttachmentUploadState } from "@/components/TableAttachmentCell";
import {
  buildGhostRowInitialCells,
  findAdjacentTabFieldId,
  findFirstTabFieldId,
  findLastTabFieldId,
  GHOST_ROW_RECORD_ID,
  hasMeaningfulGhostCellValue,
  isRecordVisibleInTableView,
  shouldShowGhostRow,
} from "@/lib/table-ghost-row";

type EditingCell = { recordId: string; fieldId: string };

type UseTableGhostRowParams = {
  memoId: string;
  readOnly: boolean;
  recordLimitReached: boolean;
  document: TableDocument | null;
  documentRef: MutableRefObject<TableDocument | null>;
  activeView: NamedTableView | undefined;
  gridFields: readonly TableField[];
  visibleRecords: readonly TableRecord[];
  searchQuery: string;
  editingRef: MutableRefObject<EditingCell | null>;
  draftRef: MutableRefObject<string>;
  setEditing: Dispatch<SetStateAction<EditingCell | null>>;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  editRecord: (apply: (current: TableDocument) => TableDocument) => boolean;
  attachmentUploads: ReadonlyMap<string, AttachmentUploadState>;
  setAttachmentUploads: Dispatch<SetStateAction<Map<string, AttachmentUploadState>>>;
  attachmentUploadKey: (recordId: string, fieldId: string) => string;
  pageTitleLimitMessage: string;
};

export function useTableGhostRow({
  memoId,
  readOnly,
  recordLimitReached,
  document,
  documentRef,
  activeView,
  gridFields,
  visibleRecords,
  searchQuery,
  editingRef,
  draftRef,
  setEditing,
  setSaveError,
  editRecord,
  attachmentUploads,
  setAttachmentUploads,
  attachmentUploadKey,
  pageTitleLimitMessage,
}: UseTableGhostRowParams) {
  const [generation, setGeneration] = useState(0);
  const [hiddenCreatedRecordId, setHiddenCreatedRecordId] = useState<string | null>(null);
  const [pendingFocusCell, setPendingFocusCell] = useState<{ recordId: string; fieldId: string } | null>(null);
  const clearPendingFocus = useCallback(() => setPendingFocusCell(null), []);
  const activeViewRef = useRef<NamedTableView | undefined>(activeView);
  const searchQueryRef = useRef(searchQuery);
  const attachmentTargetRef = useRef<{ fieldId: string; recordId: string } | null>(null);

  activeViewRef.current = activeView;
  searchQueryRef.current = searchQuery;

  useEffect(() => {
    setHiddenCreatedRecordId(null);
    setPendingFocusCell(null);
    attachmentTargetRef.current = null;
    if (editingRef.current?.recordId === GHOST_ROW_RECORD_ID) {
      editingRef.current = null;
      draftRef.current = "";
      setEditing(null);
    }
  }, [draftRef, editingRef, memoId, readOnly, setEditing]);

  useEffect(() => {
    setHiddenCreatedRecordId(null);
    if (editingRef.current?.recordId === GHOST_ROW_RECORD_ID) {
      editingRef.current = null;
      draftRef.current = "";
      setEditing(null);
    }
  }, [activeView?.groupBy?.fieldId, activeView?.id, activeView?.layout?.type, draftRef, editingRef, setEditing]);

  useEffect(() => {
    setHiddenCreatedRecordId(null);
  }, [activeView?.filters, searchQuery]);

  const uploadStates = useMemo(() => {
    const map = new Map<string, AttachmentUploadState>();
    if (!document) return map;
    for (const field of document.fields) {
      if (field.type !== "attachment") continue;
      const state = attachmentUploads.get(attachmentUploadKey(GHOST_ROW_RECORD_ID, field.id));
      if (state !== undefined) map.set(field.id, state);
    }
    return map;
  }, [attachmentUploadKey, attachmentUploads, document]);

  const showGhostRow = Boolean(
    document
    && activeView
    && !activeView.layout
    && shouldShowGhostRow({
      readOnly,
      recordLimitReached,
      hasGroupBy: Boolean(activeView.groupBy && document.fields.some((field) => field.id === activeView.groupBy?.fieldId)),
    }),
  );

  const promote = (
    field: TableField,
    value: TableCellValue,
    options?: { bumpGeneration?: boolean },
  ) => {
    const current = documentRef.current;
    const view = activeViewRef.current;
    if (!current || !view || readOnly || current.records.length >= TABLE_RECORD_LIMIT) return null;
    if (!hasMeaningfulGhostCellValue(field, value)) return null;
    const newId = createTableId("rec");
    const initialCells = buildGhostRowInitialCells(current, view, field.id, value);
    let createdDocument: TableDocument | null = null;
    const applied = editRecord((table) => {
      const next = addTableRecord(table, newId, initialCells);
      createdDocument = next;
      return next;
    });
    if (!applied || !createdDocument) return null;
    if (options?.bumpGeneration !== false) {
      setGeneration((count) => count + 1);
    }
    const visible = isRecordVisibleInTableView(createdDocument, view, searchQueryRef.current, newId);
    setHiddenCreatedRecordId(visible ? null : newId);
    return { recordId: newId, visible };
  };

  const commitTextValue = (field: TableField, value: string) => {
    const current = documentRef.current;
    const cell = editingRef.current;
    if (!current || !cell || cell.recordId !== GHOST_ROW_RECORD_ID || cell.fieldId !== field.id) return null;
    const pageField = getTablePageField(current);
    if (pageField && pageField.id === field.id && !MemoCreateSchema.shape.title.safeParse(value).success) {
      setSaveError(pageTitleLimitMessage);
      return null;
    }
    setSaveError(null);
    editingRef.current = null;
    draftRef.current = "";
    setEditing(null);
    if (!hasMeaningfulGhostCellValue(field, value)) return null;
    return promote(field, value);
  };

  const startEdit = (fieldId: string) => {
    const nextCell = { recordId: GHOST_ROW_RECORD_ID, fieldId };
    editingRef.current = nextCell;
    draftRef.current = "";
    setEditing(nextCell);
  };

  const cancelEdit = () => {
    if (editingRef.current?.recordId !== GHOST_ROW_RECORD_ID) return;
    editingRef.current = null;
    draftRef.current = "";
    setEditing(null);
    setSaveError(null);
  };

  const handleCellKeyDown = (event: KeyboardEvent<HTMLTableCellElement>, field: TableField) => {
    if (event.key !== "Tab" || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (!(event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement)) return;
    if (!event.target.closest(".grid-inline-editor, [data-table-cell-editor], [role=dialog]")) return;
    const current = documentRef.current;
    if (!current) return;
    const step: 1 | -1 = event.shiftKey ? -1 : 1;
    event.preventDefault();

    const promoted = commitTextValue(field, draftRef.current);
    if (editingRef.current?.recordId === GHOST_ROW_RECORD_ID) return;

    const adjacentFieldId = findAdjacentTabFieldId(gridFields, current.computed, field.id, step);
    if (promoted) {
      if (promoted.visible && adjacentFieldId) {
        setPendingFocusCell({ recordId: promoted.recordId, fieldId: adjacentFieldId });
        return;
      }
      if (step === 1 && !adjacentFieldId) {
        const firstTabFieldId = findFirstTabFieldId(gridFields, current.computed);
        if (firstTabFieldId && (documentRef.current?.records.length ?? TABLE_RECORD_LIMIT) < TABLE_RECORD_LIMIT) {
          setPendingFocusCell({ recordId: GHOST_ROW_RECORD_ID, fieldId: firstTabFieldId });
        }
        return;
      }
      if (step === -1 && !adjacentFieldId && visibleRecords.length > 0) {
        const lastTabFieldId = findLastTabFieldId(gridFields, current.computed);
        const previousRow = visibleRecords[visibleRecords.length - 1];
        if (previousRow && lastTabFieldId) {
          setPendingFocusCell({ recordId: previousRow.id, fieldId: lastTabFieldId });
        }
      }
      return;
    }

    if (adjacentFieldId) {
      setPendingFocusCell({ recordId: GHOST_ROW_RECORD_ID, fieldId: adjacentFieldId });
    } else if (step === -1 && visibleRecords.length > 0) {
      const lastTabFieldId = findLastTabFieldId(gridFields, current.computed);
      const previousRow = visibleRecords[visibleRecords.length - 1];
      if (previousRow && lastTabFieldId) {
        setPendingFocusCell({ recordId: previousRow.id, fieldId: lastTabFieldId });
      }
    }
  };

  const addAttachment = (field: TableField, attachment: TableAttachment) => {
    const current = documentRef.current;
    if (!current || readOnly || !current.fields.some((candidate) => candidate.id === field.id && candidate.type === "attachment")) {
      return false;
    }
    const activeTarget = attachmentTargetRef.current;
    if (activeTarget && activeTarget.fieldId === field.id) {
      const existingRow = current.records.find((row) => row.id === activeTarget.recordId);
      if (existingRow) {
        const existing = attachmentItems(existingRow.cells[field.id] ?? null);
        if (existing.length >= TABLE_ATTACHMENT_LIMIT || existing.some((item) => item.resourceId === attachment.resourceId)) {
          return false;
        }
        return editRecord((table) => updateTableCell(table, existingRow.id, field.id, [...existing, attachment]));
      }
    }
    if (current.records.length >= TABLE_RECORD_LIMIT) return false;
    const promoted = promote(field, [attachment], { bumpGeneration: false });
    if (!promoted) return false;
    attachmentTargetRef.current = { fieldId: field.id, recordId: promoted.recordId };
    return true;
  };

  const setAttachmentUploadState = (fieldId: string, state: AttachmentUploadState | undefined) => {
    if (state !== "uploading" && attachmentTargetRef.current?.fieldId === fieldId) {
      attachmentTargetRef.current = null;
    }
    const key = attachmentUploadKey(GHOST_ROW_RECORD_ID, fieldId);
    setAttachmentUploads((current) => {
      const next = new Map(current);
      if (state === undefined) next.delete(key);
      else next.set(key, state);
      return next;
    });
  };

  return {
    showGhostRow,
    generation,
    uploadStates,
    hiddenCreatedRecordId: hiddenCreatedRecordId && visibleRecords.some(row => row.id === hiddenCreatedRecordId) ? null : hiddenCreatedRecordId,
    dismissHiddenNotice: () => setHiddenCreatedRecordId(null),
    pendingFocusCell,
    clearPendingFocus,
    promote,
    commitTextValue,
    startEdit,
    cancelEdit,
    handleCellKeyDown,
    addAttachment,
    setAttachmentUploadState,
  };
}
