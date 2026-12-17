import {
  isValidShareAddress,
  normalizeShareAddressLength,
  PUBLIC_NOTE_SHARE_PREFIX,
  SHARE_ADDRESS_MAX_LENGTH,
  SHARE_ADDRESS_MIN_LENGTH,
} from "@edgeever/shared";
import { Check, LoaderCircle, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const ShareAddressLengthControl = ({
  value,
  disabled = false,
  onChange,
}: {
  value: number;
  disabled?: boolean;
  onChange: (length: number) => void;
}) => {
  const { t } = useTranslation();
  const inputId = useId();
  const length = normalizeShareAddressLength(value);

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={inputId} className="text-xs font-medium leading-5 text-slate-800">
          {t("sharing.addressLength")}
        </label>
        <span className="shrink-0 text-xs font-medium tabular-nums text-slate-600">
          {t("sharing.addressLengthValue", { length })}
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        min={SHARE_ADDRESS_MIN_LENGTH}
        max={SHARE_ADDRESS_MAX_LENGTH}
        step={1}
        value={length}
        disabled={disabled}
        aria-label={t("sharing.addressLength")}
        aria-valuetext={t("sharing.addressLengthValue", { length })}
        onChange={(event) => onChange(normalizeShareAddressLength(event.target.value))}
        className="h-1.5 w-full cursor-pointer accent-emerald-600 disabled:cursor-not-allowed disabled:opacity-60"
      />
      <div className="flex justify-between text-[10px] tabular-nums text-slate-400" aria-hidden="true">
        <span>{SHARE_ADDRESS_MIN_LENGTH}</span>
        <span>{SHARE_ADDRESS_MAX_LENGTH}</span>
      </div>
      <p className="text-[11px] leading-4 text-slate-500">{t("sharing.addressLengthHint")}</p>
    </div>
  );
};

export const ShareSlugControls = ({
  slug,
  busy,
  taken,
  prefix = PUBLIC_NOTE_SHARE_PREFIX,
  resetLabelKey = "sharing.customSlugClear",
  onChange,
}: {
  slug: string | null;
  busy: boolean;
  taken: boolean;
  prefix?: string;
  resetLabelKey?: string;
  onChange: (slug: string | null) => void;
}) => {
  const { t } = useTranslation();
  const inputId = useId();
  const current = (slug ?? "").trim().toLowerCase();
  const [draft, setDraft] = useState(slug ?? "");
  const [submitted, setSubmitted] = useState<string | null>(null);
  useEffect(() => setDraft(slug ?? ""), [slug]);

  const normalized = draft.trim().toLowerCase();
  const unchanged = normalized === current;
  const invalid = normalized !== "" && !unchanged && !isValidShareAddress(normalized);
  // A taken address only describes the value that was sent; editing the field clears it.
  const showTaken = taken && normalized === submitted;
  const canSave = !busy && normalized !== "" && !invalid && !unchanged;

  return (
    <form
      className="space-y-1.5 pt-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        setSubmitted(normalized);
        onChange(normalized);
      }}
    >
      <label htmlFor={inputId} className="block text-xs font-medium leading-5 text-slate-800">
        {t("sharing.customSlugLabel")}
      </label>
      <div className="flex items-center gap-1.5">
        <span className="shrink-0 font-mono text-xs text-slate-500">{prefix}</span>
        <Input
          id={inputId}
          value={draft}
          maxLength={SHARE_ADDRESS_MAX_LENGTH}
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={invalid || showTaken}
          className="min-w-0 font-mono text-xs"
          onChange={(event) => setDraft(event.target.value)}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="submit"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0"
              disabled={!canSave}
              aria-label={t("sharing.customSlugSave")}
            >
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("sharing.customSlugSave")}</TooltipContent>
        </Tooltip>
        {slug ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0"
                disabled={busy}
                aria-label={t(resetLabelKey)}
                onClick={() => onChange(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t(resetLabelKey)}</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      {invalid || showTaken ? (
        <p className="text-xs leading-5 text-rose-600" role="alert">
          {t(invalid ? "sharing.customSlugInvalid" : "sharing.customSlugTaken")}
        </p>
      ) : (
        <p className="text-xs leading-5 text-slate-500">{t("sharing.customSlugHint")}</p>
      )}
    </form>
  );
};