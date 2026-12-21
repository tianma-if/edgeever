import type { FieldAnchor } from "./TableFieldPopover";
import { useState, type MutableRefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  addTableField,
  createTableId,
  FIELD_NAME_LIMIT,
  getTableViewColumns,
  getTableViews,
  isSelectLikeFieldType,
  removeTableField,
  saveTableViews,
  setTablePageField,
  TABLE_ATTACHMENT_LIMIT,
  TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_FIELD_LIMIT,
  TABLE_OPTION_LIMIT,
  updateTableCell,
  updateTableField,
  type NamedTableView,
  type TableAttachment,
  type TableDocument,
  type TableField,
  type TableRecord,
  type TableSummaryType,
  type TableViewColumn,
  type TableViewGroup,
} from "@edgeever/shared";
import type { ColumnAction } from "./TableColumnMenu";
import type { MoveColumn } from "./TableColumnOrder";
import { attachmentItems } from "@/components/TableAttachmentCell";
import type { EdgeEverRepository } from "@/lib/repository";
import { fitTableColumn } from "./TableFieldEditor";

type UseTableColumnActionsOptions = {
  memoId: string;
  repository: EdgeEverRepository;
  document: TableDocument | null;
  documentRef: MutableRefObject<TableDocument | null>;
  activeView: NamedTableView | undefined;
  views: NamedTableView[];
  visibleRecords: TableRecord[];
  columns: TableViewColumn[];
  readOnly: boolean;
  withActivity: (table: TableDocument, enable?: boolean) => TableDocument;
  changeDocument: (next: TableDocument, preserveUndo?: boolean) => void;
  commitDefinition: (next: TableDocument, selected: string) => Promise<boolean>;
  pendingUploadIdsRef: MutableRefObject<Set<string>>;
  setEditError: (message: string | null) => void;
  setFilterField: (field: TableField | undefined) => void;
  setInsert: (target: { id: string; after: boolean }, anchor: FieldAnchor) => void;
};

