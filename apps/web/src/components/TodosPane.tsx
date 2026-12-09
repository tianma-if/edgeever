import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bell, CalendarClock, CheckSquare, ChevronLeft, ExternalLink, ListTodo } from "lucide-react";
import {
  classifyTodoStatus,
  compareTodoItems,
  type TodoItemRecord,
  type TodoScheduleStatus,
} from "@edgeever/shared/todo-reminders";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { Checkbox } from "@/components/ui/checkbox";
import { ExecutionCenterButton } from "@/components/execution/ExecutionCenterButton";
import { cn } from "@/lib/utils";
import { WORKSPACE_PAGE_TITLE_CLASSNAME } from "@/lib/workspace-ui";

type TodoFilterTab = "pending" | "today" | "overdue" | "completed" | "all";

const STATUS_BADGE_STYLES: Record<TodoScheduleStatus, string> = {
  overdue: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300",
  today: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300",
  upcoming: "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300",
  unscheduled: "border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400",
  completed: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
};

export const TodosPane = ({
  items,
  loading = false,
  notebookNames,
  browserNotificationPermission,
  onRequestBrowserNotifications,
  onToggleTodo,
  onOpenMemo,
  onClose,
  onOpenExecutionCenter,
}: {
  items: TodoItemRecord[];
  loading?: boolean;
  notebookNames: Map<string, string>;
  browserNotificationPermission?: NotificationPermission | null;
  onRequestBrowserNotifications?: () => void;
  onToggleTodo: (item: TodoItemRecord) => Promise<void>;
  onOpenMemo: (memoId: string, notebookId: string) => void;
  onClose: () => void;
  onOpenExecutionCenter: () => void;
}) => {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<TodoFilterTab>("pending");
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const nowMs = Date.now();

  const { sorted, counts } = useMemo(() => {
    const nextCounts = { pending: 0, today: 0, overdue: 0, completed: 0, all: items.length };
    const decorated = items.map((item) => {
      const status = classifyTodoStatus(item, nowMs);
      if (status === "completed") nextCounts.completed += 1;
      else nextCounts.pending += 1;
      if (status === "today") nextCounts.today += 1;
      if (status === "overdue") nextCounts.overdue += 1;
      return { item, status };
    });

    decorated.sort((a, b) => compareTodoItems(a.item, b.item, nowMs));
    return { sorted: decorated, counts: nextCounts };
  }, [items, nowMs]);

  const visible = useMemo(() => {
    return sorted.filter(({ status }) => {
      if (filter === "pending") return status !== "completed";
      if (filter === "today") return status === "today";
      if (filter === "overdue") return status === "overdue";
      if (filter === "completed") return status === "completed";
      return true;
    });
  }, [filter, sorted]);

  const statusLabel = (status: TodoScheduleStatus) => {
    if (status === "overdue") return t("todoReminders.statusOverdue");
    if (status === "today") return t("todoReminders.statusToday");
    if (status === "upcoming") return t("todoReminders.statusUpcoming");
    if (status === "completed") return t("todoReminders.statusCompleted");
    return t("todoReminders.statusUnscheduled");
  };

  const tabs: Array<{ id: TodoFilterTab; label: string; count: number }> = [
    { id: "pending", label: t("todoReminders.filterPending"), count: counts.pending },
    { id: "today", label: t("todoReminders.filterToday"), count: counts.today },
    { id: "overdue", label: t("todoReminders.filterOverdue"), count: counts.overdue },
    { id: "completed", label: t("todoReminders.filterCompleted"), count: counts.completed },
    { id: "all", label: t("todoReminders.filterAll"), count: counts.all },
  ];

  const handleToggle = async (item: TodoItemRecord) => {
    if (togglingKey) return;
    setTogglingKey(item.todoKey);
    setToggleError(null);
    try {
      await onToggleTodo(item);
    } catch {
      setToggleError(t("todoReminders.toggleFailed"));
    } finally {
      setTogglingKey(null);
    }
  };

  const isDesktop = typeof window !== "undefined" && Boolean(window.edgeeverDesktop?.isAvailable);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-card">
      <header className="flex h-[calc(4rem+env(safe-area-inset-top))] shrink-0 items-end justify-between border-b border-slate-200 px-6 pb-3 pt-[env(safe-area-inset-top)] lg:h-16 lg:items-center lg:pb-0 lg:pt-0 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-3">
          <ButtonTooltip title={t("common.back")}>
            <Button size="icon" variant="ghost" aria-label={t("common.back")} onClick={onClose} className="h-9 w-9 rounded-lg hover:bg-slate-100">
              <ChevronLeft className="h-5 w-5 text-slate-500" />
            </Button>
          </ButtonTooltip>
          <div className="min-w-0">
            <h1 className={`flex items-center gap-2 ${WORKSPACE_PAGE_TITLE_CLASSNAME}`}>
              <CheckSquare className="h-4 w-4 text-slate-900 dark:text-slate-100" />
              {t("todoReminders.pageTitle")}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {t("todoReminders.subtitle", { pending: counts.pending, overdue: counts.overdue })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!isDesktop && browserNotificationPermission === "default" && onRequestBrowserNotifications && (
            <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={onRequestBrowserNotifications}>
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("todoReminders.enableBrowserNotifications")}</span>
            </Button>
          )}
          <ExecutionCenterButton onClick={onOpenExecutionCenter} />
        </div>
      </header>

      <div className="shrink-0 border-b border-slate-100 px-4 py-2.5 lg:px-6 dark:border-slate-800">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t("todoReminders.pageTitle")}>
            {tabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                    active
                      ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                      : "border-slate-200 bg-card text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800",
                  )}
                >
                  <span>{tab.label}</span>
                  <span className={cn("text-[11px]", active ? "opacity-80" : "text-slate-400")}>{tab.count}</span>
                </button>
              );
            })}
          </div>
          {isDesktop && (
            <span className="text-[11px] text-slate-400">{t("todoReminders.desktopTrayHint")}</span>
          )}
        </div>
      </div>

      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-6 lg:py-6">
        <div className="mx-auto w-full max-w-3xl">
          {toggleError && (
            <div role="alert" className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {toggleError}
            </div>
          )}

          {loading && items.length === 0 ? (
            <div className="px-2 py-8 text-center text-xs leading-5 text-slate-500">{t("todoReminders.loading")}</div>
          ) : visible.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center dark:border-slate-700">
              <ListTodo className="mx-auto mb-2.5 h-6 w-6 text-slate-400" aria-hidden="true" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">{t("todoReminders.emptyTitle")}</div>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-5 text-slate-500">{t("todoReminders.emptyHint")}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {visible.map(({ item, status }) => {
                const isToggling = togglingKey === item.todoKey;
                const notebookLabel = notebookNames.get(item.notebookId);
                return (
                  <div
                    key={item.todoKey}
                    className="flex items-start gap-3 rounded-lg border border-slate-200 bg-card px-3.5 py-2.5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700"
                  >
                    <div className="pt-0.5">
                      <Checkbox
                        checked={item.checked}
                        disabled={isToggling}
                        aria-label={item.cleanText || t("todoReminders.untitledNote")}
                        onCheckedChange={() => void handleToggle(item)}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenMemo(item.memoId, item.notebookId)}
                        className={cn(
                          "block w-full text-left text-sm font-medium leading-5 text-slate-900 transition-colors hover:text-emerald-700 focus-visible:outline-none dark:text-slate-100 dark:hover:text-emerald-400",
                          item.checked && "text-slate-400 line-through dark:text-slate-500",
                        )}
                      >
                        {item.cleanText || t("todoReminders.untitledNote")}
                      </button>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 font-medium", STATUS_BADGE_STYLES[status])}>
                          {statusLabel(status)}
                        </span>
                        {item.due && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                            <CalendarClock className="h-3 w-3" aria-hidden="true" />
                            <span>{t("todoReminders.duePrefix")} {item.due.raw}</span>
                          </span>
                        )}
                        {item.remind && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <Bell className="h-3 w-3" aria-hidden="true" />
                            <span>{t("todoReminders.remindPrefix")} {item.remind.raw}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenMemo(item.memoId, item.notebookId)}
                          className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        >
                          <span className="max-w-[12rem] truncate">
                            {item.memoTitle?.trim() || t("todoReminders.untitledNote")}
                          </span>
                          {notebookLabel ? <span className="opacity-70">· {notebookLabel}</span> : null}
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
