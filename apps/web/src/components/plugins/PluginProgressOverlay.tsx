import { AlertCircle, CheckCircle2, LoaderCircle, ScrollText, X, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { ActivePluginProgress } from "@/lib/plugins/plugin-host";
import { cn } from "@/lib/utils";

const MAX_VISIBLE_PROGRESS_ITEMS = 3;

export const PluginProgressOverlay = ({
  items,
  onCancel,
  onDismiss,
  onOpenLogs,
}: {
  items: readonly ActivePluginProgress[];
  onCancel: (progressId: string) => void;
  onDismiss: (progressId: string) => void;
  onOpenLogs?: (pluginId: string) => void;
}) => {
  const { t } = useTranslation();

  if (items.length === 0) return null;

  const visibleItems = items.slice(-MAX_VISIBLE_PROGRESS_ITEMS);

  return (
    <div className="flex flex-col gap-2" aria-label={t("plugins.progress.regionLabel")}>
      {visibleItems.map((item) => {
        const isRunning = item.status === "running";
        const isFailed = item.status === "failed";
        const isSucceeded = item.status === "succeeded";
        const isCancelled = item.status === "cancelled";
        const determinate = item.percent !== null && Number.isFinite(item.percent);

        return (
          <div
            key={item.id}
            role={isFailed ? "alert" : "status"}
            aria-live={isFailed ? "assertive" : "polite"}
            className={cn(
              "w-[min(22rem,calc(100vw-2rem))] rounded-xl border bg-card p-3.5 shadow-xl",
              isFailed ? "border-rose-200" : "border-slate-200",
            )}
          >
            <div className="flex items-start gap-2.5">
              <span
                className={cn(
                  "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                  isFailed
                    ? "bg-rose-50 text-rose-600"
                    : "bg-slate-100 text-slate-700",
                )}
              >
                {isRunning ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : isFailed ? (
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                ) : isCancelled ? (
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-xs font-semibold text-slate-900">
                    {item.title}
                  </div>
                  {determinate ? (
                    <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-slate-500">
                      {item.percent}%
                    </span>
                  ) : null}
                </div>

                <div className="mt-0.5 truncate text-[11px] text-slate-500">
                  {isFailed
                    ? (item.errorMessage || t("plugins.progress.failed"))
                    : isSucceeded
                      ? (item.message || t("plugins.progress.succeeded"))
                      : isCancelled
                        ? t("plugins.progress.cancelled")
                        : item.cancelling
                          ? t("plugins.progress.cancelling")
                          : (item.message || t("plugins.progress.running", { plugin: item.pluginName }))}
                </div>

                {isRunning && determinate ? (
                  <div
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.percent ?? 0}
                    aria-label={item.title}
                  >
                    <div
                      className="h-full rounded-full bg-slate-700 transition-[width] duration-200 ease-out"
                      style={{ width: `${item.percent}%` }}
                    />
                  </div>
                ) : null}

                {(isRunning && item.cancellable) || (isFailed && onOpenLogs) ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {isRunning && item.cancellable ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs"
                        disabled={item.cancelling}
                        onClick={() => onCancel(item.id)}
                      >
                        {item.cancelling ? t("plugins.progress.cancelling") : t("common.cancel")}
                      </Button>
                    ) : null}
                    {isFailed && onOpenLogs ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1.5 px-2.5 text-xs"
                        onClick={() => {
                          onDismiss(item.id);
                          onOpenLogs(item.pluginId);
                        }}
                      >
                        <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("plugins.logs.viewLogs")}</span>
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {!isRunning ? (
                <button
                  type="button"
                  aria-label={t("common.close")}
                  onClick={() => onDismiss(item.id)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
};
