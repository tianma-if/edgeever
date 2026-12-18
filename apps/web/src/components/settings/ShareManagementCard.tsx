import { keepPreviousData, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { FileText, Link2, NotebookText, Paperclip, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import type {
  ResolvedNoteProse,
  ShareManagementAssetSelection,
  ShareManagementCancelItem,
  ShareManagementCounts,
  ShareManagementKind,
  ShareManagementRecord,
  ShareManagementSearchHit,
  ShareManagementSection as ShareManagementSectionData,
} from "@edgeever/shared";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ShareManagementDetailDialog } from "./ShareManagementDetailDialog";
import { ShareManagementFolderSelectionDialog } from "./ShareManagementFolderSelectionDialog";
import { ShareManagementPreviewDialog } from "./ShareManagementPreviewDialog";
import { ShareManagementSection, type ShareManagementFilters } from "./ShareManagementSection";
import { ShareManagementTransferDialog } from "./ShareManagementTransferDialog";
import {
  downloadShareManagementRecords,
  downloadShareManagementAssetResource,
  downloadShareManagementAssetSelection,
  transferShareManagementRecords,
} from "./share-management-actions";
import {
  refreshWorkspaceInBackground,
  SHARE_KIND_LABEL,
  shareRecordContentId,
  shareTransferErrorMessage,
} from "./share-management-utils";
import "./share-management.css";

type Direction = "outgoing" | "incoming";

const createEmptyFilters = (): ShareManagementFilters => ({
  search: "",
  debouncedSearch: "",
  kind: "",
  method: "",
  permission: "",
  status: "",
  sharedFrom: "",
  sharedTo: "",
});

const createEmptyFiltersByDirection = (): Record<Direction, ShareManagementFilters> => ({
  outgoing: createEmptyFilters(),
  incoming: createEmptyFilters(),
});

const SECTION_KEYS = {
  note: "notes",
  notebook: "notebooks",
  asset: "assets",
} as const;

const CANCEL_SHARE_BATCH_SIZE = 100;

const KindHeadingIcon = ({ kind }: { kind: ShareManagementKind }) => {
  if (kind === "note") return <FileText className="h-4 w-4" />;
  if (kind === "notebook") return <NotebookText className="h-4 w-4" />;
  return <Paperclip className="h-4 w-4" />;
};

export const ShareManagementCard = ({
  userId,
  noteProse,
  assetListOnly = false,
  onWorkspaceChanged,
}: {
  userId: string | null;
  noteProse: ResolvedNoteProse;
  assetListOnly?: boolean;
  onWorkspaceChanged?: () => void | Promise<void>;
}) => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [manualDirection, setManualDirection] = useState<Direction | null>(null);
  const [filtersByDirection, setFiltersByDirection] = useState<Record<Direction, ShareManagementFilters>>(createEmptyFiltersByDirection);
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const direction: Direction = assetListOnly
    ? "incoming"
    : manualDirection ?? (searchParams.get("view") === "received" ? "incoming" : "outgoing");
  const activeFilters = filtersByDirection[direction];
  const activeFilterCount = [
    activeFilters.method,
    activeFilters.permission,
    activeFilters.status,
    activeFilters.sharedFrom || activeFilters.sharedTo ? "date" : "",
  ].filter(Boolean).length;
  const filtersActive = Boolean(activeFilters.search.trim() || activeFilters.kind || activeFilterCount > 0);
  const patchFilters = (patch: Partial<ShareManagementFilters>) => {
    setFiltersByDirection((current) => ({
      ...current,
      [direction]: { ...current[direction], ...patch },
    }));
  };
  const clearFilters = () => {
    setFiltersByDirection((current) => ({ ...current, [direction]: createEmptyFilters() }));
    setFilterPanelOpen(false);
  };
  const activeSearch = activeFilters.search;
  const scopedKindLabel = activeFilters.kind ? SHARE_KIND_LABEL[activeFilters.kind] : "";
  const searchPlaceholder = direction === "incoming"
    ? assetListOnly ? "搜索接收的附件" : scopedKindLabel ? `搜索接收的${scopedKindLabel}` : "搜索接收记录"
    : scopedKindLabel ? `搜索分享的${scopedKindLabel}` : "搜索分享记录";
  useEffect(() => {
    const normalized = activeSearch.trim();
    const timer = window.setTimeout(() => {
      setFiltersByDirection((current) => {
        if (current[direction].debouncedSearch === normalized) return current;
        return {
          ...current,
          [direction]: { ...current[direction], debouncedSearch: normalized },
        };
      });
    }, normalized ? 280 : 0);
    return () => window.clearTimeout(timer);
  }, [activeSearch, direction]);
  const countsQuery = useQuery({
    queryKey: ["share-management", "counts", userId],
    queryFn: () => api.getShareManagementCounts(),
    enabled: Boolean(userId) && !assetListOnly,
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

  const outgoingCount = countsQuery.data
    ? countsQuery.data.outgoing.notes + countsQuery.data.outgoing.notebooks + countsQuery.data.outgoing.assets
    : null;
  const incomingCount = countsQuery.data
    ? countsQuery.data.incoming.notes + countsQuery.data.incoming.notebooks + countsQuery.data.incoming.assets
    : null;

  const feedback = (message: string, tone: "success" | "error" = "success") => {
    const id = Date.now();
    setToast({ id, message, tone });
    window.setTimeout(() => {
      setToast((current) => current?.id === id ? null : current);
    }, 2800);
  };
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["share-management"] }),
      queryClient.invalidateQueries({ queryKey: ["shared-with-me-summary"] }),
    ]);
  };
  useEffect(() => {
    if (!userId || assetListOnly) return;
    const countsKey = ["share-management", "counts", userId] as const;
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "success") return;
      const queryKey = event.query.queryKey as readonly unknown[];
      const [scope, sectionDirection, sectionKind, sectionUserId] = queryKey;
      if (
        scope !== "share-management"
        || (sectionDirection !== "incoming" && sectionDirection !== "outgoing")
        || (sectionKind !== "note" && sectionKind !== "notebook" && sectionKind !== "asset")
        || sectionUserId !== userId
      ) return;

      const filtersActive = queryKey.slice(4, 10).some(Boolean);
      if (filtersActive) {
        if (
          event.query.state.dataUpdateCount > 1
          && queryClient.getQueryState(countsKey)?.fetchStatus !== "fetching"
        ) {
          void queryClient.invalidateQueries({ queryKey: countsKey, exact: true });
        }
        return;
      }

      const data = event.query.state.data as InfiniteData<ShareManagementSectionData> | undefined;
      const totalCount = data?.pages[0]?.totalCount;
      if (typeof totalCount !== "number") return;

      queryClient.setQueryData<ShareManagementCounts>(countsKey, (current) => {
        if (!current) return current;
        const currentSection = current[sectionDirection];
        const currentCount = sectionKind === "note"
          ? currentSection.notes
          : sectionKind === "notebook"
            ? currentSection.notebooks
            : currentSection.assets;
        if (currentCount === totalCount) return current;

        const nextSection = sectionKind === "note"
          ? { ...currentSection, notes: totalCount }
          : sectionKind === "notebook"
            ? { ...currentSection, notebooks: totalCount }
            : { ...currentSection, assets: totalCount };

        return sectionDirection === "incoming"
          ? { ...current, incoming: nextSection }
          : { ...current, outgoing: nextSection };
      });
    });
  }, [assetListOnly, queryClient, userId]);
  const activateDirection = (next: Direction) => {
    setManualDirection(next);
    setFilterPanelOpen(false);
    const params = new URLSearchParams(searchParams);
    params.set("tab", "sharing");
    params.set("view", next === "incoming" ? "received" : "outgoing");
    setSearchParams(params, { replace: true });
  };
  const cancelShares = async (records: ShareManagementRecord[]) => {
    if (records.length === 0) return;
    const items: ShareManagementCancelItem[] = records.map((record) => ({
      method: record.method,
      kind: record.kind,
      contentId: shareRecordContentId(record),
    }));
    let cancelled = 0;
    let missing = 0;
    let processed = 0;
    try {
      for (let index = 0; index < items.length; index += CANCEL_SHARE_BATCH_SIZE) {
        const batch = items.slice(index, index + CANCEL_SHARE_BATCH_SIZE);
        const result = await api.cancelShareManagementBatch(batch);
        cancelled += result.cancelled;
        missing += result.missing;
        processed += batch.length;
      }
    } catch {
      if (processed > 0) {
        void refresh();
        feedback(`已处理 ${processed} 项，其余取消失败`, "error");
      } else {
        feedback("取消分享失败", "error");
      }
      throw new Error("cancel failed");
    }

    const removedIds = new Set(records.map((record) => record.id));
    queryClient.setQueriesData<InfiniteData<ShareManagementSectionData, string | null>>(
      { queryKey: ["share-management", "outgoing"] },
      (current) => {
        if (!current) return current;
        let removed = 0;
        const pages = current.pages.map((page) => {
          const nextRecords = page.records.filter((record) => !removedIds.has(record.id));
          removed += page.records.length - nextRecords.length;
          return {
            ...page,
            records: nextRecords,
          };
        });
        if (removed === 0) return current;
        return {
          ...current,
          pages: pages.map((page) => ({
            ...page,
            totalCount: page.totalCount === null ? null : Math.max(0, page.totalCount - removed),
          })),
        };
      },
    );
    queryClient.setQueryData<ShareManagementCounts>(
      ["share-management", "counts", userId],
      (current) => {
        if (!current) return current;
        const decrements: Record<ShareManagementKind, number> = { note: 0, notebook: 0, asset: 0 };
        for (const record of records) decrements[record.kind] += 1;
        return {
          ...current,
          outgoing: {
            notes: Math.max(0, current.outgoing.notes - decrements.note),
            notebooks: Math.max(0, current.outgoing.notebooks - decrements.notebook),
            assets: Math.max(0, current.outgoing.assets - decrements.asset),
          },
        };
      },
    );
    void refresh();
    if (records.length === 1) {
      feedback(cancelled > 0 ? `已取消分享：${records[0]?.title}` : "分享已不存在");
      return;
    }
    if (cancelled === 0) feedback(`${missing} 项分享已不存在`);
    else if (missing > 0) feedback(`已取消 ${cancelled} 项分享，${missing} 项已不存在`);
    else feedback(`已取消 ${cancelled} 项分享`);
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
      refreshWorkspaceInBackground(onWorkspaceChanged);
      await refresh().catch(() => undefined);
    } catch (error) {
      feedback(shareTransferErrorMessage(error), "error");
      throw new Error("transfer failed");
    }
  };
  const renderDirection = (target: Direction) => {
    const kinds: ShareManagementKind[] = assetListOnly
      ? ["asset"]
      : activeFilters.kind
        ? [activeFilters.kind]
        : ["note", "notebook", "asset"];
    return (
      <div className="esm-board">
        {kinds.map((kind) => (
          <ShareManagementSection
            key={`${target}-${kind}`}
            direction={target}
            kind={kind}
            userId={userId}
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
            onSelectFolder={setFolderSelectionRecord}
            filters={activeFilters}
            filtersActive={filtersActive}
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
          <div className="esm-sharing-nav">
            <nav className="esm-tabs" role="tablist" aria-label="分享方向">
              <button type="button" role="tab" className="esm-tab-button" aria-selected={direction === "outgoing"} onClick={() => activateDirection("outgoing")}>
                分享记录<span className="esm-tab-count">{outgoingCount ?? "—"}</span>
              </button>
              <button type="button" role="tab" className="esm-tab-button" aria-selected={direction === "incoming"} onClick={() => activateDirection("incoming")}>
                接收记录<span className="esm-tab-count">{incomingCount ?? "—"}</span>
              </button>
            </nav>
          </div>
        </>
      ) : null}

      <section className={assetListOnly ? undefined : "esm-tab-panel"} role="tabpanel" aria-label={assetListOnly ? "接收的附件" : direction === "outgoing" ? "分享记录" : "接收记录"}>
        <div className="esm-record-toolbar">
          <div className="esm-record-search-group">
            <label className="esm-search-field esm-record-search">
              <Search className="esm-icon esm-icon-xs" />
              <input
                type="search"
                value={activeFilters.search}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                onChange={(event) => patchFilters({ search: event.target.value })}
              />
            </label>
            {assetListOnly ? null : (
              <label className="esm-record-scope">
                <span className="sr-only">搜索类型</span>
                <select
                  className="esm-compact-select"
                  value={activeFilters.kind}
                  aria-label="搜索类型"
                  onChange={(event) => patchFilters({ kind: event.target.value as ShareManagementFilters["kind"] })}
                >
                  <option value="">全部类型</option>
                  <option value="note">笔记</option>
                  <option value="notebook">笔记本</option>
                  <option value="asset">附件</option>
                </select>
              </label>
            )}
          </div>
          <button
            type="button"
            className={cn("esm-button", activeFilterCount > 0 && "primary")}
            aria-expanded={filterPanelOpen}
            aria-controls="esm-record-filter-panel"
            onClick={() => setFilterPanelOpen((open) => !open)}
          >
            <SlidersHorizontal className="esm-icon esm-icon-xs" />
            筛选
            {activeFilterCount > 0 ? <span className="esm-filter-count">{activeFilterCount}</span> : null}
          </button>
          {filtersActive ? (
            <button type="button" className="esm-text-link" onClick={clearFilters}>清除筛选</button>
          ) : null}
        </div>
        {filterPanelOpen ? (
          <div className="esm-record-filter-panel" id="esm-record-filter-panel">
            <div className="esm-record-filter-grid">
              {direction === "incoming" ? (
                <label className="esm-record-filter-field">
                  <span>权限</span>
                  <select
                    className="esm-compact-select"
                    value={activeFilters.permission}
                    onChange={(event) => patchFilters({ permission: event.target.value as ShareManagementFilters["permission"] })}
                  >
                    <option value="">全部权限</option>
                    <option value="read">仅查看</option>
                    <option value="download">可下载与转存</option>
                  </select>
                </label>
              ) : (
                <label className="esm-record-filter-field">
                  <span>分享方式</span>
                  <select
                    className="esm-compact-select"
                    value={activeFilters.method}
                    onChange={(event) => patchFilters({ method: event.target.value as ShareManagementFilters["method"] })}
                  >
                    <option value="">全部方式</option>
                    <option value="public">公开链接</option>
                    <option value="internal">站内共享</option>
                  </select>
                </label>
              )}
              <label className="esm-record-filter-field">
                <span>状态</span>
                <select
                  className="esm-compact-select"
                  value={activeFilters.status}
                  onChange={(event) => patchFilters({ status: event.target.value as ShareManagementFilters["status"] })}
                >
                  <option value="">全部状态</option>
                  <option value="valid">有效</option>
                  <option value="expired">已过期</option>
                </select>
              </label>
              <label className="esm-record-filter-field">
                <span>开始日期</span>
                <input type="date" value={activeFilters.sharedFrom} onChange={(event) => patchFilters({ sharedFrom: event.target.value })} />
              </label>
              <label className="esm-record-filter-field">
                <span>结束日期</span>
                <input type="date" value={activeFilters.sharedTo} onChange={(event) => patchFilters({ sharedTo: event.target.value })} />
              </label>
            </div>
            <div className="esm-record-filter-actions">
              <button type="button" className="esm-button" onClick={() => setFilterPanelOpen(false)}>完成</button>
            </div>
          </div>
        ) : null}
        {renderDirection(direction)}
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
