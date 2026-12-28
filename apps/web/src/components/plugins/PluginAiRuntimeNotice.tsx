import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { ExtensionManifest } from "@edgeever/plugin-api";
import { WORKSPACE_SETTINGS_PATH } from "@/hooks/useWorkspaceRoute";
import {
  AI_SIDEBAR_SELECTION_EVENT,
  readAiSidebarAdapter,
  readAiSidebarSource,
  type AiSidebarSource,
  type DesktopAcpAdapterId,
} from "@/lib/desktop-acp";

export const pluginUsesAiGeneration = (manifest: ExtensionManifest | null | undefined): boolean => (
  manifest?.type === "plugin" && manifest.permissions.includes("ai:generate")
);

const readSelection = (): { source: AiSidebarSource; adapterId: DesktopAcpAdapterId | null } => ({
  source: readAiSidebarSource(),
  adapterId: readAiSidebarAdapter()?.id ?? null,
});

export const PluginAiRuntimeNotice = ({ manifest }: { manifest: ExtensionManifest | null | undefined }) => {
  const { t } = useTranslation();
  const [selection, setSelection] = useState(readSelection);

  useEffect(() => {
    const sync = () => setSelection(readSelection());
    sync();
    window.addEventListener(AI_SIDEBAR_SELECTION_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(AI_SIDEBAR_SELECTION_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (!pluginUsesAiGeneration(manifest)) return null;

  const summary = selection.source === "local" && selection.adapterId
    ? t("plugins.aiMode.local", { agent: t(`aiAssistant.agentSource.${selection.adapterId}`) })
    : t("plugins.aiMode.builtin");

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
      <span className="min-w-0 leading-5">{summary}</span>
      <Link
        to={`${WORKSPACE_SETTINGS_PATH}?tab=ai`}
        className="shrink-0 font-medium text-slate-700 underline-offset-4 hover:text-slate-950 hover:underline"
      >
        {t("plugins.aiMode.configure")}
      </Link>
    </div>
  );
};
