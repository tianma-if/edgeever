import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import type { TableField } from "@edgeever/shared";
import { SelectOptionBadge } from "./SelectOptionBadge";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export function TableConditionOptions({ field, values, change, label, className }: {
  field: TableField; values: string[]; change: (values: string[]) => void; label: string; className?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // Handle Escape before the containing settings dialog dismisses the whole draft.
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [open]);
  const [query, setQuery] = useState("");
  const options = field.options ?? [];
  const missing = values.filter(value => !options.includes(value));
  const visible = [...missing, ...options].filter(value => value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const search = t("structuredTable.optionSearch");
  return <Popover modal open={open} onOpenChange={next => { setOpen(next); setQuery(""); }}>
    <Tooltip>
      <TooltipTrigger asChild>
        <PopoverTrigger aria-label={label}
          className={cn(
            "flex h-8 min-w-0 max-w-full flex-1 items-center gap-1 rounded-md border border-slate-200 bg-card px-2.5 text-xs text-slate-800 transition-colors hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15",
            className,
          )}>
          {!values.length && <span className="truncate text-slate-400">{t("structuredTable.chooseOptions")}</span>}
          {values.slice(0, 2).map(value => <SelectOptionBadge className="min-w-0" key={value} field={field} value={value} />)}
          {values.length > 2 && <span>+{values.length - 2}</span>}
          {missing.length > 0 && <span className="text-destructive" aria-hidden="true">!</span>}
          <ChevronDown className="ml-auto size-3.5 shrink-0 text-slate-400" />
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent className="z-[100] max-w-xs break-words">
        {values.length ? values.map(value => missing.includes(value) ? `${value} (${t("structuredTable.optionDeleted")})` : value).join(", ") : t("structuredTable.chooseOptions")}
      </TooltipContent>
    </Tooltip>
    <PopoverContent className="z-[100] w-64 space-y-2 rounded-lg border-slate-200 bg-card p-2 shadow-md">
      <Input aria-label={search} placeholder={search} value={query} onChange={event => setQuery(event.target.value)} />
      <div className="flex justify-between px-1 text-xs text-primary">
        <button type="button" onClick={() => change([...new Set([...values, ...visible])])}>{t("structuredTable.optionAll")}</button>
        <button type="button" onClick={() => change([])}>{t("structuredTable.optionClear")}</button>
      </div>
      <div className="max-h-56 overflow-auto">
        {visible.map(value => <label key={value} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1.5 hover:bg-accent">
          <Checkbox checked={values.includes(value)} onCheckedChange={checked => change(checked
            ? [...values, value] : values.filter(item => item !== value))} />
          <SelectOptionBadge field={field} value={value} className="min-w-0" />
          {missing.includes(value) && <span className="shrink-0 text-xs text-destructive">{t("structuredTable.optionDeleted")}</span>}
        </label>)}
        {!visible.length && <p className="p-2 text-xs text-muted-foreground">{t("structuredTable.noOptionsFound")}</p>}
      </div>
    </PopoverContent>
  </Popover>;
}
