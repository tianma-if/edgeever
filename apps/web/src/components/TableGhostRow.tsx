import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  CalendarClock,
  CalendarDays,
  Hash,
  Link2,
  List,
  ListChecks,
  Paperclip,
  Plus,
  SquareCheck,
  Type,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  isSelectLikeFieldType,
  type TableAttachment,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
} from "@edgeever/shared";
import { AttachmentCell, type AttachmentUploadState } from "@/components/TableAttachmentCell";
import { SelectOptionBadge } from "@/components/SelectOptionBadge";
import { TableCellPopover } from "@/components/TableCellPopover";
import { TableMultiSelect } from "@/components/TableMultiSelect";
import { TableOption, TableSelect } from "@/components/TableSelect";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { EdgeEverRepository } from "@/lib/repository";
import { isExpandableTableEditField } from "@/lib/table-cell-popover";
import { findFirstWritableGridFieldId, GHOST_ROW_RECORD_ID } from "@/lib/table-ghost-row";

const GHOST_ROW_HEIGHT = 40;
const GHOST_SYNTHETIC_RECORD: TableRecord = { id: GHOST_ROW_RECORD_ID, cells: {} };
const FIELD_ICONS = {
  text: Type,
  number: Hash,
  checkbox: SquareCheck,
  date: CalendarDays,
  datetime: CalendarClock,
  select: List,
  multiSelect: ListChecks,
  url: Link2,
  attachment: Paperclip,
};
const INLINE_INPUT_CLASS =
  "h-8 rounded-md border border-slate-200 bg-card px-2 text-xs text-slate-700 outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:cursor-not-allowed disabled:opacity-50";

type GhostTextCellProps = {
  field: TableField;
  active: boolean;
  generation: number;
  placeholder?: string;
  showInlineAddIcon?: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onDraft: (value: string) => void;
  onCommit: (value: string) => void;
};

function GhostTextCell({
  field,
  active,
  generation,
  placeholder,
  showInlineAddIcon,
  onStartEdit,
  onCancelEdit,
  onDraft,
  onCommit,
}: GhostTextCellProps) {
  const [draft, setDraft] = useState("");
  const FieldIcon = FIELD_ICONS[field.type];

  useEffect(() => {
    if (active) setDraft("");
  }, [active, generation]);

  if (!active) {
    return (
      <Button
        variant="ghost"
        size="sm"
        type="button"
        data-edit-cell=""
        className="grid-hit grid-text-button flex h-8 w-full min-w-0 items-center justify-start gap-1.5 rounded-md px-2 text-left text-sm text-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onStartEdit}
      >
        {showInlineAddIcon && (
          <Plus className="size-3.5 shrink-0 text-muted-foreground/65" aria-hidden="true" />
        )}
        <span className="grid-cell-text min-w-0 truncate">
          {placeholder ? (
            <span className="text-muted-foreground/65">{placeholder}</span>
          ) : (
            <span className="text-muted-foreground/35 opacity-60 transition-opacity group-hover/ghost:opacity-100 group-focus-within/ghost:opacity-100">
              —
            </span>
          )}
        </span>
      </Button>
    );
  }

  if (isExpandableTableEditField(field)) {
    return (
      <TableCellPopover
        field={field}
        icon={FieldIcon}
        mode="edit"
        value={draft}
        onChange={(next) => {
          setDraft(next);
          onDraft(next);
        }}
        onCommit={onCommit}
        onClose={onCancelEdit}
      >
        <div
          aria-hidden="true"
          className="grid-text-button flex h-8 w-full min-w-0 items-center rounded-md bg-muted/40 px-2 text-sm text-foreground ring-1 ring-inset ring-border"
        >
          <span className="grid-cell-text truncate text-muted-foreground/70">{placeholder || "—"}</span>
        </div>
      </TableCellPopover>
    );
  }

  return (
    <Input
      autoFocus
      className={`${INLINE_INPUT_CLASS} grid-inline-editor w-full min-w-0`}
      type={field.type === "number" ? "number" : "text"}
      value={draft}
      aria-label={field.name}
      onChange={(event) => {
        setDraft(event.target.value);
        onDraft(event.target.value);
      }}
      onBlur={() => onCommit(draft)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter") {
          event.preventDefault();
          onCommit(draft);
        }
        if (event.key === "Escape") {
          event.preventDefault();
          onCancelEdit();
        }
      }}
    />
  );
}

