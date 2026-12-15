import { Check, Copy, Eye, Globe, Users } from "lucide-react";
import { useRef, type ReactNode } from "react";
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

export const ShareDialogViewStats = ({
  viewCount,
  lastViewedAt,
  formatDate,
}: {
  viewCount: number;
  lastViewedAt?: string | null;
  formatDate: (value: string) => string;
}) => {
  const { t } = useTranslation();
  return (
    <p className="flex items-center gap-1.5 text-xs leading-5 text-slate-500">
      <Eye className="h-3.5 w-3.5 shrink-0" />
      {viewCount > 0
        ? [
            t("sharing.viewsCount", { count: viewCount }),
            lastViewedAt ? t("sharing.viewsLast", { date: formatDate(lastViewedAt) }) : null,
          ].filter(Boolean).join(" · ")
        : t("sharing.viewsNone")}
    </p>
  );
};
