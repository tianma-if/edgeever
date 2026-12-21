import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { EdgeEverPluginHost, RegisteredPluginSidebarView } from "@/lib/plugins/plugin-host";

export const PluginSidebarViewPane = ({
  host,
  view,
  onClose,
}: {
  host: EdgeEverPluginHost;
  view: RegisteredPluginSidebarView;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [mountError, setMountError] = useState<string | null>(null);
  const pluginId = view.pluginId;
  const viewId = view.id;

  useEffect(() => {
    if (!container) return;
    let disposed = false;
    let disposeView: (() => void) | null = null;
    setMountError(null);
    container.replaceChildren();
    void host.mountSidebarView(pluginId, viewId, container, onClose).then((dispose) => {
      if (disposed) dispose();
      else disposeView = dispose;
    }).catch((error: unknown) => {
      if (!disposed) setMountError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      disposed = true;
      disposeView?.();
      container.replaceChildren();
    };
  }, [container, host, onClose, pluginId, viewId]);

  return (
    <div
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      data-plugin-sidebar-view={`${pluginId}:${viewId}`}
    >
      {mountError ? (
        <div className="flex flex-1 flex-col justify-center gap-3 p-4">
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <div className="font-medium">{t("plugins.sidebarViewMountFailed")}</div>
            <div className="mt-1 break-words">{mountError}</div>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t("plugins.sidebarViewReturnToNotes")}
          </Button>
        </div>
      ) : null}
      <div
        ref={setContainer}
        hidden={Boolean(mountError)}
        className="flex min-h-0 flex-1 flex-col overflow-auto"
      />
    </div>
  );
};
