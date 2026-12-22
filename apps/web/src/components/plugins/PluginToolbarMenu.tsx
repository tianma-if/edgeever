import { useEffect, useId, useState, useSyncExternalStore, type ComponentType, type ReactNode } from "react";
import { ChevronDown, LoaderCircle, PanelRightOpen, Play, Puzzle, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PluginPanelDialog } from "@/components/plugins/PluginPanelDialog";
import {
  toggleCollapsedPluginGroupId,
  useCollapsedPluginGroupIdsPreference,
  writeCollapsedPluginGroupIdsPreference,
} from "@/components/plugins/plugin-toolbar-state";
import { cn } from "@/lib/utils";
import { getPluginToolbarGroups } from "@/lib/plugins/plugin-navigation";
import type {
  EdgeEverPluginHost,
  RegisteredPluginAction,
  RegisteredPluginPanel,
} from "@/lib/plugins/plugin-host";

const actionKey = (action: RegisteredPluginAction) => `${action.type}:${action.pluginId}:${action.id}`;

export type PluginToolbarGroup = ReturnType<typeof getPluginToolbarGroups>[number];

type MenuItemSlotProps = {
  className?: string;
  disabled?: boolean;
  onSelect?: (event: Event) => void;
  children: ReactNode;
};

type MenuSeparatorSlotProps = {
  className?: string;
};

export const PluginToolbarMenuBody = ({
  groups,
  collapsedGroupIds,
  pendingAction,
  runningActionKeys,
  error,
  onToggleGroup,
  onRunAction,
  onManage,
  MenuItem = DropdownMenuItem,
  MenuSeparator = DropdownMenuSeparator,
}: {
  groups: PluginToolbarGroup[];
  collapsedGroupIds: ReadonlySet<string>;
  pendingAction: string | null;
  runningActionKeys?: ReadonlySet<string>;
  error: string | null;
  onToggleGroup: (pluginId: string) => void;
  onRunAction: (action: RegisteredPluginAction) => void;
  onManage: () => void;
  MenuItem?: ComponentType<MenuItemSlotProps>;
  MenuSeparator?: ComponentType<MenuSeparatorSlotProps>;
}) => {
  const { t } = useTranslation();
  const groupIdPrefix = useId();

  const renderAction = (action: RegisteredPluginAction, prefix: string) => {
    const key = actionKey(action);
    const isRunning = pendingAction === key || Boolean(runningActionKeys?.has(key));
    return (
      <MenuItem
        key={`${prefix}:${key}`}
        className="gap-2"
        disabled={pendingAction !== null || isRunning}
        onSelect={(event) => {
          event.preventDefault();
          onRunAction(action);
        }}
      >
        {isRunning ? (
          <LoaderCircle className="h-4 w-4 animate-spin text-slate-500" />
        ) : action.type === "panel" ? (
          <PanelRightOpen className="h-4 w-4 text-slate-500" />
        ) : (
          <Play className="h-4 w-4 text-slate-500" />
        )}
        <span className="min-w-0 flex-1 truncate">{action.title}</span>
      </MenuItem>
    );
  };

  return (
    <>
      <div
        data-plugin-toolbar-scroll=""
        className="min-h-0 shrink overflow-y-auto overflow-x-hidden overscroll-contain"
      >
        {groups.length > 0 ? groups.map((group, index) => {
          const collapsed = collapsedGroupIds.has(group.pluginId);
          const groupContentId = `${groupIdPrefix}-group-${index}`;
          return (
            <div key={group.pluginId} data-plugin-toolbar-group={group.pluginId}>
              {index > 0 ? <MenuSeparator className="mx-0" /> : null}
              <button
                type="button"
                aria-expanded={!collapsed}
                aria-controls={groupContentId}
                aria-label={t(
                  collapsed ? "plugins.toolbar.expandGroup" : "plugins.toolbar.collapseGroup",
                  { name: group.name },
                )}
                onClick={() => onToggleGroup(group.pluginId)}
                className="flex w-full items-center gap-1.5 rounded-sm px-2 py-1.5 text-left text-xs font-semibold leading-5 text-slate-500 transition-colors hover:bg-[hsl(var(--accent))] hover:text-[hsl(var(--accent-foreground))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
              >
                <ChevronDown
                  className={cn("h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform", collapsed && "-rotate-90")}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate">{group.name}</span>
                {collapsed ? (
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-slate-500">
                    {group.actions.length}
                  </span>
                ) : null}
              </button>
              {!collapsed ? (
                <div id={groupContentId}>
                  {group.actions.map((action) => renderAction(action, group.pluginId))}
                </div>
              ) : null}
            </div>
          );
        }) : (
          <div className="px-2 py-5 text-center text-xs leading-5 text-slate-500">{t("plugins.toolbar.empty")}</div>
        )}
      </div>

      {error ? (
        <div role="alert" className="mx-1 my-1 shrink-0 rounded bg-rose-50 px-2 py-1.5 text-xs text-rose-700">
          {error}
        </div>
      ) : null}
      <MenuSeparator className="shrink-0" />
      <MenuItem className="shrink-0 gap-2" onSelect={onManage}>
        <Settings2 className="h-4 w-4 text-slate-500" />
        {t("plugins.toolbar.manage")}
      </MenuItem>
    </>
  );
};

