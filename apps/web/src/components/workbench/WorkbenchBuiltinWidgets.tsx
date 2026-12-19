import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  MemoSummary,
  NoteCreateKind,
  Notebook,
  WorkbenchWidgetConfigValue,
} from "@edgeever/shared";
import {
  FileText,
  GitFork,
  LayoutTemplate,
  PenTool,
  Pin,
  Puzzle,
  Table2,
  Tag,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { EdgeEverRepository } from "@/lib/repository";

const formatShortDate = (iso: string, locale: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
};

const MemoKindIcon = ({ memo }: { memo: MemoSummary }) => {
  if (memo.structuredTable) return <Table2 className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />;
  if (memo.whiteboard) return <PenTool className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />;
  if (memo.diagramKind) return <GitFork className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />;
  return <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />;
};

export const QuickActionsWidgetBody = ({
  canCreateMemo,
  isCreatingMemo,
  onCreateMemo,
  onOpenTemplates,
  onOpenPluginMarketplace,
}: {
  canCreateMemo: boolean;
  isCreatingMemo: boolean;
  onCreateMemo: (kind?: NoteCreateKind) => void;
  onOpenTemplates: () => void;
  onOpenPluginMarketplace: () => void;
}) => {
  const { t } = useTranslation();

  const actions = [
    { key: "note", icon: <FileText className="h-4 w-4" />, label: t("diagram.normalNote"), onClick: () => onCreateMemo(), disabled: !canCreateMemo || isCreatingMemo },
    { key: "table", icon: <Table2 className="h-4 w-4" />, label: t("structuredTable.name"), onClick: () => onCreateMemo("table"), disabled: !canCreateMemo || isCreatingMemo },
    { key: "mind-map", icon: <GitFork className="h-4 w-4" />, label: t("diagram.mindMap"), onClick: () => onCreateMemo("mind-map"), disabled: !canCreateMemo || isCreatingMemo },
    { key: "whiteboard", icon: <PenTool className="h-4 w-4" />, label: t("diagram.whiteboard"), onClick: () => onCreateMemo("whiteboard"), disabled: !canCreateMemo || isCreatingMemo },
    { key: "templates", icon: <LayoutTemplate className="h-4 w-4" />, label: t("nav.templates"), onClick: onOpenTemplates, disabled: false },
    { key: "plugins", icon: <Puzzle className="h-4 w-4" />, label: t("plugins.marketplace.title"), onClick: onOpenPluginMarketplace, disabled: false },
  ];

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {actions.map((action) => (
        <button
          key={action.key}
          type="button"
          disabled={action.disabled}
          onClick={action.onClick}
          className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-left text-xs font-medium text-slate-800 transition-colors hover:border-slate-300 hover:bg-slate-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-card text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
            {action.icon}
          </span>
          <span className="min-w-0 truncate">{action.label}</span>
        </button>
      ))}
    </div>
  );
};

export const WorkspaceOverviewWidgetBody = ({
  totalMemoCount,
  notebooksCount,
  pinnedCount,
  tagCount,
  onOpenAllNotes,
  onOpenTags,
}: {
  totalMemoCount: number;
  notebooksCount: number;
  pinnedCount: number;
  tagCount: number;
  onOpenAllNotes: () => void;
  onOpenTags: () => void;
}) => {
  const { t } = useTranslation();

  const metrics = [
    { key: "notes", label: t("workbench.metrics.notes"), value: totalMemoCount, onClick: onOpenAllNotes },
    { key: "notebooks", label: t("workbench.metrics.notebooks"), value: notebooksCount, onClick: onOpenAllNotes },
    { key: "pinned", label: t("workbench.metrics.pinned"), value: pinnedCount, onClick: onOpenAllNotes },
    { key: "tags", label: t("workbench.metrics.tags"), value: tagCount, onClick: onOpenTags },
  ];

  return (
    <div className="grid grid-cols-2 gap-2">
      {metrics.map((metric) => (
        <button
          key={metric.key}
          type="button"
          onClick={metric.onClick}
          className="rounded-xl bg-slate-50/90 px-3 py-2.5 text-left transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70"
        >
          <div className="truncate text-[11px] text-slate-500">{metric.label}</div>
          <div className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900">{metric.value}</div>
        </button>
      ))}
    </div>
  );
};

