import { useMemo, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { TABLE_OPTION_LIMIT, type TableField } from "@edgeever/shared";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Input } from "./ui/input";
import { SelectOptionBadge } from "./SelectOptionBadge";
import { cn } from "@/lib/utils";

export function TableMultiSelect({
  field,
  values,
  disabled,
  placeholder,
  className,
  onChange,
  onCreateOption,
  onOpenChange,
}: {
  field: Pick<TableField, "name" | "options" | "optionColors">;
  values: readonly string[];
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  onChange: (next: string[]) => void;
  onCreateOption?: (option: string) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedSet = useMemo(() => new Set(values), [values]);
  const allOptions = useMemo(() => {
    const base = field.options ?? [];
    const extras = values.filter((item) => !base.includes(item));
    return [...base, ...extras];
  }, [field.options, values]);

  const trimmed = query.replace(/\s+/g, " ").trim();
  const filtered = useMemo(() => {
    if (!trimmed) return allOptions;
    const needle = trimmed.toLocaleLowerCase();
    return allOptions.filter((option) => option.toLocaleLowerCase().includes(needle));
  }, [allOptions, trimmed]);

  const canCreate = Boolean(
    onCreateOption
    && !disabled
    && trimmed
    && trimmed.length <= 80
    && (field.options?.length ?? 0) < TABLE_OPTION_LIMIT
    && !allOptions.some((option) => option.toLocaleLowerCase() === trimmed.toLocaleLowerCase()),
  );

  const toggle = (option: string) => {
    if (disabled) return;
    if (selectedSet.has(option)) {
      onChange(values.filter((item) => item !== option));
    } else {
      onChange([...values, option]);
    }
  };

  const handleCreate = () => {
    if (!canCreate || !onCreateOption) return;
    onCreateOption(trimmed);
    if (!selectedSet.has(trimmed)) {
      onChange([...values, trimmed]);
    }
    setQuery("");
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
        onOpenChange?.(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={field.name}
          className={cn(
            "flex min-h-8 w-full min-w-0 flex-wrap items-center gap-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 disabled:cursor-not-allowed disabled:opacity-60",
            className,
          )}
        >
          {values.length > 0 ? (
            values.map((option) => (
              <SelectOptionBadge key={option} value={option} field={field} />
            ))
          ) : (
            <span className="text-slate-300 dark:text-slate-400/40">{placeholder ?? "—"}</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-2 rounded-lg border-slate-200 bg-card p-2 shadow-md">
        {values.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-2">
            {values.map((option) => (
              <span key={option} className="inline-flex items-center gap-0.5">
                <SelectOptionBadge value={option} field={field} />
                {!disabled && (
                  <button
                    type="button"
                    aria-label={t("structuredTable.removeOption")}
                    onClick={() => toggle(option)}
                    className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter" && canCreate) {
              event.preventDefault();
              handleCreate();
            }
          }}
          placeholder={onCreateOption ? t("structuredTable.multiSelectSearchOrCreate") : t("structuredTable.multiSelectSearch")}
          className="h-8 text-xs"
        />
        <div className="max-h-52 space-y-0.5 overflow-y-auto" role="listbox" aria-multiselectable="true" aria-label={field.name}>
          {filtered.map((option) => {
            const active = selectedSet.has(option);
            return (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => toggle(option)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
              >
                <SelectOptionBadge value={option} field={field} />
                {active && <Check className="size-3.5 shrink-0 text-foreground" aria-hidden="true" />}
              </button>
            );
          })}
          {canCreate && (
            <button
              type="button"
              onClick={handleCreate}
              className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
            >
              <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{t("structuredTable.createOption", { option: trimmed })}</span>
            </button>
          )}
          {filtered.length === 0 && !canCreate && (
            <p className="px-2 py-2 text-center text-xs text-muted-foreground">{t("structuredTable.noOptions")}</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
