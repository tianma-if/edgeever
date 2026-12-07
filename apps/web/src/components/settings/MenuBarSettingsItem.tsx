import { PanelTop } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { SETTINGS_ITEM_DESCRIPTION_CLASSNAME, SETTINGS_ITEM_ICON_CLASSNAME, SETTINGS_ITEM_TITLE_CLASSNAME } from "./settings-ui";

interface MenuBarState {
  supported: boolean;
  autoHideMenuBar: boolean;
  error?: string;
}

const devPreviewState = (): MenuBarState | null => (
  import.meta.env.DEV && typeof window !== "undefined" && !window.edgeeverDesktop?.menuBar
    ? { supported: true, autoHideMenuBar: true }
    : null
);

export const MenuBarSettingsItem = () => {
  const { t } = useTranslation();
  const [state, setState] = useState<MenuBarState | null>(devPreviewState);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.menuBar) return undefined;
    let cancelled = false;
    void bridge.menuBar().then((next) => {
      if (!cancelled && next) setState(next);
    }).catch(() => {
      if (!cancelled) setState(null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state?.supported) return null;

  const update = async (patch: { autoHideMenuBar: boolean }) => {
    const bridge = window.edgeeverDesktop;
    if (!bridge?.setMenuBar) {
      setState((current) => {
        if (!current || !import.meta.env.DEV) return current;
        return { ...current, autoHideMenuBar: patch.autoHideMenuBar };
      });
      return;
    }
    setBusy(true);
    setError("");
    try {
      const next = await bridge.setMenuBar(patch);
      if (next) setState(next);
      setError(next?.error ? t("settings.menuBar.saveFailed") : "");
    } catch {
      setError(t("settings.menuBar.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-16 flex-col items-start gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <PanelTop className={SETTINGS_ITEM_ICON_CLASSNAME} />
        <div className="min-w-0">
          <div className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("settings.menuBar.title")}</div>
          <p className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{t("settings.menuBar.description")}</p>
          {error ? <p role="status" className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{error}</p> : null}
        </div>
      </div>
      <div className="flex w-full shrink-0 justify-start sm:w-44 sm:justify-end">
        <Switch
          checked={state.autoHideMenuBar}
          disabled={busy}
          onCheckedChange={(autoHideMenuBar) => { void update({ autoHideMenuBar }); }}
          aria-label={t("settings.menuBar.aria")}
        />
      </div>
    </div>
  );
};
