import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import type { PluginWorkbenchWidgetIcon } from "@edgeever/plugin-api";
import {
  BUILTIN_WORKBENCH_WIDGET_DESCRIPTORS,
  BUILTIN_WORKBENCH_WIDGET_IDS,
  moveWorkbenchWidget,
  pluginWorkbenchWidgetKey,
  reconcileWorkbenchWidgets,
  setWorkbenchOpenOnStartup,
  setWorkbenchWidgetConfig,
  setWorkbenchWidgetSize,
  setWorkbenchWidgetVisible,
  type MemoSummary,
  type NoteCreateKind,
  type Notebook,
  type WorkbenchPreferences,
  type WorkbenchWidgetConfigValue,
  type WorkbenchWidgetDescriptor,
  type WorkbenchWidgetSize,
} from "@edgeever/shared";
import { ArrowLeft, LayoutGrid, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { EdgeEverPluginHost, RegisteredPluginWorkbenchWidget } from "@/lib/plugins/plugin-host";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  PinnedNoteFocusWidgetBody,
  PinnedNotesWidgetBody,
  QuickActionsWidgetBody,
  RecentNotesWidgetBody,
  WorkspaceOverviewWidgetBody,
} from "./WorkbenchBuiltinWidgets";
import { WorkbenchCustomizeDialog, type CustomizableWorkbenchWidgetItem } from "./WorkbenchCustomizeDialog";
import { WorkbenchPluginWidget } from "./WorkbenchPluginWidget";
import { WorkbenchWidgetShell } from "./WorkbenchWidgetShell";

interface ResolvedWorkbenchDescriptor extends WorkbenchWidgetDescriptor {
  kind: "builtin" | "plugin";
  title: string;
  description?: string;
  sourceLabel: string;
  icon: PluginWorkbenchWidgetIcon;
  pluginWidget?: RegisteredPluginWorkbenchWidget;
}

export interface WorkbenchPaneProps {
  pluginHost: EdgeEverPluginHost;
  repository: EdgeEverRepository;
  preferences: WorkbenchPreferences;
  onUpdatePreferences: (updater: WorkbenchPreferences | ((current: WorkbenchPreferences) => WorkbenchPreferences)) => void;
  onResetPreferences: () => void;
  memos: MemoSummary[];
  totalMemoCount: number;
  notebooks: Notebook[];
  canCreateMemo: boolean;
  isCreatingMemo: boolean;
  onCreateMemo: (kind?: NoteCreateKind) => void;
  onOpenNote: (memoId: string, notebookId?: string) => void;
  onOpenAllNotes: () => void;
  onOpenTags: () => void;
  onOpenTemplates: () => void;
  onOpenPluginMarketplace: () => void;
  onClose: () => void;
}

