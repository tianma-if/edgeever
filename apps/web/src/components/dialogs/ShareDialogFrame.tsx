import { Check, Clock3, Copy, ExternalLink, Eye, EyeOff, Globe, Info, Link2, List, Users, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useInRouterContext, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  SHARE_DIALOG_CARD_BODY_CLASS_NAME,
  SHARE_DIALOG_CARD_CLASS_NAME,
  SHARE_DIALOG_CARD_TITLE_CLASS_NAME,
  SHARE_DIALOG_WIDTH_CLASS_NAME,
} from "./share-dialog-layout";

export type ShareDialogTab = "public" | "internal";
export type ShareCopyState = "idle" | "copied" | "error";

const ShareManagementLink = ({
  routerLink,
  onOpenChange,
}: {
  routerLink: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { t } = useTranslation();
  const className = "inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs text-slate-600 transition-colors hover:border-[var(--brand-green-border)] hover:bg-[var(--brand-green-soft)] hover:text-[var(--brand-green-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20";
  const content = (
    <>
      <List className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="hidden sm:inline">{t("sharing.viewAll")}</span>
    </>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {routerLink ? (
          <Link to="/settings?tab=sharing" onClick={() => onOpenChange(false)} aria-label={t("sharing.viewAll")} className={className}>
            {content}
          </Link>
        ) : (
          <a href="/settings?tab=sharing" onClick={() => onOpenChange(false)} aria-label={t("sharing.viewAll")} className={className}>
            {content}
          </a>
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom">{t("sharing.viewAll")}</TooltipContent>
    </Tooltip>
  );
};

const RouterShareManagementLink = ({ onOpenChange }: { onOpenChange: (open: boolean) => void }) => {
  const location = useLocation();
  if (location.pathname === "/settings") return null;
  return <ShareManagementLink routerLink onOpenChange={onOpenChange} />;
};

export const ShareDialogFrame = ({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  title,
  description,
  publicIcon,
  tabLabel,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: ShareDialogTab;
  onTabChange: (tab: ShareDialogTab) => void;
  title: string;
  description?: ReactNode;
  publicIcon?: ReactNode;
  tabLabel: string;
  children: ReactNode;
  footer?: ReactNode;
}) => {
  const { t } = useTranslation();
  const inRouter = useInRouterContext();
  const dialogContentRef = useRef<HTMLDivElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogContentRef}
        showCloseButton={false}
        className={`${SHARE_DIALOG_WIDTH_CLASS_NAME} flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-[14px] border-slate-200 p-0`}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          dialogContentRef.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="shrink-0 space-y-1 px-4 pb-2.5 pt-3.5 text-left">
          <div className="flex min-w-0 items-center gap-2.5">
            <DialogTitle className="flex min-w-0 flex-1 items-center gap-2 text-[15px] font-semibold">
              {activeTab === "internal"
                ? <Users className="h-5 w-5 shrink-0 text-slate-700" />
                : publicIcon ?? <Globe className="h-5 w-5 shrink-0 text-slate-700" />}
              <span className="truncate">{title}</span>
            </DialogTitle>
            <div className="flex shrink-0 items-center gap-1.5">
              {inRouter
                ? <RouterShareManagementLink onOpenChange={onOpenChange} />
                : <ShareManagementLink routerLink={false} onOpenChange={onOpenChange} />}
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="h-8 w-8 text-slate-500"
                  aria-label={t("common.close")}
                >
                  <X className="h-4 w-4" />
                </Button>
              </DialogClose>
            </div>
          </div>
          {description ? (
            <DialogDescription className="truncate pl-[26px] text-xs leading-5 text-slate-500">
              {description}
            </DialogDescription>
          ) : null}
        </DialogHeader>

        <div
          className="mx-4 grid shrink-0 grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
          role="tablist"
          aria-label={tabLabel}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "public"}
            onClick={() => onTabChange("public")}
            className={`flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
              activeTab === "public"
                ? "bg-card text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            {t("sharing.publicTab")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "internal"}
            onClick={() => onTabChange("internal")}
            className={`flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
              activeTab === "internal"
                ? "bg-card text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {t("sharing.internalTab")}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2 pt-3.5">
          <div className="min-w-0 space-y-3">{children}</div>
        </div>
        {footer ? (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-4 pb-4 pt-3 [&>button]:w-full sm:[&>button]:w-auto">
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export const ShareDialogCard = ({
  title,
  icon,
  status,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  icon?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) => (
  <section className={cn(SHARE_DIALOG_CARD_CLASS_NAME, className)}>
    {title ? (
      <div className={SHARE_DIALOG_CARD_TITLE_CLASS_NAME}>
        {icon ? <span className="shrink-0">{icon}</span> : null}
        <span>{title}</span>
        {status ? <span className="ml-auto">{status}</span> : null}
      </div>
    ) : null}
    <div className={cn(SHARE_DIALOG_CARD_BODY_CLASS_NAME, bodyClassName)}>
      {children}
    </div>
  </section>
);

export const ShareDialogCurrentLink = ({
  url,
  label,
  help,
  copyState,
  copyLabel,
  copyFailedLabel,
  copiedLabel,
  copyDisabled = false,
  onOpen,
  openLabel,
  emphasis = "primary",
  onCopy,
}: {
  url: string;
  label?: string;
  help?: string;
  copyState: ShareCopyState;
  copyLabel: string;
  copyFailedLabel: string;
  copiedLabel: string;
  copyDisabled?: boolean;
  onOpen?: () => void;
  openLabel?: string;
  emphasis?: "primary" | "secondary";
  onCopy: () => void;
}) => {
  const { t } = useTranslation();
  const tooltipLabel = copyState === "copied"
    ? copiedLabel
    : copyState === "error"
      ? copyFailedLabel
      : copyLabel;
  const resolvedOpenLabel = openLabel ?? t("sharing.open");

  return (
    <div className="space-y-1.5">
      <div className="flex min-h-5 items-center gap-1.5">
        <span className="text-xs font-medium leading-5 text-slate-800">
          {label ?? t("sharing.currentLinkLabel")}
        </span>
        {help ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                aria-label={help}
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-72 whitespace-normal leading-4">
              {help}
            </TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      <div
        className={cn(
          "flex min-h-11 items-center gap-2 rounded-md border px-2.5 transition-[border-color,box-shadow,background-color] focus-within:border-[var(--brand-green-border)] focus-within:ring-[3px] focus-within:ring-[var(--brand-green-soft)]",
          emphasis === "primary"
            ? "border-slate-200 bg-card hover:border-[var(--brand-green-border)]"
            : "border-slate-200/80 bg-slate-50/70 hover:border-slate-300 hover:bg-card",
        )}
      >
        <Link2
          className={cn("h-4 w-4 shrink-0", emphasis === "primary" ? "text-slate-500" : "text-slate-400")}
          aria-hidden="true"
        />
        <span
          className={cn(
            "min-w-0 flex-1 select-text truncate font-mono text-xs",
            emphasis === "primary" ? "text-slate-700" : "text-slate-500",
          )}
          aria-label={`${label ?? t("sharing.currentLinkLabel")}: ${url}`}
        >
          {url}
        </span>
        {copyState === "copied" ? (
          <span className="hidden shrink-0 items-center gap-1 text-[11px] font-medium text-[var(--brand-green-text)] sm:inline-flex" aria-live="polite">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {copiedLabel}
          </span>
        ) : copyState === "error" ? (
          <span className="hidden shrink-0 text-[11px] font-medium text-rose-600 sm:inline" aria-live="polite">
            {copyFailedLabel}
          </span>
        ) : null}
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="edgeever-coarse-target h-8 w-8 text-slate-500 hover:text-slate-900"
                aria-label={tooltipLabel}
                disabled={copyDisabled}
                onClick={onCopy}
              >
                {copyState === "copied"
                  ? <Check className="h-4 w-4 text-[var(--brand-green-text)]" />
                  : <Copy className="h-4 w-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="whitespace-nowrap">{tooltipLabel}</TooltipContent>
          </Tooltip>
          {onOpen ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className={cn(
                    "edgeever-coarse-target h-8 w-8",
                    emphasis === "primary" ? "text-slate-500 hover:text-slate-900" : "text-slate-400 hover:text-slate-700",
                  )}
                  aria-label={resolvedOpenLabel}
                  onClick={onOpen}
                >
                  <ExternalLink className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="whitespace-nowrap">{resolvedOpenLabel}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      </div>
    </div>
  );
};

const formatShareViewDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("/");
};

export const ShareDialogViewStats = ({
  trackViews = false,
  viewCount,
  lastViewedAt,
  formatDate = formatShareViewDate,
  children,
}: {
  trackViews?: boolean;
  viewCount: number;
  lastViewedAt?: string | null;
  formatDate?: (value: string) => string;
  children?: ReactNode;
}) => {
  const { t } = useTranslation();
  const countText = trackViews
    ? t("sharing.viewsCount", { count: viewCount })
    : t("sharing.viewsCountUntracked");
  const timeText = trackViews
    ? t("sharing.viewsLast", { date: lastViewedAt ? formatDate(lastViewedAt) : "-" })
    : t("sharing.viewsTimeUntracked");
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5 text-slate-500">
      <span className="inline-flex items-center gap-1.5">
        {trackViews
          ? <Eye className="h-3.5 w-3.5 shrink-0" />
          : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
        {countText}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Clock3 className="h-3.5 w-3.5 shrink-0" />
        {timeText}
      </span>
      {children}
    </div>
  );
};

export const ShareDialogSettingSwitch = ({
  icon,
  label,
  hint,
  checked,
  disabled = false,
  onCheckedChange,
}: {
  icon?: ReactNode;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) => {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3">
      <label htmlFor={id} className="flex min-w-0 cursor-pointer items-start gap-2.5 text-xs leading-5 text-slate-700">
        {icon ? <span className="mt-0.5 shrink-0 text-slate-500">{icon}</span> : null}
        <span className="min-w-0">
          <span className="block font-medium text-slate-800">{label}</span>
          {hint ? <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{hint}</span> : null}
        </span>
      </label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-label={label}
        className="mt-0.5"
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
};
