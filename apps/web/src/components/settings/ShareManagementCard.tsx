import { keepPreviousData, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { ChevronDown, FileText, Link2, NotebookText, Paperclip, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
  SHARE_METHOD_LABEL,
  SHARE_PERMISSION_LABEL,
  SHARE_STATUS_LABEL,
  shareRecordContentId,
  shareTransferErrorMessage,
} from "./share-management-utils";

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
  const { t } = useTranslation();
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
  // 类型下拉自带“全部类型”、搜索框自带清空，只有筛选面板里加的条件才需要额外的清除入口。
  const panelFiltersActive = activeFilterCount > 0;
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
  const scopedKindLabel = activeFilters.kind ? t(SHARE_KIND_LABEL[activeFilters.kind]) : "";
  const searchPlaceholder = direction === "incoming"
    ? assetListOnly
      ? t("shareManagement.card.searchReceivedAssets")
      : scopedKindLabel ? t("shareManagement.card.searchReceivedKind", { kind: scopedKindLabel }) : t("shareManagement.card.searchReceived")
    : scopedKindLabel ? t("shareManagement.card.searchSharedKind", { kind: scopedKindLabel }) : t("shareManagement.card.searchShared");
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
        feedback(t("shareManagement.card.revokePartialFailed", { count: processed }), "error");
      } else {
        feedback(t("shareManagement.card.revokeFailed"), "error");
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
      feedback(cancelled > 0
        ? t("shareManagement.card.revokedSingle", { title: records[0]?.title })
        : t("shareManagement.card.shareGone"));
      return;
    }
    if (cancelled === 0) feedback(t("shareManagement.card.missingCount", { count: missing }));
    else if (missing > 0) feedback(t("shareManagement.card.revokedWithMissing", { count: cancelled, missing }));
    else feedback(t("shareManagement.card.revokedCount", { count: cancelled }));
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
          ? t("shareManagement.card.deletedSingle", { title: records[0]?.title })
          : t("shareManagement.card.deletedCount", { count: records.length }));
      } else if (deleted > 0) {
        feedback(t("shareManagement.card.deletedPartial", { deleted, failed: records.length - deleted }), "error");
      } else {
        feedback(t("shareManagement.card.deleteFailed"), "error");
      }
    } catch {
      feedback(t("shareManagement.card.deleteFailed"), "error");
    } finally {
      setDeleting(false);
    }
  };
  const downloadRecords = async (records: ShareManagementRecord[]) => {
    try {
      const count = await downloadShareManagementRecords(records);
      feedback(t("shareManagement.card.downloadStarted", { count }));
    } catch {
      feedback(t("shareManagement.card.downloadFailed"), "error");
      throw new Error("download failed");
    }
  };
  const downloadResource = async (
    record: ShareManagementRecord,
    resource: { resourceId: string; filename: string },
  ) => {
    try {
      const count = await downloadShareManagementAssetResource(record, resource);
      feedback(t("shareManagement.card.downloadStarted", { count }));
    } catch {
      feedback(t("shareManagement.card.downloadFailed"), "error");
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
      feedback(t("shareManagement.card.transferred", { count: result.transferred }));
      refreshWorkspaceInBackground(onWorkspaceChanged);
      await refresh().catch(() => undefined);
    } catch (error) {
      feedback(shareTransferErrorMessage(error, t), "error");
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
            onDownloadSearchHit={(record, hit) => {
              if (!hit.resourceId) return Promise.resolve();
              return downloadResource(record, {
                resourceId: hit.resourceId,
                filename: hit.title,
              });
            }}
            onTransferSearchHit={(record, hit) => {
              if (!hit.resourceId) return;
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
            <nav className="esm-tabs" role="tablist" aria-label={t("shareManagement.card.directionAria")}>
              <button type="button" role="tab" className="esm-tab-button" aria-selected={direction === "outgoing"} onClick={() => activateDirection("outgoing")}>
                {t("shareManagement.card.sharedTab")}<span className="esm-tab-count">{outgoingCount ?? "—"}</span>
              </button>
              <button type="button" role="tab" className="esm-tab-button" aria-selected={direction === "incoming"} onClick={() => activateDirection("incoming")}>
                {t("shareManagement.card.receivedTab")}<span className="esm-tab-count">{incomingCount ?? "—"}</span>
              </button>
            </nav>
          </div>
        </>
      ) : null}

      <section
        className={assetListOnly ? undefined : "esm-tab-panel"}
        role="tabpanel"
        aria-label={assetListOnly
          ? t("shareManagement.card.receivedAssetsAria")
          : direction === "outgoing" ? t("shareManagement.card.sharedTab") : t("shareManagement.card.receivedTab")}
      >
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
                <span className="sr-only">{t("shareManagement.card.searchType")}</span>
                <select
                  className="esm-compact-select"
                  value={activeFilters.kind}
                  aria-label={t("shareManagement.card.searchType")}
                  onChange={(event) => patchFilters({ kind: event.target.value as ShareManagementFilters["kind"] })}
                >
                  <option value="">{t("shareManagement.card.allTypes")}</option>
                  <option value="note">{t(SHARE_KIND_LABEL.note)}</option>
                  <option value="notebook">{t(SHARE_KIND_LABEL.notebook)}</option>
                  <option value="asset">{t(SHARE_KIND_LABEL.asset)}</option>
                </select>
                <ChevronDown className="esm-record-scope-chevron esm-icon esm-icon-xs" aria-hidden="true" />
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
            {t("shareManagement.card.filter")}
            {activeFilterCount > 0 ? <span className="esm-filter-count">{activeFilterCount}</span> : null}
          </button>
          {panelFiltersActive ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="esm-text-link esm-clear-filters"
                  aria-label={t("shareManagement.card.clearFilters")}
                  onClick={clearFilters}
                >
                  <X className="esm-icon esm-icon-xs esm-clear-filters-icon" />
                  <span className="esm-clear-filters-label">{t("shareManagement.card.clearFilters")}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent>{t("shareManagement.card.clearFilters")}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
        {filterPanelOpen ? (
          <div className="esm-record-filter-panel" id="esm-record-filter-panel">
            <div className="esm-record-filter-grid">
              {direction === "incoming" ? (
                <label className="esm-record-filter-field">
                  <span>{t("shareManagement.card.permission")}</span>
                  <select
                    className="esm-compact-select"
                    value={activeFilters.permission}
                    onChange={(event) => patchFilters({ permission: event.target.value as ShareManagementFilters["permission"] })}
                  >
                    <option value="">{t("shareManagement.card.allPermissions")}</option>
                    <option value="read">{t(SHARE_PERMISSION_LABEL.read)}</option>
                    <option value="download">{t(SHARE_PERMISSION_LABEL.download)}</option>
                  </select>
                </label>
              ) : (
                <label className="esm-record-filter-field">
                  <span>{t("shareManagement.card.method")}</span>
                  <select
                    className="esm-compact-select"
                    value={activeFilters.method}
                    onChange={(event) => patchFilters({ method: event.target.value as ShareManagementFilters["method"] })}
                  >
                    <option value="">{t("shareManagement.card.allMethods")}</option>
                    <option value="public">{t(SHARE_METHOD_LABEL.public)}</option>
                    <option value="internal">{t(SHARE_METHOD_LABEL.internal)}</option>
                  </select>
                </label>
              )}
              <label className="esm-record-filter-field">
                <span>{t("shareManagement.card.status")}</span>
                <select
                  className="esm-compact-select"
                  value={activeFilters.status}
                  onChange={(event) => patchFilters({ status: event.target.value as ShareManagementFilters["status"] })}
                >
                  <option value="">{t("shareManagement.card.allStatuses")}</option>
                  <option value="valid">{t(SHARE_STATUS_LABEL.valid)}</option>
                  <option value="expired">{t(SHARE_STATUS_LABEL.expired)}</option>
                </select>
              </label>
              <label className="esm-record-filter-field">
                <span>{t("shareManagement.card.startDate")}</span>
                <input type="date" value={activeFilters.sharedFrom} onChange={(event) => patchFilters({ sharedFrom: event.target.value })} />
              </label>
              <label className="esm-record-filter-field">
                <span>{t("shareManagement.card.endDate")}</span>
                <input type="date" value={activeFilters.sharedTo} onChange={(event) => patchFilters({ sharedTo: event.target.value })} />
              </label>
            </div>
            <div className="esm-record-filter-actions">
              <button type="button" className="esm-button" onClick={() => setFilterPanelOpen(false)}>{t("shareManagement.actions.done")}</button>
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
            feedback(t("shareManagement.card.downloadStarted", { count }));
          } catch {
            feedback(t("shareManagement.card.downloadFailed"), "error");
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
          title={pendingDeleteRecords.length === 1
            ? t("shareManagement.card.deleteReceivedTitle")
            : t("shareManagement.card.bulkDeleteReceivedTitle")}
          description={pendingDeleteRecords.length === 1
            ? pendingDeleteSingle?.title
              ? t("shareManagement.card.deleteSingleDescriptionWithTitle", { title: pendingDeleteSingle.title })
              : t("shareManagement.card.deleteSingleDescription")
            : t("shareManagement.card.deleteBulkDescription", { count: pendingDeleteRecords.length })}
          confirmLabel={t("shareManagement.card.confirmDelete")}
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
