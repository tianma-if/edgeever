import { useEffect, useState, type FormEvent } from "react";
import { ChevronRight, ExternalLink, RefreshCw } from "lucide-react";
import {
  fetchCloudAiCreditsStatus,
  type CloudAiCreditsStatus,
} from "../bookmark-cloud-ai";
import {
  DEFAULT_BOOKMARK_TABLE_SETTINGS,
  getBookmarkSyncLocalState,
  getBookmarkTableSettings,
  saveBookmarkTableSettings,
  type BookmarkSyncLocalState,
  type BookmarkTableSettings,
} from "../bookmark-table-sync";
import {
  DEFAULT_SETTINGS,
  getInstancePermissionPattern,
  getSettings,
  listNotebooks,
  normalizeInstanceUrl,
  requestInstancePermission,
  saveSettings,
  testConnection,
  type ExtensionSettings,
  type Notebook,
} from "../extension";
import {
  getApiTokensUrl,
  isSelfHostedInstanceUrl,
  resolveEffectiveInstanceUrl,
  resolveNotebookIdOnConnectionChange,
} from "../options-state";
import { getDiagnosticInfo, diagnosticText, type DiagnosticInfo } from "../diagnostics";
import { t } from "../i18n";
import { Button, Input, Status, type Feedback } from "./primitives";
import { platformGroups } from "./platforms";

const diagnosticFields = [
  ["extensionVersion", "extensionVersion"], ["manifestVersion", "manifestVersion"], ["browserVersion", "browser"],
  ["systemVersion", "system"], ["extensionId", "extensionId"], ["instanceOrigin", "instanceOrigin"], ["instancePermission", "instancePermission"],
] as const;
const selectStyle = "h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 disabled:opacity-50";

async function preloadNotebooksIfPermitted(settings: ExtensionSettings): Promise<Notebook[] | null> {
  if (!settings.instanceUrl.trim() || !settings.token.trim()) return null;
  if (typeof chrome.permissions?.contains !== "function") return null;
  try {
    const pattern = getInstancePermissionPattern(settings.instanceUrl);
    const granted = await chrome.permissions.contains({ origins: [pattern] });
    if (!granted) return null;
    const result = await listNotebooks(settings);
    return result.notebooks;
  } catch {
    return null;
  }
}

