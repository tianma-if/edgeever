import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  findFirstCardCoverImage,
  formatCardFieldValue,
  isCardCellEmpty,
  isImageTableAttachment,
  resolveCardSummaryFields,
  resolveCardTitleField,
} from "./table-card-fields.ts";
import { applyTableRowSelection } from "../components/useTableSelectionMode.ts";

const labels = {
  checked: "Checked",
  unchecked: "Unchecked",
  attachmentCount: (count) => `${count} attachments`,
};

const baseFields = [
  { id: "status", name: "Status", type: "select", options: ["Todo", "Done"] },
  { id: "title", name: "Title", type: "text" },
  { id: "notes", name: "Notes", type: "text" },
  { id: "due", name: "Due", type: "date" },
  { id: "updatedAt", name: "Updated", type: "datetime" },
  { id: "points", name: "Points", type: "number" },
  { id: "urgent", name: "Urgent", type: "checkbox" },
  { id: "link", name: "Link", type: "url" },
  { id: "cover", name: "Cover", type: "attachment" },
];

describe("resolveCardTitleField", () => {
  test("returns null for empty field lists", () => {
    expect(resolveCardTitleField([])).toBeNull();
  });

  test("always prefers the row-note page field even if reordered or hidden in viewColumns", () => {
    const fieldsWithPage = [
      { id: "title", name: "Title", type: "text" },
      { id: "doc", name: "Page Title", type: "text", page: true },
      { id: "status", name: "Status", type: "select", options: ["Todo"] },
    ];
    expect(resolveCardTitleField(fieldsWithPage)?.id).toBe("doc");
    expect(
      resolveCardTitleField(fieldsWithPage, [
        { fieldId: "title" },
        { fieldId: "doc", hidden: true },
      ])?.id,
    ).toBe("doc");
  });

  test("follows visible view column ordering to select the first visible text field", () => {
    expect(resolveCardTitleField(baseFields)?.id).toBe("title");
    expect(
      resolveCardTitleField(baseFields, [
        { fieldId: "notes" },
        { fieldId: "title" },
      ])?.id,
    ).toBe("notes");
    expect(
      resolveCardTitleField(baseFields, [
        { fieldId: "title", hidden: true },
        { fieldId: "status" },
      ])?.id,
    ).toBe("notes");
  });

  test("falls back to first visible non-text field and then fields[0] if all are hidden", () => {
    const nonTextFields = [
      { id: "status", name: "Status", type: "select", options: ["Todo"] },
      { id: "due", name: "Due", type: "date" },
    ];
    expect(
      resolveCardTitleField(nonTextFields, [
        { fieldId: "due" },
        { fieldId: "status" },
      ])?.id,
    ).toBe("due");
    expect(
      resolveCardTitleField(nonTextFields, [
        { fieldId: "status", hidden: true },
        { fieldId: "due", hidden: true },
      ])?.id,
    ).toBe("status");
  });

  test("ignores stale field IDs in viewColumns", () => {
    expect(
      resolveCardTitleField(baseFields, [
        { fieldId: "deleted_col" },
        { fieldId: "notes" },
      ])?.id,
    ).toBe("notes");
  });
});

describe("resolveCardSummaryFields", () => {
  test("respects view column order, filters hidden fields, and excludes specified IDs", () => {
    const result = resolveCardSummaryFields(
      baseFields,
      [
        { fieldId: "due" },
        { fieldId: "points", hidden: true },
        { fieldId: "status" },
        { fieldId: "title" },
        { fieldId: "cover" },
      ],
      ["title", "status", "cover"],
    );
    expect(result.map((field) => field.id)).toEqual([
      "due",
      "notes",
      "updatedAt",
      "urgent",
      "link",
    ]);
  });

  test("uses schema order when viewColumns is omitted", () => {
    const result = resolveCardSummaryFields(baseFields, undefined, ["title", "cover"]);
    expect(result.map((field) => field.id)).toEqual([
      "status",
      "notes",
      "due",
      "updatedAt",
      "points",
      "urgent",
      "link",
    ]);
  });

  test("ignores unknown and duplicate field IDs in viewColumns", () => {
    const result = resolveCardSummaryFields(
      [
        { id: "a", name: "A", type: "text" },
        { id: "b", name: "B", type: "number" },
        { id: "c", name: "C", type: "date" },
      ],
      [
        { fieldId: "ghost" },
        { fieldId: "c" },
        { fieldId: "c" },
        { fieldId: "b", hidden: true },
      ],
      ["a"],
    );
    expect(result.map((field) => field.id)).toEqual(["c"]);
  });
});

