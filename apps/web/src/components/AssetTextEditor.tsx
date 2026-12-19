import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { ArrowLeft, BookOpen, Check, Code2, Eye, Loader2, PencilLine, RefreshCcw, Save, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Compartment, type Text } from "@codemirror/state";
import { EditorView, keymap } from "@uiw/react-codemirror";
import {
  MAX_EDITABLE_TEXT_BYTES,
  type ResolvedNoteProse,
  type ResourceContent,
  type ResourceListItem,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { WideContentToggle } from "@/components/WideContentToggle";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import type { EdgeEverRepository } from "@/lib/repository";
import { getAssetTextLanguageLabel } from "@/lib/asset-language-label";
import { formatBytes } from "@/lib/format-bytes";
import { useBrowserBackLayer } from "@/lib/app-hooks";
import { cn } from "@/lib/utils";
import { assetTextEditorTheme } from "./asset-text-editor-theme";
import { CODE_MIRROR_THEME_MAP } from "./editor/MarkdownSourceEditor";
import { useMarkdownTheme } from "./ThemeProvider";
import {
  canRenderAssetMarkdown,
  createAssetTextEditorState,
  getAssetTextModeEffect,
  isAssetTextDocumentDirty,
  isMarkdownAssetLanguage,
  loadAssetTextLanguageExtension,
  resolveAssetTextMode,
  type AssetTextMode,
} from "./asset-text-document";

type AssetTextEditorProps = {
  resource: ResourceListItem;
  repository: EdgeEverRepository;
  initialMode?: AssetTextMode;
  noteProse: ResolvedNoteProse;
  onClose: () => void;
  onSaved: (content: ResourceContent["resource"]) => void;
};

type DocumentMetadata = Omit<ResourceContent, "text">;

const AssetMarkdownPreview = lazy(() => import("./AssetMarkdownPreview").then((module) => ({
  default: module.AssetMarkdownPreview,
})));

const modeButtonClassName = "flex h-8 min-w-0 cursor-pointer items-center justify-center gap-1 rounded px-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-50 sm:gap-1.5 sm:px-2.5 sm:text-xs";

/** Reading-width cap applied to Markdown previews. The browser resolves it so every CSS length
 *  (px, rem, ch, clamp(), …) matches what the preview actually renders. */
const readContentMaxWidthPx = () => {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;left:0;top:0;height:0;visibility:hidden;pointer-events:none;width:var(--editor-content-max-width,72rem)";
  document.body.appendChild(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  if (Number.isFinite(width) && width > 0) return width;
  return 72 * 16;
};

export const AssetTextEditor = ({
  resource,
  repository,
  initialMode = "preview",
  noteProse,
  onClose,
  onSaved,
}: AssetTextEditorProps) => {
  const { t } = useTranslation();
  const { markdownTheme } = useMarkdownTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const languageCompartmentRef = useRef(new Compartment());
  const savedDocumentRef = useRef<Text | null>(null);
  const etagRef = useRef("");
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const loadVersionRef = useRef(0);
  const mountedRef = useRef(true);
  const savedTimerRef = useRef<number | null>(null);
  const modeRef = useRef<AssetTextMode>(initialMode);
  const saveRef = useRef<() => Promise<void>>(async () => undefined);
  const onCloseRef = useRef(onClose);
  const onSavedRef = useRef(onSaved);
  const translateRef = useRef(t);
  const themeRef = useRef(CODE_MIRROR_THEME_MAP[markdownTheme]);
  const [metadata, setMetadata] = useState<DocumentMetadata | null>(null);
  const [mode, setMode] = useState<AssetTextMode>(initialMode);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [previewMarkdown, setPreviewMarkdown] = useState("");
  const [previewFailed, setPreviewFailed] = useState(false);
  const [wideContent, setWideContent] = useState(false);
  const [wideContentAvailable, setWideContentAvailable] = useState(false);
  const previewAreaRef = useRef<HTMLDivElement | null>(null);

  // Widening only lifts the reading-width cap, so it stays a no-op until the preview area is wider
  // than that cap. Keep the control out of the mode group while it would do nothing.
  useEffect(() => {
    const node = previewAreaRef.current;
    if (!node) return;
    const measure = () => setWideContentAvailable(node.clientWidth > readContentMaxWidthPx() + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  onCloseRef.current = onClose;
  onSavedRef.current = onSaved;
  translateRef.current = t;
  themeRef.current = CODE_MIRROR_THEME_MAP[markdownTheme];

  const setDirtyState = useCallback((next: boolean) => {
    if (dirtyRef.current === next) return;
    dirtyRef.current = next;
    setDirty(next);
  }, []);

  const mountDocument = useCallback((text: string) => {
    const container = containerRef.current;
    if (!container) return false;

    viewRef.current?.destroy();
    container.replaceChildren();

    const state = createAssetTextEditorState({
      text,
      mode: modeRef.current,
      extensions: [
        themeCompartmentRef.current.of(themeRef.current),
        languageCompartmentRef.current.of([]),
        assetTextEditorTheme,
        EditorView.contentAttributes.of({
          "aria-label": translateRef.current("assets.editor.textareaLabel", {
            filename: resource.filename || resource.id,
          }),
          spellcheck: "false",
        }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || !savedDocumentRef.current) return;
          setDirtyState(isAssetTextDocumentDirty(update.state, savedDocumentRef.current));
          setSaved(false);
          setSaveError(null);
        }),
        keymap.of([{
          key: "Mod-s",
          run: () => {
            void saveRef.current();
            return true;
          },
        }]),
      ],
    });
    const view = new EditorView({ state, parent: container });
    savedDocumentRef.current = state.doc;
    dirtyRef.current = false;
    setDirty(false);
    viewRef.current = view;
    if (modeRef.current === "read") setPreviewMarkdown(text);
    if (modeRef.current === "edit") {
      window.requestAnimationFrame(() => view.focus());
    }
    return true;
  }, [resource.filename, resource.id, setDirtyState]);

  const load = useCallback(async () => {
    const version = loadVersionRef.current + 1;
    loadVersionRef.current = version;
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    setSaved(false);
    setPreviewFailed(false);
    setPreviewMarkdown("");
    try {
      const result = await repository.getEditableResourceContent(resource.id);
      if (version !== loadVersionRef.current) return;
      if (Math.max(result.resource.byteSize, result.byteSize) > MAX_EDITABLE_TEXT_BYTES) {
        throw new Error(translateRef.current("assets.editor.tooLarge"));
      }
      const nextMode = resolveAssetTextMode({
        mode: modeRef.current,
        language: result.language,
        byteSize: result.byteSize,
      });
      modeRef.current = nextMode;
      setMode(nextMode);
      if (!mountDocument(result.text)) {
        throw new Error(translateRef.current("assets.editor.loadFailed"));
      }
      setMetadata({
        resource: result.resource,
        language: result.language,
        byteSize: result.byteSize,
        maxBytes: result.maxBytes,
        etag: result.etag,
      });
      etagRef.current = result.etag;
    } catch (error) {
      if (version !== loadVersionRef.current) return;
      setLoadError(error instanceof Error ? error.message : translateRef.current("assets.editor.loadFailed"));
    } finally {
      if (version === loadVersionRef.current) setLoading(false);
    }
  }, [mountDocument, repository, resource.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadVersionRef.current += 1;
      viewRef.current?.destroy();
      viewRef.current = null;
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: themeCompartmentRef.current.reconfigure(CODE_MIRROR_THEME_MAP[markdownTheme]) });
  }, [markdownTheme]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: getAssetTextModeEffect(mode) });
    if (mode === "read") return;
    const frame = window.requestAnimationFrame(() => {
      view.requestMeasure();
      if (modeRef.current === "edit") view.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mode]);

  useEffect(() => {
    const view = viewRef.current;
    const language = metadata?.language;
    if (!view || !language || mode === "read") return;
    let cancelled = false;
    void loadAssetTextLanguageExtension(language).then((extension) => {
      if (cancelled || !mountedRef.current || viewRef.current !== view) return;
      view.dispatch({ effects: languageCompartmentRef.current.reconfigure(extension) });
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [metadata?.language, mode]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = useCallback(async () => {
    const view = viewRef.current;
    if (!view || savingRef.current || modeRef.current !== "edit") return;
    const snapshot = view.state.doc;
    const value = snapshot.toString();
    if (value.length === 0) {
      setSaveError(translateRef.current("assets.editor.empty"));
      return;
    }
    const bytes = new TextEncoder().encode(value);
    if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
      setSaveError(translateRef.current("assets.editor.tooLarge"));
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const result = await repository.saveEditableResourceContent(resource.id, bytes, etagRef.current);
      if (!mountedRef.current) return;
      etagRef.current = result.etag;
      savedDocumentRef.current = snapshot;
      const stillDirty = isAssetTextDocumentDirty(view.state, snapshot);
      setDirtyState(stillDirty);
      setMetadata((current) => current ? {
        ...current,
        resource: result.resource,
        byteSize: bytes.byteLength,
        etag: result.etag,
      } : current);
      setPreviewFailed(false);
      onSavedRef.current(result.resource);
      setSaved(!stillDirty);
      if (!stillDirty) {
        if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
        savedTimerRef.current = window.setTimeout(() => setSaved(false), 2200);
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : translateRef.current("assets.editor.saveFailed"));
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }, [repository, resource.id, setDirtyState]);

  saveRef.current = save;

  const requestClose = useCallback(() => {
    if (dirtyRef.current) {
      setConfirmClose(true);
      return false;
    }
    onCloseRef.current();
    return true;
  }, []);

  useBrowserBackLayer(true, requestClose);

  const changeMode = useCallback((requestedMode: AssetTextMode) => {
    const resolvedMode = resolveAssetTextMode({
      mode: requestedMode,
      language: metadata?.language,
      byteSize: metadata?.byteSize ?? resource.byteSize,
    });
    const nextMode = resolvedMode === "read" && previewFailed ? "source" : resolvedMode;
    if (nextMode === "read") setPreviewMarkdown(viewRef.current?.state.doc.toString() ?? "");
    modeRef.current = nextMode;
    setMode(nextMode);
  }, [metadata?.byteSize, metadata?.language, previewFailed, resource.byteSize]);

  const handlePreviewRenderError = useCallback(() => {
    setPreviewFailed(true);
    if (modeRef.current !== "read") return;
    modeRef.current = "source";
    setMode("source");
  }, []);

  const handleKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (confirmClose) return;
    const isBackShortcut =
      event.key === "Escape" ||
      event.key === "BrowserBack" ||
      (!event.ctrlKey && !event.metaKey && event.altKey && event.key === "ArrowLeft");
    if (!isBackShortcut) return;
    if (event.key === "Escape" && event.target instanceof Element && event.target.closest(".cm-search")) return;
    event.preventDefault();
    event.stopPropagation();
    requestClose();
  };

  const languageLabel = getAssetTextLanguageLabel(metadata?.language);
  const byteSize = metadata?.byteSize ?? resource.byteSize;
  const filename = resource.filename || resource.id;
  const markdownAsset = isMarkdownAssetLanguage(metadata?.language);
  const markdownPreviewAvailable = markdownAsset
    && !previewFailed
    && canRenderAssetMarkdown(metadata?.language, byteSize);
  const showWideContentToggle = mode === "read" && markdownAsset && markdownPreviewAvailable && wideContentAvailable;
  const modeStatus = mode === "read"
    ? t("assets.editor.readStatus")
    : mode === "source"
      ? t("assets.editor.sourceStatus")
      : mode === "preview"
        ? t("assets.editor.previewStatus")
        : t("assets.editor.editStatus");
  const previewFallback = mode === "source" && markdownAsset
    ? previewFailed
      ? t("assets.editor.previewFailed")
      : !markdownPreviewAvailable
        ? t("assets.editor.previewTooLarge")
        : null
    : null;
  const controlsDisabled = loading || saving;

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-card"
      role="dialog"
      aria-modal="true"
      aria-label={filename}
      onKeyDownCapture={handleKeyDownCapture}
    >
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 px-3 py-2 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ButtonTooltip title={t("common.back")}>
            <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={t("common.back")} onClick={requestClose}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </ButtonTooltip>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-950">{filename}</h2>
            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
              <span className="truncate">{languageLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">{formatBytes(byteSize)}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">UTF-8</span>
              <span className="hidden truncate lg:inline" aria-hidden="true">·</span>
              <span className="hidden truncate lg:inline">{t("assets.editor.limit", { size: formatBytes(MAX_EDITABLE_TEXT_BYTES) })}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-600">{modeStatus}</span>
              {previewFallback ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700">{previewFallback}</span>
                </>
              ) : null}
              {saveError ? (
                <span className="basis-full text-rose-600" role="status" aria-live="polite">{saveError}</span>
              ) : saved ? (
                <span className="inline-flex items-center gap-1 text-emerald-700" role="status" aria-live="polite">
                  <span aria-hidden="true">·</span>
                  <Check className="h-3 w-3" />
                  {t("assets.editor.saved")}
                </span>
              ) : dirty ? (
                <span className="text-amber-700" role="status" aria-live="polite">
                  <span aria-hidden="true">·</span>
                  {t("assets.editor.unsaved")}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div
            className={cn(
              "grid min-w-0 flex-1 rounded-md bg-slate-100 p-0.5 sm:flex-none",
              showWideContentToggle ? "grid-cols-4" : markdownAsset ? "grid-cols-3" : "grid-cols-2",
            )}
            role="group"
            aria-label={t("assets.editor.modeLabel")}
          >
            {markdownAsset ? (
              <>
                {showWideContentToggle ? (
                  <WideContentToggle
                    variant="segment"
                    wideContent={wideContent}
                    onToggle={() => setWideContent((current) => !current)}
                    className={modeButtonClassName}
                  />
                ) : null}
                <button
                  type="button"
                  aria-pressed={mode === "read"}
                  className={cn(
                    modeButtonClassName,
                    mode === "read" ? "bg-card text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900",
                  )}
                  disabled={controlsDisabled || !markdownPreviewAvailable}
                  onClick={() => changeMode("read")}
                >
                  <BookOpen className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                  <span className="truncate">{t("assets.editor.read")}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "source"}
                  className={cn(
                    modeButtonClassName,
                    mode === "source" ? "bg-card text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900",
                  )}
                  disabled={controlsDisabled}
                  onClick={() => changeMode("source")}
                >
                  <Code2 className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                  <span className="truncate">{t("assets.editor.source")}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                aria-pressed={mode === "preview"}
                className={cn(
                  modeButtonClassName,
                  mode === "preview" ? "bg-card text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900",
                )}
                disabled={controlsDisabled}
                onClick={() => changeMode("preview")}
              >
                <Eye className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                <span className="truncate">{t("assets.editor.preview")}</span>
              </button>
            )}
            <button
              type="button"
              aria-pressed={mode === "edit"}
              className={cn(
                modeButtonClassName,
                mode === "edit" ? "bg-card text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900",
              )}
              disabled={controlsDisabled}
              onClick={() => changeMode("edit")}
            >
              <PencilLine className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
              <span className="truncate">{t("common.edit")}</span>
            </button>
          </div>

          <Button
            variant="solid"
            size="sm"
            className="h-8 shrink-0 gap-1.5"
            disabled={saving || loading || !dirty || mode !== "edit"}
            onClick={() => void save()}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? t("common.saving") : t("common.save")}
          </Button>
        </div>
      </header>

      <div ref={previewAreaRef} className="relative min-h-0 flex-1 overflow-hidden bg-card" aria-busy={loading}>
        <div ref={containerRef} className={cn("asset-text-editor h-full w-full", mode === "read" && "hidden")} />
        {mode === "read" && !loading && !loadError ? (
          <Suspense fallback={(
            <div className="absolute inset-0 flex items-center justify-center gap-2 bg-card text-sm text-slate-500" role="status">
              <Loader2 className="h-5 w-5 animate-spin" />{t("assets.editor.loading")}
            </div>
          )}>
            <AssetMarkdownPreview
              markdown={previewMarkdown}
              noteProse={noteProse}
              wideContent={wideContent}
              onRenderError={handlePreviewRenderError}
            />
          </Suspense>
        ) : null}
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-card text-sm text-slate-500" role="status">
            <Loader2 className="h-5 w-5 animate-spin" />{t("assets.editor.loading")}
          </div>
        ) : loadError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-card px-6 text-center">
            <TriangleAlert className="h-6 w-6 text-amber-500" />
            <p className="max-w-lg text-sm text-slate-700">{loadError}</p>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void load()}>
              <RefreshCcw className="h-4 w-4" />{t("assets.editor.retry")}
            </Button>
          </div>
        ) : null}
      </div>

      {confirmClose ? (
        <AppConfirmDialog
          title={t("assets.editor.closeTitle")}
          description={t("assets.editor.closeDescription")}
          confirmLabel={t("assets.editor.discardAndClose")}
          tone="danger"
          onCancel={() => setConfirmClose(false)}
          onConfirm={() => {
            setConfirmClose(false);
            onCloseRef.current();
          }}
        />
      ) : null}
    </div>
  );
};
