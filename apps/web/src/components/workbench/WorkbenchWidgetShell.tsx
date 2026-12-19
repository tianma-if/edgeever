import { Component, type ErrorInfo, type ReactNode } from "react";
import type {
  PluginWorkbenchWidgetAction,
  PluginWorkbenchWidgetChrome,
  PluginWorkbenchWidgetIcon,
} from "@edgeever/plugin-api";
import type { WorkbenchWidgetSize } from "@edgeever/shared";
import { ArrowDown, ArrowUp, EyeOff, MoreHorizontal, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { WorkbenchWidgetIcon } from "./WorkbenchWidgetIcon";

export const WORKBENCH_SIZE_SPAN_CLASS: Record<WorkbenchWidgetSize, string> = {
  compact: "md:col-span-3 xl:col-span-4",
  wide: "md:col-span-6 xl:col-span-8",
  full: "md:col-span-6 xl:col-span-12",
};

interface ErrorBoundaryState {
  error: Error | null;
}

class WorkbenchWidgetErrorBoundary extends Component<
  { fallbackTitle: string; resetKey: string | number; children: ReactNode },
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidUpdate(prevProps: { resetKey: string | number }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Workbench widget crashed", error, info);
  }

  override render() {
    if (this.state.error) {
      return (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5 text-xs text-rose-700">
          <div className="font-medium">{this.props.fallbackTitle}</div>
          <div className="mt-1 break-words opacity-90">{this.state.error.message}</div>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface WorkbenchWidgetShellProps {
  title: string;
  description?: string;
  sourceLabel?: string;
  icon?: PluginWorkbenchWidgetIcon;
  chrome?: PluginWorkbenchWidgetChrome;
  size: WorkbenchWidgetSize;
  allowedSizes: readonly WorkbenchWidgetSize[];
  canMoveUp: boolean;
  canMoveDown: boolean;
  headerActions?: PluginWorkbenchWidgetAction[];
  onHeaderAction?: (actionId: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  onChangeSize: (size: WorkbenchWidgetSize) => void;
  onMove: (direction: "up" | "down") => void;
  onHide: () => void;
  resetKey?: string | number;
  children: ReactNode;
}

export const WorkbenchWidgetShell = ({
  title,
  description,
  sourceLabel,
  icon,
  chrome = "card",
  size,
  allowedSizes,
  canMoveUp,
  canMoveDown,
  headerActions,
  onHeaderAction,
  onRefresh,
  refreshing = false,
  onChangeSize,
  onMove,
  onHide,
  resetKey = 0,
  children,
}: WorkbenchWidgetShellProps) => {
  const { t } = useTranslation();

  const controls = (
    <div className={cn(
      "flex shrink-0 items-center gap-1",
      chrome === "frameless" && "absolute right-2.5 top-2.5 z-10 rounded-lg border border-slate-200/80 bg-card/90 p-0.5 opacity-0 shadow-sm backdrop-blur-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100",
    )}>
      {headerActions?.map((action) => (
        <Button
          key={action.id}
          type="button"
          size="sm"
          variant={action.variant === "primary" ? "solid" : action.variant === "ghost" ? "ghost" : "outline"}
          disabled={action.disabled}
          className="h-7 px-2 text-xs"
          onClick={() => onHeaderAction?.(action.id)}
        >
          {action.label}
        </Button>
      ))}

      {onRefresh ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-slate-500 hover:text-slate-900"
              aria-label={t("workbench.refreshWidget")}
              disabled={refreshing}
              onClick={onRefresh}
            >
              <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("workbench.refreshWidget")}</TooltipContent>
        </Tooltip>
      ) : null}

      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7 text-slate-500 hover:text-slate-900"
                aria-label={t("workbench.widgetOptions")}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t("workbench.widgetOptions")}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-44">
          {allowedSizes.length > 1 ? (
            <>
              <DropdownMenuLabel className="text-[11px] text-slate-500">{t("workbench.sizeLabel")}</DropdownMenuLabel>
              {allowedSizes.map((candidate) => (
                <DropdownMenuItem
                  key={candidate}
                  className="justify-between text-xs"
                  onSelect={() => onChangeSize(candidate)}
                >
                  <span>{t(`workbench.sizes.${candidate}`)}</span>
                  {candidate === size ? <span className="text-[10px] font-semibold text-slate-500">✓</span> : null}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem className="gap-2 text-xs" disabled={!canMoveUp} onSelect={() => onMove("up")}>
            <ArrowUp className="h-3.5 w-3.5" />
            <span>{t("workbench.moveUp")}</span>
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2 text-xs" disabled={!canMoveDown} onSelect={() => onMove("down")}>
            <ArrowDown className="h-3.5 w-3.5" />
            <span>{t("workbench.moveDown")}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2 text-xs" onSelect={onHide}>
            <EyeOff className="h-3.5 w-3.5" />
            <span>{t("workbench.hideWidget")}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  if (chrome === "frameless") {
    return (
      <article
        aria-label={title}
        className={cn("group relative flex min-w-0 flex-col", WORKBENCH_SIZE_SPAN_CLASS[size])}
      >
        {controls}
        <div className="min-w-0 flex-1">
          <WorkbenchWidgetErrorBoundary fallbackTitle={t("workbench.widgetError")} resetKey={resetKey}>
            {children}
          </WorkbenchWidgetErrorBoundary>
        </div>
      </article>
    );
  }

  return (
    <article
      className={cn(
        "group flex min-w-0 flex-col rounded-2xl border border-slate-200/85 bg-card p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors",
        WORKBENCH_SIZE_SPAN_CLASS[size],
      )}
    >
      <header className="mb-3 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
            <WorkbenchWidgetIcon icon={icon} className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
              {sourceLabel ? (
                <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                  {sourceLabel}
                </span>
              ) : null}
            </div>
            {description ? (
              <p className="truncate text-xs text-slate-500">{description}</p>
            ) : null}
          </div>
        </div>
        {controls}
      </header>

      <div className="min-w-0 flex-1">
        <WorkbenchWidgetErrorBoundary fallbackTitle={t("workbench.widgetError")} resetKey={resetKey}>
          {children}
        </WorkbenchWidgetErrorBoundary>
      </div>
    </article>
  );
};
