import { useMemo, useState } from "react";
import { Check, GripVertical, ChevronDown, ChevronRight, ChevronUp, Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  resolveTableSelectOptionColors,
  TABLE_SELECT_COLORS,
  type TableSelectColor,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SelectOptionBadge } from "@/components/SelectOptionBadge";
import { SELECT_OPTION_THEME } from "@/lib/select-option-theme";

const OPTION_LIMIT = 40;

export const appendSelectOptionsFromText = (
  current: readonly string[],
  raw: string,
): string[] => {
  const parts = raw
    .split(/[,，]/)
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!parts.length) return [...current];
  const next = [...current];
  for (const part of parts) {
    if (next.length >= OPTION_LIMIT) break;
    if (!next.includes(part)) next.push(part);
  }
  return next;
};

export function SelectOptionsEditor({
  options,
  optionColors,
  draft,
  onDraftChange,
  onChange,
}: {
  options: string[];
  optionColors: Record<string, TableSelectColor>;
  draft: string;
  onDraftChange: (value: string) => void;
  onChange: (nextOptions: string[], nextColors: Record<string, TableSelectColor>) => void;
}) {
  const { t } = useTranslation();
  const [openColorFor, setOpenColorFor] = useState<string | null>(null);
  const resolved = useMemo(
    () => resolveTableSelectOptionColors(options, optionColors),
    [options, optionColors],
  );

  const commitDraft = () => {
    const next = appendSelectOptionsFromText(options, draft);
    if (next.length !== options.length) {
      onChange(next, optionColors);
    }
    onDraftChange("");
  };

  const setColor = (option: string, color: TableSelectColor) => {
    onChange(options, { ...optionColors, [option]: color });
    setOpenColorFor(null);
  };

  const moveOption = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= options.length) return;
    const next = [...options];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    onChange(next, optionColors);
  };

  const removeOption = (option: string) => {
    const nextOptions = options.filter((item) => item !== option);
    const nextColors = { ...optionColors };
    delete nextColors[option];
    onChange(nextOptions, nextColors);
    if (openColorFor === option) setOpenColorFor(null);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{t("structuredTable.selectOptions")}</span>
        <span>{options.length}/{OPTION_LIMIT}</span>
      </div>
      {options.length > 0 && (
        <div className="max-h-48 space-y-0.5 overflow-y-auto pr-0.5">
          {options.map((option, index) => {
            const color = resolved.get(option) ?? "gray";
            return (
              <div
                key={option}
                onDragOver={event => { if (event.dataTransfer.types.includes("application/x-table-option")) event.preventDefault(); }}
                onDrop={event => {
                  const source = options.indexOf(event.dataTransfer.getData("application/x-table-option"));
                  if (source < 0 || source === index) return;
                  event.preventDefault();
                  moveOption(source, index - source);
                }}
                className="group/opt flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-muted/60"
              >
                <span draggable className="cursor-grab text-muted-foreground active:cursor-grabbing"
                  onDragStart={event => event.dataTransfer.setData("application/x-table-option", option)}>
                  <GripVertical className="size-3.5" />
                </span>
                <Popover
                  open={openColorFor === option}
                  onOpenChange={(open) => setOpenColorFor(open ? option : null)}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("structuredTable.optionColor", { option })}
                      className="flex min-w-0 flex-1 items-center justify-between gap-1.5 rounded px-0.5 py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <SelectOptionBadge value={option} color={color} />
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground opacity-60 group-hover/opt:opacity-100" aria-hidden="true" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" side="right" className="w-40 p-1">
                    <div className="grid gap-0.5" role="listbox" aria-label={t("structuredTable.optionColor", { option })}>
                      {TABLE_SELECT_COLORS.map((candidate) => {
                        const tokens = SELECT_OPTION_THEME[candidate];
                        const active = candidate === color;
                        return (
                          <button
                            key={candidate}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => setColor(option, candidate)}
                            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-foreground hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                          >
                            <span className={`size-3 shrink-0 rounded-full ${tokens.dotClassName}`} aria-hidden="true" />
                            <span className="flex-1 text-left">{t(`structuredTable.optionColors.${candidate}`)}</span>
                            {active && <Check className="size-3.5 shrink-0 text-foreground" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </PopoverContent>
                </Popover>
                <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition-opacity md:opacity-0 md:group-hover/opt:opacity-100 md:group-focus-within/opt:opacity-100">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        disabled={index === 0}
                        aria-label={t("structuredTable.views.moveUp")}
                        onClick={() => moveOption(index, -1)}
                      >
                        <ChevronUp className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("structuredTable.views.moveUp")}</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6"
                        disabled={index === options.length - 1}
                        aria-label={t("structuredTable.views.moveDown")}
                        onClick={() => moveOption(index, 1)}
                      >
                        <ChevronDown className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("structuredTable.views.moveDown")}</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-6 text-muted-foreground hover:text-destructive"
                        aria-label={t("structuredTable.removeOption")}
                        onClick={() => removeOption(option)}
                      >
                        <X className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("structuredTable.removeOption")}</TooltipContent>
                  </Tooltip>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {options.length < OPTION_LIMIT && (
        <div className="flex items-center gap-1.5">
          <Input
            className="h-8 flex-1 text-xs"
            value={draft}
            placeholder={t("structuredTable.addOptionHint")}
            aria-label={t("structuredTable.addOption")}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Enter") {
                event.preventDefault();
                commitDraft();
              }
            }}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8 shrink-0"
                disabled={!draft.trim()}
                aria-label={t("structuredTable.addOption")}
                onClick={commitDraft}
              >
                <Plus className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("structuredTable.addOption")}</TooltipContent>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
