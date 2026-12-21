import { useEffect, useRef, useState, type DragEvent } from "react";
import { ArrowDown, ArrowUp, Columns3, GripVertical, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TableField } from "@edgeever/shared";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Switch } from "./ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export type MoveColumn = (source: string, target: string, after: boolean) => void;

export function useColumnDrag(vertical: boolean) {
  const source = useRef<string | null>(null);
  const [marker, setMarker] = useState<{ id: string; after: boolean } | null>(null);
  const end = () => {
    source.current = null;
    setMarker(null);
  };
  function side(event: DragEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return vertical ? event.clientY > bounds.top + bounds.height / 2 : event.clientX > bounds.left + bounds.width / 2;
  }
  return {
    marker,
    sourceProps: (id: string) => ({
      draggable: true,
      onDragStart(event: DragEvent) {
        source.current = id;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", id);
      },
      onDragEnd: end,
    }),
    targetProps: (id: string, move: MoveColumn) => ({
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!source.current) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const after = side(event);
        setMarker(previous => previous?.id === id && previous.after === after ? previous : { id, after });
      },
      onDrop(event: DragEvent<HTMLElement>) {
        if (!source.current) return;
        event.preventDefault();
        move(source.current, id, side(event));
        end();
      },
    }),
  };
}

export function TableColumnOrder({
  fields,
  move,
  hidden,
  show,
  hide,
  onAddField,
  addFieldDisabled,
}: {
  fields: TableField[];
  move: MoveColumn;
  hidden: TableField[];
  show: (id: string) => void;
  hide?: (id: string) => void;
  onAddField?: (anchor: DOMRect) => void;
  addFieldDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const drag = useColumnDrag(true);
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={`h-7 gap-1.5 px-2 text-xs ${
            hidden.length > 0
              ? "bg-workspace-selection font-medium text-slate-950 hover:bg-workspace-selection/90 hover:text-slate-950"
              : "font-normal text-slate-600 hover:bg-workspace-selection/55 hover:text-slate-900"
          }`}
        >
          <Columns3 className={`size-3.5 ${hidden.length > 0 ? "text-slate-700" : "text-slate-400"}`} />
          {t("structuredTable.columnProperties")}
          {hidden.length > 0 && (
            <span className="tabular-nums text-[11px] text-slate-500">
              {fields.length}/{fields.length + hidden.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[70vh] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border-slate-200 bg-card p-1.5 shadow-md"
        aria-label={t("structuredTable.columnProperties")}
      >
        <div className="flex items-center justify-between px-2 pb-1 pt-0.5 text-[11px] font-medium text-slate-400">
          <span>{t("structuredTable.visibleFields")}</span>
          <span className="tabular-nums">{fields.length}</span>
        </div>
        <div className="space-y-0.5">
          {fields.map((field, i) => (
            <div
              key={field.id}
              {...drag.targetProps(field.id, move)}
              className="group/col relative flex h-8 items-center gap-0.5 rounded-md px-1.5 transition-colors hover:bg-slate-100/75 dark:hover:bg-slate-200/45"
            >
              <div
                {...drag.sourceProps(field.id)}
                className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 text-xs text-slate-700 active:cursor-grabbing"
              >
                <GripVertical className="size-3 shrink-0 text-slate-300 transition-colors group-hover/col:text-slate-500" />
                <span className="truncate">{field.name}</span>
              </div>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="size-5 text-slate-400 opacity-35 transition-opacity hover:bg-slate-200/70 hover:text-slate-800 group-hover/col:opacity-100 group-focus-within/col:opacity-100 focus-visible:opacity-100 disabled:opacity-15 dark:hover:bg-slate-300/20"
                disabled={!i}
                aria-label={t("structuredTable.moveColumnUp", { name: field.name })}
                onClick={() => move(field.id, fields[i - 1]!.id, false)}
              >
                <ArrowUp className="size-3" />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="size-5 text-slate-400 opacity-35 transition-opacity hover:bg-slate-200/70 hover:text-slate-800 group-hover/col:opacity-100 group-focus-within/col:opacity-100 focus-visible:opacity-100 disabled:opacity-15 dark:hover:bg-slate-300/20"
                disabled={i === fields.length - 1}
                aria-label={t("structuredTable.moveColumnDown", { name: field.name })}
                onClick={() => move(field.id, fields[i + 1]!.id, true)}
              >
                <ArrowDown className="size-3" />
              </Button>
              {hide && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex shrink-0 pl-1">
                      <Switch
                        size="sm"
                        checked
                        disabled={fields.length <= 1}
                        aria-label={t("structuredTable.columnMenu.hideField", { name: field.name })}
                        onCheckedChange={(checked) => {
                          if (!checked) hide(field.id);
                        }}
                      />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent onEscapeKeyDown={() => setOpen(false)}>
                    {t("structuredTable.columnMenu.hideField", { name: field.name })}
                  </TooltipContent>
                </Tooltip>
              )}
              {drag.marker?.id === field.id && (
                <span
                  className={`pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-slate-600 ${
                    drag.marker.after ? "bottom-0" : "top-0"
                  }`}
                />
              )}
            </div>
          ))}
        </div>
        {hidden.length > 0 && (
          <div className="mt-1.5 border-t border-slate-100 pt-1.5 dark:border-slate-200/70">
            <div className="flex items-center justify-between px-2 pb-1 text-[11px] font-medium text-slate-400">
              <span>{t("structuredTable.hiddenFields")}</span>
              <span className="tabular-nums">{hidden.length}</span>
            </div>
            <div className="space-y-0.5">
              {hidden.map((field) => (
                <div
                  key={field.id}
                  className="flex h-8 items-center justify-between gap-2 rounded-md px-2 text-xs text-slate-500 transition-colors hover:bg-slate-100/75 dark:hover:bg-slate-200/45"
                >
                  <span className="min-w-0 flex-1 truncate">{field.name}</span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex shrink-0">
                        <Switch
                          size="sm"
                          checked={false}
                          aria-label={t("structuredTable.columnMenu.show", { name: field.name })}
                          onCheckedChange={(checked) => {
                            if (checked) show(field.id);
                          }}
                        />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent onEscapeKeyDown={() => setOpen(false)}>
                      {t("structuredTable.columnMenu.show", { name: field.name })}
                    </TooltipContent>
                  </Tooltip>
                </div>
              ))}
            </div>
          </div>
        )}
        {onAddField && (
          <div className="mt-1.5 border-t border-slate-100 pt-1.5 dark:border-slate-200/70">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={addFieldDisabled}
              className="h-7 w-full justify-start gap-1.5 px-2 text-xs font-normal text-slate-500 hover:bg-slate-100/75 hover:text-slate-900 dark:hover:bg-slate-200/45"
              onClick={event => {
                const anchor = event.currentTarget.getBoundingClientRect();
                setOpen(false);
                onAddField(anchor);
              }}
            >
              <Plus className="size-3.5" />
              {t(addFieldDisabled ? "structuredTable.fieldLimit" : "structuredTable.addField")}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
