import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Link2, LoaderCircle, NotebookText, Paperclip, RotateCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type {
  ResolvedNoteProse,
  ShareManagementAssetSelection,
  ShareManagementKind,
  ShareManagementRecord,
  ShareManagementResponse,
  ShareManagementSearchHit,
} from "@edgeever/shared";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ShareManagementDetailDialog } from "./ShareManagementDetailDialog";
import { ShareManagementFolderSelectionDialog } from "./ShareManagementFolderSelectionDialog";
import { ShareManagementPreviewDialog } from "./ShareManagementPreviewDialog";
import { ShareManagementSection } from "./ShareManagementSection";
import { ShareManagementTransferDialog } from "./ShareManagementTransferDialog";
import {
  downloadShareManagementRecords,
  downloadShareManagementAssetResource,
  downloadShareManagementAssetSelection,
  transferShareManagementRecords,
} from "./share-management-actions";
import { SHARE_KIND_LABEL, SHARE_METHOD_LABEL, shareRecordContentId } from "./share-management-utils";
import "./share-management.css";

type Direction = "outgoing" | "incoming";

const SECTION_KEYS = {
  note: "notes",
  notebook: "notebooks",
  asset: "assets",
} as const;

const KindHeadingIcon = ({ kind }: { kind: ShareManagementKind }) => {
  if (kind === "note") return <FileText className="h-4 w-4" />;
  if (kind === "notebook") return <NotebookText className="h-4 w-4" />;
  return <Paperclip className="h-4 w-4" />;
};

