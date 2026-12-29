import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Bell,
  Bookmark,
  Calendar,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Compass,
  Inbox,
  LayoutGrid,
  ListTodo,
  Network,
  Puzzle,
  Rss,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { PluginSidebarIcon } from "@edgeever/plugin-api";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const NOTEBOOK_SIDEBAR_ID = "edgeever-notebook-sidebar";

export const renderPluginSidebarIcon = (icon: PluginSidebarIcon): ReactNode => {
  switch (icon) {
    case "layout-grid":
      return <LayoutGrid className="h-4 w-4" />;
    case "list-todo":
      return <ListTodo className="h-4 w-4" />;
    case "calendar":
      return <Calendar className="h-4 w-4" />;
    case "bell":
      return <Bell className="h-4 w-4" />;
    case "inbox":
      return <Inbox className="h-4 w-4" />;
    case "sparkles":
      return <Sparkles className="h-4 w-4" />;
    case "bookmark":
      return <Bookmark className="h-4 w-4" />;
    case "compass":
      return <Compass className="h-4 w-4" />;
    case "rss":
      return <Rss className="h-4 w-4" />;
    case "network":
      return <Network className="h-4 w-4" />;
    default:
      return <Puzzle className="h-4 w-4" />;
  }
};

export const SidebarNavButton = ({
  active = false,
  tone = "default",
  icon,
  label,
  badge,
  badgeTone = "default",
  onClick,
}: {
  active?: boolean;
  tone?: "default" | "warning";
  icon: ReactNode;
  label: string;
  badge?: number;
  badgeTone?: "default" | "danger";
  onClick: () => void;
}) => (
  <button
    className={cn(
      "flex h-9 w-full items-center gap-3 rounded-md px-3 text-left text-xs font-medium leading-none transition-all duration-200",
      tone === "warning"
        ? "text-amber-700 hover:bg-amber-50/70 hover:text-amber-800"
        : active
          ? "edgeever-workspace-selection text-slate-950 font-medium"
          : "text-slate-700 hover:bg-slate-50 hover:text-slate-950"
    )}
    type="button"
    aria-current={active ? "page" : undefined}
    onClick={onClick}
  >
    <span className="flex h-4 w-4 shrink-0 items-center justify-center transition-colors duration-200">{icon}</span>
    <span className="min-w-0 flex-1 truncate">{label}</span>
    {typeof badge === "number" && badge > 0 && (
      <span
        className={cn(
          "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none",
          badgeTone === "danger"
            ? "bg-rose-100 text-rose-700"
            : "bg-slate-100 text-slate-600",
        )}
      >
        {badge > 99 ? "99+" : badge}
      </span>
    )}
  </button>
);

export const SidebarShortcutButton = ({
  active = false,
  icon,
  label,
  onClick,
  showTooltip = true,
}: {
  active?: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
  showTooltip?: boolean;
}) => {
  const button = (
    <button
      className={cn(
        "flex h-8 min-w-0 w-full items-center justify-center rounded-md px-0 text-xs font-medium transition-colors duration-200",
        active ? "edgeever-workspace-selection text-slate-950" : "text-slate-600 hover:bg-slate-50 hover:text-slate-950"
      )}
      type="button"
      aria-current={active ? "page" : undefined}
      aria-label={label}
      onClick={onClick}
    >
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="sr-only">{label}</span>
    </button>
  );

  return showTooltip ? (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  ) : (
    button
  );
};

export const SidebarTrashShortcut = ({
  active = false,
  onOpenTrash,
  onEmptyTrash,
}: {
  active?: boolean;
  onOpenTrash: () => void;
  onEmptyTrash: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <div className="group relative min-w-0 [container-type:inline-size]">
      <SidebarShortcutButton active={active} icon={<Trash2 className="h-4 w-4" />} label={t("notebookPane.trash")} onClick={onOpenTrash} showTooltip={false} />
      <div className="pointer-events-none absolute right-0 top-full z-20 w-max pt-1 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
        <button
          className="relative flex h-8 items-center gap-1.5 rounded-md border border-rose-200 bg-card px-2 text-xs font-medium text-rose-700 shadow-lg shadow-slate-900/10 transition-colors before:absolute before:-top-1 before:right-[calc(50cqw-4px)] before:h-2 before:w-2 before:rotate-45 before:border-l before:border-t before:border-rose-200 before:bg-card hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/70"
          type="button"
          onClick={onEmptyTrash}
        >
          <Trash2 className="h-3.5 w-3.5" />
          {t("notebookPane.emptyTrash")}
        </button>
      </div>
    </div>
  );
};

export const SidebarSectionLabel = ({
  icon,
  label,
  collapsed = false,
  collapsible = false,
  onToggle,
  toggleLabel,
}: {
  icon: ReactNode;
  label: string;
  collapsed?: boolean;
  collapsible?: boolean;
  onToggle?: () => void;
  toggleLabel?: string;
}) => {
  const content = (
    <>
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate leading-4">{label}</span>
        {collapsible ? (
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ease-out",
              collapsed ? "-rotate-90" : "rotate-0",
            )}
            aria-hidden="true"
          />
        ) : null}
      </span>
    </>
  );
  const className = "flex h-9 min-w-0 flex-1 items-center gap-3 rounded-md px-3 text-left text-xs font-medium leading-none tracking-wide text-slate-500";

  if (!collapsible || !onToggle || !toggleLabel) {
    return <div className={className}>{content}</div>;
  }

  return (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className={cn(
              className,
              "transition-colors hover:bg-slate-50 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70",
            )}
            type="button"
            data-notebook-section-toggle
            aria-expanded={!collapsed}
            aria-label={toggleLabel}
            onClick={onToggle}
          >
            {content}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{toggleLabel}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export const SidebarCollapseButton = ({
  collapsed,
  onToggle,
  className,
  tooltipSide = "bottom",
  shortcutLabel,
}: {
  collapsed: boolean;
  onToggle: () => void;
  className?: string;
  tooltipSide?: "top" | "right" | "bottom" | "left";
  shortcutLabel?: string;
}) => {
  const { t } = useTranslation();
  const label = t(collapsed ? "notebookPane.expandSidebar" : "notebookPane.collapseSidebar");
  const tooltipLabel = shortcutLabel ? `${label} (${shortcutLabel})` : label;

  return (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20",
              className
            )}
            aria-label={label}
            aria-expanded={!collapsed}
            aria-controls={NOTEBOOK_SIDEBAR_ID}
            onClick={onToggle}
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" aria-hidden="true" /> : <ChevronsLeft className="h-4 w-4" aria-hidden="true" />}
          </button>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide}>{tooltipLabel}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export const SidebarRailButton = ({
  active = false,
  icon,
  label,
  notice = false,
  onClick,
  disabled = false,
}: {
  active?: boolean;
  icon: ReactNode;
  label: string;
  notice?: boolean;
  onClick: () => void;
  disabled?: boolean;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        disabled={disabled}
        aria-current={active ? "page" : undefined}
        aria-label={label}
        onClick={onClick}
        className={cn(
          "relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 disabled:cursor-not-allowed disabled:opacity-50",
          active && "edgeever-workspace-selection text-slate-950"
        )}
      >
        {icon}
        {notice ? <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-[var(--workspace-sidebar)]" /> : null}
      </button>
    </TooltipTrigger>
    <TooltipContent side="right">{label}</TooltipContent>
  </Tooltip>
);
