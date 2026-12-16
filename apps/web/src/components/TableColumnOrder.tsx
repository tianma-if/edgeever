import { useRef, useState, type DragEvent } from "react";
import { ArrowDown, ArrowUp, Columns3, GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TableField } from "@edgeever/shared";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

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

export function TableColumnOrder({ fields, move }: { fields: TableField[]; move: MoveColumn }) {
  const { t } = useTranslation();
  const drag = useColumnDrag(true);
  return <Popover>
    <PopoverTrigger asChild><Button type="button" size="sm" variant="ghost">
      <Columns3 />{t("structuredTable.columnProperties")}
    </Button></PopoverTrigger>
    <PopoverContent align="end" className="w-64 p-2" aria-label={t("structuredTable.columnProperties")}>
      {fields.map((field, i) => <div key={field.id} {...drag.targetProps(field.id, move)}
        className="relative flex items-center gap-1 rounded px-1">
        <div {...drag.sourceProps(field.id)} className="flex min-w-0 flex-1 cursor-grab items-center gap-2 py-2 text-sm">
          <GripVertical className="size-4 shrink-0 text-muted-foreground" /><span className="truncate">{field.name}</span>
        </div>
        <Button size="icon" variant="ghost" className="size-7" disabled={!i}
          aria-label={t("structuredTable.moveColumnUp", { name: field.name })}
          onClick={() => move(field.id, fields[i - 1]!.id, false)}><ArrowUp /></Button>
        <Button size="icon" variant="ghost" className="size-7" disabled={i === fields.length - 1}
          aria-label={t("structuredTable.moveColumnDown", { name: field.name })}
          onClick={() => move(field.id, fields[i + 1]!.id, true)}><ArrowDown /></Button>
        {drag.marker?.id === field.id && <span className={`pointer-events-none absolute inset-x-0 h-0.5 bg-primary ${drag.marker.after ? "bottom-0" : "top-0"}`} />}
      </div>)}
    </PopoverContent>
  </Popover>;
}