export const RecentNotesWidgetBody = ({
  memos,
  notebookNameById,
  onOpenNote,
}: {
  memos: MemoSummary[];
  notebookNameById: ReadonlyMap<string, string>;
  onOpenNote: (memoId: string, notebookId: string) => void;
}) => {
  const { t, i18n } = useTranslation();
  const recent = useMemo(
    () =>
      memos
        .filter((memo) => !memo.isDeleted && !memo.rowPage)
        .slice()
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, 6),
    [memos],
  );

  if (recent.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">
        {t("workbench.emptyRecentNotes")}
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
      {recent.map((memo) => {
        const notebookName = notebookNameById.get(memo.notebookId);
        return (
          <li key={memo.id}>
            <button
              type="button"
              onClick={() => onOpenNote(memo.id, memo.notebookId)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
            >
              <MemoKindIcon memo={memo} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-slate-900">
                  {memo.title?.trim() || t("memoList.untitled")}
                </div>
                {memo.excerpt ? (
                  <div className="truncate text-[11px] text-slate-500">{memo.excerpt}</div>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {notebookName ? (
                  <span className="hidden max-w-28 truncate rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 sm:inline">
                    {notebookName}
                  </span>
                ) : null}
                <span className="text-[11px] text-slate-400">
                  {formatShortDate(memo.updatedAt, i18n.language)}
                </span>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
};

export const PinnedNotesWidgetBody = ({
  memos,
  notebookNameById,
  onOpenNote,
}: {
  memos: MemoSummary[];
  notebookNameById: ReadonlyMap<string, string>;
  onOpenNote: (memoId: string, notebookId: string) => void;
}) => {
  const { t, i18n } = useTranslation();
  const pinned = useMemo(
    () =>
      memos
        .filter((memo) => !memo.isDeleted && memo.isPinned && !memo.rowPage)
        .slice()
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, 6),
    [memos],
  );

  if (pinned.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center">
        <Pin className="mb-1.5 h-4 w-4 text-slate-400" aria-hidden="true" />
        <div className="text-xs font-medium text-slate-700">{t("workbench.emptyPinnedTitle")}</div>
        <p className="mt-1 text-[11px] text-slate-500">{t("workbench.emptyPinnedDescription")}</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
      {pinned.map((memo) => {
        const notebookName = notebookNameById.get(memo.notebookId);
        return (
          <li key={memo.id}>
            <button
              type="button"
              onClick={() => onOpenNote(memo.id, memo.notebookId)}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
            >
              <MemoKindIcon memo={memo} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-slate-900">
                  {memo.title?.trim() || t("memoList.untitled")}
                </div>
                {notebookName ? (
                  <div className="truncate text-[11px] text-slate-500">{notebookName}</div>
                ) : null}
              </div>
              <span className="shrink-0 text-[11px] text-slate-400">
                {formatShortDate(memo.updatedAt, i18n.language)}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};

export const PinnedNoteFocusWidgetBody = ({
  config,
  memos,
  notebooks,
  repository,
  onUpdateConfig,
  onOpenNote,
}: {
  config?: Record<string, WorkbenchWidgetConfigValue>;
  memos: MemoSummary[];
  notebooks: Notebook[];
  repository: EdgeEverRepository;
  onUpdateConfig: (patch: Record<string, WorkbenchWidgetConfigValue>) => void;
  onOpenNote: (memoId: string, notebookId: string) => void;
}) => {
  const { t, i18n } = useTranslation();
  const [picking, setPicking] = useState(false);
  const pinnedMemoId = typeof config?.noteId === "string" && config.noteId ? config.noteId : null;

  const selectableMemos = useMemo(
    () =>
      memos
        .filter((memo) => !memo.isDeleted && !memo.rowPage)
        .slice()
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, 40),
    [memos],
  );

  const summaryFromList = useMemo(
    () => (pinnedMemoId ? memos.find((memo) => memo.id === pinnedMemoId && !memo.isDeleted) ?? null : null),
    [memos, pinnedMemoId],
  );

  const memoQuery = useQuery({
    queryKey: ["workbench-pinned-note", pinnedMemoId],
    queryFn: () => repository.getMemo(pinnedMemoId!),
    enabled: Boolean(pinnedMemoId && !summaryFromList),
    staleTime: 60_000,
  });

  const fetchedMemo = memoQuery.data?.memo ?? null;
  const targetMemo = summaryFromList ?? (fetchedMemo && !fetchedMemo.isDeleted ? fetchedMemo : null);
  const notebookName = useMemo(
    () => (targetMemo ? notebooks.find((nb) => nb.id === targetMemo.notebookId)?.name : undefined),
    [notebooks, targetMemo],
  );

  if (!pinnedMemoId || picking || (!targetMemo && !memoQuery.isLoading)) {
    return (
      <div className="space-y-3">
        <p className="text-xs text-slate-500">{t("workbench.pinnedNoteSelectHint")}</p>
        <Select
          value={pinnedMemoId ?? ""}
          onValueChange={(noteId) => {
            onUpdateConfig({ noteId });
            setPicking(false);
          }}
        >
          <SelectTrigger aria-label={t("workbench.pinnedNoteSelectLabel")} className="h-9 bg-card text-xs">
            <SelectValue placeholder={t("workbench.pinnedNoteSelectPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {selectableMemos.map((memo) => (
              <SelectItem key={memo.id} value={memo.id} className="text-xs">
                {memo.title?.trim() || t("memoList.untitled")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {picking && targetMemo ? (
          <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setPicking(false)}>
            {t("common.cancel")}
          </Button>
        ) : null}
      </div>
    );
  }

  if (!targetMemo) {
    return <div className="py-4 text-center text-xs text-slate-400">{t("workbench.loading")}</div>;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <MemoKindIcon memo={targetMemo} />
            <span className="truncate text-sm font-medium text-slate-900">
              {targetMemo.title?.trim() || t("memoList.untitled")}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            {notebookName ? <span>{notebookName}</span> : null}
            <span>{formatShortDate(targetMemo.updatedAt, i18n.language)}</span>
            {targetMemo.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                <Tag className="h-2.5 w-2.5" aria-hidden="true" />
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>

      {targetMemo.tablePreview ? (
        <div className="rounded-xl bg-slate-50/90 px-3 py-2.5 text-xs text-slate-600">
          <div className="font-medium text-slate-800">{t("structuredTable.name")}</div>
          <div className="mt-1 text-[11px] text-slate-500">
            {targetMemo.tablePreview.fieldNames.slice(0, 4).join(" · ")}
          </div>
        </div>
      ) : targetMemo.excerpt ? (
        <p className="line-clamp-4 rounded-xl bg-slate-50/90 px-3 py-2.5 text-xs leading-5 text-slate-600">
          {targetMemo.excerpt}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="solid"
          className="h-7 text-xs"
          onClick={() => onOpenNote(targetMemo.id, targetMemo.notebookId)}
        >
          {t("workbench.openNote")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          onClick={() => setPicking(true)}
        >
          {t("workbench.changePinnedNote")}
        </Button>
      </div>
    </div>
  );
};