export function Options() {
  const requestedOrigin = new URLSearchParams(window.location.search).get("modelOrigin");
  const modelOrigin = requestedOrigin && /^https?:\/\/[^/]+\/\*$/.test(requestedOrigin) ? requestedOrigin : null;
  const [modelAccess, setModelAccess] = useState(false);
  const [modelBusy, setModelBusy] = useState(false);
  const [modelFeedback, setModelFeedback] = useState<Feedback>({ message: "" });

  const [savedSettings, setSavedSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [useSelfHosted, setUseSelfHosted] = useState(false);
  const [customInstanceUrl, setCustomInstanceUrl] = useState("");
  const [token, setToken] = useState("");

  const [ready, setReady] = useState(false);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [notebooksInstanceUrl, setNotebooksInstanceUrl] = useState("");
  const [diagnostics, setDiagnostics] = useState<DiagnosticInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({ message: "" });
  const [prefFeedback, setPrefFeedback] = useState<Feedback>({ message: "" });
  const [copyFeedback, setCopyFeedback] = useState<Feedback>({ message: "" });

  const [btSettings, setBtSettings] = useState<BookmarkTableSettings>(DEFAULT_BOOKMARK_TABLE_SETTINGS);
  const [btSyncState, setBtSyncState] = useState<BookmarkSyncLocalState | null>(null);
  const [btBusy, setBtBusy] = useState(false);
  const [btFeedback, setBtFeedback] = useState<Feedback>({ message: "" });
  const [cloudAiStatus, setCloudAiStatus] = useState<CloudAiCreditsStatus | null>(null);

  const isConnected = Boolean(savedSettings.instanceUrl.trim() && savedSettings.token.trim());
  const effectiveInstanceUrl = resolveEffectiveInstanceUrl({ useSelfHosted, customInstanceUrl });
  const tokenSettingsUrl = getApiTokensUrl(effectiveInstanceUrl);

  async function refreshCloudAiAndSyncState(activeSettings: ExtensionSettings, activeBt: BookmarkTableSettings) {
    if (!activeSettings.instanceUrl.trim() || !activeSettings.token.trim()) {
      setCloudAiStatus(null);
      setBtSyncState(null);
      return;
    }
    const [aiStat, syncStat] = await Promise.all([
      fetchCloudAiCreditsStatus(activeSettings),
      activeBt.tableMemoId
        ? getBookmarkSyncLocalState(activeSettings.instanceUrl, activeBt.tableMemoId)
        : Promise.resolve(null),
    ]);
    setCloudAiStatus(aiStat);
    setBtSyncState(syncStat);
  }

  useEffect(() => {
    let active = true;
    void Promise.all([
      getSettings(),
      getBookmarkTableSettings().catch(() => DEFAULT_BOOKMARK_TABLE_SETTINGS),
    ]).then(async ([value, btValue]) => {
      if (!active) return;
      const selfHosted = isSelfHostedInstanceUrl(value.instanceUrl);
      setSavedSettings(value);
      setBtSettings(btValue);
      setUseSelfHosted(selfHosted);
      setCustomInstanceUrl(selfHosted ? value.instanceUrl : "");
      setToken(value.token);
      setReady(true);

      const [info, preloaded] = await Promise.all([
        getDiagnosticInfo(value),
        preloadNotebooksIfPermitted(value),
        refreshCloudAiAndSyncState(value, btValue),
      ]);
      if (!active) return;
      setDiagnostics(info);
      if (preloaded) {
        setNotebooks(preloaded);
        setNotebooksInstanceUrl(normalizeInstanceUrl(value.instanceUrl));
      }
    }).catch(error => {
      if (active) {
        setReady(true);
        setFeedback({ message: error instanceof Error ? error.message : t("settingsSaveFailed"), kind: "error" });
      }
    });
    return () => { active = false; };
  }, []);

  function toggleSelfHosted() {
    if (!ready || busy) return;
    setUseSelfHosted(current => !current);
    setFeedback({ message: "" });
  }

  async function testCurrent() {
    if (busy || !ready) return;
    setBusy(true);
    setFeedback({ message: t("connecting") });
    const target: ExtensionSettings = {
      ...savedSettings,
      instanceUrl: effectiveInstanceUrl,
      token: token.trim(),
    };
    try {
      const found = await testConnection(target);
      setNotebooks(found);
      setNotebooksInstanceUrl(normalizeInstanceUrl(target.instanceUrl));
      setFeedback({ message: t(found.length === 1 ? "connectionSuccessOne" : "connectionSuccessMany", String(found.length)), kind: "success" });
      setDiagnostics(await getDiagnosticInfo(savedSettings));
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : t("connectionFailed"), kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function saveConnection(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    try {
      const nextInstanceUrl = effectiveInstanceUrl;
      const nextToken = token.trim();
      const nextNotebookId = resolveNotebookIdOnConnectionChange({
        currentInstanceUrl: savedSettings.instanceUrl,
        nextInstanceUrl,
        currentNotebookId: savedSettings.notebookId,
        loadedNotebooksInstanceUrl: notebooksInstanceUrl,
        loadedNotebooks: notebooks,
      });
      const next: ExtensionSettings = {
        ...savedSettings,
        instanceUrl: nextInstanceUrl,
        token: nextToken,
        notebookId: nextNotebookId,
      };
      await saveSettings(next);
      const nextSelfHosted = isSelfHostedInstanceUrl(nextInstanceUrl);
      setSavedSettings(next);
      setUseSelfHosted(nextSelfHosted);
      setCustomInstanceUrl(nextSelfHosted ? nextInstanceUrl : "");
      setToken(nextToken);
      const nextNormalized = normalizeInstanceUrl(nextInstanceUrl);
      if (notebooksInstanceUrl && notebooksInstanceUrl !== nextNormalized) {
        setNotebooks([]);
        setNotebooksInstanceUrl("");
      }
      setFeedback({ message: t("settingsSaved"), kind: "success" });
      setDiagnostics(await getDiagnosticInfo(next));
      await refreshCloudAiAndSyncState(next, btSettings);
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : t("settingsSaveFailed"), kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (busy || !ready) return;
    setBusy(true);
    try {
      const next: ExtensionSettings = { ...savedSettings, instanceUrl: "", token: "", notebookId: "" };
      await saveSettings(next);
      setSavedSettings(next);
      setUseSelfHosted(false);
      setCustomInstanceUrl("");
      setToken("");
      setNotebooks([]);
      setNotebooksInstanceUrl("");
      setFeedback({ message: t("instanceDisconnected"), kind: "success" });
      setDiagnostics(await getDiagnosticInfo(next));
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : t("settingsSaveFailed"), kind: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function updatePreference<K extends "notebookId" | "defaultCaptureMode">(key: K, value: ExtensionSettings[K]) {
    if (!ready) return;
    const next: ExtensionSettings = { ...savedSettings, [key]: value };
    setSavedSettings(next);
    try {
      await saveSettings(next);
      setPrefFeedback({ message: t("settingsSaved"), kind: "success" });
    } catch (error) {
      setPrefFeedback({ message: error instanceof Error ? error.message : t("settingsSaveFailed"), kind: "error" });
    }
  }

  async function toggleBookmarkTableEnabled() {
    if (!ready || btBusy || !isConnected) return;
    setBtBusy(true);
    setBtFeedback({ message: "" });
    try {
      if (!btSettings.enabled) {
        await requestInstancePermission(savedSettings.instanceUrl);
        const res = await chrome.runtime.sendMessage({ type: "ensureBookmarkTable" }) as {
          ok?: boolean;
          btSettings?: BookmarkTableSettings;
          message?: string;
        };
        if (!res?.ok || !res.btSettings) {
          throw new Error(res?.message || t("settingsSaveFailed"));
        }
        setBtSettings(res.btSettings);
        await refreshCloudAiAndSyncState(savedSettings, res.btSettings);
        setBtFeedback({ message: t("bookmarkTableReadyStatus"), kind: "success" });
      } else {
        const next: BookmarkTableSettings = {
          ...btSettings,
          enabled: false,
          browserSyncEnabled: false,
        };
        await saveBookmarkTableSettings(next);
        setBtSettings(next);
        setBtFeedback({ message: t("settingsSaved"), kind: "success" });
      }
    } catch (error) {
      setBtFeedback({ message: error instanceof Error ? error.message : t("settingsSaveFailed"), kind: "error" });
    } finally {
      setBtBusy(false);
    }
  }

  async function toggleBrowserBookmarkMirrorSync() {
    if (!ready || btBusy || !isConnected || !btSettings.enabled) return;
    setBtBusy(true);
    setBtFeedback({ message: "" });
    try {
      if (!btSettings.browserSyncEnabled) {
        // Request optional "bookmarks" permission synchronously inside the user click gesture
        const alreadyHasBookmarks = typeof chrome.permissions?.contains === "function"
          ? await chrome.permissions.contains({ permissions: ["bookmarks"] }).catch(() => false)
          : false;
        if (!alreadyHasBookmarks) {
          const granted = await chrome.permissions.request({ permissions: ["bookmarks"] });
          if (!granted) {
            setBtFeedback({ message: t("bookmarkPermissionDenied"), kind: "error" });
            return;
          }
        }
        await requestInstancePermission(savedSettings.instanceUrl);
        const next: BookmarkTableSettings = { ...btSettings, browserSyncEnabled: true };
        await saveBookmarkTableSettings(next);
        setBtSettings(next);
        setBtFeedback({ message: t("bookmarkSyncing") });
        const syncRes = await chrome.runtime.sendMessage({ type: "syncBookmarkTableNow" }) as {
          ok?: boolean;
          tableMemoId?: string;
          stats?: { totalBrowserBookmarks: number; added: number; updated: number; removed: number };
          error?: { code: string; message: string };
          message?: string;
        };
        const latestBt = await getBookmarkTableSettings();
        setBtSettings(latestBt);
        await refreshCloudAiAndSyncState(savedSettings, latestBt);
        if (!syncRes?.ok) {
          throw new Error(syncRes?.error?.message || syncRes?.message || t("saveFailed"));
        }
        if (syncRes.stats) {
          setBtFeedback({
            message: t("bookmarkSyncSummary", [
              String(syncRes.stats.totalBrowserBookmarks),
              String(syncRes.stats.added),
              String(syncRes.stats.updated),
              String(syncRes.stats.removed),
            ]),
            kind: "success",
          });
        }
      } else {
        const next: BookmarkTableSettings = { ...btSettings, browserSyncEnabled: false };
        await saveBookmarkTableSettings(next);
        setBtSettings(next);
        setBtFeedback({ message: t("settingsSaved"), kind: "success" });
      }
    } catch (error) {
      setBtFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" });
    } finally {
      setBtBusy(false);
    }
  }

  async function runManualBookmarkSync() {
    if (!ready || btBusy || !isConnected || !btSettings.enabled || !btSettings.browserSyncEnabled) return;
    setBtBusy(true);
    setBtFeedback({ message: t("bookmarkSyncing") });
    try {
      const syncRes = await chrome.runtime.sendMessage({ type: "syncBookmarkTableNow" }) as {
        ok?: boolean;
        stats?: { totalBrowserBookmarks: number; added: number; updated: number; removed: number };
        error?: { code: string; message: string };
        message?: string;
      };
      const latestBt = await getBookmarkTableSettings();
      setBtSettings(latestBt);
      await refreshCloudAiAndSyncState(savedSettings, latestBt);
      if (!syncRes?.ok) {
        throw new Error(syncRes?.error?.message || syncRes?.message || t("saveFailed"));
      }
      if (syncRes.stats) {
        setBtFeedback({
          message: t("bookmarkSyncSummary", [
            String(syncRes.stats.totalBrowserBookmarks),
            String(syncRes.stats.added),
            String(syncRes.stats.updated),
            String(syncRes.stats.removed),
          ]),
          kind: "success",
        });
      }
    } catch (error) {
      setBtFeedback({ message: error instanceof Error ? error.message : t("saveFailed"), kind: "error" });
    } finally {
      setBtBusy(false);
    }
  }

  async function toggleBookmarkCloudAi() {
    if (!ready || btBusy || !btSettings.enabled || !cloudAiStatus?.supported) return;
    const next: BookmarkTableSettings = {
      ...btSettings,
      cloudAiEnabled: !btSettings.cloudAiEnabled,
    };
    setBtSettings(next);
    await saveBookmarkTableSettings(next);
    setBtFeedback({ message: t("settingsSaved"), kind: "success" });
  }

  async function copy() {
    setCopyBusy(true);
    try {
      const info = await getDiagnosticInfo(savedSettings);
      await navigator.clipboard.writeText(diagnosticText(info));
      setDiagnostics(info);
      setCopyFeedback({ message: t("diagnosticsCopied"), kind: "success" });
    } catch {
      setCopyFeedback({ message: t("diagnosticsCopyFailed"), kind: "error" });
    } finally {
      setCopyBusy(false);
    }
  }

  return <main className="mx-auto max-w-[640px] px-6 py-8">
    <h1 className="text-[22px] font-semibold">{t("extensionName")}</h1>
    {modelOrigin && <section className="mt-4 rounded-xl border border-border bg-card p-4">
      <p className="mb-3 text-sm">{t("modelDirectPermission", modelOrigin)}</p>
      <Button disabled={modelAccess || modelBusy} onClick={() => {
        if (modelAccess || modelBusy) return;
        setModelBusy(true);
        void chrome.permissions.request({ origins: [modelOrigin] }).then((granted: boolean) => {
          setModelAccess(granted);
          setModelFeedback({ message: t(granted ? "modelDirectReady" : "modelDirectDenied"), kind: granted ? "success" : "error" });
        }).catch(() => setModelFeedback({ message: t("modelDirectDenied"), kind: "error" })).finally(() => setModelBusy(false));
      }}>{t("modelDirectAllow")}</Button>
      <Status {...modelFeedback} />
    </section>}

    <section aria-labelledby="connection-title" className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="connection-title" className="text-sm font-semibold text-foreground">{t("connectionTitle")}</h2>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground select-none">
          <span>{t("useSelfHosted")}</span>
          <button
            id="self-hosted-toggle"
            type="button"
            role="switch"
            aria-checked={useSelfHosted}
            disabled={!ready || busy}
            onClick={toggleSelfHosted}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50 ${
              useSelfHosted
                ? "border-foreground bg-foreground"
                : "border-border bg-muted"
            }`}
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none block size-3.5 rounded-full bg-card transition-transform ${
                useSelfHosted
                  ? "translate-x-[18px]"
                  : "translate-x-[2px] ring-1 ring-border/70"
              }`}
            />
          </button>
        </label>
      </div>
      <form id="settings-form" onSubmit={event => void saveConnection(event)} className="mt-4">
        <fieldset disabled={!ready || busy} className="space-y-4">
          {useSelfHosted && (
            <label className="grid gap-2 text-[13px] font-semibold" htmlFor="instance-url">
              {t("instanceAddress")}
              <Input
                id="instance-url"
                type="url"
                placeholder="https://notes.example.com"
                required
                value={customInstanceUrl}
                onChange={event => setCustomInstanceUrl(event.target.value)}
              />
            </label>
          )}
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[13px] font-semibold" htmlFor="token">
                API Token
              </label>
              <a
                id="get-api-token"
                href={tokenSettingsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline decoration-border underline-offset-4 transition hover:text-foreground"
              >
                <span>{t("getApiToken")}</span>
                <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
              </a>
            </div>
            <Input
              id="token"
              type="password"
              placeholder={t("tokenPlaceholder")}
              required
              value={token}
              onChange={event => setToken(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              {isConnected && (
                <Button
                  id="disconnect"
                  type="button"
                  variant="ghost"
                  className="h-auto min-h-9 whitespace-normal"
                  onClick={() => void disconnect()}
                >
                  {t("disconnectInstance")}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button id="test" type="button" className="h-auto min-h-9 whitespace-normal" variant="outline" onClick={() => void testCurrent()}>
                {t("testConnection")}
              </Button>
              <Button id="save" type="submit" className="h-auto min-h-9 whitespace-normal">
                {t("saveSettings")}
              </Button>
            </div>
          </div>
        </fieldset>
      </form>
      <Status {...feedback} busy={busy} />
    </section>

    <section aria-labelledby="preferences-title" className="mt-4 rounded-xl border border-border bg-card p-4 sm:p-[22px]">
      <h2 id="preferences-title" className="text-sm font-semibold text-foreground">{t("preferencesTitle")}</h2>
      <fieldset disabled={!ready || busy} className="mt-4 space-y-4">
        <label className="grid gap-2 text-[13px] font-semibold" htmlFor="notebook-id">
          {t("defaultNotebook")}
          <select
            id="notebook-id"
            className={selectStyle}
            value={savedSettings.notebookId}
            onChange={event => void updatePreference("notebookId", event.target.value)}
          >
            <option value="">{t("autoFirstNotebook")}</option>
            {savedSettings.notebookId && !notebooks.some(book => book.id === savedSettings.notebookId) && (
              <option value={savedSettings.notebookId}>{t("defaultNotebook")}</option>
            )}
            {notebooks.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}
          </select>
        </label>
        <label className="grid gap-2 text-[13px] font-semibold" htmlFor="capture-mode">
          {t("defaultCaptureMode")}
          <select
            id="capture-mode"
            className={selectStyle}
            value={savedSettings.defaultCaptureMode}
            onChange={event => void updatePreference("defaultCaptureMode", event.target.value as ExtensionSettings["defaultCaptureMode"])}
          >
            <option value="clip">{t("saveCurrentPage")}</option>
            <option value="bookmark">{t(btSettings.enabled ? "saveToBookmarkTable" : "saveLinkOnly")}</option>
          </select>
        </label>
      </fieldset>
      <Status {...prefFeedback} id="preferences-status" />
    </section>

    <section aria-labelledby="bookmark-table-title" className="mt-4 rounded-xl border border-border bg-card p-4 sm:p-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="bookmark-table-title" className="text-sm font-semibold text-foreground">{t("bookmarkTableSectionTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("bookmarkTableSectionDesc")}</p>
        </div>
        {isConnected && btSettings.enabled && btSettings.tableMemoId && (
          <a
            id="options-open-bookmark-table"
            href={`${normalizeInstanceUrl(savedSettings.instanceUrl)}/?memo=${encodeURIComponent(btSettings.tableMemoId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline decoration-border underline-offset-4 transition hover:text-foreground"
          >
            <span>{t("openBookmarkTable")}</span>
            <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
          </a>
        )}
      </div>

      <div className="mt-4 space-y-4 border-t border-border/70 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-foreground">{t("bookmarkTableEnableLabel")}</div>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{t("bookmarkTableEnableHint")}</p>
          </div>
          <button
            id="bookmark-table-enable-toggle"
            type="button"
            role="switch"
            aria-checked={btSettings.enabled}
            disabled={!ready || busy || btBusy || !isConnected}
            onClick={() => void toggleBookmarkTableEnabled()}
            className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50 ${
              btSettings.enabled ? "border-foreground bg-foreground" : "border-border bg-muted"
            }`}
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none block size-3.5 rounded-full bg-card transition-transform ${
                btSettings.enabled ? "translate-x-[18px]" : "translate-x-[2px] ring-1 ring-border/70"
              }`}
            />
          </button>
        </div>

        {btSettings.enabled && (
          <>
            <div className="flex items-start justify-between gap-3 border-t border-border/60 pt-3.5">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-foreground">{t("bookmarkBrowserSyncLabel")}</div>
                <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{t("bookmarkBrowserSyncHint")}</p>
                {btSettings.browserSyncEnabled && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button
                      id="bookmark-sync-now"
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={btBusy || !isConnected}
                      onClick={() => void runManualBookmarkSync()}
                      className="h-7 gap-1.5 px-2.5 text-xs"
                    >
                      <RefreshCw aria-hidden="true" className={`size-3 ${btBusy ? "animate-spin" : ""}`} />
                      <span>{t("bookmarkSyncNow")}</span>
                    </Button>
                    {btSyncState?.lastSyncSummary && (
                      <span className="text-[11.5px] text-muted-foreground">
                        {t("bookmarkSyncSummary", [
                          String(btSyncState.lastSyncSummary.totalBrowserBookmarks),
                          String(btSyncState.lastSyncSummary.added),
                          String(btSyncState.lastSyncSummary.updated),
                          String(btSyncState.lastSyncSummary.removed),
                        ])}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <button
                id="bookmark-browser-sync-toggle"
                type="button"
                role="switch"
                aria-checked={btSettings.browserSyncEnabled}
                disabled={!ready || busy || btBusy || !isConnected}
                onClick={() => void toggleBrowserBookmarkMirrorSync()}
                className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50 ${
                  btSettings.browserSyncEnabled ? "border-foreground bg-foreground" : "border-border bg-muted"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none block size-3.5 rounded-full bg-card transition-transform ${
                    btSettings.browserSyncEnabled ? "translate-x-[18px]" : "translate-x-[2px] ring-1 ring-border/70"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-start justify-between gap-3 border-t border-border/60 pt-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-foreground">{t("bookmarkCloudAiLabel")}</span>
                  {cloudAiStatus?.supported && (
                    <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
                      {t("bookmarkCloudAiCreditsBadge", String(cloudAiStatus.balance))}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                  {cloudAiStatus && !cloudAiStatus.supported && cloudAiStatus.reason === "self_hosted_or_unavailable"
                    ? t("bookmarkCloudAiSelfHostedHint")
                    : t("bookmarkCloudAiHint")}
                </p>
                {cloudAiStatus?.supported && (
                  <a
                    id="bookmark-buy-ai-credits"
                    href={cloudAiStatus.upgradeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline decoration-border underline-offset-4 transition hover:text-foreground"
                  >
                    <span>{t("bookmarkGetAiCredits")}</span>
                    <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                  </a>
                )}
              </div>
              <button
                id="bookmark-cloud-ai-toggle"
                type="button"
                role="switch"
                aria-checked={Boolean(cloudAiStatus?.supported && btSettings.cloudAiEnabled)}
                disabled={!ready || busy || btBusy || !isConnected || !cloudAiStatus?.supported}
                onClick={() => void toggleBookmarkCloudAi()}
                className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50 ${
                  cloudAiStatus?.supported && btSettings.cloudAiEnabled
                    ? "border-foreground bg-foreground"
                    : "border-border bg-muted"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none block size-3.5 rounded-full bg-card transition-transform ${
                    cloudAiStatus?.supported && btSettings.cloudAiEnabled
                      ? "translate-x-[18px]"
                      : "translate-x-[2px] ring-1 ring-border/70"
                  }`}
                />
              </button>
            </div>
          </>
        )}
      </div>
      <Status {...btFeedback} id="bookmark-table-status" busy={btBusy} />
    </section>

    <section aria-labelledby="platforms-title" className="mt-6">
      <h2 id="platforms-title" className="text-base font-semibold">{t("adaptedPlatformsTitle")}</h2>
      {platformGroups.map(group => <section key={group.title} aria-labelledby={group.title} className="mt-[18px]">
        <h3 id={group.title} className="mb-2 text-[13px] font-semibold">{t(group.title)}</h3>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-2.5 min-[400px]:grid-cols-3 min-[540px]:grid-cols-4">
          {group.platforms.map(platform => <li key={platform.icon} className="flex min-h-7 min-w-0 items-center gap-2 text-xs"><img src={platform.icon} width={18} height={18} alt="" className="size-[18px] shrink-0 object-contain" /><span className="break-words">{"key" in platform ? t(platform.key) : platform.name}</span></li>)}
        </ul>
      </section>)}
    </section>
    <section aria-labelledby="diagnostics-title" className="mt-6 border-t border-border pt-5">
      <h2 id="diagnostics-title" className="text-base font-semibold">{t("diagnosticsTitle")}</h2>
      <p className="mt-2 mb-3 text-xs text-muted-foreground">{t("extensionVersion")} <span id="extension-version-summary" className="ms-2 font-mono text-foreground">{diagnostics?.extensionVersion ?? "—"}</span></p>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg border border-border bg-card px-3 py-2.5 text-[13px] hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden"><span>{t("viewDiagnostics")}</span><ChevronRight aria-hidden="true" className="size-4 group-open:rotate-90" /></summary>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("diagnosticsDescription")}</p>
        <dl className="mt-4 overflow-hidden rounded-lg border border-border bg-card">
          {diagnosticFields.map(([label, key]) => <div key={key} className="grid grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)] gap-3 border-b border-border/60 px-3 py-2 text-xs last:border-0"><dt className="text-muted-foreground">{t(label)}</dt><dd className="break-all font-mono">{diagnostics?.[key] ?? "—"}</dd></div>)}
        </dl>
        <div className="mt-3 flex flex-wrap items-center gap-2"><Button id="copy-diagnostics" type="button" variant="outline" disabled={copyBusy || !ready} onClick={() => void copy()}>{t("copyDiagnostics")}</Button><Status {...copyFeedback} id="copy-status" /></div>
      </details>
    </section>
    <footer className="mt-5 flex flex-wrap gap-1.5 text-xs text-muted-foreground">
      {[
        ["agplLicense", "https://github.com/tianma-if/edgeever/blob/main/LICENSE"],
        ["projectAndSource", "https://github.com/tianma-if/edgeever"],
        ["reportIssue", "https://github.com/tianma-if/edgeever/issues"],
        ["privacyPolicy", "https://edgeever.org/privacy"],
      ].map(([label, url], index) => <span key={label} className="flex gap-1.5">{index > 0 && <span aria-hidden="true">·</span>}<a href={url} target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2">{t(label)}</a></span>)}
    </footer>
  </main>;
}
