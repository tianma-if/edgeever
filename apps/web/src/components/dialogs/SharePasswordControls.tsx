import {
  generateSharePassword,
  isValidSharePassword,
  SHARE_PASSWORD_MAX_LENGTH,
  SHARE_PASSWORD_MIN_LENGTH,
  SHARE_PASSWORD_PATTERN,
} from "@edgeever/shared";
import { Check, Eye, EyeOff, LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export const SharePasswordControls = ({
  passwordProtected,
  password,
  busy,
  onChange,
}: {
  passwordProtected: boolean;
  password: string;
  busy: boolean;
  onChange: (enabled: boolean, password?: string) => Promise<void> | void;
}) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(password);
  const [visible, setVisible] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(password);
    setVisible(false);
    setGenerated(false);
    setSaving(false);
  }, [password, passwordProtected]);

  useEffect(() => () => {
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
  }, []);

  const invalidChars = draft.length > 0 && !SHARE_PASSWORD_PATTERN.test(draft);
  const tooLong = draft.length > SHARE_PASSWORD_MAX_LENGTH;
  const tooShort = !invalidChars && !tooLong && draft.length > 0 && draft.length < SHARE_PASSWORD_MIN_LENGTH;
  const unsafe = invalidChars || tooLong;
  const valid = isValidSharePassword(draft);
  // Enabling the switch already applies a server-generated password, so an untouched draft is
  // the live password and has nothing left to save.
  const unchanged = draft === password;
  const canSave = valid && !busy && !saving && !unchanged;

  const hint = saved || (unchanged && draft.length > 0)
    ? { text: t("sharing.passwordSaved"), tone: "ok" as const }
    : draft.length === 0
      ? { text: t(password ? "sharing.passwordRuleHint" : "sharing.passwordUnavailableHint"), tone: "muted" as const }
      : invalidChars
        ? { text: t("sharing.passwordRuleInvalidChars"), tone: "danger" as const }
        : tooLong
          ? { text: t("sharing.passwordRuleTooLong"), tone: "danger" as const }
          : tooShort
            ? { text: t("sharing.passwordRuleTooShort", { count: SHARE_PASSWORD_MIN_LENGTH - draft.length }), tone: "muted" as const }
            : {
                text: t(generated ? "sharing.passwordGeneratedHint" : "sharing.passwordRuleValid"),
                tone: generated ? "muted" as const : "ok" as const,
              };

  const savePassword = async () => {
    if (!canSave) return;
    setSaving(true);
    setSaved(false);
    try {
      await onChange(true, draft);
      setGenerated(false);
      setSaved(true);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => {
        setSaved(false);
        savedTimerRef.current = null;
      }, 1800);
    } catch {
      // The parent mutation renders the shared error message.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium leading-5 text-slate-800">{t("sharing.passwordToggle")}</div>
          <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{t("sharing.passwordToggleHint")}</p>
        </div>
        <Switch
          checked={passwordProtected}
          disabled={busy || saving}
          onCheckedChange={(enabled) => {
            setGenerated(false);
            setSaved(false);
            setVisible(false);
            void onChange(enabled);
          }}
          aria-label={t("sharing.passwordToggle")}
          className="mt-0.5"
        />
      </div>

      {passwordProtected ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Input
                type={visible ? "text" : "password"}
                value={draft}
                disabled={busy || saving}
                maxLength={SHARE_PASSWORD_MAX_LENGTH}
                autoComplete="off"
                spellCheck={false}
                aria-label={t("sharing.passwordLabel")}
                aria-invalid={unsafe}
                placeholder={t("sharing.passwordPlaceholder")}
                className={cn(
                  "h-9 min-w-0 pr-10 font-mono text-xs",
                  unsafe && "border-rose-200 bg-rose-50 focus-visible:ring-rose-200",
                )}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setGenerated(false);
                  setSaved(false);
                }}
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-slate-500 hover:text-slate-900"
                    disabled={busy || saving}
                    aria-label={t(visible ? "sharing.passwordHide" : "sharing.passwordReveal")}
                    aria-pressed={visible}
                    onClick={() => setVisible((current) => !current)}
                  >
                    {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t(visible ? "sharing.passwordHide" : "sharing.passwordReveal")}</TooltipContent>
              </Tooltip>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  disabled={busy || saving}
                  aria-label={t("sharing.regeneratePassword")}
                  onClick={() => {
                    setDraft(generateSharePassword());
                    setGenerated(true);
                    setSaved(false);
                    setVisible(true);
                  }}
                >
                  {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("sharing.regeneratePassword")}</TooltipContent>
            </Tooltip>
            <Button
              type="button"
              variant="outline"
              className="h-9 shrink-0 px-3 text-xs"
              disabled={!canSave}
              onClick={() => void savePassword()}
            >
              {saving || busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              {t("common.save")}
            </Button>
          </div>
          <div className="flex items-start gap-2.5">
            <p
              className={cn(
                "min-w-0 flex-1 text-xs leading-5",
                hint.tone === "danger" ? "text-rose-600" : hint.tone === "ok" ? "text-[var(--brand-green-text)]" : "text-slate-500",
              )}
              role={hint.tone === "danger" ? "alert" : saved ? "status" : undefined}
            >
              {hint.text}
            </p>
            <span className="shrink-0 font-mono text-[11px] leading-5 text-slate-400" aria-hidden="true">
              {draft.length}/{SHARE_PASSWORD_MAX_LENGTH}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
};
