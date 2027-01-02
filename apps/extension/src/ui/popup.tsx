import { useEffect, useState } from "react";
import { Bookmark, Check, FileText, LoaderCircle, LockKeyhole, Settings, SquareDashedMousePointer, Table2 } from "lucide-react";
import {
  DEFAULT_BOOKMARK_TABLE_SETTINGS,
  getBookmarkTableSettings,
  type BookmarkTableSettings,
  type SavedBookmarkTableRow,
} from "../bookmark-table-sync";
import { getSettings, type ExtensionSettings, type SavedClip } from "../extension";
import { captureCurrentPage, startRegionClip } from "../popup";
import { t } from "../i18n";
import { BookmarkRowEditor } from "./bookmark-row-editor";
import { Button, Status, type Feedback } from "./primitives";
import { ClipEditor } from "./clip-editor";

type CaptureMode = { kind?: string; platform?: string; access?: "login-required" | "content-restricted" };
type PopupActionKey = ExtensionSettings["defaultCaptureMode"] | "region";

export function Popup({ initialClip }: { initialClip?: SavedClip }) {
  const [clip, setClip] = useState(initialClip);
  const [bookmarkRow, setBookmarkRow] = useState<SavedBookmarkTableRow | undefined>(undefined);
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [btSettings, setBtSettings] = useState<BookmarkTableSettings>(DEFAULT_BOOKMARK_TABLE_SETTINGS);
  const [mode, setMode] = useState<CaptureMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeAction, setActiveAction] = useState<PopupActionKey | null>(null);
  const [feedback, setFeedback] = useState<Feedback>({ message: "" });
  const [imageUpdate, setImageUpdate] = useState<{ memoId: string; message: string } | null>(null);
  useEffect(() => {
    const listener = (message: unknown) => {
      if (!message || typeof message !== "object") return;
      const update = message as { type?: unknown; memoId?: unknown; message?: unknown };
      if (update.type === "clipImagesUpdated" && typeof update.memoId === "string" && typeof update.message === "string") {
        setImageUpdate({ memoId: update.memoId, message: update.message });
      }
    };
    chrome?.runtime?.onMessage?.addListener?.(listener);
    return () => chrome?.runtime?.onMessage?.removeListener?.(listener);
  }, []);
  useEffect(() => {
    let active = true;
    void Promise.all([
      getSettings(),
      getBookmarkTableSettings().catch(() => DEFAULT_BOOKMARK_TABLE_SETTINGS),
    ]).then(([value, btValue]) => {
      if (active) {
        setSettings(value);
        setBtSettings(btValue);
      }
    }).catch(error => {
      if (active) setFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" });
    });
    if (!initialClip) void chrome.runtime.sendMessage({ type: "getCurrentPageCaptureMode" }).then((value: CaptureMode | undefined) => { if (active) setMode(value ?? { kind: "unknown" }); }).catch(() => { if (active) setMode({ kind: "unknown" }); });
    return () => { active = false; };
  }, [initialClip]);
  const access = mode && !["unknown", "unavailable"].includes(mode.kind || "") ? mode.access : undefined;
  const adapted = !!mode?.platform && !["unknown", "unavailable"].includes(mode.kind || "");
  const label = !mode ? t("checkingPageCapture") : mode.kind === "unknown" ? t("pageCaptureUnknown")
    : mode.kind === "unavailable" ? t("pageCaptureUnavailable")
    : access === "login-required" ? t("pageCaptureLoginRequired") : access === "content-restricted" ? t("pageCaptureRestricted")
    : mode.kind === "social-feed" ? t("pageCaptureSelectPost")
    : mode.platform ? t("pageCaptureAdapted", mode.platform) : t("pageCaptureGeneric");
  const hint = access === "login-required" ? t("pageCaptureLoginHint") : access === "content-restricted" ? t("pageCaptureRestrictedHint") : "";
  async function save(action: ExtensionSettings["defaultCaptureMode"]) {
    if (!settings || busy || mode?.kind === "unavailable") return;
    setBusy(true);
    setActiveAction(action);
    setFeedback({
      message: action === "bookmark"
        ? t(btSettings.enabled ? "savingToBookmarkTable" : "savingLinkOnly")
        : t("readingAndSaving"),
    });
    setImageUpdate(null);
    setClip(undefined);
    setBookmarkRow(undefined);
    try {
      const result = await captureCurrentPage(settings, action);
      setClip(result.clip);
      setBookmarkRow(result.bookmarkRow);
      setFeedback({ message: result.message, kind: "success" });
    }
    catch (error) { setFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" }); }
    finally { setBusy(false); setActiveAction(null); }
  }
  async function selectRegion() {
    if (!settings || busy || mode?.kind === "unavailable") return;
    setBusy(true); setActiveAction("region"); setFeedback({ message: "" });
    try { await startRegionClip(settings); window.close(); }
    catch (error) { setFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" }); }
    finally { setBusy(false); setActiveAction(null); }
  }
  const captureDisabled = !settings || !mode || busy || mode.kind === "unavailable";
  const primary = settings?.defaultCaptureMode ?? "clip";
  const secondary: ExtensionSettings["defaultCaptureMode"] = primary === "clip" ? "bookmark" : "clip";
  const actionMeta = {
    clip: {
      id: "save",
      icon: FileText,
      title: t("saveCurrentPage"),
      run: () => void save("clip"),
    },
    bookmark: {
      id: "save-bookmark",
      icon: btSettings.enabled ? Table2 : Bookmark,
      title: t(btSettings.enabled ? "saveToBookmarkTable" : "saveLinkOnly"),
      run: () => void save("bookmark"),
    },
    region: {
      id: "select-region",
      icon: SquareDashedMousePointer,
      title: t("regionSelect"),
      run: () => void selectRegion(),
    },
  } as const;
  const primaryItem = actionMeta[primary];
  const secondaryItems = [actionMeta[secondary], actionMeta.region] as const;
  const orderedActions: PopupActionKey[] = [primary, secondary, "region"];

  const primaryRunning = busy && activeAction === primary;
  const PrimaryIcon = primaryRunning ? LoaderCircle : primaryItem.icon;

  const menuActions = !initialClip && (
    <div className="px-3 pt-3 pb-2" role="group" aria-label={t("actionTitle")}>
      <button
        id={primaryItem.id}
        type="button"
        disabled={captureDisabled}
        onClick={primaryItem.run}
        className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[#d5d9df] bg-gradient-to-b from-white to-[#f5f6f8] px-3.5 text-[13px] font-semibold text-foreground shadow-[0_1px_2px_rgba(42,48,55,0.07),inset_0_1px_0_rgba(255,255,255,0.9)] transition-[background-color,border-color,box-shadow,transform] duration-150 hover:border-[#c5cad2] hover:from-[#fcfcfd] hover:to-[#eef0f3] active:scale-[0.99] active:from-[#eef0f3] active:to-[#eef0f3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-45 dark:border-border dark:from-[#2c2e32] dark:to-[#222427] dark:shadow-[0_1px_2px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.06)] dark:hover:border-[#4c4f55] dark:hover:from-[#33363b] dark:hover:to-[#282a2e] dark:active:from-[#282a2e] dark:active:to-[#282a2e]"
      >
        <PrimaryIcon
          aria-hidden="true"
          className={`size-[15px] shrink-0 text-foreground/85 ${primaryRunning ? "animate-spin motion-reduce:animate-none" : ""}`}
        />
        <span className="truncate">{primaryItem.title}</span>
      </button>
      <div className="mt-2.5 grid grid-cols-2 gap-1 border-t border-border/75 pt-2">
        {secondaryItems.map((item) => {
          const actionKey: PopupActionKey = item.id === "select-region" ? "region" : secondary;
          const isRunning = busy && activeAction === actionKey;
          const Icon = isRunning ? LoaderCircle : item.icon;
          return (
            <button
              key={item.id}
              id={item.id}
              type="button"
              disabled={captureDisabled}
              onClick={item.run}
              className="group flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md bg-transparent px-2 text-[12px] font-normal text-muted-foreground transition-[background-color,color,transform] duration-150 hover:bg-muted hover:text-foreground active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:opacity-45"
            >
              <Icon
                aria-hidden="true"
                className={`size-3.5 shrink-0 text-muted-foreground/80 transition-colors group-hover:text-foreground ${isRunning ? "animate-spin motion-reduce:animate-none" : ""}`}
              />
              <span className="truncate">{item.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const compactActions = !initialClip && (
    <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border/80 bg-muted/35 px-2 py-1.5" role="group" aria-label={t("actionTitle")}>
      {orderedActions.map((key) => {
        const item = actionMeta[key];
        const Icon = item.icon;
        return (
          <Button
            key={key}
            id={item.id}
            variant="ghost"
            size="sm"
            className="h-7 gap-1 rounded-md px-2 text-[11.5px] font-medium text-muted-foreground hover:bg-card hover:text-foreground hover:shadow-[0_1px_2px_rgba(42,48,55,0.05)]"
            disabled={captureDisabled}
            onClick={item.run}
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{item.title}</span>
          </Button>
        );
      })}
    </div>
  );

  const statusMessage = clip && imageUpdate?.memoId === clip.memoId ? imageUpdate.message : feedback.message || hint;
  const statusKind = clip && imageUpdate?.memoId === clip.memoId ? "success" : feedback.kind;
  const isUnconfigured = Boolean(settings && (!settings.instanceUrl.trim() || !settings.token.trim()));
  const needsSettingsAction = isUnconfigured || (
    statusKind === "error" && (
      statusMessage === t("completePluginConfiguration")
      || statusMessage === t("instancePermissionRequired")
      || statusMessage === t("authTokenInvalid")
    )
  );

  const hasSavedItem = Boolean(clip || bookmarkRow);

  return <main className={initialClip ? "min-h-screen bg-card text-foreground" : "w-[320px] bg-card text-foreground"}>
    <header className="flex items-center gap-2 border-b border-border/80 px-3.5 py-2.5">
      <img src="/icons/icon-32.png" width={20} height={20} alt="" className="size-5 shrink-0 rounded-[5px]" />
      <h1 className="text-[13.5px] font-semibold tracking-tight text-foreground">EdgeEver</h1>
      {!initialClip && <div id="capture-context" data-kind={access || (adapted ? "adapted" : "generic")} aria-live="polite"
        aria-label={mode?.platform ? `${mode.platform} · ${label}` : undefined}
        className={`inline-flex min-w-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
          access
            ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/60 dark:text-amber-200 dark:ring-amber-800/70"
            : "bg-muted text-muted-foreground"
        }`}>
        {access ? <LockKeyhole aria-hidden="true" className="size-3 shrink-0 text-amber-600 dark:text-amber-300" /> : adapted && <Check aria-hidden="true" className="size-3 shrink-0 text-foreground/70" />}
        <span id="capture-mode" className="truncate">{label}</span>
      </div>}
      <Button id="settings" variant="ghost" size="icon-sm" className="ms-auto size-7 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" title={t("pluginSettings")} aria-label={t("pluginSettings")}
        onClick={() => void chrome.runtime.openOptionsPage()}><Settings aria-hidden="true" className="size-[15px]" /></Button>
    </header>
    {!hasSavedItem && menuActions}
    <div className={statusMessage || isUnconfigured ? `${hasSavedItem ? "border-b" : "border-t"} border-border/80 px-3.5 py-2.5 ${statusKind === "error" ? "bg-rose-50/75 dark:bg-rose-950/45" : "bg-muted/45"}` : "sr-only"}>
      <Status kind={statusKind} message={statusMessage} busy={busy} className="mt-0" />
      {needsSettingsAction ? (
        <div className={statusMessage ? "mt-2" : ""}>
          <Button
            id="open-settings-signin"
            type="button"
            variant="outline"
            size="sm"
            className="h-7 w-full justify-center text-xs font-medium"
            onClick={() => void chrome.runtime.openOptionsPage()}
          >
            {t("openSettingsToConnect")}
          </Button>
        </div>
      ) : null}
    </div>
    {settings && clip && (clip.instanceUrl === settings.instanceUrl
      ? <ClipEditor key={clip.memoId} clip={clip} settings={settings} />
      : <div className="px-3.5 py-3"><Status message={t("clipInstanceChanged")} kind="error" className="mt-0" /></div>)}
    {settings && bookmarkRow && (bookmarkRow.instanceUrl === settings.instanceUrl
      ? <BookmarkRowEditor key={bookmarkRow.recordId} row={bookmarkRow} />
      : <div className="px-3.5 py-3"><Status message={t("clipInstanceChanged")} kind="error" className="mt-0" /></div>)}
    {hasSavedItem && compactActions}
  </main>;
}
