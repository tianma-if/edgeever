import { Bell, Info, RefreshCw, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PluginProgressOverlay } from "@/components/plugins/PluginProgressOverlay";
import type { Pane } from "@/lib/app-helpers";
import type { useWorkspacePluginHost } from "@/hooks/useWorkspacePluginHost";
import { cn } from "@/lib/utils";

type WorkspacePluginOverlayHandle = Pick<
  ReturnType<typeof useWorkspacePluginHost>,
  | "activePluginNotification"
  | "setActivePluginNotification"
  | "pluginNotices"
  | "dismissPluginNotice"
  | "activePluginProgress"
  | "pluginHost"
>;

type WorkspaceStatusOverlaysProps = {
  sharedFileImportsInProgress: number;
  wechatImportOverlayActive: boolean;
  visibleActivePane: Pane;
  plugin: WorkspacePluginOverlayHandle;
  onOpenPluginLogs?: (pluginId: string) => void;
  pullToRefreshVisible: boolean;
  pullToRefreshDistance: number;
  isPullRefreshing: boolean;
  pullToRefreshReady: boolean;
  pullToRefreshLabel: string;
};

export const WorkspaceStatusOverlays = ({
  sharedFileImportsInProgress,
  wechatImportOverlayActive,
  visibleActivePane,
  plugin,
  onOpenPluginLogs,
  pullToRefreshVisible,
  pullToRefreshDistance,
  isPullRefreshing,
  pullToRefreshReady,
  pullToRefreshLabel,
}: WorkspaceStatusOverlaysProps) => {
  const { t } = useTranslation();
  const {
    activePluginNotification,
    activePluginProgress,
    dismissPluginNotice,
    pluginHost,
    pluginNotices,
    setActivePluginNotification,
  } = plugin;
  const onDismissPluginNotification = () => setActivePluginNotification(null);

  return (
    <>
      {(sharedFileImportsInProgress > 0 || (wechatImportOverlayActive && visibleActivePane !== "editor")) && (
        <div
          className={cn(
            "pointer-events-none fixed inset-x-0 top-3 z-50 flex justify-center",
            sharedFileImportsInProgress === 0 && "lg:hidden",
          )}
          role="status"
          aria-live="polite"
        >
          <div className="rounded-full border border-slate-200 bg-card px-4 py-2 text-sm font-medium text-slate-700 shadow-lg">
            {sharedFileImportsInProgress > 0 ? t("memoList.importSharedFileInProgress") : t("memoList.importWeChatInProgress")}
          </div>
        </div>
      )}
      {(activePluginProgress.length > 0 || pluginNotices.length > 0 || activePluginNotification) && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2">
          <PluginProgressOverlay
            items={activePluginProgress}
            onCancel={(progressId) => { pluginHost.cancelProgress(progressId); }}
            onDismiss={(progressId) => { pluginHost.dismissProgress(progressId); }}
            onOpenLogs={onOpenPluginLogs}
          />
          {pluginNotices.map((notice) => (
            <div
              key={notice.id}
              className="w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-card p-3.5 shadow-xl"
              role="status"
              aria-live="polite"
            >
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700">
                  <Info className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900">
                    {t("plugins.noticeTitle")}
                  </div>
                  <div className="mt-0.5 break-words text-xs leading-5 text-slate-700">
                    {notice.message}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={t("common.close")}
                  onClick={() => dismissPluginNotice(notice.id)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
          {activePluginNotification && (
            <div className="w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-emerald-200 bg-card p-3.5 shadow-xl" role="status" aria-live="polite">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <Bell className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900">
                    {activePluginNotification.input.title}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-700">
                    {activePluginNotification.input.body}
                  </div>
                  {activePluginNotification.input.subtitle && (
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {activePluginNotification.input.subtitle}
                    </div>
                  )}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {(activePluginNotification.input.actions ?? []).map((action) => (
                      <Button
                        key={action.id}
                        type="button"
                        size="sm"
                        variant={action.variant === "primary" ? "solid" : action.variant === "ghost" ? "ghost" : "outline"}
                        className="h-7 px-2.5 text-xs"
                        onClick={() => {
                          const current = activePluginNotification.input;
                          onDismissPluginNotification();
                          void Promise.resolve(current.onAction?.(action.id)).catch((error) => {
                            console.error("Plugin notification action failed", error);
                          });
                        }}
                      >
                        {action.label}
                      </Button>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-slate-500"
                      onClick={onDismissPluginNotification}
                    >
                      {t("common.close")}
                    </Button>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={t("common.close")}
                  onClick={onDismissPluginNotification}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {pullToRefreshVisible && (
        <div
          className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex justify-center lg:hidden"
          style={{ transform: `translateY(${Math.max(0, pullToRefreshDistance - 24)}px)` }}
          aria-hidden="true"
        >
          <div className="inline-flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-card/95 px-3 text-xs font-semibold text-slate-600 shadow-[0_10px_28px_rgba(15,23,42,0.12)] backdrop-blur">
            <RefreshCw className={cn("h-4 w-4 text-slate-500", (isPullRefreshing || pullToRefreshReady) && "animate-spin")} />
            <span>{pullToRefreshLabel}</span>
          </div>
        </div>
      )}
    </>
  );
};