describe("isImageTableAttachment", () => {
  test("detects image MIME types case-insensitively", () => {
    expect(
      isImageTableAttachment({ resourceId: "r1", filename: "blob", mimeType: "image/png", byteSize: 100 }),
    ).toBe(true);
    expect(
      isImageTableAttachment({ resourceId: "r2", filename: "blob", mimeType: " IMAGE/WEBP ", byteSize: 100 }),
    ).toBe(true);
    expect(
      isImageTableAttachment({ resourceId: "r3", filename: "icon", mimeType: "image/svg+xml", byteSize: 100 }),
    ).toBe(true);
  });

  test("detects common image filename extensions even without image MIME type", () => {
    for (const filename of [
      "photo.png",
      "photo.JPG",
      "photo.jpeg",
      "anim.gif",
      "hero.webp",
      "pic.avif",
      "logo.svg",
      "scan.BMP",
    ]) {
      expect(
        isImageTableAttachment({
          resourceId: "r",
          filename,
          mimeType: "application/octet-stream",
          byteSize: 10,
        }),
      ).toBe(true);
    }
  });

  test("rejects non-image attachments", () => {
    for (const item of [
      { resourceId: "r1", filename: "spec.pdf", mimeType: "application/pdf", byteSize: 10 },
      { resourceId: "r2", filename: "notes.txt", mimeType: "text/plain", byteSize: 10 },
      { resourceId: "r3", filename: "clip.mp4", mimeType: "video/mp4", byteSize: 10 },
      { resourceId: "r4", filename: "image.png.pdf", mimeType: "", byteSize: 10 },
    ]) {
      expect(isImageTableAttachment(item)).toBe(false);
    }
  });
});

describe("findFirstCardCoverImage", () => {
  const fields = [
    { id: "title", name: "Title", type: "text" },
    { id: "files", name: "Files", type: "attachment" },
  ];

  test("returns first image attachment and skips non-images", () => {
    const record = {
      id: "rec_1",
      cells: {
        title: "Cover card",
        files: [
          { resourceId: "pdf1", filename: "brief.pdf", mimeType: "application/pdf", byteSize: 50 },
          { resourceId: "img1", filename: "hero.webp", mimeType: "", byteSize: 200 },
          { resourceId: "img2", filename: "second.png", mimeType: "image/png", byteSize: 300 },
        ],
      },
    };
    expect(findFirstCardCoverImage(record, "files", fields)?.resourceId).toBe("img1");
  });

  test("returns null for missing, non-attachment, or non-image cells", () => {
    const record = {
      id: "rec_2",
      cells: {
        title: "No image",
        files: [{ resourceId: "doc1", filename: "notes.txt", mimeType: "text/plain", byteSize: 10 }],
      },
    };
    expect(findFirstCardCoverImage(record, undefined, fields)).toBeNull();
    expect(findFirstCardCoverImage(record, "", fields)).toBeNull();
    expect(findFirstCardCoverImage(record, "title", fields)).toBeNull();
    expect(findFirstCardCoverImage(record, "missing", fields)).toBeNull();
    expect(findFirstCardCoverImage(record, "files", fields)).toBeNull();
  });
});

