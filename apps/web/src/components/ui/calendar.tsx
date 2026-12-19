import { DayPicker } from "react-day-picker";
import { de, enUS, es, fr, ja, pl, ptBR, ru, vi, zhCN, zhTW } from "react-day-picker/locale";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./button";
import { Input } from "./input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

const locales: Record<string, typeof enUS> = { zh: zhCN, "zh-TW": zhTW, ja, de, es, fr, pl, pt: ptBR, ru, vi };

export function Calendar({ month, selected, onMonthChange, onSelect, minimumDate }: {
  month: Date; selected?: Date; onMonthChange: (month: Date) => void; onSelect: (day: Date) => void; minimumDate?: Date;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const year = month.getFullYear();
  const index = month.getMonth();
  const move = (y: number, m: number) => {
    const next = new Date(month);
    next.setFullYear(y, m, 1);
    onMonthChange(next);
  };
  const formatter = new Intl.DateTimeFormat(language, { month: "short" });
  return <div className="space-y-2 p-2">
    <div className="flex items-center justify-between gap-1">
      <Button type="button" variant="ghost" size="icon" aria-label={t("structuredTable.views.previousMonth")} onClick={() => move(year, index - 1)}><ChevronLeft /></Button>
      <Input key={year} aria-label={t("datePicker.year")} type="number" className="h-8 w-20 text-center" defaultValue={year}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }}
        onBlur={event => {
          const y = event.target.valueAsNumber;
          if (Number.isInteger(y) && y >= 1 && y <= 9999) move(y, index);
          else event.target.value = String(year);
        }} />
      <Select value={String(index)} onValueChange={value => move(year, Number(value))}>
        <SelectTrigger aria-label={t("datePicker.month")} className="h-8 w-24"><SelectValue /></SelectTrigger>
        <SelectContent>{Array.from({ length: 12 }, (_, i) => <SelectItem key={i} value={String(i)}>{formatter.format(new Date(2000, i, 1))}</SelectItem>)}</SelectContent>
      </Select>
      <Button type="button" variant="ghost" size="icon" aria-label={t("structuredTable.views.nextMonth")} onClick={() => move(year, index + 1)}><ChevronRight /></Button>
    </div>
    <DayPicker mode="single" required hideNavigation showOutsideDays month={month} onMonthChange={onMonthChange}
      disabled={minimumDate ? { before: minimumDate } : undefined}
      locale={locales[language] ?? locales[language.split("-")[0]!] ?? enUS} selected={selected} onSelect={onSelect}
      classNames={{ month_caption: "sr-only", month_grid: "w-full table-fixed", weekday: "h-7 text-xs font-normal text-muted-foreground",
        day: "p-0 text-center", day_button: "size-9 rounded-md text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        today: "font-bold underline underline-offset-4", outside: "text-muted-foreground",
        selected: "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button:hover]:bg-primary" }} />
  </div>;
}
