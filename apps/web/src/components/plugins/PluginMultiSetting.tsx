import { useState } from "react";
import type { PluginSettingField } from "@edgeever/plugin-api";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

export function PluginMultiSetting({ field, value, disabled, onChange }: {
  field: Extract<PluginSettingField, { type: "multi" }>;
  value: string[];
  disabled: boolean;
  onChange: (value: string[]) => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const order = field.sortable ? [...value, ...field.options.map(o => o.value).filter(key => !value.includes(key))]
    : field.options.map(o => o.value);
  const move = (from: number, to: number) => {
    if (disabled || from === to || from < 0 || from >= value.length || to < 0 || to >= value.length) return;
    const next = [...value];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <div role="group" aria-label={field.label} className="divide-y rounded-lg border px-2">
      {order.map(key => {
        const index = value.indexOf(key);
        const checked = index !== -1;
        const label = field.options.find(o => o.value === key)?.label;
        return (
          <div key={key} className="flex min-h-9 items-center gap-2 text-xs"
            onDragOver={e => { if (drag !== null && checked) e.preventDefault(); }}
            onDrop={e => { e.preventDefault(); if (drag !== null) move(drag, index); setDrag(null); }}>
            {field.sortable && <span className={checked ? "cursor-grab" : "opacity-20"} draggable={checked && !disabled}
              onDragStart={e => { setDrag(index); e.dataTransfer.setData("text/plain", key); }} onDragEnd={() => setDrag(null)}>
              <GripVertical className="size-4" />
            </span>}
            <label className="flex flex-1 items-center gap-2">
              <Checkbox checked={checked} aria-label={label} disabled={disabled || (field.required && checked && value.length === 1)}
                onCheckedChange={next => onChange(next ? [...value, key] : value.filter(v => v !== key))} />
              {label}
            </label>
            {checked && field.sortable && <>
              <Button type="button" size="icon" variant="ghost" className="size-7" aria-label={label + " ↑"}
                disabled={disabled || index === 0} onClick={() => move(index, index - 1)}><ArrowUp className="size-3" /></Button>
              <Button type="button" size="icon" variant="ghost" className="size-7" aria-label={label + " ↓"}
                disabled={disabled || index === value.length - 1} onClick={() => move(index, index + 1)}><ArrowDown className="size-3" /></Button>
            </>}
          </div>
        );
      })}
    </div>
  );
}