describe("formatCardFieldValue & isCardCellEmpty", () => {
  test("formats text, select, and url concisely", () => {
    const textField = { id: "t", name: "Text", type: "text" };
    const selectField = { id: "s", name: "Status", type: "select", options: ["In Progress"] };
    const urlField = { id: "u", name: "Link", type: "url" };

    expect(formatCardFieldValue(textField, "  hello\n   world  ", labels)).toBe("hello world");
    expect(formatCardFieldValue(textField, "", labels)).toBe("");
    expect(formatCardFieldValue(textField, null, labels)).toBe("");
    expect(isCardCellEmpty(textField, "   ")).toBe(true);
    expect(isCardCellEmpty(textField, "hello")).toBe(false);

    expect(formatCardFieldValue(selectField, "In Progress", labels)).toBe("In Progress");
    expect(formatCardFieldValue(urlField, "  https://example.com/a  ", labels)).toBe("https://example.com/a");
  });

  test("formats numbers including zero without treating zero as empty", () => {
    const numberField = { id: "n", name: "Points", type: "number" };
    expect(formatCardFieldValue(numberField, 0, labels)).toBe("0");
    expect(isCardCellEmpty(numberField, 0)).toBe(false);
    expect(formatCardFieldValue(numberField, -12.5, labels)).toBe("-12.5");
    expect(formatCardFieldValue(numberField, null, labels)).toBe("");
    expect(isCardCellEmpty(numberField, null)).toBe(true);
    expect(formatCardFieldValue(numberField, Number.NaN, labels)).toBe("");
    expect(isCardCellEmpty(numberField, Number.NaN)).toBe(true);
  });

  test("formats date and datetime values cleanly", () => {
    const dateField = { id: "d", name: "Due", type: "date" };
    const datetimeField = { id: "dt", name: "Updated", type: "datetime" };

    expect(formatCardFieldValue(dateField, "2026-12-17", labels)).toBe("2026-12-17");

    const localSample = new Date(2026, 11, 17, 9, 35, 0, 0);
    expect(formatCardFieldValue(datetimeField, localSample.toISOString(), labels)).toBe("2026-12-17 09:35");

    // Bare calendar date in a datetime column should not shift across timezones.
    expect(formatCardFieldValue(datetimeField, "2026-12-17", labels)).toBe("2026-12-17");
    expect(formatCardFieldValue(datetimeField, "legacy timestamp", labels)).toBe("legacy timestamp");
  });

  test("formats checkbox and attachment values", () => {
    const checkboxField = { id: "c", name: "Done", type: "checkbox" };
    const attachmentField = { id: "a", name: "Files", type: "attachment" };

    expect(formatCardFieldValue(checkboxField, true, labels)).toBe("Checked");
    expect(formatCardFieldValue(checkboxField, false, labels)).toBe("Unchecked");
    expect(formatCardFieldValue(checkboxField, null, labels)).toBe("");
    expect(isCardCellEmpty(checkboxField, true)).toBe(false);
    expect(isCardCellEmpty(checkboxField, false)).toBe(true);
    expect(isCardCellEmpty(checkboxField, null)).toBe(true);

    expect(formatCardFieldValue(attachmentField, [], labels)).toBe("");
    expect(isCardCellEmpty(attachmentField, [])).toBe(true);
    expect(
      formatCardFieldValue(
        attachmentField,
        [
          { resourceId: "r1", filename: "a.png", mimeType: "image/png", byteSize: 10 },
          { resourceId: "r2", filename: "b.pdf", mimeType: "application/pdf", byteSize: 20 },
        ],
        labels,
      ),
    ).toBe("2 attachments");
    expect(
      isCardCellEmpty(attachmentField, [
        { resourceId: "r1", filename: "a.png", mimeType: "image/png", byteSize: 10 },
      ]),
    ).toBe(false);
  });
});

