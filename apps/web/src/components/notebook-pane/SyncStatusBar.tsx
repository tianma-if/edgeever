import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import * as m from "motion/react-m";
import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw } from "lucide-react";
import type { Notebook } from "@edgeever/shared";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatTransferBytes } from "@/lib/desktop-resources";
import type { StagedUploadProgress } from "@/lib/desktop-sync";
import { statusSettleMotion } from "@/lib/motion";
import type { SyncQueueSummary } from "@/lib/sync-queue";
import { cn } from "@/lib/utils";

const DesktopSyncIssuesDialog = lazy(() =>
  import("../DesktopSyncIssuesDialog").then((module) => ({ default: module.DesktopSyncIssuesDialog })),
);

const getSyncStatusLabel = (
  summary: SyncQueueSummary,
  isOnline: boolean,
  isSyncing: boolean,
  t: ReturnType<typeof useTranslation>["t"],
) => {
  if (!isOnline) {
    return summary.total > 0 ? t("notebookPane.sync.offlineWithPending", { count: summary.total }) : t("notebookPane.sync.offline");
  }

  if (isSyncing || summary.syncing > 0) {
    return t("notebookPane.sync.syncing");
  }

  if (summary.conflict > 0) {
    return t("notebookPane.sync.conflicts", { count: summary.conflict });
  }

  if (summary.error > 0) {
    return t("notebookPane.sync.retry", { count: summary.error });
  }

  if (summary.pending > 0) {
    return t("notebookPane.sync.pending", { count: summary.pending });
  }

  return t("notebookPane.sync.synced");
};

export const SyncStatusBar = ({
  summary,
  isOnline,
  isSyncing,
  onSyncNow,
  onDiscardConflicts,
  notebooks,
}: {
  summary: SyncQueueSummary;
  isOnline: boolean;
  isSyncing: boolean;
  onSyncNow: () => void;
  onDiscardConflicts: () => void;
  notebooks: Notebook[];
}) => {
  const { t } = useTranslation();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [stagedUpload, setStagedUpload] = useState<StagedUploadProgress | null>(null);
  const [confirmedFilename, setConfirmedFilename] = useState<string | null>(null);

  useEffect(() => {
    let confirmedTimer: number | null = null;
    const handleProgress = (event: Event) => {
      const detail = (event as CustomEvent<StagedUploadProgress | null>).detail ?? null;
      if (!detail) {
        setStagedUpload(null);
        return;
      }
      if (detail.phase === "confirmed") {
        setStagedUpload(null);
        setConfirmedFilename(detail.filename);
        if (confirmedTimer !== null) window.clearTimeout(confirmedTimer);
        confirmedTimer = window.setTimeout(() => {
          setConfirmedFilename(null);
        }, 4000);
        return;
      }
      if (detail.phase === "error") {
        setStagedUpload(null);
        return;
      }
      setConfirmedFilename(null);
      setStagedUpload(detail);
    };
    window.addEventListener("edgeever:staged-upload-progress", handleProgress);
    return () => {
      window.removeEventListener("edgeever:staged-upload-progress", handleProgress);
      if (confirmedTimer !== null) window.clearTimeout(confirmedTimer);
    };
  }, []);

  const hasQueuedWork = summary.total > 0;
  const isPassiveSynced = isOnline && summary.conflict === 0 && !hasQueuedWork && !isSyncing && !stagedUpload && !confirmedFilename;
  const baseLabel = getSyncStatusLabel(summary, isOnline, isSyncing, t);
  const label = stagedUpload?.phase === "uploading" && stagedUpload.totalBytes > 0
    ? t("notebookPane.sync.uploadingProgress", {
        uploaded: formatTransferBytes(stagedUpload.uploadedBytes),
        total: formatTransferBytes(stagedUpload.totalBytes),
        percent: Math.min(100, Math.round((stagedUpload.uploadedBytes / stagedUpload.totalBytes) * 100)),
      })
    : stagedUpload?.phase === "completing"
      ? t("notebookPane.sync.confirmingUpload")
      : confirmedFilename && isOnline && !hasQueuedWork && !isSyncing
        ? t("notebookPane.sync.uploadConfirmed", { filename: confirmedFilename })
        : baseLabel;
  const statusClassName = !isOnline
    ? "h-7 border-slate-200 bg-slate-50 px-2.5 text-slate-600"
    : summary.conflict > 0
      ? "h-7 border-amber-200 bg-amber-50 px-2.5 text-amber-800"
      : confirmedFilename && !hasQueuedWork && !isSyncing
        ? "h-7 border-emerald-200 bg-emerald-50 px-2.5 text-emerald-700"
        : hasQueuedWork || isSyncing || Boolean(stagedUpload)
          ? "h-7 border-slate-200 bg-slate-50 px-2.5 text-slate-700"
          : "h-6 border-transparent bg-transparent px-1.5 text-slate-500";

  return (
    <div
      className={cn("flex items-center gap-1.5 rounded-md border transition-all duration-200", statusClassName)}
      role="status"
      aria-live="polite"
    >
      <m.span
        key={label}
        className="flex h-3.5 w-3.5 shrink-0 items-center justify-center"
        aria-hidden="true"
        {...statusSettleMotion}
      >
        {!isOnline ? (
          <CloudOff className="h-3.5 w-3.5" />
        ) : summary.conflict > 0 ? (
          <AlertTriangle className="h-3.5 w-3.5" />
        ) : hasQueuedWork || isSyncing ? (
          <RefreshCw className={cn("h-3.5 w-3.5", isSyncing && "animate-spin")} />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5" />
        )}
      </m.span>
      <button
        className={cn(
          "min-w-0 flex-1 truncate rounded-sm text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15",
          isPassiveSynced && "hover:text-slate-800"
        )}
        type="button"
        onClick={() => setDetailsOpen(true)}
      >
        {label}
      </button>
      {summary.conflict > 0 && (
        <button
          className="shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold leading-none text-amber-800 transition-colors hover:bg-card/70 disabled:opacity-50"
          type="button"
          disabled={!isOnline || isSyncing}
          onClick={onDiscardConflicts}
        >
          {t("notebookPane.sync.discardConflicts")}
        </button>
      )}
      {hasQueuedWork && (
        <TooltipProvider delayDuration={0}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-card/70 disabled:opacity-50 transition-colors"
                type="button"
                aria-label={t("notebookPane.syncNow")}
                disabled={!isOnline || isSyncing}
                onClick={onSyncNow}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{t("notebookPane.syncNow")}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {detailsOpen && (
        <Suspense fallback={null}>
          <DesktopSyncIssuesDialog
            open={detailsOpen}
            onOpenChange={setDetailsOpen}
            notebooks={notebooks}
            onSyncNow={onSyncNow}
          />
        </Suspense>
      )}
    </div>
  );
};
