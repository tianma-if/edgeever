import { useState, useSyncExternalStore } from "react";
import { CalendarDays, Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Calendar } from "./calendar";
import { Button } from "./button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (day: Date) => `${String(day.getFullYear()).padStart(4, "0")}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
const parseDay = (value: string) => {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isFinite(parsed.getTime()) ? parsed : undefined;
};
const subscribeToCoarsePointer = (onChange: () => void) => {
  const query = window.matchMedia("(pointer: coarse)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const getCoarsePointer = () => window.matchMedia("(pointer: coarse)").matches;

export function DatePicker({ value, onChange, label, withTime, disabled, className, required, quietEmpty = false, min, invalid }: {
  value: string; onChange: (value: string) => void; label: string; withTime?: boolean;
  disabled?: boolean; className?: string; required?: boolean; quietEmpty?: boolean; min?: string; invalid?: boolean;
}) {
  const { t } = useTranslation();
  const coarsePointer = useSyncExternalStore(subscribeToCoarsePointer, getCoarsePointer, () => false);
  const [open, setOpen] = useState(false);
  const parsed = new Date(withTime ? value : `${value}T00:00:00`);
  const selected = Number.isFinite(parsed.getTime()) && (withTime || dayKey(parsed) === value) ? parsed : undefined;
  const minimumDate = min ? parseDay(min) : undefined;
  const [draft, setDraft] = useState<Date>();
  const [month, setMonth] = useState(() => new Date());
  const finish = (next: string) => {
    setOpen(false);
    if (next !== value) onChange(next);
  };
  const choose = (day: Date) => {
    if (minimumDate && day < minimumDate) return;
    if (!withTime) return finish(dayKey(day));
    const next = new Date(draft ?? day);
    next.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    setDraft(next);
    setMonth(next);
  };
  const display = selected && withTime ? `${dayKey(selected)} ${pad(selected.getHours())}:${pad(selected.getMinutes())}` : value;
  const selectableDate = selected && (!minimumDate || selected >= minimumDate) ? selected : undefined;
  const isQuietEmpty = quietEmpty && !value;
  return <Popover modal={coarsePointer} open={open} onOpenChange={next => {
    if (next) {
      const initial = new Date(selected ?? new Date());
      if (minimumDate && initial < minimumDate) initial.setTime(minimumDate.getTime());
      if (!selected) initial.setSeconds(0, 0);
      setMonth(initial);
      setDraft(withTime ? initial : selectableDate);
    }
    setOpen(next);
  }}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" disabled={disabled} aria-label={label} aria-invalid={invalid || undefined} data-value={value}
        className={cn("h-9 min-w-0 justify-start gap-1.5 px-2 font-normal tabular-nums", !value && "text-slate-400", className)}>
        {isQuietEmpty ? (
          <>
            {!open && (
              <span
                aria-hidden="true"
                className="text-slate-300 dark:text-slate-400/40 md:group-hover/cell:hidden md:group-focus-within/cell:hidden"
              >
                —
              </span>
            )}
            <span
              className={cn(
                "min-w-0 items-center gap-1.5 text-xs text-slate-400",
                open ? "inline-flex" : "inline-flex md:hidden md:group-hover/cell:inline-flex md:group-focus-within/cell:inline-flex",
              )}
            >
              <CalendarDays className="size-3.5 shrink-0 text-slate-400/80" aria-hidden="true" />
              <span className="truncate">{t("datePicker.choose")}</span>
            </span>
          </>
        ) : (
          <>
            <CalendarDays className="size-3.5 shrink-0 text-slate-400/80" aria-hidden="true" />
            <span className="truncate">{display || t("datePicker.choose")}</span>
          </>
        )}
      </Button>
    </PopoverTrigger>
    {required && <input type="text" className="sr-only" tabIndex={-1} aria-label={label} required value={value} onChange={() => {}} />}
    {open && <PopoverContent aria-label={label} className="w-72 max-w-[calc(100vw-1rem)]">
      <Calendar month={month} onMonthChange={setMonth} selected={draft} onSelect={choose} minimumDate={minimumDate} />
      {withTime && draft && <div className="flex items-center gap-2 border-t px-3 py-2">
        <Clock className="size-4 text-muted-foreground" />
        {(["hour", "minute"] as const).map(unit => <Select key={unit} value={pad(unit === "hour" ? draft.getHours() : draft.getMinutes())}
          onValueChange={value => {
            const next = new Date(draft);
            if (unit === "hour") next.setHours(Number(value));
            else next.setMinutes(Number(value));
            setDraft(next);
          }}>
          <SelectTrigger className="h-8 flex-1 tabular-nums" aria-label={t(`datePicker.${unit}`)}><SelectValue /></SelectTrigger>
          <SelectContent>{Array.from({ length: unit === "hour" ? 24 : 60 }, (_, i) => <SelectItem key={i} value={pad(i)}>{pad(i)}</SelectItem>)}</SelectContent>
        </Select>)}
      </div>}
      <div className="flex flex-wrap items-center justify-between border-t p-1">
        {[0, 1].map(offset => <Button key={offset} className="px-2" type="button" size="sm" variant="ghost" onClick={() => {
          const day = new Date();
          day.setDate(day.getDate() + offset);
          choose(day);
        }}>{offset ? t("datePicker.tomorrow") : t("structuredTable.views.today")}</Button>)}
        <Button type="button" size="sm" variant="ghost" className="px-2" onClick={() => finish("")}>{t("datePicker.clear")}</Button>
        {withTime && draft && <Button type="button" size="sm" onClick={() => finish(draft.toISOString())}>{t("structuredTable.views.apply")}</Button>}
      </div>
    </PopoverContent>}
  </Popover>;
}