export const PluginToolbarMenu = ({
  host,
  onManage,
  align = "end",
  side = "bottom",
  tooltipSide,
  className,
}: {
  host: EdgeEverPluginHost;
  onManage: () => void;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
  tooltipSide?: "top" | "right" | "bottom" | "left";
  className?: string;
}) => {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(host.subscribe, host.getSnapshot, host.getSnapshot);
  const [open, setOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activePanel, setActivePanel] = useState<RegisteredPluginPanel | null>(null);
  const collapsedGroupIds = useCollapsedPluginGroupIdsPreference();
  const activePanelPluginId = activePanel?.pluginId ?? null;
  const activePanelId = activePanel?.id ?? null;

  const groups = getPluginToolbarGroups(snapshot);
  const runningActionKeys = new Set(
    snapshot.runningCommands.map((item) => `command:${item.pluginId}:${item.commandId}`),
  );
  const hasActions = groups.some((group) => group.actions.length > 0);
  const activePanelRegistered = Boolean(activePanelPluginId && activePanelId && snapshot.panels.some(
    (panel) => panel.pluginId === activePanelPluginId && panel.id === activePanelId
  ));

  useEffect(() => {
    if (activePanelId && activePanelPluginId && !activePanelRegistered) setActivePanel(null);
  }, [activePanelId, activePanelPluginId, activePanelRegistered]);

  const openPanel = async (action: RegisteredPluginAction) => {
    const panel = snapshot.panels.find((item) => item.pluginId === action.pluginId && item.id === action.id);
    if (!panel) return;
    if (panel.presentation === "workspace") {
      setError(null);
      try {
        await host.openPanel(panel.pluginId, panel.id);
        setOpen(false);
      } catch (openError) {
        setError(openError instanceof Error ? openError.message : String(openError));
      }
      return;
    }
    setOpen(false);
    setActivePanel(panel);
  };

  const runAction = async (action: RegisteredPluginAction) => {
    if (action.type === "panel") {
      await openPanel(action);
      return;
    }
    const key = actionKey(action);
    setPendingAction(key);
    setError(null);
    try {
      await host.runCommand(action.pluginId, action.id);
      setOpen(false);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : String(actionError));
    } finally {
      setPendingAction(null);
    }
  };

  const handleToggleGroup = (pluginId: string) => {
    writeCollapsedPluginGroupIdsPreference(toggleCollapsedPluginGroupId(collapsedGroupIds, pluginId));
  };

  return (
    <>
      <DropdownMenu open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (nextOpen) setError(null); }}>
        <TooltipProvider delayDuration={0} skipDelayDuration={0}>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  className={cn("relative hidden h-8 w-8 text-slate-600 hover:bg-slate-50 hover:text-slate-950 focus-visible:ring-2 focus-visible:ring-slate-900/20 lg:inline-flex", className)}
                  size="icon"
                  variant="ghost"
                  aria-label={t("plugins.toolbar.open")}
                >
                  <Puzzle className="h-4 w-4" />
                  {hasActions ? <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-card" aria-hidden="true" /> : null}
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side={tooltipSide ?? side}>{t("plugins.toolbar.open")}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <DropdownMenuContent
          align={align}
          side={side}
          className="flex max-h-[min(calc(var(--radix-dropdown-menu-content-available-height,32rem)-0.5rem),28rem)] w-72 flex-col overflow-hidden"
        >
          <PluginToolbarMenuBody
            groups={groups}
            collapsedGroupIds={collapsedGroupIds}
            pendingAction={pendingAction}
            runningActionKeys={runningActionKeys}
            error={error}
            onToggleGroup={handleToggleGroup}
            onRunAction={(action) => { void runAction(action); }}
            onManage={() => { setOpen(false); onManage(); }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      <PluginPanelDialog host={host} panel={activePanel} onClose={() => setActivePanel(null)} />
    </>
  );
};
