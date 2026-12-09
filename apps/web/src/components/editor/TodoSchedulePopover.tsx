import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bell, CalendarClock, X } from "lucide-react";
import {
  computeReminderValue,
  formatLocalDateString,
  formatTodoScheduleValue,
  parseTodoDateTime,
} from "@edgeever/shared/todo-reminders";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { resolveAnchoredFloatingPanelLayout } from "@/lib/floating-panel";

type RemindPreset = "none" | "at-due" | "15m" | "1h" | "1d" | "custom";

const PANEL_WIDTH = 312;

const inferInitialRemindPreset = (
  due: string | null,
  remind: string | null,
): { preset: RemindPreset; remindDate: string; remindTime: string } => {
  if (!remind) {
    return { preset: "none", remindDate: "", remindTime: "" };
  }
  const parsedRemind = parseTodoDateTime(remind, { defaultHour: 9, defaultMinute: 0, defaultSecond: 0, defaultMs: 0 });
  if (!parsedRemind) {
    return { preset: "none", remindDate: "", remindTime: "" };
  }
  const remindDate = parsedRemind.date;
  const remindTime = parsedRemind.time ?? "09:00";

  if (due) {
    if (computeReminderValue(due, 0) === `${remindDate} ${remindTime}`) {
      return { preset: "at-due", remindDate, remindTime };
    }
    if (computeReminderValue(due, 15) === `${remindDate} ${remindTime}`) {
      return { preset: "15m", remindDate, remindTime };
    }
    if (computeReminderValue(due, 60) === `${remindDate} ${remindTime}`) {
      return { preset: "1h", remindDate, remindTime };
    }
    if (computeReminderValue(due, 1440) === `${remindDate} ${remindTime}`) {
      return { preset: "1d", remindDate, remindTime };
    }
  }
  return { preset: "custom", remindDate, remindTime };
};

