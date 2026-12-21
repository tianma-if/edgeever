import { useCallback, useEffect, useRef, useState } from "react";
import type { PluginPanelChrome, PluginPanelCloseDecision, PluginPanelOpenOptions } from "@edgeever/plugin-api";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { PluginPanelEmpty, PluginPanelHeaderActions, PluginPanelToolbar } from "@/components/plugins/PluginPanelChrome";
import { Button } from "@/components/ui/button";
import type { EdgeEverPluginHost, RegisteredPluginPanel } from "@/lib/plugins/plugin-host";
import { cn } from "@/lib/utils";

export const PluginWorkspacePane = ({
  host,
  panel,
  options,
  onClose,
}: {
  host: EdgeEverPluginHost;
  panel: RegisteredPluginPanel;
  options?: PluginPanelOpenOptions;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [chrome, setChrome] = useState<PluginPanelChrome>({});
  const [chromeEnabled, setChromeEnabled] = useState(false);
  const [mountError, setMountError] = useState<string | null>(null);
  const [closeConfirmation, setCloseConfirmation] = useState<Exclude<PluginPanelCloseDecision, boolean> | null>(null);
  const checkingCloseRef = useRef(false);
  const panelPluginId = panel.pluginId;
  const panelId = panel.id;

  // Parent callbacks change while a panel is open. Keep the mounted view intact.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  const requestClose = useCallback(async () => {
    if (checkingCloseRef.current) return;
    checkingCloseRef.current = true;
    try {
      const decision = await host.getPanelCloseDecision(panelPluginId, panelId);
      if (decision === true) closeRef.current();
      else if (decision && typeof decision === "object") setCloseConfirmation(decision);
    } catch (error) {
      setMountError(error instanceof Error ? error.message : String(error));
    } finally {
      checkingCloseRef.current = false;
    }
  }, [host, panelId, panelPluginId]);

  useEffect(() => {
    setChrome({});
    setChromeEnabled(false);
  }, [panelPluginId, panelId]);

  useEffect(() => {
    if (!container) return;
    let disposed = false;
    let disposePanel: (() => void) | null = null;
    setMountError(null);
    container.replaceChildren();
    void host.mountPanel(panelPluginId, panelId, container, options, requestClose, {
      set(next) {
        if (disposed) return;
        setChromeEnabled(true);
        setChrome(next);
      },
    }).then((dispose) => {
      if (disposed) dispose();
      else disposePanel = dispose;
    }).catch((error: unknown) => {
      if (!disposed) setMountError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      disposed = true;
      disposePanel?.();
      container.replaceChildren();
    };
  }, [container, host, options, panelId, panelPluginId, requestClose]);

  const title = chrome.header?.title || panel.title || t("plugins.panel");
  const hideDescription = chromeEnabled && chrome.header?.description === null;
  const description = chrome.header?.description;

  return (
    <>
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-transparent" data-plugin-workspace-panel={`${panelPluginId}:${panelId}`}>
        {chromeEnabled ? (
          <header className="flex shrink-0 flex-col gap-3 border-b border-slate-200/80 px-4 py-3 sm:px-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="mt-0.5 h-8 w-8 shrink-0 lg:hidden"
                  aria-label={t("common.back")}
                  onClick={() => { void requestClose(); }}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                <div className="min-w-0">
                  <h1 className="truncate text-base font-semibold text-slate-900">{title}</h1>
                  {!hideDescription && description ? (
                    <p className="mt-0.5 text-xs text-slate-500">{description}</p>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <PluginPanelHeaderActions chrome={chrome} />
              </div>
            </div>
            <PluginPanelToolbar chrome={chrome} />
          </header>
        ) : (
          <header className="flex shrink-0 items-center gap-2 border-b border-slate-200/80 px-3 py-2 lg:hidden">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 shrink-0"
              aria-label={t("common.back")}
              onClick={() => { void requestClose(); }}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h1 className="truncate text-sm font-semibold text-slate-900">{title}</h1>
          </header>
        )}

        {mountError ? (
          <div className="px-4 pt-3 sm:px-6">
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              {mountError}
            </div>
          </div>
        ) : null}

        {chrome.empty ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <PluginPanelEmpty chrome={chrome} />
          </div>
        ) : null}

        <div
          ref={setContainer}
          hidden={Boolean(chrome.empty)}
          className={cn(
            "min-h-0 flex-1 overflow-auto text-sm text-slate-700",
            chromeEnabled && "px-4 py-4 sm:px-6",
          )}
        />
      </div>

      {closeConfirmation ? (
        <AppConfirmDialog
          title={closeConfirmation.title}
          description={closeConfirmation.message}
          confirmLabel={closeConfirmation.confirmLabel ?? t("common.close")}
          tone="neutral"
          onCancel={() => setCloseConfirmation(null)}
          onConfirm={() => {
            setCloseConfirmation(null);
            onClose();
          }}
        />
      ) : null}
    </>
  );
};
