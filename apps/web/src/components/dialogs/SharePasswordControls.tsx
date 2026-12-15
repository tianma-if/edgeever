import { Check, Copy, Eye, EyeOff, KeyRound, LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyTextToClipboard } from "@/lib/clipboard";
import { SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME } from "./share-dialog-layout";

export const SharePasswordControls = ({
  passwordProtected,
  password,
  busy,
  shareUrl,
  onChange,
  hideCopyBoth = false,
  allowCustomPassword = false,
}: {
  passwordProtected: boolean;
  password: string;
  busy: boolean;
  shareUrl: string;
  onChange: (enabled: boolean, password?: string) => Promise<void> | void;
  hideCopyBoth?: boolean;
  allowCustomPassword?: boolean;
}) => {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [copyTarget, setCopyTarget] = useState<"password" | "both">("password");
  const [customMode, setCustomMode] = useState(false);
  const [customPassword, setCustomPassword] = useState("");
  const [customError, setCustomError] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const resetTimer = useRef<number | null>(null);
  useEffect(() => () => { if (resetTimer.current !== null) window.clearTimeout(resetTimer.current); }, []);
  useEffect(() => {
    if (!passwordProtected || !password) setPasswordVisible(false);
  }, [password, passwordProtected]);

  const copyValue = async (target: "password" | "both", value: string) => {
    const copied = await copyTextToClipboard(value);
    setCopyTarget(target);
    setCopyState(copied ? "copied" : "error");
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    resetTimer.current = window.setTimeout(() => setCopyState("idle"), 3000);
  };
  const copiedLabel = (target: "password" | "both", idleKey: string) =>
    copyTarget === target && copyState === "copied"
      ? t("sharing.copied")
      : copyTarget === target && copyState === "error"
        ? t("sharing.copyFailed")
        : t(idleKey);
  const closeCustomMode = () => {
    setCustomMode(false);
    setCustomPassword("");
    setCustomError(false);
  };
  const submitCustomPassword = async () => {
    const value = customPassword.trim();
    if (value.length < 4 || value.length > 64) {
      setCustomError(true);
      return;
    }
    try {
      await onChange(true, value);
      closeCustomMode();
    } catch {
      // The parent mutation renders the shared error message.
    }
  };

  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-medium leading-5 text-slate-800">{t("sharing.passwordToggle")}</div>
        <Switch
          checked={passwordProtected}
          disabled={busy}
          onCheckedChange={(enabled) => {
            if (allowCustomPassword) closeCustomMode();
            onChange(enabled);
          }}
          aria-label={t("sharing.passwordToggle")}
        />
      </div>

      {passwordProtected ? (
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Input
                    type={passwordVisible ? "text" : "password"}
                    value={password}
                    readOnly
                    autoComplete="off"
                    placeholder={t("sharing.passwordSet")}
                    aria-label={password ? t("sharing.passwordCopy") : t("sharing.passwordLabel")}
                    data-copy-target="password"
                    className="min-w-0 cursor-copy pr-10 font-mono text-xs tracking-wider"
                    onClick={() => {
                      if (password) void copyValue("password", password);
                    }}
                  />
                </TooltipTrigger>
                <TooltipContent side="top">
                  {password ? t("sharing.passwordCopy") : t("sharing.passwordUnavailableHint")}
                </TooltipContent>
              </Tooltip>
              {password ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900"
                      aria-label={t(passwordVisible ? "sharing.passwordHide" : "sharing.passwordReveal")}
                      aria-pressed={passwordVisible}
                      onClick={() => setPasswordVisible((visible) => !visible)}
                    >
                      {passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t(passwordVisible ? "sharing.passwordHide" : "sharing.passwordReveal")}</TooltipContent>
                </Tooltip>
              ) : null}
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-10 w-10 shrink-0"
                  disabled={busy}
                  aria-label={t("sharing.regeneratePassword")}
                  onClick={() => onChange(true)}
                >
                  {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("sharing.regeneratePassword")}</TooltipContent>
            </Tooltip>
          </div>
          {!password ? (
            <p className="text-xs leading-5 text-slate-500">{t("sharing.passwordUnavailableHint")}</p>
          ) : null}
          {!hideCopyBoth && password ? (
            <Button
              type="button"
              variant="ghost"
              className="h-7 px-0 text-xs text-slate-600 hover:bg-transparent hover:text-slate-900"
              onClick={() => void copyValue("both", `${t("sharing.linkPrefix")}${shareUrl} ${t("sharing.passwordPrefix")}${password}`)}
            >
              {copyTarget === "both" && copyState === "copied" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedLabel("both", "sharing.copyLinkAndPassword")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {allowCustomPassword && customMode ? (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <Input
            type="password"
            value={customPassword}
            disabled={busy}
            minLength={4}
            maxLength={64}
            autoComplete="new-password"
            autoFocus
            aria-label={t("sharing.passwordCustomLabel")}
            aria-invalid={customError}
            placeholder={t("sharing.passwordCustomPlaceholder")}
            onChange={(event) => {
              setCustomPassword(event.target.value);
              setCustomError(false);
            }}
          />
          <p className={`text-xs leading-5 ${customError ? "text-rose-600" : "text-slate-500"}`} role={customError ? "alert" : undefined}>
            {t(customError ? "sharing.passwordCustomInvalid" : "sharing.passwordCustomHint")}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="solid"
              className={SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}
              disabled={busy}
              onClick={() => void submitCustomPassword()}
            >
              {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : null}
              {t("sharing.passwordCustomSave")}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={closeCustomMode}>
              {t("sharing.passwordCustomCancel")}
            </Button>
          </div>
        </div>
      ) : allowCustomPassword ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 self-start text-xs"
          disabled={busy}
          onClick={() => {
            setCustomMode(true);
            setCustomError(false);
          }}
        >
          <KeyRound className="h-3.5 w-3.5" />
          {t("sharing.passwordCustomAction")}
        </Button>
      ) : null}
    </div>
  );
};
