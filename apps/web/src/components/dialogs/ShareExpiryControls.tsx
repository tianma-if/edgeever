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
  useEffect(() => {
    if (!customOpen) setCustomDate(expiresAt ? toDateInputValue(new Date(expiresAt)) : "");
  }, [customOpen, expiresAt]);

  // The end of today is still in the future; the server rejects anything that is not.
  const today = toDateInputValue(new Date());
  const customExpiresAt = shareExpiryFromDateInput(customDate);
  const selected = customOpen ? "custom" : expiresAt ? "current" : "never";

  return (
    <div className={cn("space-y-1.5", className ?? "border-t border-slate-100 pt-3")}>
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-xs font-medium leading-5 text-slate-800">
          <span>{t("sharing.expiryLabel")}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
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
        <Select
          value={selected}
          disabled={busy}
          onValueChange={(value) => {
            if (value === "custom") {
              setCustomOpen(true);
              return;
            }
            setCustomOpen(false);
            if (value === "never") onChange(null);
            else if (value !== "current") onChange(shareExpiryFromPreset(Number(value)));
          }}
        >
          <SelectTrigger className="h-9 w-44 text-xs" aria-label={t("sharing.expiryLabel")}>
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
        <form
          className="flex items-center justify-end gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (customExpiresAt && !busy) onChange(customExpiresAt);
          }}
        >
          <label htmlFor={dateInputId} className="sr-only">{t("sharing.expiryCustomLabel")}</label>
          <Input
            id={dateInputId}
            type="date"
            min={today}
            value={customDate}
            disabled={busy}
            aria-label={t("sharing.expiryCustomLabel")}
            className="h-9 w-44 text-xs"
            onChange={(event) => setCustomDate(event.target.value)}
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
        </form>
      ) : null}
      {expiresAt ? (
        <p className={`text-xs leading-5 ${expired ? "text-rose-600" : "text-slate-500"}`} role="status">
          {t(expired ? "sharing.expiredOn" : "sharing.expiresOn", { date: formatShareDate(expiresAt) })}
          {expired ? ` · ${t("sharing.expiredNotice")}` : null}
        </p>
      ) : null}
      {invalid ? (
        <p className="text-xs leading-5 text-rose-600" role="alert">{t("sharing.expiryInvalid")}</p>
      ) : null}
    </div>
  );
};