describe("table view UI contracts", () => {
  const componentFiles = [
    "../components/TableRecordCardFields.tsx",
    "../components/TableGalleryView.tsx",
    "../components/TableListView.tsx",
    "../components/TableLayout.tsx",
    "../components/TableColumnOrder.tsx",
    "../components/TableAutomationButton.tsx",
    "../components/TableCalculations.tsx",
    "../components/TableExpressionEditor.tsx",
    "../components/TableHistoryDialog.tsx",
    "../components/TableHeaderMoreMenu.tsx",
    "../components/TableImportCsvDialog.tsx",
  ];

  test("none of the card/view components use native HTML title attributes", () => {
    for (const file of componentFiles) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(source).not.toMatch(/<[a-zA-Z][^>]*\stitle=/);
    }
  });

  test("TableRecordCardFields never renders interactive select/combobox controls", () => {
    const source = readFileSync(new URL("../components/TableRecordCardFields.tsx", import.meta.url), "utf8");
    expect(source).not.toContain("<select");
    expect(source).not.toContain("TableSelect");
    expect(source).not.toContain("combobox");
  });

  test("TableLayout preserves board/calendar drag and accessibility contracts", () => {
    const source = readFileSync(new URL("../components/TableLayout.tsx", import.meta.url), "utf8");
    const picker = readFileSync(new URL("../components/TableOptionPicker.tsx", import.meta.url), "utf8");
    expect(source).toContain("draggable={!readOnly}");
    expect(source).toContain('<span className="min-w-0 flex-1 break-words text-sm font-medium"><TableMatch text={name} /></span>');
    expect(source).toContain('ariaLabel={`${name} · ${field.name}`}');
    expect(picker).toContain("aria-label={ariaLabel ?? field.name}");
    expect(source).toContain('aria-label={t("structuredTable.views.calendar")}');
    expect(source).toContain("resolveCardTitleField(fields, viewColumns)");
    expect(source).toContain("RowNoteOpenButton");
  });

  test("TableColumnOrder uses Switch toggles, section headers, and Tooltip without native title", () => {
    const source = readFileSync(new URL("../components/TableColumnOrder.tsx", import.meta.url), "utf8");
    expect(source).toContain("structuredTable.columnProperties");
    expect(source).toContain("structuredTable.visibleFields");
    expect(source).toContain("structuredTable.hiddenFields");
    expect(source).toContain("structuredTable.moveColumnUp");
    expect(source).toContain("structuredTable.moveColumnDown");
    expect(source).toContain("structuredTable.columnMenu.show");
    expect(source).toContain("structuredTable.columnMenu.hideField");
    expect(source).toContain("<Switch");
    expect(source).toContain("<Tooltip>");
    expect(source).not.toContain("EyeOff");
  });

  test("TableHeaderMoreMenu consolidates form and export actions while TableAutomationButton renders icon + label in the toolbar with Workflow icon", () => {
    const moreMenu = readFileSync(new URL("../components/TableHeaderMoreMenu.tsx", import.meta.url), "utf8");
    const automationButton = readFileSync(new URL("../components/TableAutomationButton.tsx", import.meta.url), "utf8");
    const calculations = readFileSync(new URL("../components/TableCalculations.tsx", import.meta.url), "utf8");
    const editor = readFileSync(new URL("../components/TableEditorPane.tsx", import.meta.url), "utf8");
    const controls = readFileSync(new URL("../components/TableViewControls.tsx", import.meta.url), "utf8");
    const grid = readFileSync(new URL("../components/TableGridView.tsx", import.meta.url), "utf8");
    const attachment = readFileSync(new URL("../components/TableAttachmentCell.tsx", import.meta.url), "utf8");

    expect(moreMenu).toContain("structuredTable.moreActions");
    expect(moreMenu).not.toContain("calculations.automation");
    expect(moreMenu).not.toContain("Zap");
    expect(moreMenu).toContain("structuredTable.exportCsv");
    expect(moreMenu).toContain("structuredTable.exportXlsx");
    expect(moreMenu).toContain("structuredTable.importCsv");
    expect(automationButton).toContain("Workflow");
    expect(automationButton).toContain('{t("calculations.automation")}');
    expect(automationButton).toContain('size="sm"');
    expect(automationButton).not.toContain('size="icon"');
    expect(automationButton).not.toContain("Zap");
    expect(calculations).toContain("Workflow");
    expect(calculations).not.toContain("Zap");
    expect(editor).toContain("toolbarActions={!readOnly ? (");
    expect(editor).toContain("<TableAutomationButton");
    expect(controls.indexOf("{toolbarActions && (")).toBeGreaterThan(controls.indexOf('structuredTable.rowHeight.label'));
    expect(controls).not.toContain("text-blue-600");
    expect(grid).not.toContain("bg-blue-500");
    expect(grid).not.toContain("#3b82f6");
    expect(attachment).not.toContain("after:bg-blue-500");
  });

  test("applyTableRowSelection supports single toggles and Shift range selection in visual order", () => {
    const ordered = ["r1", "r2", "r3", "r4", "r5"];
    const first = applyTableRowSelection(new Set(), "r2", true, ordered, null, false);
    expect([...first]).toEqual(["r2"]);

    const forwardRange = applyTableRowSelection(first, "r4", true, ordered, "r2", true);
    expect([...forwardRange]).toEqual(["r2", "r3", "r4"]);

    const backwardDeselect = applyTableRowSelection(forwardRange, "r3", false, ordered, "r4", true);
    expect([...backwardDeselect]).toEqual(["r2"]);

    const fallbackSingle = applyTableRowSelection(backwardDeselect, "r5", true, ordered, "missing", true);
    expect([...fallbackSingle]).toEqual(["r2", "r5"]);
  });

  test("TableRowActionsMenu provides Feishu-style lead cell, column-1 hover detail trigger, right hover menu, and row ContextMenu", () => {
    const actions = readFileSync(new URL("../components/TableRowActionsMenu.tsx", import.meta.url), "utf8");
    const grid = readFileSync(new URL("../components/TableGridView.tsx", import.meta.url), "utf8");

    expect(actions).not.toContain("Expand");
    expect(actions).not.toContain("PanelRightOpen");
    expect(actions).toContain("Maximize2");
    expect(actions).toContain("TableRowContextMenu");
    expect(actions).toContain("TableRowDetailTrigger");
    expect(actions).toContain("ContextMenuTrigger");
    expect(actions).toContain("md:opacity-0 md:group-hover/row:opacity-100");
    expect(actions).toContain("<Tooltip");
    expect(actions).not.toMatch(/\btitle=/);

    const actionsCellStart = actions.indexOf("export function TableRowActionsCell");
    const actionsCellBody = actions.slice(actionsCellStart);
    expect(actionsCellBody).toContain("MoreHorizontal");
    expect(actionsCellBody).not.toContain("Maximize2");
    expect(actionsCellBody).not.toContain("structuredTable.detail.open");

    const leadCellStart = actions.indexOf("export function TableRowLeadCell");
    const detailTriggerStart = actions.indexOf("export function TableRowDetailTrigger");
    const leadCellBody = actions.slice(leadCellStart, detailTriggerStart);
    expect(leadCellBody).toContain("data-row-index");
    expect(leadCellBody).toContain("GripVertical");
    expect(leadCellBody).toContain("shiftKey");
    expect(leadCellBody).not.toContain("Maximize2");

    const detailTriggerBody = actions.slice(detailTriggerStart, actions.indexOf("export function TableRowContextMenu"));
    expect(detailTriggerBody).toContain("Maximize2");
    expect(detailTriggerBody).toContain("structuredTable.detail.open");
    expect(detailTriggerBody).toContain("data-row-detail-trigger");

    expect(grid).toContain("const TABLE_LEAD_WIDTH = 60;");
    expect(grid).toContain("const TABLE_ACTION_WIDTH = 40;");
    expect(grid).toContain("min-w-full table-fixed");
    expect(grid).toContain('<col data-table-trailing-col="" />');
    expect(grid).not.toContain("<col style={{ width: TABLE_ACTION_WIDTH }} />");
    expect(grid).toContain('<div className="flex w-10 items-center justify-center">');
    expect(grid).toContain('<div className="w-10">');
    expect(grid).toContain("<TableRowContextMenu");
    expect(grid).toContain("<TableRowDetailTrigger onOpenDetail={rowActions.onOpenDetail} />");
  });

  test("TableGridView keeps a Feishu-style lead column always visible and shows TableBatchBar automatically on selection", () => {
    const grid = readFileSync(new URL("../components/TableGridView.tsx", import.meta.url), "utf8");
    const editor = readFileSync(new URL("../components/TableEditorPane.tsx", import.meta.url), "utf8");
    const batchBar = readFileSync(new URL("../components/TableBatchBar.tsx", import.meta.url), "utf8");
    const ghostRow = readFileSync(new URL("../components/TableGhostRow.tsx", import.meta.url), "utf8");
    const checkbox = readFileSync(new URL("../components/ui/checkbox.tsx", import.meta.url), "utf8");

    expect(grid).toContain("const showLeadColumn = true;");
    expect(grid).toContain("const leadWidth = TABLE_LEAD_WIDTH;");
    expect(grid).toContain("const canDragRows = !readOnly && !groupField && activeView.sorts.length === 0;");
    expect(grid).toContain("hasLeadColumn={showLeadColumn}");
    expect(grid).not.toContain("selectionMode");
    expect(editor).not.toContain("structuredTable.batch.selectMode");
    expect(editor).toContain("selection.hasSelection");
    expect(editor).toContain("editingFieldId={editing?.fieldId}");
    expect(batchBar).not.toContain("structuredTable.batch.exitMode");
    expect(batchBar).toContain("structuredTable.batch.clear");
    expect(ghostRow).toContain("showLeadColumn");
    expect(checkbox).toContain("data-[state=indeterminate]:bg-[var(--checkbox-on)]");
  });

  test("aligns table chrome, column config, and quiet empty cells with EdgeEver ink palette", () => {
    const controls = readFileSync(new URL("../components/TableViewControls.tsx", import.meta.url), "utf8");
    const columnOrder = readFileSync(new URL("../components/TableColumnOrder.tsx", import.meta.url), "utf8");
    const automation = readFileSync(new URL("../components/TableAutomationButton.tsx", import.meta.url), "utf8");
    const editor = readFileSync(new URL("../components/TableEditorPane.tsx", import.meta.url), "utf8");
    const recordCell = readFileSync(new URL("../components/TableRecordCell.tsx", import.meta.url), "utf8");
    const fieldEditor = readFileSync(new URL("../components/TableFieldEditor.tsx", import.meta.url), "utf8");
    const grid = readFileSync(new URL("../components/TableGridView.tsx", import.meta.url), "utf8");
    const ghostRow = readFileSync(new URL("../components/TableGhostRow.tsx", import.meta.url), "utf8");
    const summaryRow = readFileSync(new URL("../components/TableSummaryRow.tsx", import.meta.url), "utf8");
    const attachment = readFileSync(new URL("../components/TableAttachmentCell.tsx", import.meta.url), "utf8");
    const datePicker = readFileSync(new URL("../components/ui/date-picker.tsx", import.meta.url), "utf8");

    expect(controls).toContain("bg-workspace-selection");
    expect(controls).not.toContain("text-emerald-");
    expect(columnOrder).toContain('size="sm"');
    expect(columnOrder).not.toContain("bg-emerald-");
    expect(automation).not.toContain("text-emerald-");
    expect(editor).not.toContain("text-emerald-");
    expect(recordCell).not.toContain("text-emerald-");
    expect(fieldEditor).not.toContain("text-emerald-");
    expect(fieldEditor).toContain("isDateLikeFieldType");
    expect(fieldEditor).toContain("structuredTable.autoFillCurrentDate");
    expect(fieldEditor).toContain("structuredTable.autoFillCurrentTime");
    expect(editor).toContain("overflow-clip bg-transparent");
    expect(recordCell).toContain("quietEmpty");
    expect(grid).toContain("border-b border-r border-[var(--workspace-divider)]");
    expect(ghostRow).toContain("border-b border-r border-[var(--workspace-divider)]");
    expect(summaryRow).toContain("const showFooterFrame = hasSummary;");
    expect(summaryRow).not.toContain("{records.length}");
    expect(summaryRow).toContain("structuredTable.summary.rowLabel");
    expect(summaryRow).toContain("structuredTable.summary.rowTooltip");
    expect(summaryRow).toContain("border-b border-r border-[var(--workspace-divider)]");
    expect(summaryRow).not.toContain("border-t border-r");
    expect(ghostRow).toContain("quietEmpty");
    expect(attachment).toContain("quietEmpty");
    expect(datePicker).toContain("quietEmpty");
  });

  test("TableCalculations, TableExpressionEditor, and TableHistoryDialog follow structured flow chrome and ink palette", () => {
    const calculations = readFileSync(new URL("../components/TableCalculations.tsx", import.meta.url), "utf8");
    const expression = readFileSync(new URL("../components/TableExpressionEditor.tsx", import.meta.url), "utf8");
    const history = readFileSync(new URL("../components/TableHistoryDialog.tsx", import.meta.url), "utf8");

    expect(calculations).toContain('variant="solid"');
    expect(calculations).toContain("calculations.stepWhen");
    expect(calculations).toContain("calculations.stepIf");
    expect(calculations).toContain("calculations.stepThen");
    expect(calculations).toContain("calculations.setVariable");
    expect(calculations).toContain("calculations.simpleMode");
    expect(calculations).toContain("calculations.incompleteRulesHint");
    expect(calculations).toContain("<Tooltip>");
    expect(calculations).not.toContain("<Trash2 />");
    expect(calculations).not.toContain("<Plus />");

    expect(expression).toContain("<TableOptionGroup");
    expect(expression).toContain("calculations.exprGroups.");
    expect(expression).toContain("calculations.booleanTrue");
    expect(expression).toContain("calculations.booleanFalse");

    expect(history).toContain("SelectOptionBadge");
    expect(history).toContain("<DropdownMenu>");
    expect(history).toContain("<Tooltip>");
    expect(history).not.toContain("<details>");
  });

  test("TableRecordDetailDialog focuses dialog container on open instead of triggering header button tooltips", () => {
    const detail = readFileSync(new URL("../components/TableRecordDetailDialog.tsx", import.meta.url), "utf8");

    expect(detail).toContain("tabIndex={-1}");
    expect(detail).toContain("onOpenAutoFocus={(event) => {");
    expect(detail).toContain("event.preventDefault();");
    expect(detail).toContain("(event.currentTarget as HTMLElement).focus();");
    expect(detail).toContain("focus:outline-none");
  });

  test("TableAttachmentCell keeps add-attachment action in the fixed right slot once files exist", () => {
    const attachment = readFileSync(new URL("../components/TableAttachmentCell.tsx", import.meta.url), "utf8");
    const rowHeightCss = readFileSync(new URL("../styles/table-row-height.css", import.meta.url), "utf8");

    expect(attachment).toContain("{items.length === 0 ? (");
    expect(attachment).toContain("data-attachment-fixed-actions");
    expect(attachment).toContain("data-attachment-add-trigger");
    expect(attachment).toContain("data-attachment-dialog-trigger");
    expect(attachment).not.toMatch(/\btitle=/);
    expect(rowHeightCss).toContain("[data-attachment-fixed-actions]");
  });
});