const uniqueFieldName = (fields: readonly TableField[], baseName: string) => {
  const taken = new Set(fields.map((field) => field.name.toLocaleLowerCase()));
  if (!taken.has(baseName.toLocaleLowerCase())) return baseName;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${baseName} ${suffix}`.slice(0, FIELD_NAME_LIMIT);
    if (!taken.has(candidate.toLocaleLowerCase())) return candidate;
  }
};

export function useTableColumnActions({
  memoId,
  repository,
  document,
  documentRef,
  activeView,
  views,
  visibleRecords,
  columns,
  readOnly,
  withActivity,
  changeDocument,
  commitDefinition,
  pendingUploadIdsRef,
  setEditError,
  setFilterField,
  setInsert,
}: UseTableColumnActionsOptions) {
  const { t } = useTranslation();
  const [uploadingCoverRecordId, setUploadingCoverRecordId] = useState<string | null>(null);

  const commitField = (next: TableDocument, formula = false) => {
    if (!document || !activeView) return Promise.resolve(false);
    return commitDefinition(
      formula || document.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION ? withActivity(next, true) : next,
      activeView.id,
    );
  };

  const editColumns = async (edit: (items: TableViewColumn[]) => void) => {
    const current = documentRef.current;
    if (!current || !activeView || readOnly) return;
    const currentViews = getTableViews(current);
    const view = currentViews.find(candidate => candidate.id === activeView.id);
    if (!view) return;
    const nextColumns = getTableViewColumns(current.fields, view);
    edit(nextColumns);
    try {
      await commitDefinition(saveTableViews(current, currentViews.map(item => item.id === view.id ? { ...view, columns: nextColumns } : item)), view.id);
    } catch (error) {
      setEditError(String(error));
    }
  };

  const moveColumn: MoveColumn = (source, target, after) => {
    if (source === target) return;
    void editColumns(items => {
      const from = items.findIndex(column => column.fieldId === source);
      if (from < 0 || !items.some(column => column.fieldId === target)) return;
      const [moved] = items.splice(from, 1);
      items.splice(items.findIndex(column => column.fieldId === target) + Number(after), 0, moved!);
    });
  };

  const placeField = (next: TableDocument, id: string, after: boolean, formula = false) => {
    if (!document || !activeView) return Promise.resolve(false);
    const added = next.fields.find(field => !document.fields.some(old => old.id === field.id));
    if (!added) throw new Error(t("structuredTable.fieldLimit"));
    const nextViews = getTableViews(next).map(view => {
      if (view.id !== activeView.id) return view;
      const nextColumns = getTableViewColumns(next.fields, view).filter(item => item.fieldId !== added.id);
      nextColumns.splice(nextColumns.findIndex(item => item.fieldId === id) + Number(after), 0, { fieldId: added.id });
      return { ...view, columns: nextColumns };
    });
    return commitField(saveTableViews(next, nextViews), formula);
  };

  const runColumnAction = async (action: ColumnAction, field: TableField, index: number, anchor: FieldAnchor) => {
    if (!document || !activeView) return;
    const id = field.id;
    if (action === "insertLeft" || action === "insertRight") return setInsert({ id, after: action === "insertRight" }, anchor);
    if (action === "filter") return setFilterField(field);
    if (action === "left" || action === "right") {
      const after = action === "right";
      return moveColumn(id, columns[index + (after ? 1 : -1)]!.fieldId, after);
    }
    if (action === "remove") {
      if (window.confirm(t("structuredTable.columnMenu.confirm", { name: field.name }))) await commitField(removeTableField(document, id));
      return;
    }
    if (action === "copy") {
      const copyId = createTableId("fld");
      let name = "";
      for (let i = 1; ; i++) {
        const suffix = " " + t("structuredTable.columnMenu.suffix") + (i === 1 ? "" : " " + i);
        name = field.name.slice(0, FIELD_NAME_LIMIT - suffix.length) + suffix;
        if (!document.fields.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) break;
      }
      const next = addTableField(document, { ...field, id: copyId, name, page: undefined });
      const formula = document.computed?.[id];
      if (Object.hasOwn(document.computed ?? {}, id)) next.computed = { ...document.computed, [copyId]: formula! };
      else next.records = next.records.map(row => ({ ...row, cells: { ...row.cells, [copyId]: row.cells[id] ?? null } }));
      await placeField(next, id, true);
      return;
    }
    if (action === "asc" || action === "desc" || action === "unsort") {
      const sorts = activeView.sorts.filter(sort => sort.fieldId !== id);
      if (action !== "unsort") sorts.unshift({ fieldId: id, direction: action });
      const next = views.map(view => view.id === activeView.id ? { ...view, sorts } : view);
      await commitDefinition(saveTableViews(document, next), activeView.id);
      return;
    }
    await editColumns(items => {
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        if (action === "freeze" || action === "unfreeze") {
          items[i] = { ...item, freezeEnd: action === "freeze" && item.fieldId === id };
        } else if (item.fieldId === id) {
          if (action === "hide") items[i] = { ...item, hidden: true, freezeEnd: false };
          if (action === "reset") items[i] = { ...item, width: undefined };
          if (action === "fit") items[i] = { ...item, width: fitTableColumn(field, visibleRecords) };
        }
      }
    });
  };

  const addCoverFieldForGallery = () => {
    if (!document || !activeView || readOnly || document.fields.length >= TABLE_FIELD_LIMIT) return;
    const coverId = createTableId("fld");
    const coverName = uniqueFieldName(document.fields, t("structuredTable.starterFields.cover"));
    const withField = addTableField(document, { id: coverId, name: coverName, type: "attachment" });
    const nextViews = getTableViews(withField).map((view) =>
      view.id === activeView.id && view.layout?.type === "gallery"
        ? { ...view, layout: { ...view.layout, coverFieldId: coverId } }
        : view,
    );
    void commitField(saveTableViews(withField, nextViews)).catch((error) => setEditError(String(error)));
  };

  const uploadGalleryCover = async (recordId: string, file: File) => {
    if (!activeView || readOnly || uploadingCoverRecordId) return;
    setUploadingCoverRecordId(recordId);
    setEditError(null);
    try {
      const { resource } = await repository.uploadMemoResource(memoId, file);
      const attachment: TableAttachment = {
        resourceId: resource.id,
        filename: resource.filename || file.name,
        mimeType: resource.mimeType || file.type || "image/png",
        byteSize: resource.byteSize ?? file.size,
      };
      const current = documentRef.current;
      if (!current || !current.records.some((row) => row.id === recordId)) {
        void repository.deleteResource(resource.id).catch(() => undefined);
        return;
      }
      let working = current;
      const currentViews = getTableViews(working);
      const currentView = currentViews.find((view) => view.id === activeView.id) ?? currentViews[0];
      let coverFieldId: string;
      const boundCover = currentView?.layout?.type === "gallery" ? currentView.layout.coverFieldId : undefined;
      const existingAttachmentField = (boundCover && working.fields.find((field) => field.id === boundCover && field.type === "attachment"))
        ?? working.fields.find((field) => field.type === "attachment");
      if (existingAttachmentField) {
        coverFieldId = existingAttachmentField.id;
        if (currentView?.layout?.type === "gallery" && currentView.layout.coverFieldId !== coverFieldId) {
          working = saveTableViews(
            working,
            currentViews.map((view) => view.id === currentView.id && view.layout?.type === "gallery"
              ? { ...view, layout: { ...view.layout, coverFieldId } }
              : view),
          );
        }
      } else {
        if (working.fields.length >= TABLE_FIELD_LIMIT) {
          void repository.deleteResource(resource.id).catch(() => undefined);
          setEditError(t("structuredTable.fieldLimit"));
          return;
        }
        coverFieldId = createTableId("fld");
        const coverName = uniqueFieldName(working.fields, t("structuredTable.starterFields.cover"));
        working = addTableField(working, { id: coverFieldId, name: coverName, type: "attachment" });
        if (currentView?.layout?.type === "gallery") {
          working = saveTableViews(
            working,
            getTableViews(working).map((view) => view.id === currentView.id && view.layout?.type === "gallery"
              ? { ...view, layout: { ...view.layout, coverFieldId } }
              : view),
          );
        }
      }
      const targetRow = working.records.find((row) => row.id === recordId);
      const existing = attachmentItems(targetRow?.cells[coverFieldId] ?? null)
        .filter((item) => item.resourceId !== attachment.resourceId)
        .slice(0, TABLE_ATTACHMENT_LIMIT - 1);
      const next = updateTableCell(withActivity(working), recordId, coverFieldId, [attachment, ...existing]);
      pendingUploadIdsRef.current.add(resource.id);
      changeDocument(next);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : t("structuredTable.saveError"));
    } finally {
      setUploadingCoverRecordId(null);
    }
  };

  const enableRowPagesFromList = () => {
    if (!document || readOnly) return;
    const candidate = document.fields.find((field) => field.type === "text" && !Object.hasOwn(document.computed ?? {}, field.id));
    if (!candidate) return;
    void commitField(setTablePageField(document, candidate.id)).catch((error) => setEditError(String(error)));
  };

  const addNumberFieldForChart = () => {
    if (!document || readOnly || document.fields.length >= TABLE_FIELD_LIMIT) return;
    const numberId = createTableId("fld");
    const numberName = uniqueFieldName(document.fields, t("structuredTable.starterFields.numberDefault"));
    void commitField(addTableField(document, { id: numberId, name: numberName, type: "number" })).catch((error) => setEditError(String(error)));
  };

  const addOptionToField = (fieldId: string, option: string) => {
    const current = documentRef.current;
    if (!current || readOnly) return;
    const target = current.fields.find((item) => item.id === fieldId);
    const cleaned = option.replace(/\s+/g, " ").trim().slice(0, FIELD_NAME_LIMIT);
    if (!target || !isSelectLikeFieldType(target.type) || !cleaned) return;
    const existing = target.options ?? [];
    if (existing.length >= TABLE_OPTION_LIMIT || existing.includes(cleaned)) return;
    changeDocument(updateTableField(current, fieldId, { options: [...existing, cleaned] }), true);
  };

  const updateColumnSummary = (fieldId: string, summary: TableSummaryType) => {
    void editColumns((items) => {
      const idx = items.findIndex((item) => item.fieldId === fieldId);
      if (idx < 0) return;
      if (summary === "none") {
        const { summary: _removed, ...rest } = items[idx]!;
        items[idx] = rest;
      } else {
        items[idx] = { ...items[idx]!, summary };
      }
    });
  };

  const updateGroupBy = (groupBy: TableViewGroup | undefined) => {
    if (!document || !activeView) return;
    const next = views.map((view) => {
      if (view.id !== activeView.id) return view;
      const { groupBy: _old, ...rest } = view;
      return groupBy ? { ...rest, groupBy } : rest;
    });
    void commitDefinition(saveTableViews(document, next), activeView.id).catch((error) => setEditError(String(error)));
  };

  return {
    uploadingCoverRecordId,
    commitField,
    editColumns,
    moveColumn,
    placeField,
    runColumnAction,
    addCoverFieldForGallery,
    uploadGalleryCover,
    enableRowPagesFromList,
    addNumberFieldForChart,
    addOptionToField,
    updateColumnSummary,
    updateGroupBy,
  };
}
