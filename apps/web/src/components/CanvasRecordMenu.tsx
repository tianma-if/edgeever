import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDownToLine, ArrowUpToLine, ClipboardPaste, Copy, History, Eraser, Filter, Maximize2, Paperclip, Trash2, CopyPlus, type LucideIcon } from "lucide-react";
import { Button } from "./ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";
import type { FieldAnchor } from "./TableFieldPopover";

export type RecordMenuTarget = {
  anchor: FieldAnchor;
  rows: string[];
  cols: string[];
  mode: "rows" | "cells" | "attachment";
};

type Props = {
  target: RecordMenuTarget;
  close: () => void;
  readOnly: boolean;
  full: boolean;
  sorted: boolean;
  writable: boolean;
  attachment?: ReactNode;
  openAttachment: () => void;
  copy: () => string;
  paste: (text: string) => void;
  clear: () => void;
  filter?: () => void;
  detail: () => void;
  activity: () => void;
  insert: (after: boolean) => void;
  duplicate: () => void;
  remove: () => void;
};

export function CanvasRecordMenu(props: Props) {
  const { target, close, readOnly } = props;
  const { t } = useTranslation();
  const [error, setError] = useState("");
  const { x, y, width, height } = target.anchor;
  const cells = target.mode === "cells";
  const files = target.mode === "attachment";
  const multiple = target.rows.length > 1;
  const item = (Icon: LucideIcon, key: string, action: () => void, disabled = false, danger = false) =>
    <Button type="button" variant="ghost" className={"h-8 w-full justify-start gap-2 px-2 text-[13px] font-normal whitespace-normal " + (danger ? "text-destructive" : "")}
      disabled={disabled} onClick={() => { close(); action(); }}>
      <Icon className="size-4" />{t(key.startsWith("calculations.") ? key : "structuredTable." + key)}
    </Button>;
  const clipboard = async (paste: boolean) => {
    try {
      if (paste) props.paste(await navigator.clipboard.readText());
      else await navigator.clipboard.writeText(props.copy());
      close();
    } catch { setError(t(paste ? "structuredTable.cellMenu.pasteFailed" : "structuredTable.copyCellFailed")); }
  };
  return <Popover open onOpenChange={open => { if (!open) close(); }}>
    <PopoverAnchor virtualRef={{ current: { getBoundingClientRect: () => new DOMRect(x, y, width, height) } }} />
    <PopoverContent aria-label={t(files ? "structuredTable.types.attachment" : "structuredTable.rowMenu.more")}
      onKeyDown={event => event.stopPropagation()}
      className={files ? "w-80 max-w-[calc(100vw-1rem)] px-1 py-3" : "w-60 max-w-[calc(100vw-1rem)] p-1.5"}>
      {files ? props.attachment : <>
        {!multiple && item(Maximize2, "detail.open", props.detail)}
        {!multiple && item(History, "calculations.activity", props.activity)}
        {props.attachment && item(Paperclip, "types.attachment", props.openAttachment)}
        <Button type="button" variant="ghost" className="h-8 w-full justify-start px-2 text-[13px] font-normal" onClick={() => void clipboard(false)}>
          <Copy />{t("structuredTable.copyCell")}
        </Button>
        {cells && !readOnly && <>
          <Button type="button" variant="ghost" disabled={!props.writable} className="h-8 w-full justify-start px-2 text-[13px] font-normal" onClick={() => void clipboard(true)}>
            <ClipboardPaste />{t("structuredTable.cellMenu.paste")}
          </Button>
          {item(Eraser, "cellMenu.clear", props.clear, !props.writable)}
          {props.filter && item(Filter, "cellMenu.filter", props.filter)}
        </>}
        {!readOnly && !cells && <>
          <div className="my-1 border-t" />
          {!multiple && <>
            {item(ArrowUpToLine, "rowMenu.insertAbove", () => props.insert(false), props.sorted || props.full)}
            {item(ArrowDownToLine, "rowMenu.insertBelow", () => props.insert(true), props.sorted || props.full)}
          </>}
          {item(CopyPlus, multiple ? "batch.duplicate" : "detail.duplicateRecord", props.duplicate, props.full)}
          {item(Trash2, multiple ? "batch.delete" : "deleteRecord", props.remove, false, true)}
        </>}
        {error && <p role="alert" className="p-2 text-xs text-destructive">{error}</p>}
      </>}
    </PopoverContent>
  </Popover>;
}
