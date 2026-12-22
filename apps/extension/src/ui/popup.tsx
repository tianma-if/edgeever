import { useEffect, useState } from "react";
import { Bookmark, Check, LockKeyhole, MousePointer2, Save, Settings } from "lucide-react";
import { getSettings, type ExtensionSettings, type SavedClip } from "../extension";
import { captureCurrentPage, startRegionClip } from "../popup";
import { t } from "../i18n";
import { Button, Status, type Feedback } from "./primitives";
import { ClipEditor } from "./clip-editor";

type CaptureMode = { kind?: string; platform?: string; access?: "login-required" | "content-restricted" };
export function Popup({ initialClip }: { initialClip?: SavedClip }) {
  const [clip, setClip] = useState(initialClip);
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [mode, setMode] = useState<CaptureMode | null>(null);
  const [busy, setBusy] = useState(false);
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
    void getSettings().then(value => { if (active) setSettings(value); }).catch(error => { if (active) setFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" }); });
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
    setFeedback({ message: action === "bookmark" ? t("savingBookmark") : t("readingAndSaving") });
    setImageUpdate(null);
    setClip(undefined);
    try {
      const result = await captureCurrentPage(settings, action);
      setClip(result.clip);
      setFeedback({ message: result.message, kind: "success" });
    }
    catch (error) { setFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" }); }
    finally { setBusy(false); }
  }
  async function selectRegion() {
    if (!settings || busy || mode?.kind === "unavailable") return;
    setBusy(true); setFeedback({ message: "" });
    try { await startRegionClip(settings); window.close(); }
    catch (error) { setFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" }); }
    finally { setBusy(false); }
  }
  const captureDisabled = !settings || !mode || busy || mode.kind === "unavailable";
  const primary = settings?.defaultCaptureMode ?? "clip";
  function saveButton(action: ExtensionSettings["defaultCaptureMode"]) {
    const bookmark = action === "bookmark";
    const Icon = bookmark ? Bookmark : Save;
    const main = action === primary;
    return <Button id={bookmark ? "save-bookmark" : "save"} variant={clip ? "ghost" : main ? "solid" : "outline"} size={clip ? "sm" : "md"}
      className={`h-auto whitespace-normal rounded-lg px-2 ${main ? "col-span-2" : ""} ${clip ? "text-muted-foreground" : main
        ? "min-h-10 border-neutral-900 bg-neutral-900 text-white hover:bg-neutral-800 hover:text-white" : "min-h-10 border-border"}`}
      disabled={captureDisabled} onClick={() => void save(action)}>
      <Icon aria-hidden="true" className="size-4" />{bookmark ? t("saveBookmark") : t("saveCurrentPage")}
    </Button>;
  }
  const captureActions = !initialClip && <div className={`mt-4 grid grid-cols-2 gap-2 ${clip ? "border-t border-border pt-3" : ""}`}>
    {saveButton(primary)}
    {saveButton(primary === "clip" ? "bookmark" : "clip")}
    <Button id="select-region" variant={clip ? "ghost" : "outline"} size={clip ? "sm" : "md"}
      className={`h-auto whitespace-normal px-2 ${clip ? "text-muted-foreground" : "min-h-10 rounded-lg border-border"}`}
      disabled={captureDisabled} onClick={() => void selectRegion()}>
      <MousePointer2 aria-hidden="true" className="size-4" />{t("regionSelect")}
    </Button>
  </div>;
  return <main className={initialClip ? "min-h-screen bg-card p-5" : "w-[340px] bg-card p-4"}>
    <header className="flex items-center gap-2">
      <img src="/icons/icon-32.png" width={28} height={28} alt="" className="shrink-0 rounded-lg" />
      <h1 className="text-base font-semibold tracking-tight">EdgeEver</h1>
      {!initialClip && <div id="capture-context" data-kind={access || (adapted ? "adapted" : "generic")} aria-live="polite"
        aria-label={mode?.platform ? `${mode.platform} · ${label}` : undefined}
        className="flex min-w-0 items-center gap-1 border-s border-border ps-2 text-xs text-muted-foreground">
        {access ? <LockKeyhole aria-hidden="true" className="size-3 shrink-0 text-amber-600" /> : adapted && <Check aria-hidden="true" className="size-3 shrink-0" />}
        <span id="capture-mode">{label}</span>
      </div>}
      <Button id="settings" variant="ghost" size="icon-sm" className="ms-auto" title={t("pluginSettings")} aria-label={t("pluginSettings")}
        onClick={() => void chrome.runtime.openOptionsPage()}><Settings aria-hidden="true" className="size-4" /></Button>
    </header>
    {!clip && captureActions}
    <div className="[&_[data-kind=success]>svg]:text-emerald-700"><Status {...feedback} message={clip && imageUpdate?.memoId === clip.memoId ? imageUpdate.message : feedback.message || hint} busy={busy} /></div>
    {settings && clip && (clip.instanceUrl === settings.instanceUrl
      ? <ClipEditor key={clip.memoId} clip={clip} settings={settings} />
      : <Status message={t("clipInstanceChanged")} kind="error" />)}
    {clip && captureActions}
  </main>;
}
