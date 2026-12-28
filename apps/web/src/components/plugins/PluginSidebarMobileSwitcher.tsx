import { Notebook as NotebookIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { renderPluginSidebarIcon } from "@/components/notebook-pane/SidebarPrimitives";
import type { RegisteredPluginSidebarView } from "@/lib/plugins/plugin-host";
import { cn } from "@/lib/utils";

export const PluginSidebarMobileSwitcher = ({
  views,
  activeViewKey,
  onSelectNotes,
  onSelectView,
}: {
  views: RegisteredPluginSidebarView[];
  activeViewKey: string | null;
  onSelectNotes: () => void;
  onSelectView: (view: RegisteredPluginSidebarView) => void;
}) => {
  const { t } = useTranslation();

  if (views.length === 0) return null;

  return (
    <nav
      aria-label={t("plugins.sidebarViewSwitcher")}
      data-plugin-sidebar-mobile-switcher="true"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--workspace-divider)] bg-[var(--workspace-sidebar)] px-2 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] lg:hidden"
    >
      <button
        type="button"
        aria-current={activeViewKey === null ? "page" : undefined}
        onClick={onSelectNotes}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20",
          activeViewKey === null
            ? "edgeever-workspace-selection text-slate-950"
            : "text-slate-600 hover:bg-workspace-hover hover:text-slate-950",
        )}
      >
        <NotebookIcon className="h-3.5 w-3.5 shrink-0" />
        <span>{t("notebookPane.notebooks")}</span>
      </button>
      {views.map((view) => {
        const key = `${view.pluginId}:${view.id}`;
        const active = activeViewKey === key;
        return (
          <button
            key={key}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => onSelectView(view)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20",
              active
                ? "edgeever-workspace-selection text-slate-950"
                : "text-slate-600 hover:bg-workspace-hover hover:text-slate-950",
            )}
          >
            <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
              {renderPluginSidebarIcon(view.icon)}
            </span>
            <span className="max-w-28 truncate">{view.title}</span>
          </button>
        );
      })}
    </nav>
  );
};