export const TodoSchedulePopover = ({
  anchorRect,
  initialDue,
  initialRemind,
  canEditRaw = false,
  onSave,
  onEditRaw,
  onClose,
}: {
  anchorRect: DOMRect;
  initialDue: string | null;
  initialRemind: string | null;
  canEditRaw?: boolean;
  onSave: (schedule: { due: string | null; remind: string | null }) => void;
  onEditRaw?: () => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement | null>(null);

  const parsedInitialDue = useMemo(
    () => (initialDue ? parseTodoDateTime(initialDue) : null),
    [initialDue],
  );
  const initialRemindState = useMemo(
    () => inferInitialRemindPreset(initialDue, initialRemind),
    [initialDue, initialRemind],
  );

  const [dueDate, setDueDate] = useState(() => parsedInitialDue?.date ?? formatLocalDateString(new Date()));
  const [dueTime, setDueTime] = useState(() => parsedInitialDue?.time ?? "");
  const [remindPreset, setRemindPreset] = useState<RemindPreset>(() => initialRemindState.preset);
  const [remindDate, setRemindDate] = useState(() => initialRemindState.remindDate || formatLocalDateString(new Date()));
  const [remindTime, setRemindTime] = useState(() => initialRemindState.remindTime || "09:00");

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest("[data-radix-popper-content-wrapper]")) return;
      onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const layout = useMemo(() => {
    const viewport = {
      width: typeof window === "undefined" ? 1024 : window.innerWidth,
      height: typeof window === "undefined" ? 768 : window.innerHeight,
    };
    const placeAbove = anchorRect.bottom + 320 > viewport.height && anchorRect.top > 320;
    return resolveAnchoredFloatingPanelLayout(
      {
        left: anchorRect.left,
        top: placeAbove ? anchorRect.top - 8 : anchorRect.bottom + 8,
        placement: placeAbove ? "above" : "below",
      },
      PANEL_WIDTH,
      viewport,
    );
  }, [anchorRect]);

  const applyQuickDueDays = (offsetDays: number) => {
    const target = new Date();
    target.setDate(target.getDate() + offsetDays);
    const nextDate = formatLocalDateString(target);
    setDueDate(nextDate);
    if (!remindDate) setRemindDate(nextDate);
  };

  const resolvedSchedule = useMemo(() => {
    const due = dueDate.trim() ? formatTodoScheduleValue(dueDate, dueTime) : null;
    let remind: string | null = null;
    if (remindPreset === "custom") {
      remind = remindDate.trim() ? formatTodoScheduleValue(remindDate, remindTime || "09:00") : null;
    } else if (remindPreset !== "none" && due) {
      const offsetMinutes =
        remindPreset === "at-due"
          ? 0
          : remindPreset === "15m"
            ? 15
            : remindPreset === "1h"
              ? 60
              : 1440;
      remind = computeReminderValue(due, offsetMinutes);
    }
    return { due, remind };
  }, [dueDate, dueTime, remindPreset, remindDate, remindTime]);

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t("todoReminders.popoverTitle")}
      style={{
        position: "fixed",
        left: `${layout.left}px`,
        top: layout.top !== undefined ? `${layout.top}px` : undefined,
        bottom: layout.bottom !== undefined ? `${layout.bottom}px` : undefined,
        maxHeight: `${layout.maxHeight}px`,
        width: `${PANEL_WIDTH}px`,
      }}
      className="z-50 overflow-y-auto rounded-xl border border-slate-200 bg-card p-3.5 text-slate-900 shadow-xl dark:border-slate-700 dark:text-slate-100"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <CalendarClock className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          <span>{t("todoReminders.popoverTitle")}</span>
        </div>
        <button
          type="button"
          aria-label={t("common.close")}
          onClick={onClose}
          className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mb-2.5 flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => applyQuickDueDays(0)}>
          {t("todoReminders.quickToday")}
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => applyQuickDueDays(1)}>
          {t("todoReminders.quickTomorrow")}
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => applyQuickDueDays(7)}>
          {t("todoReminders.quickNextWeek")}
        </Button>
      </div>

      <div className="space-y-2.5">
        <div className="grid grid-cols-[1fr_7.25rem] gap-2">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500" htmlFor="ee-todo-due-date">
              {t("todoReminders.dueDateLabel")}
            </label>
            <Input
              id="ee-todo-due-date"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500" htmlFor="ee-todo-due-time">
              {t("todoReminders.dueTimeLabel")}
            </label>
            <Input
              id="ee-todo-due-time"
              type="time"
              value={dueTime}
              onChange={(event) => {
                const nextTime = event.target.value;
                setDueTime(nextTime);
                if (nextTime && remindPreset === "none" && !initialRemind) {
                  setRemindPreset("at-due");
                }
              }}
              className="h-8 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-500">
            <Bell className="h-3 w-3" aria-hidden="true" />
            <span>{t("todoReminders.remindLabel")}</span>
          </label>
          <Select value={remindPreset} onValueChange={(value) => setRemindPreset(value as RemindPreset)}>
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t("todoReminders.remindPresetNone")}</SelectItem>
              <SelectItem value="at-due">{t("todoReminders.remindPresetAtDue")}</SelectItem>
              <SelectItem value="15m">{t("todoReminders.remindPreset15m")}</SelectItem>
              <SelectItem value="1h">{t("todoReminders.remindPreset1h")}</SelectItem>
              <SelectItem value="1d">{t("todoReminders.remindPreset1d")}</SelectItem>
              <SelectItem value="custom">{t("todoReminders.remindPresetCustom")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {remindPreset === "custom" && (
          <div className="grid grid-cols-[1fr_7.25rem] gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500" htmlFor="ee-todo-remind-date">
                {t("todoReminders.remindDateLabel")}
              </label>
              <Input
                id="ee-todo-remind-date"
                type="date"
                value={remindDate}
                onChange={(event) => setRemindDate(event.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500" htmlFor="ee-todo-remind-time">
                {t("todoReminders.remindTimeLabel")}
              </label>
              <Input
                id="ee-todo-remind-time"
                type="time"
                value={remindTime}
                onChange={(event) => setRemindTime(event.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>
        )}
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-slate-500 hover:text-rose-600"
            onClick={() => onSave({ due: null, remind: null })}
          >
            {t("todoReminders.clear")}
          </Button>
          {canEditRaw && onEditRaw && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-slate-500"
              onClick={onEditRaw}
            >
              {t("todoReminders.editRaw")}
            </Button>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant="solid"
          className="h-7 px-3 text-xs"
          onClick={() => onSave(resolvedSchedule)}
        >
          {t("todoReminders.save")}
        </Button>
      </div>
    </div>
  );
};
