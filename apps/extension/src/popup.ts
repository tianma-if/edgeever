import { type SavedBookmarkTableRow } from "./bookmark-table-sync";
import { bookmarkPermissionInBackground, requestInstancePermission, type ExtensionSettings, type SavedClip } from "./extension";
import { t } from "./i18n";

// Called directly by the React click handler: request permissions before yielding
// so Firefox retains the user gesture. UI rendering must never request access.
export async function captureCurrentPage(
  settings: ExtensionSettings,
  mode: ExtensionSettings["defaultCaptureMode"],
): Promise<{ message: string; clip?: SavedClip; bookmarkRow?: SavedBookmarkTableRow }> {
  if (!settings.instanceUrl || !settings.token) throw new Error(t("completePluginConfiguration"));
  if (mode === "clip" || !bookmarkPermissionInBackground()) {
    await requestInstancePermission(settings.instanceUrl);
  }
  const response = await chrome.runtime.sendMessage(mode === "bookmark"
    ? { type: "saveBookmark", instanceUrl: settings.instanceUrl }
    : { type: "captureCurrentPage" });
  if (!response?.ok) throw new Error(response?.message || t("saveFailed"));
  return {
    clip: response.clip,
    bookmarkRow: response.bookmarkRow,
    message: typeof response.message === "string" && response.message ? response.message : t("savedToEdgeEver"),
  };
}

export async function startRegionClip(settings: ExtensionSettings): Promise<void> {
  if (!settings.instanceUrl || !settings.token) throw new Error(t("completePluginConfiguration"));
  await requestInstancePermission(settings.instanceUrl);
  const response = await chrome.runtime.sendMessage({ type: "startRegionClip" });
  if (!response?.ok) throw new Error(response?.message || t("saveFailed"));
}
