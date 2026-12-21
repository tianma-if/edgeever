import { CircleUserRound, Notebook as NotebookIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  SidebarCollapseButton,
  SidebarRailButton,
  renderPluginSidebarIcon,
} from "@/components/notebook-pane/SidebarPrimitives";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { RegisteredPluginSidebarView } from "@/lib/plugins/plugin-host";

export const PLUGIN_ACTIVITY_BAR_WIDTH_PX = 48;

export const PluginSidebarActivityBar = ({
  views,
  activeViewKey,
  sidebarCollapsed,
  collapseShortcutLabel,
  settingsNotice = false,
  onSelectNotes,
  onSelectView,
  onOpenSettings,
  onToggleCollapsed,
}: {
  views: RegisteredPluginSidebarView[];
  activeViewKey: string | null;
  sidebarCollapsed: boolean;
  collapseShortcutLabel?: string;
  settingsNotice?: boolean;
  onSelectNotes: () => void;
  onSelectView: (view: RegisteredPluginSidebarView) => void;
  onOpenSettings: () => void;
  onToggleCollapsed: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <aside
        aria-label={t("plugins.sidebarViewSwitcher")}
        data-plugin-activity-bar="true"
        className="edgeever-activity-bar hidden w-12 shrink-0 flex-col items-center border-r border-[var(--workspace-divider)] bg-[var(--workspace-sidebar)] py-2.5 lg:flex"
      >
        <nav
          aria-label={t("plugins.sidebarViewSwitcher")}
          className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-1"
        >
          <SidebarRailButton
            active={activeViewKey === null && !sidebarCollapsed}
            icon={<NotebookIcon className="h-4 w-4" />}
            label={t("notebookPane.notebooks")}
            onClick={onSelectNotes}
          />
          {views.map((view) => {
            const key = `${view.pluginId}:${view.id}`;
            return (
              <SidebarRailButton
                key={key}
                active={activeViewKey === key && !sidebarCollapsed}
                icon={renderPluginSidebarIcon(view.icon)}
                label={view.title}
                onClick={() => onSelectView(view)}
              />
            );
          })}
        </nav>

        <div className="mt-auto flex shrink-0 flex-col items-center gap-1 border-t border-[var(--workspace-divider)] pt-2">
          <SidebarRailButton
            icon={<CircleUserRound className="h-4 w-4" />}
            label={t("notebookPane.profile")}
            notice={settingsNotice}
            onClick={onOpenSettings}
          />
          <SidebarCollapseButton
            collapsed={sidebarCollapsed}
            onToggle={onToggleCollapsed}
            className="h-9 w-9"
            tooltipSide="right"
            shortcutLabel={collapseShortcutLabel}
          />
        </div>
      </aside>
    </TooltipProvider>
  );
};
