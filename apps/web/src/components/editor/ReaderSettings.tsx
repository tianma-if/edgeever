import { useRef, type CSSProperties } from "react";
import { Check, Minus, Plus, RotateCcw } from "lucide-react";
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
  container: HTMLDivElement | null;
};

export function ReaderSettings({ open, setOpen, value, onChange, container }: Props) {
  const { t } = useTranslation();
  const clickedOutside = useRef(false);
  const groups = [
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
  const papers = [["default", t("editor.readerPlain")], ["warm", t("editor.readerWarm")]] as const;
  const sizePercent = (value.fontSize - MIN_READER_SIZE) / (MAX_READER_SIZE - MIN_READER_SIZE) * 100;
  const sizeLabel = t("editor.readerFontSize");
  const setSize = (fontSize: number) => onChange({ ...value, fontSize });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <IconTooltip label={t("editor.readerTypography")} contentClassName={open ? "hidden" : undefined}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("editor.readerTypography")}>
            <span aria-hidden="true" className="font-serif text-[21px] leading-none tracking-tight">Aa</span>
          </Button>
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent portalled={false} align="end" sideOffset={8} aria-label={t("editor.readerTypography")}
        onOpenAutoFocus={() => { clickedOutside.current = false; }}
        onInteractOutside={() => { clickedOutside.current = true; }}
        onCloseAutoFocus={(event) => {
          // Return Space/PageDown to the text, without stealing an outside click.
          if (clickedOutside.current || !container) return;
          event.preventDefault();
          container.focus({ preventScroll: true });
        }}
        className="reader-panel reader-typesetting w-80 max-w-[calc(100vw-1.5rem)] space-y-4 overscroll-contain p-5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{t("editor.readerTypography")}</span>
          <Button variant="ghost" size="sm" className="h-8 px-1.5 text-muted-foreground"
            onClick={() => onChange(DEFAULT_READER_PREFERENCES)}>
            <RotateCcw className="size-3.5" />{t("editor.readerReset")}
          </Button>
        </div>
        <div role="group" aria-label={t("editor.readerPaper")} className="grid grid-cols-2 gap-2">
          {papers.map(([paper, label]) => (
            <button key={paper} type="button" data-swatch={paper} aria-pressed={paper === value.paper}
              className="flex min-h-12 items-center justify-between gap-1 rounded-xl px-3 text-[13px] font-medium wrap-anywhere motion-safe:transition-shadow"
              onClick={() => onChange({ ...value, paper })}>
              {label}
              <span className="grid size-4 shrink-0 place-items-center rounded-full border border-foreground/20">
                {paper === value.paper && <Check className="size-3" strokeWidth={2.5} />}
              </span>
            </button>
          ))}
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="text-muted-foreground">{sizeLabel}</span>
            <output className="font-medium tabular-nums">{value.fontSize} px</output>
          </div>
          <div className="flex items-center gap-3">
            <IconTooltip label={t("editor.readerSmaller")}>
              <Button variant="ghost" size="icon" className="rounded-full bg-foreground/5" aria-label={t("editor.readerSmaller")}
                disabled={value.fontSize <= MIN_READER_SIZE} onClick={() => setSize(value.fontSize - 1)}>
                <Minus className="size-4" />
              </Button>
            </IconTooltip>
            <input type="range" aria-label={sizeLabel} min={MIN_READER_SIZE} max={MAX_READER_SIZE} value={value.fontSize}
              className="h-9 min-w-0 flex-1 cursor-pointer accent-foreground"
              style={{ "--reader-size": `${sizePercent}%` } as CSSProperties}
              onChange={(event) => setSize(event.currentTarget.valueAsNumber)} />
            <IconTooltip label={t("editor.readerLarger")}>
              <Button variant="ghost" size="icon" className="rounded-full bg-foreground/5" aria-label={t("editor.readerLarger")}
                disabled={value.fontSize >= MAX_READER_SIZE} onClick={() => setSize(value.fontSize + 1)}>
                <Plus className="size-4" />
              </Button>
            </IconTooltip>
          </div>
        </div>
        {groups.map(({ key, label, options }) => (
          <div key={key} role="group" aria-label={label} className="grid grid-cols-[minmax(3.5rem,1fr)_minmax(0,3fr)] items-center gap-2">
            <span className="text-[13px] text-muted-foreground wrap-anywhere">{label}</span>
            <div className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-xl bg-foreground/5 p-1">
              {options.map(([option, text]) => (
                <button type="button" key={option} aria-pressed={value[key] === option}
                  className={cn(
                    "min-h-8 rounded-lg px-1 py-1 text-[13px] font-medium wrap-anywhere focus-visible:outline-2 motion-safe:transition-colors",
                    option === "serif" && "reader-serif",
                    value[key] === option ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => onChange({ ...value, [key]: option })}>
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