export const ShareManagementCard = ({
  userId,
  noteProse,
  assetListOnly = false,
}: {
  userId: string | null;
  noteProse: ResolvedNoteProse;
  assetListOnly?: boolean;
}) => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [assetQueries, setAssetQueries] = useState<Record<Direction, string>>({ outgoing: "", incoming: "" });
  const [debouncedAssetQueries, setDebouncedAssetQueries] = useState<Record<Direction, string>>({ outgoing: "", incoming: "" });
  const [manualDirection, setManualDirection] = useState<Direction | null>(null);
  const direction: Direction = assetListOnly
    ? "incoming"
    : manualDirection ?? (searchParams.get("view") === "received" ? "incoming" : "outgoing");
  const activeAssetQuery = debouncedAssetQueries[direction];
  const query = useQuery({
    queryKey: ["share-management", userId, direction, activeAssetQuery],
    queryFn: () => api.getShareManagement({ q: activeAssetQuery || undefined }),
    enabled: Boolean(userId),
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnMount: "always",
  });
  const [managedRecord, setManagedRecord] = useState<ShareManagementRecord | null>(null);
  const [previewRecord, setPreviewRecord] = useState<ShareManagementRecord | null>(null);
  const [previewHit, setPreviewHit] = useState<ShareManagementSearchHit | null>(null);
  const [pendingTransfer, setPendingTransfer] = useState<ShareManagementRecord[]>([]);
  const [pendingTransferSelections, setPendingTransferSelections] = useState<Record<string, ShareManagementAssetSelection>>({});
  const [folderSelectionRecord, setFolderSelectionRecord] = useState<ShareManagementRecord | null>(null);
  const [pendingDeleteRecords, setPendingDeleteRecords] = useState<ShareManagementRecord[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string; tone: "success" | "error" } | null>(null);

  const data = query.data;
  const outgoingCount = data
    ? data.outgoing.notes.totalCount + data.outgoing.notebooks.totalCount + data.outgoing.assets.totalCount
    : 0;
  const incomingCount = data
    ? data.incoming.notes.totalCount + data.incoming.notebooks.totalCount + data.incoming.assets.totalCount
    : 0;

  const feedback = (message: string, tone: "success" | "error" = "success") => {
    const id = Date.now();
    setToast({ id, message, tone });
    window.setTimeout(() => {
      setToast((current) => current?.id === id ? null : current);
    }, 2800);
  };
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["share-management"] });
  };
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedAssetQueries((current) => current[direction] === assetQueries[direction]
        ? current
        : { ...current, [direction]: assetQueries[direction] });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [assetQueries, direction]);
  const activateDirection = (next: Direction) => {
    setManualDirection(next);
    setAssetQueries((current) => ({ ...current, [next]: "" }));
    setDebouncedAssetQueries((current) => ({ ...current, [next]: "" }));
    const params = new URLSearchParams(searchParams);
    params.set("tab", "sharing");
    params.set("view", next === "incoming" ? "received" : "outgoing");
    setSearchParams(params, { replace: true });
  };
  const cancelShares = async (records: ShareManagementRecord[]) => {
    try {
      for (const record of records) {
        await api.cancelShareManagement(record.method, record.kind, shareRecordContentId(record));
      }
      await refresh();
      feedback(records.length === 1 ? `已取消分享：${records[0]?.title}` : `已取消 ${records.length} 项分享`);
    } catch {
      feedback("取消分享失败", "error");
      throw new Error("cancel failed");
    }
  };
  const deleteRecords = async () => {
    const records = pendingDeleteRecords.filter((record) => record.canDeleteRecord);
    if (records.length === 0) {
      setPendingDeleteRecords([]);
      return;
    }
    setDeleting(true);
    try {
      const results = await Promise.allSettled(
        records.map((record) => api.deleteIncomingShareRecord(record.kind, record.shareId)),
      );
      const deleted = results.filter((result) => result.status === "fulfilled").length;
      setPendingDeleteRecords([]);
      await refresh();
      if (deleted === records.length) {
        feedback(records.length === 1
          ? `已删除接收记录：${records[0]?.title}`
          : `已删除 ${records.length} 条接收记录`);
      } else if (deleted > 0) {
        feedback(`已删除 ${deleted} 条接收记录，${records.length - deleted} 条失败`, "error");
      } else {
        feedback("删除接收记录失败", "error");
      }
    } catch {
      feedback("删除接收记录失败", "error");
    } finally {
      setDeleting(false);
    }
  };
  const downloadRecords = async (records: ShareManagementRecord[]) => {
    try {
      const count = await downloadShareManagementRecords(records);
      feedback(`已开始下载 ${count} 个文件`);
    } catch {
      feedback("下载失败，请检查分享权限与有效期", "error");
      throw new Error("download failed");
    }
  };
  const downloadResource = async (
    record: ShareManagementRecord,
    resource: { resourceId: string; filename: string },
  ) => {
    try {
      const count = await downloadShareManagementAssetResource(record, resource);
      feedback("已开始下载 " + count + " 个文件");
    } catch {
      feedback("下载失败，请检查分享权限与有效期", "error");
      throw new Error("download failed");
    }
  };
  const transferRecords = async (
    records: ShareManagementRecord[],
    selection?: ShareManagementAssetSelection,
  ) => {
    setPendingTransfer(records);
    setPendingTransferSelections(selection && records[0]
      ? { [records[0].shareId]: selection }
      : {});
  };
  const previewSharedRecord = (record: ShareManagementRecord, hit?: ShareManagementSearchHit | null) => {
    setPreviewHit(hit ?? null);
    setPreviewRecord(record);
  };
  const confirmTransfer = async (target: { targetNotebookId?: string | null; targetFolderId?: string | null }) => {
    try {
      const result = await transferShareManagementRecords(pendingTransfer, target, pendingTransferSelections);
      feedback(`已转存 ${result.transferred} 项内容`);
      await refresh();
    } catch {
      feedback("转存失败，请检查分享权限与有效期", "error");
      throw new Error("transfer failed");
    }
  };
  const renderDirection = (target: Direction) => {
    if (!data) return null;
    const kinds: ShareManagementKind[] = assetListOnly ? ["asset"] : ["note", "notebook", "asset"];
    return (
      <div className="esm-board">
        {kinds.map((kind) => (
          <ShareManagementSection
            key={`${target}-${kind}`}
            direction={target}
            kind={kind}
            records={data[target][SECTION_KEYS[kind]].records}
            onPreview={previewSharedRecord}
            onManage={setManagedRecord}
            onCancel={cancelShares}
            onDelete={(record) => setPendingDeleteRecords([record])}
            onDeleteMany={(records) => setPendingDeleteRecords(records)}
            onDownload={downloadRecords}
            onTransfer={transferRecords}
            onDownloadSearchHit={(record, hit) => downloadResource(record, {
              resourceId: hit.resourceId,
              filename: hit.title,
            })}
            onTransferSearchHit={(record, hit) => {
              void transferRecords([record], {
                includeNodeIds: [hit.resourceId],
                excludeNodeIds: [],
              });
            }}
            onFeedback={feedback}
            onSearchChange={kind === "asset"
              ? (value) => setAssetQueries((current) => ({ ...current, [target]: value }))
              : undefined}
            onSelectFolder={setFolderSelectionRecord}
          />
        ))}
      </div>
    );
  };
  const pendingDeleteSingle = pendingDeleteRecords.length === 1 ? pendingDeleteRecords[0] : null;

  return (
    <div className="esm-page w-full min-w-0">
      {!assetListOnly ? (
        <>
          <header className="esm-page-heading">
            <div className="min-w-0">
              <h1>分享管理</h1>
              <p>查看公开链接与站内共享记录，统一管理权限、有效期和接收范围。</p>
            </div>
          </header>

          <div className="esm-sharing-nav">
            <nav className="esm-tabs" role="tablist" aria-label="分享方向">
              <button type="button" role="tab" className="esm-tab-button" aria-selected={direction === "outgoing"} onClick={() => activateDirection("outgoing")}>
                分享记录<span className="esm-tab-count">{outgoingCount}</span>
              </button>
              <button type="button" role="tab" className="esm-tab-button" aria-selected={direction === "incoming"} onClick={() => activateDirection("incoming")}>
                接收记录<span className="esm-tab-count">{incomingCount}</span>
              </button>
            </nav>
          </div>
        </>
      ) : null}

      <section className={assetListOnly ? undefined : "esm-tab-panel"} role="tabpanel" aria-label={assetListOnly ? "接收的附件" : direction === "outgoing" ? "分享记录" : "接收记录"}>
        {query.isPending ? (
          <div className="esm-loading" role="status"><LoaderCircle className="h-5 w-5 esm-spin" />正在加载分享记录</div>
        ) : query.isError ? (
          <div className="esm-empty-state" role="alert">
            <X className="esm-icon" />
            <strong>分享记录加载失败</strong>
            <span>请检查网络连接后重试。</span>
            <button type="button" className="esm-button" onClick={() => void query.refetch()}><RotateCw className="esm-icon esm-icon-xs" />重试</button>
          </div>
        ) : (
          renderDirection(direction)
        )}
      </section>

      <ShareManagementDetailDialog
        record={managedRecord}
        direction={direction}
        open={Boolean(managedRecord)}
        onOpenChange={(open) => { if (!open) setManagedRecord(null); }}
        onChanged={refresh}
        onCancel={async (record) => {
          await cancelShares([record]);
          setManagedRecord(null);
        }}
        onDelete={(record) => {
          setManagedRecord(null);
          setPendingDeleteRecords([record]);
        }}
        onDownload={(record) => downloadRecords([record])}
        onTransfer={(record) => transferRecords([record])}
        onFeedback={feedback}
      />

      <ShareManagementPreviewDialog
        record={previewRecord}
        direction={direction}
        open={Boolean(previewRecord)}
        initialSearchHit={previewHit}
        noteProse={noteProse}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewRecord(null);
            setPreviewHit(null);
          }
        }}
        onDownload={(record, resource) => resource
          ? downloadResource(record, { resourceId: resource.id, filename: resource.filename })
          : downloadRecords([record])}
        onTransfer={(record, resource) => resource
          ? transferRecords([record], { includeNodeIds: [resource.id], excludeNodeIds: [] })
          : transferRecords([record])}
        onFeedback={feedback}
      />

      <ShareManagementTransferDialog
        records={pendingTransfer}
        open={pendingTransfer.length > 0}
        onOpenChange={(open) => {
          if (!open) {
            setPendingTransfer([]);
            setPendingTransferSelections({});
          }
        }}
        onConfirm={confirmTransfer}
      />

      <ShareManagementFolderSelectionDialog
        record={folderSelectionRecord}
        open={Boolean(folderSelectionRecord)}
        onOpenChange={(open) => { if (!open) setFolderSelectionRecord(null); }}
        onDownload={async (selection) => {
          if (!folderSelectionRecord) return;
          try {
            const count = await downloadShareManagementAssetSelection(folderSelectionRecord, selection);
            feedback(`已开始下载 ${count} 个文件`);
          } catch {
            feedback("下载失败，请检查分享权限与有效期", "error");
            throw new Error("download failed");
          }
        }}
        onTransfer={(selection) => {
          if (!folderSelectionRecord) return;
          void transferRecords([folderSelectionRecord], selection);
        }}
      />

      {pendingDeleteRecords.length > 0 ? (
        <AppConfirmDialog
          title={pendingDeleteRecords.length === 1 ? "删除接收记录" : "批量删除接收记录"}
          description={pendingDeleteRecords.length === 1
            ? `删除后，${pendingDeleteSingle?.title ? `“${pendingDeleteSingle.title}” ` : "该记录"}会从当前列表消失，源内容和其他接收者不受影响。`
            : `删除后，选中的 ${pendingDeleteRecords.length} 条接收记录会从当前列表消失，源内容和其他接收者不受影响。`}
          confirmLabel="确认删除"
          isWorking={deleting}
          onCancel={() => { if (!deleting) setPendingDeleteRecords([]); }}
          onConfirm={() => void deleteRecords()}
        />
      ) : null}

      {toast ? (
        <div className={cn(
          "fixed bottom-5 left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2 rounded-md border px-3.5 py-2 text-xs shadow-lg",
          toast.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700",
        )} role={toast.tone === "error" ? "alert" : "status"}>
          {toast.tone === "success" ? <Link2 className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
          {toast.message}
        </div>
      ) : null}
    </div>
  );
};
