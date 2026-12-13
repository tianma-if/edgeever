import type { Editor } from "@tiptap/react";
import { isInTable, selectedRect } from "@tiptap/pm/tables";

const targetsHeaderRow = (editor: Editor) => {
  // CellSelection.from/to describe the head cell, so isActive("tableHeader")
  // misses header rows included elsewhere in a rectangular cell selection.
  const { table, top, bottom } = selectedRect(editor.state);
  for (let rowIndex = top; rowIndex < bottom; rowIndex++) {
    const row = table.child(rowIndex);
    for (let cellIndex = 0; cellIndex < row.childCount; cellIndex++) {
      if (row.child(cellIndex).type.spec.tableRole === "header_cell") return true;
    }
  }
  return false;
};

type TableActionDef = {
  key:
    | "editorToolbar.addTableRow"
    | "editorToolbar.deleteTableRow"
    | "editorToolbar.addTableColumn"
    | "editorToolbar.deleteTableColumn"
    | "editorToolbar.toggleTableHeader"
    | "editorToolbar.mergeTableCells"
    | "editorToolbar.splitTableCell"
    | "editorToolbar.deleteTable";
  command:
    | "addRowAfter"
    | "deleteRow"
    | "addColumnAfter"
    | "deleteColumn"
    | "toggleHeaderRow"
    | "mergeCells"
    | "splitCell"
    | "deleteTable";
  protectHeader?: boolean;
  requireCommandCan?: boolean;
  separatorBefore?: boolean;
  destructive?: boolean;
};

const TABLE_ACTIONS: readonly TableActionDef[] = [
  { key: "editorToolbar.addTableRow", command: "addRowAfter" },
  { key: "editorToolbar.deleteTableRow", command: "deleteRow", protectHeader: true },
  { key: "editorToolbar.addTableColumn", command: "addColumnAfter" },
  { key: "editorToolbar.deleteTableColumn", command: "deleteColumn" },
  { key: "editorToolbar.toggleTableHeader", command: "toggleHeaderRow" },
  { key: "editorToolbar.mergeTableCells", command: "mergeCells", requireCommandCan: true, separatorBefore: true },
  { key: "editorToolbar.splitTableCell", command: "splitCell", requireCommandCan: true },
  { key: "editorToolbar.deleteTable", command: "deleteTable", separatorBefore: true, destructive: true },
];

/** Both menus share commands and the existing header-row protection. */
export const getEditorTableActions = (editor: Editor | null, readOnly: boolean) => {
  const inTable = Boolean(editor && !editor.isDestroyed && editor.isActive("table") && isInTable(editor.state));
  const headerRow = inTable && editor ? targetsHeaderRow(editor) : false;
  return TABLE_ACTIONS.map((action) => {
    const commandBlocked = Boolean(action.requireCommandCan && editor && !editor.can()[action.command]());
    return {
      key: action.key,
      separatorBefore: Boolean(action.separatorBefore),
      destructive: Boolean(action.destructive),
      disabled: readOnly || !inTable || !editor?.isEditable || Boolean(action.protectHeader && headerRow) || commandBlocked,
      run: ({ focus = true }: { focus?: boolean } = {}) => {
        if (!editor || editor.isDestroyed || !editor.isEditable || readOnly || !editor.isActive("table") || !isInTable(editor.state)) return;
        if (action.protectHeader && targetsHeaderRow(editor)) return;
        if (action.requireCommandCan && !editor.can()[action.command]()) return;
        const chain = editor.chain();
        if (focus) chain.focus();
        chain[action.command]().run();
      },
    };
  });
};
