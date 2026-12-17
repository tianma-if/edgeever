import { Check, Info, LoaderCircle } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  SHARE_EXPIRY_PRESET_DAYS,
  shareExpiryFromDateInput,
  shareExpiryFromPreset,
  toDateInputValue,
} from "@/lib/share-expiry";

const presetLabelKeys: Record<(typeof SHARE_EXPIRY_PRESET_DAYS)[number], string> = {
  1: "sharing.expiry1Day",
  7: "sharing.expiry7Days",
  30: "sharing.expiry30Days",
};

const formatShareDate = (value: string) => {
  const date = new Date(value);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("/");
};

export const ShareExpiryControls = ({
  expiresAt,
  expired,
  busy,
  invalid,
  className,
  onChange,
}: {
  expiresAt: string | null;
  /** Decided by the server; the dialog never compares the expiry itself. */
  expired: boolean;
  busy: boolean;
  invalid: boolean;
  className?: string;
  onChange: (expiresAt: string | null) => void;
}) => {
  const { t } = useTranslation();
  const dateInputId = useId();
  const [customOpen, setCustomOpen] = useState(false);
  const [customDate, setCustomDate] = useState("");
  const [missingDate, setMissingDate] = useState(false);
  const [submittedCustomExpiresAt, setSubmittedCustomExpiresAt] = useState<string | null>(null);
  useEffect(() => {
    if (customOpen) return;
    setCustomDate(expiresAt ? toDateInputValue(new Date(expiresAt)) : "");
    setMissingDate(false);
    setSubmittedCustomExpiresAt(null);
  }, [customOpen, expiresAt]);
  useEffect(() => {
    if (!submittedCustomExpiresAt || expiresAt !== submittedCustomExpiresAt) return;
    setSubmittedCustomExpiresAt(null);
    setCustomOpen(false);
    setMissingDate(false);
  }, [expiresAt, submittedCustomExpiresAt]);

  // The end of today is still in the future; the server rejects anything that is not.
  const today = toDateInputValue(new Date());
  const customExpiresAt = shareExpiryFromDateInput(customDate);
  const selected = customOpen ? "custom" : expiresAt ? "current" : "never";
  const dateLabel = expiresAt ? formatShareDate(expiresAt) : "";
  const statusLabel = expired
    ? t("sharing.expiredBadge")
    : customOpen
      ? t("sharing.expiryPending")
      : expiresAt
        ? t("sharing.expiresOn", { date: dateLabel })
        : t("sharing.expiryNever");
  const hint = missingDate
    ? t("sharing.expiryChooseDate")
    : customOpen
      ? t("sharing.expiryCustomHint")
      : expired
        ? `${t("sharing.expiredOn", { date: dateLabel })} · ${t("sharing.expiredNotice")}`
        : expiresAt
          ? `${t("sharing.expiresOn", { date: dateLabel })} · ${t("sharing.expiryHint")}`
          : t("sharing.expiryHint");

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex min-h-5 items-center gap-2">
        <span className="flex items-center gap-1.5 text-xs font-medium leading-5 text-slate-800">
          <span>{t("sharing.expiryLabel")}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                aria-label={t("sharing.expiryLabel")}
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-72 whitespace-normal leading-4">
              {t("sharing.expiryHint")}
            </TooltipContent>
          </Tooltip>
        </span>
        <span
          className={cn(
            "ml-auto inline-flex h-[22px] shrink-0 items-center rounded-full px-2 text-[11px] font-medium",
            expired
              ? "bg-rose-50 text-rose-700"
              : customOpen
                ? "bg-slate-100 text-slate-600"
                : "bg-[var(--brand-green-soft)] text-[var(--brand-green-text)]",
          )}
          data-expiry-status
        >
          {statusLabel}
        </span>
      </div>

      <form
        className={cn(
          "grid gap-2",
          customOpen
            ? "grid-cols-[minmax(0,1fr)_36px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px]"
            : "grid-cols-1",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          if (!customExpiresAt) {
            setMissingDate(true);
            return;
          }
          if (busy) return;
          setMissingDate(false);
          setSubmittedCustomExpiresAt(customExpiresAt);
          onChange(customExpiresAt);
        }}
      >
        <div className={cn("min-w-0", customOpen && "col-span-2 sm:col-span-1")}>
          <Select
            value={selected}
            disabled={busy}
            onValueChange={(value) => {
              if (value === "custom") {
                setCustomOpen(true);
                setMissingDate(false);
                setSubmittedCustomExpiresAt(null);
                return;
              }
              setCustomOpen(false);
              setMissingDate(false);
              setSubmittedCustomExpiresAt(null);
              if (value === "never") onChange(null);
              else if (value !== "current") onChange(shareExpiryFromPreset(Number(value)));
            }}
          >
            <SelectTrigger className="h-9 w-full text-xs" aria-label={t("sharing.expiryLabel")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {expiresAt ? (
                <SelectItem value="current" className="hidden">{formatShareDate(expiresAt)}</SelectItem>
              ) : null}
              <SelectItem value="never">{t("sharing.expiryNever")}</SelectItem>
              {SHARE_EXPIRY_PRESET_DAYS.map((days) => (
                <SelectItem key={days} value={String(days)}>{t(presetLabelKeys[days])}</SelectItem>
              ))}
              <SelectItem value="custom">{t("sharing.expiryCustom")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {customOpen ? (
          <>
            <label htmlFor={dateInputId} className="sr-only">{t("sharing.expiryCustomLabel")}</label>
            <Input
              id={dateInputId}
              type="date"
              min={today}
              value={customDate}
              disabled={busy}
              aria-label={t("sharing.expiryCustomLabel")}
              aria-invalid={missingDate}
              className="h-9 min-w-0 font-mono text-xs"
              onChange={(event) => {
                setCustomDate(event.target.value);
                setMissingDate(false);
                setSubmittedCustomExpiresAt(null);
              }}
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="submit"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  disabled={busy || !customExpiresAt}
                  aria-label={t("sharing.expiryCustomSave")}
                >
                  {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("sharing.expiryCustomSave")}</TooltipContent>
            </Tooltip>
          </>
        ) : null}
      </form>

      <p
        className={cn(
          "text-xs leading-5",
          missingDate || expired ? "text-rose-600" : customOpen ? "text-slate-500" : "text-slate-500",
        )}
        role={missingDate || expired ? "status" : undefined}
      >
        {hint}
      </p>
      {invalid ? (
        <p className="text-xs leading-5 text-rose-600" role="alert">{t("sharing.expiryInvalid")}</p>
      ) : null}
    </div>
  );
};