type GhostMultiSelectCellProps = {
  field: TableField;
  generation: number;
  onPromote: (value: string[]) => void;
  onCreateOption: (option: string) => void;
};

function GhostMultiSelectCell({
  field,
  generation,
  onPromote,
  onCreateOption,
}: GhostMultiSelectCellProps) {
  const [draft, setDraft] = useState<string[]>([]);
  const draftRef = useRef<string[]>([]);

  useEffect(() => {
    draftRef.current = [];
    setDraft([]);
  }, [generation]);

  return (
    <div className="opacity-65 transition-opacity group-hover/ghost:opacity-100 group-focus-within/ghost:opacity-100">
      <TableMultiSelect
        field={field}
        values={draft}
        className="grid-hit"
        onChange={(next) => {
          draftRef.current = next;
          setDraft(next);
        }}
        onCreateOption={onCreateOption}
        onOpenChange={(open) => {
          if (!open && draftRef.current.length > 0) {
            const committed = draftRef.current;
            draftRef.current = [];
            setDraft([]);
            onPromote(committed);
          }
        }}
      />
    </div>
  );
}

export type TableGhostRowProps = {
  memoId: string;
  document: TableDocument;
  gridFields: readonly TableField[];
  showLeadColumn: boolean;
  leadSticky: CSSProperties;
  sticky: readonly (CSSProperties | undefined)[];
  repository: EdgeEverRepository;
  editingFieldId: string | null;
  generation: number;
  uploadStates: ReadonlyMap<string, AttachmentUploadState>;
  onStartEdit: (fieldId: string) => void;
  onCancelEdit: () => void;
  onDraft: (value: string) => void;
  onCommitText: (field: TableField, value: string) => void;
  onPromote: (field: TableField, value: TableCellValue) => void;
  onCreateOption: (fieldId: string, option: string) => void;
  onAddAttachment: (field: TableField, attachment: TableAttachment) => boolean;
  onUploadedAttachment: (resourceId: string) => void;
  onAttachmentUploadState: (fieldId: string, state: AttachmentUploadState | undefined) => void;
  onCellKeyDown: (event: KeyboardEvent<HTMLTableCellElement>, field: TableField) => void;
};

