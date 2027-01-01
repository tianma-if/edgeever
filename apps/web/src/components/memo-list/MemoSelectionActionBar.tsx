import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import * as m from "motion/react-m";
import {
  CheckSquare,
  Copy,
  FileDown,
  Folder,
  LayoutList,
  Merge,
  MoreVertical,
  Star,
  Tag,
  TagX,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { MemoFilterMode, NotebookMoveOption } from "@/lib/app-helpers";
import { paneEnterMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

export const getSelectionCountLabel = (
  count: number,
  t: ReturnType<typeof useTranslation>["t"],
) => (count > 0 ? t("memoList.selectionCount", { count }) : t("memoList.selectMemo"));

export const getMobileFilterIcon = (filterMode: MemoFilterMode) => {
  if (filterMode === "tagged") {
    return <Tag className="h-4 w-4" />;
  }
  if (filterMode === "untagged") {
    return <TagX className="h-4 w-4" />;
  }
  if (filterMode === "pinned") {
    return <Star className="h-4 w-4" />;
  }
  return <LayoutList className="h-4 w-4" />;
};

export const MemoSelectionActionBar = ({
  canMove,
  deleteTitle,
  exportTitle,
  isDeleting,
  isExporting,
  isMerging,
  isMoving,
  isPinning,
  isTrashView,
  mergeTitle,
  moveNotebookOptions,
  moveTargetNotebookId,
  moveTitle,
  onClearSelection,
  onCopyIds,
  onDelete,
  onExport,
  onMerge,
  onMove,
  onPin,
  pinLabel,
  pinTarget,
  pinTitle,
  selectedCount,
  onMoveTargetChange,
}: {
  canMove: boolean;
  deleteTitle: string;
  exportTitle: string;
  isDeleting: boolean;
  isExporting: boolean;
  isMerging: boolean;
  isMoving: boolean;
  isPinning: boolean;
  isTrashView: boolean;
  mergeTitle: string;
  moveNotebookOptions: NotebookMoveOption[];
  moveTargetNotebookId: string;
  moveTitle: string;
  onClearSelection: () => void;
  onCopyIds: () => void;
  onDelete: () => void;
  onExport: () => void;
  onMerge: () => void;
  onMove: () => void;
  onPin: () => void;
  pinLabel: string;
  pinTarget: boolean;
  pinTitle: string;
  selectedCount: number;
  onMoveTargetChange: (notebookId: string) => void;
}) => {
  const { t } = useTranslation();
  const selectedMoveNotebookName = moveNotebookOptions.find(
    (item) => item.id === moveTargetNotebookId,
  )?.name;

  return (
    <div
      className="hidden h-full min-h-0 flex-1 items-start justify-start overflow-y-auto bg-card px-6 py-6 lg:flex lg:px-8 lg:py-8 xl:px-10"
      data-memo-selection-action-bar
    >
      <m.div
        className="w-72 overflow-hidden rounded-md border border-slate-200 bg-card py-1 shadow-lg"
        {...paneEnterMotion}
      >
        <div className="flex h-9 items-center gap-2 px-3 text-xs font-semibold text-slate-400">
          <CheckSquare className="h-4 w-4" />
          {getSelectionCountLabel(selectedCount, t)}
        </div>
        {!isTrashView && moveNotebookOptions.length > 0 && (
          <div className="border-t border-slate-100 px-3 py-2">
            <div className="flex items-center gap-2">
              <Select
                value={moveTargetNotebookId}
                disabled={isMoving}
                onValueChange={onMoveTargetChange}
              >
                <SelectTrigger className="h-8 min-w-0 flex-1 border-slate-200 text-xs text-slate-700">
                  <SelectValue placeholder={t("memoList.chooseNotebook")}>
                    {selectedMoveNotebookName}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent className="max-h-60 rounded-md border border-slate-200 bg-card py-1 shadow-md">
                  {moveNotebookOptions.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.selectLabel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                variant="soft"
                title={moveTitle}
                onClick={onMove}
                disabled={selectedCount === 0 || !moveTargetNotebookId || isMoving || isTrashView || !canMove}
              >
                <Folder className="h-4 w-4" />
                {t("memoList.move")}
              </Button>
            </div>
          </div>
        )}
        <Button
          className="h-11 w-full justify-start rounded-none px-3 text-slate-700 hover:bg-slate-50"
          variant="ghost"
          title={pinTitle}
          onClick={onPin}
          disabled={selectedCount === 0 || isPinning || isTrashView}
        >
          <Star className={cn("h-4 w-4", !pinTarget && "fill-amber-400 text-amber-500")} />
          {pinLabel}
        </Button>
        <Button
          className="h-11 w-full justify-start rounded-none px-3 text-slate-700 hover:bg-slate-50"
          variant="ghost"
          title={mergeTitle}
          onClick={onMerge}
          disabled={selectedCount < 2 || isMerging || isTrashView}
        >
          <Merge className="h-4 w-4" />
          {t("memoList.mergeMemos")}
        </Button>
        <Button
          className="h-11 w-full justify-start rounded-none px-3 text-slate-700 hover:bg-slate-50"
          variant="ghost"
          onClick={onCopyIds}
          disabled={selectedCount === 0}
        >
          <Copy className="h-4 w-4" />
          {t("memoList.copyIds")}
        </Button>
        <Button
          className="h-11 w-full justify-start rounded-none px-3 text-slate-700 hover:bg-slate-50"
          variant="ghost"
          title={exportTitle}
          onClick={onExport}
          disabled={selectedCount === 0 || isExporting || isTrashView}
        >
          <FileDown className="h-4 w-4" />
          {t("workspace.selection.export")}
        </Button>
        <div className="h-px bg-slate-100" />
        <Button
          className="h-11 w-full justify-start rounded-none px-3 text-rose-700 hover:bg-rose-50 hover:text-rose-700"
          variant="ghost"
          title={deleteTitle}
          onClick={onDelete}
          disabled={selectedCount === 0 || isDeleting}
        >
          <Trash2 className="h-4 w-4" />
          {isTrashView ? t("memoList.permanentDelete") : t("common.delete")}
        </Button>
        <div className="h-px bg-slate-100" />
        <Button
          className="h-11 w-full justify-start rounded-none px-3 text-slate-700 hover:bg-slate-50"
          variant="ghost"
          title={t("memoList.clearSelection")}
          onClick={onClearSelection}
        >
          <X className="h-4 w-4" />
          {t("memoList.clearSelection")}
        </Button>
      </m.div>
    </div>
  );
};

const MobileSelectionActionButton = ({
  disabled = false,
  icon,
  label,
  title,
  onClick,
}: {
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  title?: string;
  onClick: () => void;
}) => (
  <button
    className="flex h-12 flex-col items-center justify-center gap-1 rounded-md text-xs font-medium text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:text-slate-300 disabled:opacity-100 disabled:hover:bg-transparent"
    type="button"
    disabled={disabled}
    title={title}
    aria-label={title ?? label}
    onClick={onClick}
  >
    {icon}
    <span className="max-w-full truncate">{label}</span>
  </button>
);

export const MobileSelectionActionBar = ({
  canCopyIds,
  canDelete,
  canMove,
  deleteTitle,
  isTrashView,
  moveTitle,
  onCopyIds,
  onDelete,
  onOpenMore,
  onOpenMove,
}: {
  canCopyIds: boolean;
  canDelete: boolean;
  canMove: boolean;
  deleteTitle: string;
  isTrashView: boolean;
  moveTitle: string;
  onCopyIds: () => void;
  onDelete: () => void;
  onOpenMore: () => void;
  onOpenMove: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-card/95 px-2 pb-[max(0.125rem,env(safe-area-inset-bottom))] pt-1 shadow-[0_-10px_30px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden"
      aria-label={t("mobileSheets.bulkActions")}
    >
      <div className="grid h-14 grid-cols-4 items-center">
        <MobileSelectionActionButton
          disabled={!canMove}
          icon={<Folder className="h-5 w-5" />}
          label={t("workspace.selection.move")}
          title={moveTitle}
          onClick={onOpenMove}
        />
        <MobileSelectionActionButton
          disabled={!canCopyIds}
          icon={<Copy className="h-5 w-5" />}
          label={t("memoList.copyIds")}
          onClick={onCopyIds}
        />
        <MobileSelectionActionButton
          disabled={!canDelete}
          icon={<Trash2 className="h-5 w-5" />}
          label={
            isTrashView
              ? t("workspace.selection.permanentDelete")
              : t("workspace.selection.delete")
          }
          title={deleteTitle}
          onClick={onDelete}
        />
        <MobileSelectionActionButton
          icon={<MoreVertical className="h-5 w-5" />}
          label={t("mobileSheets.more")}
          onClick={onOpenMore}
        />
      </div>
    </nav>
  );
};
