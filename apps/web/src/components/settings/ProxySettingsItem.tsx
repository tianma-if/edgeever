import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Globe, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SETTINGS_ITEM_DESCRIPTION_CLASSNAME, SETTINGS_ITEM_ICON_CLASSNAME, SETTINGS_ITEM_TITLE_CLASSNAME } from "./settings-ui";

type ProxyMode = "system" | "custom" | "direct";

interface ProxyPreferenceState {
  mode: ProxyMode;
  address: string;
  bypassRules: string;
  error?: "invalid" | "saveFailed";
}

// Packaged desktop is the only place this setting changes the session. Local
// web dev still shows the row so the layout can be previewed.
const devPreviewState = (): ProxyPreferenceState | null => (
  import.meta.env.DEV && typeof window !== "undefined" && !window.edgeeverDesktop?.proxyPreference
    ? { mode: "system", address: "", bypassRules: "" }
    : null
);

export const ProxySettingsItem = () => {
  const { t } = useTranslation();
  const [state, setState] = useState<ProxyPreferenceState | null>(devPreviewState);
  const [modeDraft, setModeDraft] = useState<ProxyMode | null>(null);
  const [addressDraft, setAddressDraft] = useState("");
  const [bypassDraft, setBypassDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.proxyPreference) return undefined;
    let cancelled = false;
    void bridge.proxyPreference().then((next) => {
      if (cancelled || !next) return;
      setState(next);
      setModeDraft(null);
      setAddressDraft(next.address);
      setBypassDraft(next.bypassRules);
    }).catch(() => {
      if (!cancelled) setState(null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state) return null;

  // Mode and inputs stay in drafts; nothing reaches the desktop session until
  // the save button is clicked, so a half-typed address is never committed
  // just because the user switched modes or left an input.
  const mode = modeDraft ?? state.mode;
  const dirty = mode !== state.mode || addressDraft !== state.address || bypassDraft !== state.bypassRules;

  const syncFromState = (next: ProxyPreferenceState) => {
    setState(next);
    setModeDraft(null);
    setAddressDraft(next.address);
    setBypassDraft(next.bypassRules);
  };

  const commit = async (nextMode: ProxyMode) => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.setProxyPreference) {
      // Local web dev preview: accept the change without a bridge.
      if (import.meta.env.DEV) syncFromState({ mode: nextMode, address: addressDraft, bypassRules: bypassDraft });
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await bridge.setProxyPreference({ mode: nextMode, address: addressDraft, bypassRules: bypassDraft });
      // A failed save must not overwrite the drafts the user is still
      // editing: keep modeDraft/addressDraft/bypassDraft untouched so the
      // error stays visible and the next attempt starts from those values.
      if (next && !next.error) syncFromState(next);
      setError(next?.error === "invalid" ? t("settings.proxy.invalidAddress") : next?.error === "saveFailed" ? t("settings.proxy.saveFailed") : "");
    } catch {
      setError(t("settings.proxy.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  const customFields = mode === "custom" ? (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <span className="px-1 text-xs leading-5 text-slate-500">{t("settings.proxy.addressLabel")}</span>
        <Input
          value={addressDraft}
          disabled={busy}
          placeholder={t("settings.proxy.addressPlaceholder")}
          aria-label={t("settings.proxy.addressAria")}
          onChange={(event) => setAddressDraft(event.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <span className="px-1 text-xs leading-5 text-slate-500">{t("settings.proxy.bypassLabel")}</span>
        <Input
          value={bypassDraft}
          disabled={busy}
          placeholder={t("settings.proxy.bypassPlaceholder")}
          aria-label={t("settings.proxy.bypassAria")}
          onChange={(event) => setBypassDraft(event.target.value)}
        />
      </div>
    </div>
  ) : null;

  return (
    <div className="flex flex-col gap-3 px-4 py-3">
      <div className="flex min-h-16 flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Globe className={SETTINGS_ITEM_ICON_CLASSNAME} />
          <div className="min-w-0">
            <div className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("settings.proxy.title")}</div>
            <div className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{t("settings.proxy.description")}</div>
            <div className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{t("settings.proxy.tunNotice")}</div>
            {error ? <p role="status" className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{error}</p> : null}
          </div>
        </div>
        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
          <Select
            value={mode}
            disabled={busy}
            onValueChange={(next) => {
              if (next === "system" || next === "custom" || next === "direct") setModeDraft(next);
            }}
          >
            <SelectTrigger aria-label={t("settings.proxy.modeAria")} className="h-9 w-full min-w-36 bg-card sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="system">{t("settings.proxy.modeSystem")}</SelectItem>
              <SelectItem value="custom">{t("settings.proxy.modeCustom")}</SelectItem>
              <SelectItem value="direct">{t("settings.proxy.modeDirect")}</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            className="bg-foreground text-background hover:bg-foreground/90"
            disabled={busy || !dirty}
            onClick={() => void commit(mode)}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {t("settings.proxy.save")}
          </Button>
        </div>
      </div>
      {customFields}
    </div>
  );
};