export function TableGhostRow({
  memoId,
  document,
  gridFields,
  showLeadColumn,
  leadSticky,
  sticky,
  repository,
  editingFieldId,
  generation,
  uploadStates,
  onStartEdit,
  onCancelEdit,
  onDraft,
  onCommitText,
  onPromote,
  onCreateOption,
  onAddAttachment,
  onUploadedAttachment,
  onAttachmentUploadState,
  onCellKeyDown,
}: TableGhostRowProps) {
  const { t } = useTranslation();
  const rowRef = useRef<HTMLTableRowElement | null>(null);
  const computed = document.computed ?? {};
  const firstWritableFieldId = findFirstWritableGridFieldId(gridFields, computed);
  const placeholderFieldId =
    gridFields.find(
      (field) =>
        !Object.hasOwn(computed, field.id)
        && (field.type === "text" || field.type === "url" || field.type === "number"),
    )?.id ?? null;
  const quickFocusFieldId = placeholderFieldId ?? firstWritableFieldId;

  const focusPrimaryGhostCell = () => {
    if (!quickFocusFieldId || !rowRef.current) return;
    const cell = rowRef.current.querySelector<HTMLTableCellElement>(`td[data-field-id="${CSS.escape(quickFocusFieldId)}"]`);
    const trigger = cell?.querySelector<HTMLButtonElement>("button.grid-hit:enabled");
    if (!trigger) return;
    trigger.focus();
    if (trigger.hasAttribute("data-edit-cell")) trigger.click();
  };

  return (
    <tr
      ref={rowRef}
      data-ghost-row=""
      style={{ height: GHOST_ROW_HEIGHT }}
      className="group/ghost bg-muted/[0.12] transition-colors hover:bg-muted/25"
    >
      {showLeadColumn && (
        <td style={leadSticky} className="border-b border-border/50 px-1 py-1 align-middle">
          <div className="flex h-8 items-center justify-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={!quickFocusFieldId}
                  aria-label={t("structuredTable.ghostRow.addTooltip")}
                  className="size-7 text-muted-foreground/65 hover:text-foreground"
                  onClick={focusPrimaryGhostCell}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("structuredTable.ghostRow.addTooltip")}</TooltipContent>
            </Tooltip>
          </div>
        </td>
      )}
      {gridFields.map((field, fieldIndex) => {
        const isComputed = Object.hasOwn(computed, field.id);
        return (
          <td
            key={field.id}
            data-field-id={field.id}
            style={sticky[fieldIndex]}
            onKeyDown={(event) => onCellKeyDown(event, field)}
            className="grid-data-cell relative overflow-hidden border-b border-border/50 px-2 py-1 align-middle"
          >
            {isComputed ? (
              <span className="block px-2 text-xs text-muted-foreground/35" aria-hidden="true">
                —
              </span>
            ) : field.type === "date" || field.type === "datetime" ? (
              <div className="opacity-65 transition-opacity group-hover/ghost:opacity-100 group-focus-within/ghost:opacity-100">
                <DatePicker
                  key={`${field.id}:${generation}`}
                  className="grid-hit h-8 w-full border-transparent bg-transparent text-xs shadow-none"
                  label={field.name}
                  value=""
                  withTime={field.type === "datetime"}
                  onChange={(value) => {
                    if (value) onPromote(field, value);
                  }}
                />
              </div>
            ) : field.type === "select" ? (
              <div className="opacity-65 transition-opacity group-hover/ghost:opacity-100 group-focus-within/ghost:opacity-100">
                <TableSelect
                  key={`${field.id}:${generation}`}
                  className="grid-hit h-8 w-full border-transparent bg-transparent text-xs shadow-none"
                  aria-label={field.name}
                  value=""
                  onValueChange={(value) => {
                    if (value) onPromote(field, value);
                  }}
                >
                  <TableOption value="">
                    <span className="text-muted-foreground">—</span>
                  </TableOption>
                  {(field.options ?? []).map((option) => (
                    <TableOption key={option} value={option}>
                      <SelectOptionBadge value={option} field={field} />
                    </TableOption>
                  ))}
                </TableSelect>
              </div>
            ) : field.type === "multiSelect" ? (
              <GhostMultiSelectCell
                field={field}
                generation={generation}
                onPromote={(values) => onPromote(field, values)}
                onCreateOption={(option) => {
                  if (isSelectLikeFieldType(field.type)) onCreateOption(field.id, option);
                }}
              />
            ) : field.type === "attachment" ? (
              <div className="opacity-65 transition-opacity group-hover/ghost:opacity-100 group-focus-within/ghost:opacity-100">
                <AttachmentCell
                  field={field}
                  record={GHOST_SYNTHETIC_RECORD}
                  memoId={memoId}
                  readOnly={false}
                  repository={repository}
                  onAdd={(attachment) => onAddAttachment(field, attachment)}
                  onRemove={() => undefined}
                  onUploaded={onUploadedAttachment}
                  uploadState={uploadStates.get(field.id)}
                  onUploadState={(state) => onAttachmentUploadState(field.id, state)}
                />
              </div>
            ) : field.type === "checkbox" ? (
              <div className="opacity-65 transition-opacity group-hover/ghost:opacity-100 group-focus-within/ghost:opacity-100">
                <Checkbox
                  key={`${field.id}:${generation}`}
                  className="grid-hit"
                  checked={false}
                  aria-label={field.name}
                  onCheckedChange={(checked) => {
                    if (checked === true) onPromote(field, true);
                  }}
                />
              </div>
            ) : (
              <GhostTextCell
                field={field}
                active={editingFieldId === field.id}
                generation={generation}
                placeholder={field.id === placeholderFieldId ? t("structuredTable.ghostRow.placeholder") : undefined}
                showInlineAddIcon={!showLeadColumn && field.id === placeholderFieldId}
                onStartEdit={() => onStartEdit(field.id)}
                onCancelEdit={onCancelEdit}
                onDraft={onDraft}
                onCommit={(value) => onCommitText(field, value)}
              />
            )}
          </td>
        );
      })}
      <td className="border-b border-border/50 px-1 py-1 align-middle" />
    </tr>
  );
}
