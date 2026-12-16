import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { SETTINGS_ITEM_DESCRIPTION_CLASSNAME, SETTINGS_ITEM_ICON_CLASSNAME, SETTINGS_ITEM_TITLE_CLASSNAME } from "./settings-ui";

interface AutoUpdateState {
  supported: boolean;
  autoUpdateEnabled: boolean;
  error?: "invalid" | "saveFailed";
}

const devPreviewState = (): AutoUpdateState | null => (
  import.meta.env.DEV && typeof window !== "undefined" && !window.edgeeverDesktop?.autoUpdate
    ? { supported: true, autoUpdateEnabled: false }
    : null
);

export const AutoUpdateSettingsItem = () => {
  const { t } = useTranslation();
  const [state, setState] = useState<AutoUpdateState | null>(devPreviewState);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.autoUpdate) return undefined;
    let cancelled = false;
    void bridge.autoUpdate().then((next) => {
      if (!cancelled && next) setState(next);
    }).catch(() => {
      if (!cancelled) setState(null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state?.supported) return null;

  const update = async (patch: { autoUpdateEnabled: boolean }) => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.setAutoUpdate) {
      setState((current) => {
        if (!current || !import.meta.env.DEV) return current;
        return { ...current, autoUpdateEnabled: patch.autoUpdateEnabled };
      });
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await bridge.setAutoUpdate(patch);
      if (next) setState(next);
      setError(next?.error ? t("settings.autoUpdate.saveFailed") : "");
    } catch {
      setError(t("settings.autoUpdate.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-16 flex-col items-start gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <RefreshCw className={SETTINGS_ITEM_ICON_CLASSNAME} />
        <div className="min-w-0">
          <div className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("settings.autoUpdate.title")}</div>
          <p className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{t("settings.autoUpdate.description")}</p>
          {error ? <p role="status" className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{error}</p> : null}
        </div>
      </div>
      <div className="flex w-full shrink-0 justify-start sm:w-44 sm:justify-end">
        <Switch
          checked={state.autoUpdateEnabled}
          disabled={busy}
          onCheckedChange={(autoUpdateEnabled) => { void update({ autoUpdateEnabled }); }}
          aria-label={t("settings.autoUpdate.aria")}
        />
      </div>
    </div>
  );
};