export const WorkbenchPane = ({
  pluginHost,
  repository,
  preferences,
  onUpdatePreferences,
  onResetPreferences,
  memos,
  totalMemoCount,
  notebooks,
  canCreateMemo,
  isCreatingMemo,
  onCreateMemo,
  onOpenNote,
  onOpenAllNotes,
  onOpenTags,
  onOpenTemplates,
  onOpenPluginMarketplace,
  onClose,
}: WorkbenchPaneProps) => {
  const { t } = useTranslation();
  const pluginSnapshot = useSyncExternalStore(pluginHost.subscribe, pluginHost.getSnapshot, pluginHost.getSnapshot);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const notebookNameById = useMemo(
    () => new Map(notebooks.map((nb) => [nb.id, nb.name])),
    [notebooks],
  );

  const extensionNameById = useMemo(
    () => new Map(pluginSnapshot.extensions.map((ext) => [ext.manifest.id, ext.manifest.name])),
    [pluginSnapshot.extensions],
  );

  const { pinnedCount, tagCount } = useMemo(() => {
    const tags = new Set<string>();
    let pinned = 0;
    for (const memo of memos) {
      if (memo.isDeleted || memo.rowPage) continue;
      if (memo.isPinned) pinned += 1;
      for (const tag of memo.tags) tags.add(tag);
    }
    return { pinnedCount: pinned, tagCount: tags.size };
  }, [memos]);

  const availableDescriptors = useMemo<ResolvedWorkbenchDescriptor[]>(() => {
    const builtinMeta: Record<string, { title: string; description: string; icon: PluginWorkbenchWidgetIcon }> = {
      [BUILTIN_WORKBENCH_WIDGET_IDS.quickActions]: {
        title: t("workbench.builtins.quickActions.title"),
        description: t("workbench.builtins.quickActions.description"),
        icon: "sparkles",
      },
      [BUILTIN_WORKBENCH_WIDGET_IDS.overview]: {
        title: t("workbench.builtins.overview.title"),
        description: t("workbench.builtins.overview.description"),
        icon: "activity",
      },
      [BUILTIN_WORKBENCH_WIDGET_IDS.recentNotes]: {
        title: t("workbench.builtins.recentNotes.title"),
        description: t("workbench.builtins.recentNotes.description"),
        icon: "clock",
      },
      [BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNotes]: {
        title: t("workbench.builtins.pinnedNotes.title"),
        description: t("workbench.builtins.pinnedNotes.description"),
        icon: "bookmark",
      },
      [BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote]: {
        title: t("workbench.builtins.pinnedNote.title"),
        description: t("workbench.builtins.pinnedNote.description"),
        icon: "file-text",
      },
    };

    const builtins: ResolvedWorkbenchDescriptor[] = BUILTIN_WORKBENCH_WIDGET_DESCRIPTORS.map((item) => ({
      ...item,
      kind: "builtin",
      title: builtinMeta[item.key]?.title ?? item.key,
      description: builtinMeta[item.key]?.description,
      sourceLabel: t("workbench.builtinSource"),
      icon: builtinMeta[item.key]?.icon ?? "layout-grid",
    }));

    const plugins: ResolvedWorkbenchDescriptor[] = pluginSnapshot.workbenchWidgets.map((widget) => ({
      key: pluginWorkbenchWidgetKey(widget.pluginId, widget.id),
      defaultSize: widget.defaultSize,
      allowedSizes: widget.allowedSizes,
      defaultVisible: widget.defaultEnabled,
      kind: "plugin",
      title: widget.title,
      description: widget.description,
      sourceLabel: extensionNameById.get(widget.pluginId) ?? widget.pluginId,
      icon: widget.icon,
      pluginWidget: widget,
    }));

    return [...builtins, ...plugins];
  }, [extensionNameById, pluginSnapshot.workbenchWidgets, t]);

  const reconciled = useMemo(
    () => reconcileWorkbenchWidgets(preferences, availableDescriptors),
    [availableDescriptors, preferences],
  );

  const visibleWidgets = useMemo(
    () => reconciled.filter((entry) => entry.placement.visible),
    [reconciled],
  );

  const descriptorDefaultsByKey = useMemo(
    () => new Map(availableDescriptors.map((item) => [item.key, { defaultSize: item.defaultSize, defaultVisible: item.defaultVisible }])),
    [availableDescriptors],
  );

  const handleToggleVisible = useCallback((key: string, visible: boolean) => {
    onUpdatePreferences((current) => setWorkbenchWidgetVisible(current, key, visible, descriptorDefaultsByKey.get(key)));
  }, [descriptorDefaultsByKey, onUpdatePreferences]);

  const handleChangeSize = useCallback((key: string, size: WorkbenchWidgetSize) => {
    onUpdatePreferences((current) => setWorkbenchWidgetSize(current, key, size, descriptorDefaultsByKey.get(key)));
  }, [descriptorDefaultsByKey, onUpdatePreferences]);

  const handleUpdateConfig = useCallback((key: string, patch: Record<string, WorkbenchWidgetConfigValue>) => {
    onUpdatePreferences((current) => setWorkbenchWidgetConfig(current, key, patch, descriptorDefaultsByKey.get(key)));
  }, [descriptorDefaultsByKey, onUpdatePreferences]);

  const handleMove = useCallback((key: string, direction: "up" | "down", visibleOnly: boolean) => {
    const order = (visibleOnly ? visibleWidgets : reconciled).map((entry) => entry.descriptor.key);
    onUpdatePreferences((current) => {
      // Ensure every reconciled item is present in preferences before reordering
      let next = current;
      for (const entry of reconciled) {
        if (!next.widgets.some((item) => item.key === entry.descriptor.key)) {
          next = setWorkbenchWidgetVisible(next, entry.descriptor.key, entry.placement.visible, descriptorDefaultsByKey.get(entry.descriptor.key));
        }
      }
      return moveWorkbenchWidget(next, key, direction, order);
    });
  }, [descriptorDefaultsByKey, onUpdatePreferences, reconciled, visibleWidgets]);

  const customizableItems = useMemo<CustomizableWorkbenchWidgetItem[]>(
    () =>
      reconciled.map(({ descriptor, placement }) => ({
        key: descriptor.key,
        title: descriptor.title,
        description: descriptor.description,
        sourceLabel: descriptor.sourceLabel,
        icon: descriptor.icon,
        allowedSizes: descriptor.allowedSizes,
        placement,
      })),
    [reconciled],
  );

  return (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <div className="flex h-full min-h-0 flex-col bg-workspace-editor">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-3.5 sm:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 shrink-0 text-slate-600 lg:hidden"
              aria-label={t("notebookPane.backToList")}
              onClick={onClose}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold tracking-tight text-slate-900">
                {t("workbench.title")}
              </h1>
              <p className="truncate text-xs text-slate-500">
                {t("workbench.subtitle")}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-slate-600 hover:text-slate-900"
                  aria-label={t("workbench.refreshAll")}
                  onClick={() => setRefreshTick((tick) => tick + 1)}
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("workbench.refreshAll")}</TooltipContent>
            </Tooltip>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
              onClick={() => setCustomizeOpen(true)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{t("workbench.customizeButton")}</span>
            </Button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7">
          <div className="mx-auto max-w-[1440px]">
            {visibleWidgets.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-card px-6 py-14 text-center">
                <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                  <LayoutGrid className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="text-sm font-semibold text-slate-900">{t("workbench.allHiddenTitle")}</div>
                <p className="mt-1 max-w-sm text-xs text-slate-500">{t("workbench.allHiddenDescription")}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="solid"
                  className="mt-4 h-8 text-xs"
                  onClick={() => setCustomizeOpen(true)}
                >
                  {t("workbench.customizeButton")}
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-6 xl:grid-cols-12">
                {visibleWidgets.map(({ descriptor, placement }, index) => {
                  const canMoveUp = index > 0;
                  const canMoveDown = index < visibleWidgets.length - 1;

                  if (descriptor.kind === "plugin" && descriptor.pluginWidget) {
                    return (
                      <WorkbenchPluginWidget
                        key={descriptor.key}
                        host={pluginHost}
                        widget={descriptor.pluginWidget}
                        pluginName={descriptor.sourceLabel}
                        size={placement.size}
                        globalRefreshTick={refreshTick}
                        canMoveUp={canMoveUp}
                        canMoveDown={canMoveDown}
                        onOpenNote={(noteId) => onOpenNote(noteId)}
                        onChangeSize={(size) => handleChangeSize(descriptor.key, size)}
                        onMove={(direction) => handleMove(descriptor.key, direction, true)}
                        onHide={() => handleToggleVisible(descriptor.key, false)}
                      />
                    );
                  }

                  return (
                    <WorkbenchWidgetShell
                      key={descriptor.key}
                      title={descriptor.title}
                      description={descriptor.description}
                      icon={descriptor.icon}
                      size={placement.size}
                      allowedSizes={descriptor.allowedSizes}
                      canMoveUp={canMoveUp}
                      canMoveDown={canMoveDown}
                      onChangeSize={(size) => handleChangeSize(descriptor.key, size)}
                      onMove={(direction) => handleMove(descriptor.key, direction, true)}
                      onHide={() => handleToggleVisible(descriptor.key, false)}
                      resetKey={refreshTick}
                    >
                      {descriptor.key === BUILTIN_WORKBENCH_WIDGET_IDS.quickActions ? (
                        <QuickActionsWidgetBody
                          canCreateMemo={canCreateMemo}
                          isCreatingMemo={isCreatingMemo}
                          onCreateMemo={onCreateMemo}
                          onOpenTemplates={onOpenTemplates}
                          onOpenPluginMarketplace={onOpenPluginMarketplace}
                        />
                      ) : descriptor.key === BUILTIN_WORKBENCH_WIDGET_IDS.overview ? (
                        <WorkspaceOverviewWidgetBody
                          totalMemoCount={totalMemoCount}
                          notebooksCount={notebooks.length}
                          pinnedCount={pinnedCount}
                          tagCount={tagCount}
                          onOpenAllNotes={onOpenAllNotes}
                          onOpenTags={onOpenTags}
                        />
                      ) : descriptor.key === BUILTIN_WORKBENCH_WIDGET_IDS.recentNotes ? (
                        <RecentNotesWidgetBody
                          memos={memos}
                          notebookNameById={notebookNameById}
                          onOpenNote={(memoId, notebookId) => onOpenNote(memoId, notebookId)}
                        />
                      ) : descriptor.key === BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNotes ? (
                        <PinnedNotesWidgetBody
                          memos={memos}
                          notebookNameById={notebookNameById}
                          onOpenNote={(memoId, notebookId) => onOpenNote(memoId, notebookId)}
                        />
                      ) : descriptor.key === BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote ? (
                        <PinnedNoteFocusWidgetBody
                          config={placement.config}
                          memos={memos}
                          notebooks={notebooks}
                          repository={repository}
                          onUpdateConfig={(patch) => handleUpdateConfig(descriptor.key, patch)}
                          onOpenNote={(memoId, notebookId) => onOpenNote(memoId, notebookId)}
                        />
                      ) : null}
                    </WorkbenchWidgetShell>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <WorkbenchCustomizeDialog
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          openOnStartup={preferences.openOnStartup}
          onToggleOpenOnStartup={(enabled) =>
            onUpdatePreferences((current) => setWorkbenchOpenOnStartup(current, enabled))
          }
          items={customizableItems}
          onToggleVisible={handleToggleVisible}
          onChangeSize={handleChangeSize}
          onMove={(key, direction) => handleMove(key, direction, false)}
          onReset={onResetPreferences}
          onOpenPluginMarketplace={onOpenPluginMarketplace}
        />
      </div>
    </TooltipProvider>
  );
};
