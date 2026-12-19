import { useCallback, useEffect, useRef, useState } from "react";
import type {
  PluginWorkbenchWidgetAction,
  PluginWorkbenchWidgetSize,
  PluginWorkbenchWidgetView,
} from "@edgeever/plugin-api";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { EdgeEverPluginHost, RegisteredPluginWorkbenchWidget } from "@/lib/plugins/plugin-host";
import { cn } from "@/lib/utils";
import { WorkbenchWidgetShell } from "./WorkbenchWidgetShell";

const DeclarativeWidgetContent = ({
  view,
  onOpenNote,
  onAction,
}: {
  view: PluginWorkbenchWidgetView;
  onOpenNote: (noteId: string) => void;
  onAction: (actionId: string, itemId?: string) => void;
}) => {
  if (view.empty) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center">
        <div className="text-xs font-medium text-slate-700">{view.empty.title}</div>
        {view.empty.description ? (
          <p className="mt-1 text-xs text-slate-500">{view.empty.description}</p>
        ) : null}
        {view.empty.action ? (
          <Button
            type="button"
            size="sm"
            variant={view.empty.action.variant === "primary" ? "solid" : "outline"}
            disabled={view.empty.action.disabled}
            className="mt-3 h-7 text-xs"
            onClick={() => onAction(view.empty!.action!.id)}
          >
            {view.empty.action.label}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {view.summary ? (
        <p className="text-xs leading-5 text-slate-600">{view.summary}</p>
      ) : null}

      {view.stats?.length ? (
        <div className={cn("grid gap-2", view.stats.length >= 3 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2")}>
          {view.stats.map((stat, index) => (
            <div key={`${stat.label}-${index}`} className="rounded-xl bg-slate-50/90 px-3 py-2.5">
              <div className="truncate text-[11px] text-slate-500">{stat.label}</div>
              <div className="mt-0.5 truncate text-lg font-semibold tracking-tight text-slate-900">{stat.value}</div>
              {stat.hint ? <div className="truncate text-[11px] text-slate-400">{stat.hint}</div> : null}
            </div>
          ))}
        </div>
      ) : null}

      {view.progress?.length ? (
        <div className="space-y-2">
          {view.progress.map((bar, index) => {
            const max = bar.max && bar.max > 0 ? bar.max : 100;
            const percent = Math.max(0, Math.min(100, Math.round((bar.value / max) * 100)));
            return (
              <div key={`${bar.label}-${index}`} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-slate-700">{bar.label}</span>
                  <span className="shrink-0 text-[11px] text-slate-500">{bar.hint ?? `${percent}%`}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-slate-700 transition-all duration-200"
                    style={{ width: `${percent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {view.items?.length ? (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
          {view.items.map((item) => {
            const interactive = Boolean(item.noteId || item.actionId);
            const inner = (
              <>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-slate-900">{item.title}</div>
                  {item.subtitle ? <div className="truncate text-[11px] text-slate-500">{item.subtitle}</div> : null}
                </div>
                {item.meta ? (
                  <span className="shrink-0 text-[11px] text-slate-400">{item.meta}</span>
                ) : null}
              </>
            );
            return (
              <li key={item.id}>
                {interactive ? (
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                    onClick={() => {
                      if (item.actionId) onAction(item.actionId, item.id);
                      else if (item.noteId) onOpenNote(item.noteId);
                    }}
                  >
                    {inner}
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-3 px-3 py-2">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}

      {view.actions?.length ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {view.actions.map((action) => (
            <Button
              key={action.id}
              type="button"
              size="sm"
              variant={action.variant === "primary" ? "solid" : action.variant === "ghost" ? "ghost" : "outline"}
              disabled={action.disabled}
              className="h-7 text-xs"
              onClick={() => onAction(action.id)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export interface WorkbenchPluginWidgetProps {
  host: EdgeEverPluginHost;
  widget: RegisteredPluginWorkbenchWidget;
  pluginName: string;
  size: PluginWorkbenchWidgetSize;
  globalRefreshTick: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onOpenNote: (noteId: string) => void;
  onChangeSize: (size: PluginWorkbenchWidgetSize) => void;
  onMove: (direction: "up" | "down") => void;
  onHide: () => void;
}

export const WorkbenchPluginWidget = ({
  host,
  widget,
  pluginName,
  size,
  globalRefreshTick,
  canMoveUp,
  canMoveDown,
  onOpenNote,
  onChangeSize,
  onMove,
  onHide,
}: WorkbenchPluginWidgetProps) => {
  const { t } = useTranslation();
  const [localTick, setLocalTick] = useState(0);
  const [loading, setLoading] = useState(widget.mode === "declarative");
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<PluginWorkbenchWidgetView | null>(null);
  const [customHeaderActions, setCustomHeaderActions] = useState<PluginWorkbenchWidgetAction[]>([]);
  const customHeaderActionHandlerRef = useRef<((actionId: string) => void) | undefined>(undefined);
  const [mountContainer, setMountContainer] = useState<HTMLDivElement | null>(null);

  const combinedTick = globalRefreshTick + localTick;
  const triggerRefresh = useCallback(() => setLocalTick((tick) => tick + 1), []);

  useEffect(() => {
    if (!widget.refreshEvents.length) return;
    const watched = new Set(widget.refreshEvents);
    let timer: number | null = null;
    const unsubscribe = host.subscribePluginEvents((event) => {
      if (!watched.has(event)) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        triggerRefresh();
      }, 250);
    });
    return () => {
      unsubscribe();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [host, triggerRefresh, widget.refreshEvents]);

  useEffect(() => {
    if (widget.mode !== "declarative") return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void host.renderWorkbenchWidget(widget.pluginId, widget.id, { size, signal: controller.signal })
      .then((nextView) => {
        if (controller.signal.aborted) return;
        setView(nextView);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [combinedTick, host, size, widget.id, widget.mode, widget.pluginId]);

  useEffect(() => {
    if (widget.mode !== "custom" || !mountContainer) return;
    const controller = new AbortController();
    let disposeWidget: (() => void) | null = null;
    setError(null);
    setCustomHeaderActions([]);
    customHeaderActionHandlerRef.current = undefined;
    mountContainer.replaceChildren();

    void host.mountWorkbenchWidget(widget.pluginId, widget.id, mountContainer, {
      size,
      signal: controller.signal,
      onHeaderActions: (actions, onAction) => {
        if (controller.signal.aborted) return;
        setCustomHeaderActions(actions);
        customHeaderActionHandlerRef.current = onAction;
      },
      onRequestRefresh: () => {
        if (!controller.signal.aborted) triggerRefresh();
      },
    }).then((dispose) => {
      if (controller.signal.aborted) dispose();
      else disposeWidget = dispose;
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : String(err));
      }
    });

    return () => {
      controller.abort();
      disposeWidget?.();
      mountContainer.replaceChildren();
    };
  }, [combinedTick, host, mountContainer, size, triggerRefresh, widget.id, widget.mode, widget.pluginId]);

  const handleDeclarativeAction = useCallback((actionId: string, itemId?: string) => {
    void host.runWorkbenchWidgetAction(widget.pluginId, widget.id, actionId, itemId)
      .then(() => triggerRefresh())
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
      });
  }, [host, triggerRefresh, widget.id, widget.pluginId]);

  return (
    <WorkbenchWidgetShell
      title={widget.title}
      description={widget.description}
      sourceLabel={pluginName}
      icon={widget.icon}
      chrome={widget.chrome}
      size={size}
      allowedSizes={widget.allowedSizes}
      canMoveUp={canMoveUp}
      canMoveDown={canMoveDown}
      headerActions={widget.mode === "custom" ? customHeaderActions : undefined}
      onHeaderAction={(actionId) => customHeaderActionHandlerRef.current?.(actionId)}
      onRefresh={triggerRefresh}
      refreshing={loading}
      onChangeSize={onChangeSize}
      onMove={onMove}
      onHide={onHide}
      resetKey={combinedTick}
    >
      {error ? (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      ) : widget.mode === "declarative" ? (
        loading && !view ? (
          <div className="flex h-24 items-center justify-center text-xs text-slate-400" role="status">
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            {t("workbench.loading")}
          </div>
        ) : (
          <DeclarativeWidgetContent
            view={view ?? {}}
            onOpenNote={onOpenNote}
            onAction={handleDeclarativeAction}
          />
        )
      ) : (
        <div ref={setMountContainer} className="min-h-24 text-sm text-slate-700" />
      )}
    </WorkbenchWidgetShell>
  );
};
