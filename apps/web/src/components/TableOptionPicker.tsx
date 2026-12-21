import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { FIELD_NAME_LIMIT, TABLE_OPTION_LIMIT } from "@edgeever/shared";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { SelectOptionBadge } from "./SelectOptionBadge";
import {
  buildPickerOptions,
  canCreatePickerOption,
  filterPickerOptions,
  normalizeOptionPickerQuery,
  resolveInitialPickerHighlight,
  resolvePreviewOptionField,
  stepPickerHighlight,
  type TableOptionFieldLike,
} from "@/lib/table-option-picker";
import { cn } from "@/lib/utils";

export type TableOptionPickerChevron = "hover" | "always" | "none";

export type TableOptionPickerProps = {
  mode: "single" | "multiple";
  field: TableOptionFieldLike;
  selectedValues: readonly string[];
  disabled?: boolean;
  required?: boolean;
  clearable?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  chevron?: TableOptionPickerChevron;
  extraOptions?: readonly string[];
  onChange: (next: string[]) => void;
  onCreateOption?: (option: string) => void;
  onOpenChange?: (open: boolean) => void;
};

export function TableOptionPicker({
  mode,
  field,
  selectedValues,
  disabled,
  required,
  clearable = true,
  placeholder,
  ariaLabel,
  className,
  chevron = "none",
  extraOptions,
  onChange,
  onCreateOption,
  onOpenChange,
}: TableOptionPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const actionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const keyboardNavRef = useRef(false);

  const selectedSet = useMemo(() => new Set(selectedValues), [selectedValues]);
  const allOptions = useMemo(
    () => buildPickerOptions(field.options, selectedValues, extraOptions),
    [extraOptions, field.options, selectedValues],
  );

  const trimmed = normalizeOptionPickerQuery(query);
  const filtered = useMemo(
    () => filterPickerOptions(allOptions, query),
    [allOptions, query],
  );

  const fieldOptionCount = field.options?.length ?? 0;
  const optionLimitReached = fieldOptionCount >= TABLE_OPTION_LIMIT;
  const canCreateFeature = Boolean(onCreateOption && !disabled && !optionLimitReached);
  const canCreate = canCreatePickerOption({
    query,
    allOptions,
    fieldOptionCount,
    enabled: Boolean(onCreateOption),
    disabled,
  });

  const totalActions = filtered.length + (canCreate ? 1 : 0);
  const filteredKey = filtered.join("\0");
  const selectedKey = selectedValues.join("\0");
  const [activeIndex, setActiveIndex] = useState(() =>
    resolveInitialPickerHighlight({ filtered, selectedValues, query, canCreate }),
  );

  useEffect(() => {
    if (!open) return;
    keyboardNavRef.current = false;
    setActiveIndex(
      resolveInitialPickerHighlight({ filtered, selectedValues, query, canCreate }),
    );
    // Reset highlight only when open state, query, or actual option/selection values change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCreate, filteredKey, open, query, selectedKey]);

  useEffect(() => {
    if (!open || !keyboardNavRef.current || activeIndex < 0) return;
    actionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
    keyboardNavRef.current = false;
  }, [activeIndex, open]);

  const previewField = useMemo(
    () => (canCreate ? resolvePreviewOptionField(field, trimmed) : field),
    [canCreate, field, trimmed],
  );

  const setPopoverOpen = (next: boolean) => {
    // Keep keyboard focus and pointer interaction inside a modal record detail.
    if (next) setDialog(triggerRef.current?.closest<HTMLElement>('[role="dialog"]') ?? null);
    setOpen(next);
    if (!next) setQuery("");
    onOpenChange?.(next);
  };

  const handleSelectOption = (option: string) => {
    if (disabled) return;
    if (mode === "single") {
      if (selectedValues[0] !== option) {
        onChange([option]);
      }
      setPopoverOpen(false);
      return;
    }
    if (selectedSet.has(option)) {
      onChange(selectedValues.filter((item) => item !== option));
    } else {
      onChange([...selectedValues, option]);
    }
    if (query) setQuery("");
    inputRef.current?.focus();
  };

  const handleRemoveSelected = (option: string) => {
    if (disabled || !clearable) return;
    if (mode === "single") {
      onChange([]);
    } else {
      onChange(selectedValues.filter((item) => item !== option));
    }
    inputRef.current?.focus();
  };

  const handleCreate = () => {
    if (!canCreate || !onCreateOption) return;
    onCreateOption(trimmed);
    if (mode === "single") {
      onChange([trimmed]);
      setPopoverOpen(false);
      return;
    }
    if (!selectedSet.has(trimmed)) {
      onChange([...selectedValues, trimmed]);
    }
    setQuery("");
    inputRef.current?.focus();
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      keyboardNavRef.current = true;
      setActiveIndex((current) => stepPickerHighlight(current, 1, totalActions));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      keyboardNavRef.current = true;
      setActiveIndex((current) => stepPickerHighlight(current, -1, totalActions));
      return;
    }
    if (event.key === "Backspace" && !query && !disabled && clearable && selectedValues.length > 0) {
      event.preventDefault();
      if (mode === "single") {
        onChange([]);
      } else {
        onChange(selectedValues.slice(0, -1));
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (activeIndex >= 0 && activeIndex < filtered.length) {
        handleSelectOption(filtered[activeIndex]!);
      } else if (canCreate) {
        handleCreate();
      }
    }
  };

  const removeLabel = mode === "single"
    ? t("structuredTable.clearSelectedOption")
    : t("structuredTable.removeOption");

  const inputPlaceholder = canCreateFeature
    ? t("structuredTable.optionSearchOrCreate")
    : t("structuredTable.multiSelectSearch");

  return (
    <Popover open={open} onOpenChange={setPopoverOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          ref={triggerRef}
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel ?? field.name}
          disabled={disabled}
          onKeyDown={(event) => {
            if (open || disabled) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setPopoverOpen(true);
            }
          }}
          className={cn(
            "group/picker flex min-h-8 w-full min-w-0 items-center gap-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 disabled:cursor-not-allowed disabled:opacity-60",
            mode === "multiple" && "flex-wrap",
            className,
          )}
        >
          {selectedValues.length > 0 ? (
            selectedValues.map((option) => (
              <SelectOptionBadge
                key={option}
                value={option}
                field={field}
                className={mode === "single" ? "min-w-0" : undefined}
              />
            ))
          ) : (
            <span className="truncate text-slate-300 dark:text-slate-400/40">{placeholder ?? "—"}</span>
          )}
          {chevron !== "none" && (
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "ml-auto size-3.5 shrink-0 text-slate-400 transition-opacity",
                chevron === "hover"
                  ? "opacity-0 group-hover/cell:opacity-60 group-focus-within/cell:opacity-60 group-hover/picker:opacity-60 group-data-[state=open]/picker:opacity-70"
                  : "opacity-70",
              )}
            />
          )}
        </button>
      </PopoverTrigger>
      {required && (
        <input
          type="text"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={selectedValues[0] ?? ""}
          onChange={() => {}}
        />
      )}
      <PopoverContent
        container={dialog}
        align="start"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        className="w-64 max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border-slate-200 bg-card p-1.5 shadow-md"
      >
        <div
          onClick={() => inputRef.current?.focus()}
          className="flex min-h-8 cursor-text flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-card px-2 py-1 text-xs transition-colors focus-within:border-slate-400 focus-within:ring-2 focus-within:ring-slate-900/10"
        >
          {selectedValues.map((option) => (
            <SelectOptionBadge
              key={option}
              value={option}
              field={field}
              className="max-w-full"
              onRemove={!disabled && clearable ? () => handleRemoveSelected(option) : undefined}
              removeLabel={removeLabel}
            />
          ))}
          <input
            ref={inputRef}
            type="text"
            value={query}
            maxLength={FIELD_NAME_LIMIT}
            disabled={disabled}
            aria-label={inputPlaceholder}
            placeholder={inputPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            className="h-5 min-w-[5.5rem] flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed"
          />
        </div>
        {canCreateFeature && (
          <p className="px-2 pb-0.5 pt-1.5 text-[11px] text-muted-foreground">
            {t("structuredTable.optionPickerHint")}
          </p>
        )}
        <div
          className={cn("max-h-52 space-y-0.5 overflow-y-auto", canCreateFeature ? "pt-0.5" : "pt-1.5")}
          role="listbox"
          aria-multiselectable={mode === "multiple" || undefined}
          aria-label={field.name}
        >
          {filtered.map((option, index) => {
            const selected = selectedSet.has(option);
            const highlighted = activeIndex === index;
            return (
              <button
                key={option}
                ref={(node) => { actionRefs.current[index] = node; }}
                type="button"
                role="option"
                aria-selected={selected}
                data-highlighted={highlighted || undefined}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => handleSelectOption(option)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none data-[highlighted=true]:bg-accent"
              >
                <SelectOptionBadge value={option} field={field} className="min-w-0" />
                {selected && <Check className="size-3.5 shrink-0 text-foreground" aria-hidden="true" />}
              </button>
            );
          })}
          {canCreate && (
            <>
              {filtered.length > 0 && <div className="my-1 border-t border-border/60" aria-hidden="true" />}
              <button
                ref={(node) => { actionRefs.current[filtered.length] = node; }}
                type="button"
                data-create-option=""
                data-highlighted={activeIndex === filtered.length || undefined}
                aria-label={t("structuredTable.createOption", { option: trimmed })}
                onMouseEnter={() => setActiveIndex(filtered.length)}
                onClick={handleCreate}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none data-[highlighted=true]:bg-accent"
              >
                <Plus className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="shrink-0 text-muted-foreground">{t("structuredTable.optionCreatePrefix")}</span>
                <SelectOptionBadge value={trimmed} field={previewField} className="min-w-0" />
              </button>
            </>
          )}
          {filtered.length === 0 && !canCreate && (
            <p className="px-2 py-2 text-center text-xs text-muted-foreground">
              {trimmed && optionLimitReached && onCreateOption
                ? t("structuredTable.optionLimitReached", { limit: TABLE_OPTION_LIMIT })
                : !trimmed && allOptions.length === 0 && canCreateFeature
                  ? t("structuredTable.optionEmptyCreatable")
                  : t("structuredTable.noOptions")}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function TableSingleSelect({
  field,
  value,
  disabled,
  required,
  clearable = true,
  placeholder,
  ariaLabel,
  className,
  chevron = "hover",
  extraOptions,
  onChange,
  onCreateOption,
  onOpenChange,
}: {
  field: TableOptionFieldLike;
  value: string;
  disabled?: boolean;
  required?: boolean;
  clearable?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  chevron?: TableOptionPickerChevron;
  extraOptions?: readonly string[];
  onChange: (next: string) => void;
  onCreateOption?: (option: string) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  const selectedValues = useMemo(() => (value ? [value] : []), [value]);
  return (
    <TableOptionPicker
      mode="single"
      field={field}
      selectedValues={selectedValues}
      disabled={disabled}
      required={required}
      clearable={clearable}
      placeholder={placeholder}
      ariaLabel={ariaLabel}
      className={className}
      chevron={chevron}
      extraOptions={extraOptions}
      onChange={(next) => onChange(next[0] ?? "")}
      onCreateOption={onCreateOption}
      onOpenChange={onOpenChange}
    />
  );
}
