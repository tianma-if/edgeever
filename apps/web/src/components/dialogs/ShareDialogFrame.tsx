import { Check, Clock3, Copy, Eye, EyeOff, Globe, Users } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME,
  SHARE_DIALOG_WIDTH_CLASS_NAME,
} from "./share-dialog-layout";

export type ShareDialogTab = "public" | "internal";
export type ShareCopyState = "idle" | "copied" | "error";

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
  const dialogContentRef = useRef<HTMLDivElement>(null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogContentRef}
        className={`${SHARE_DIALOG_WIDTH_CLASS_NAME} max-h-[85dvh] overflow-y-auto`}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          dialogContentRef.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="space-y-1.5 text-left">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            {activeTab === "internal"
              ? <Users className="h-5 w-5 text-slate-700" />
              : publicIcon ?? <Globe className="h-5 w-5 text-slate-700" />}
            <span className="truncate">{title}</span>
          </DialogTitle>
          {description ? (
            <DialogDescription className="text-xs leading-5 text-slate-500">
              {description}
            </DialogDescription>
          ) : null}
        </DialogHeader>

        <div
          className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
          role="tablist"
          aria-label={tabLabel}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "public"}
            onClick={() => onTabChange("public")}
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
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
            className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "internal"
                ? "bg-card text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {t("sharing.internalTab")}
          </button>
        </div>

        <div className="min-w-0 space-y-4">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

export const ShareDialogCurrentLink = ({
  url,
  copyState,
  copyLabel,
  copyFailedLabel,
  copiedLabel,
  onCopy,
  extraActions,
}: {
  url: string;
  copyState: ShareCopyState;
  copyLabel: string;
  copyFailedLabel: string;
  copiedLabel: string;
  onCopy: () => void;
  extraActions?: ReactNode;
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Input
        value={url}
        readOnly
        aria-label={t("sharing.linkLabel")}
        className="min-w-0 font-mono text-xs"
      />
      {extraActions}
      <Button
        variant={copyState === "copied" ? "solid" : copyState === "error" ? "danger" : "outline"}
        className={cn(
          "min-w-28 shrink-0 self-end sm:self-auto",
          copyState === "copied" && SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME,
        )}
        aria-live="polite"
        onClick={onCopy}
      >
        {copyState === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        {copyState === "copied"
          ? copiedLabel
          : copyState === "error"
            ? copyFailedLabel
            : copyLabel}
      </Button>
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
  icon: ReactNode;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) => {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3 border-t border-slate-100 pt-3">
      <label htmlFor={id} className="flex min-w-0 cursor-pointer items-start gap-2 text-xs leading-5 text-slate-700">
        <span className="mt-0.5 shrink-0 text-slate-500">{icon}</span>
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
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
};