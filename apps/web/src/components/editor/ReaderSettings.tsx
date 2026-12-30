import { Minus, Plus, RotateCcw, Type } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DEFAULT_READER_PREFERENCES,
  MAX_READER_SIZE,
  MIN_READER_SIZE,
  type ReaderPreferences,
} from "@/lib/reader-preferences";
import { cn } from "@/lib/utils";
import { IconTooltip } from "./EditorPaneChrome";

type Props = {
  open: boolean;
  setOpen: (open: boolean) => void;
  value: ReaderPreferences;
  onChange: (value: ReaderPreferences) => void;
};

export function ReaderSettings({ open, setOpen, value, onChange }: Props) {
  const { t } = useTranslation();
  const groups = [
    {
      key: "paper",
      label: t("editor.readerPaper"),
      options: [["default", t("editor.readerPlain")], ["warm", t("editor.readerWarm")]],
    },
    {
      key: "font",
      label: t("editor.readerFont"),
      options: [["default", t("editor.readerStandard")], ["serif", t("editor.readerSerif")]],
    },
    {
      key: "width",
      label: t("editor.readerWidth"),
      options: [["narrow", t("editor.readerNarrow")], ["standard", t("editor.readerStandard")], ["wide", t("editor.readerWide")]],
    },
    {
      key: "spacing",
      label: t("editor.readerLineHeight"),
      options: [["compact", t("editor.readerCompact")], ["standard", t("editor.readerStandard")], ["relaxed", t("editor.readerRelaxed")]],
    },
  ] as const;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <IconTooltip label={t("editor.readerTypography")} contentClassName={open ? "hidden" : undefined}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("editor.readerTypography")}>
            <Type className="size-[18px]" />
          </Button>
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent portalled={false} align="end" sideOffset={10} aria-label={t("editor.readerTypography")}
        className="w-[21rem] max-w-[calc(100vw-1.5rem)] space-y-4 rounded-2xl p-4 text-sm shadow-panel motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{t("editor.readerTypography")}</span>
          <Button variant="ghost" size="sm" className="h-7 px-1.5 text-muted-foreground"
            onClick={() => onChange(DEFAULT_READER_PREFERENCES)}>
            <RotateCcw className="size-3" />{t("editor.readerReset")}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground wrap-anywhere">{t("editor.readerFontSize")}</span>
          <div className="flex w-48 shrink-0 items-center justify-between gap-1 rounded-lg border p-0.5">
            <IconTooltip label={t("editor.readerSmaller")}>
              <Button variant="ghost" size="icon-sm" aria-label={t("editor.readerSmaller")}
                disabled={value.fontSize <= MIN_READER_SIZE}
                onClick={() => onChange({ ...value, fontSize: value.fontSize - 1 })}>
                <Minus className="size-3.5" />
              </Button>
            </IconTooltip>
            <output className="min-w-14 text-center text-xs font-medium tabular-nums">{value.fontSize} px</output>
            <IconTooltip label={t("editor.readerLarger")}>
              <Button variant="ghost" size="icon-sm" aria-label={t("editor.readerLarger")}
                disabled={value.fontSize >= MAX_READER_SIZE}
                onClick={() => onChange({ ...value, fontSize: value.fontSize + 1 })}>
                <Plus className="size-3.5" />
              </Button>
            </IconTooltip>
          </div>
        </div>
        {groups.map(({ key, label, options }) => (
          <div key={key} role="group" aria-label={label} className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground wrap-anywhere">{label}</span>
            <div className="grid w-48 shrink-0 auto-cols-fr grid-flow-col gap-1 rounded-lg bg-muted p-1">
              {options.map(([option, text]) => (
                <button type="button" key={option} aria-pressed={value[key] === option}
                  className={cn(
                    "flex min-h-8 items-center justify-center gap-1.5 rounded-md px-1 text-xs font-medium wrap-anywhere focus-visible:outline-2 motion-safe:transition-colors",
                    option === "serif" && "font-serif",
                    value[key] === option ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => onChange({ ...value, [key]: option })}>
                  {key === "paper" && (
                    <span aria-hidden="true" className={cn("size-4 rounded-full border border-foreground/20",
                      option === "warm" ? "bg-amber-100" : "bg-card")} />
                  )}
                  {text}
                </button>
              ))}
            </div>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
