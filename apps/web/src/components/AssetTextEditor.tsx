import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CodeMirror, { EditorView, type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import type { Extension } from "@codemirror/state";
import {
  ArrowLeft,
  Check,
  Eye,
  FilePenLine,
  Loader2,
  PencilLine,
  RefreshCcw,
  Save,
  TriangleAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Resource, ResourceListItem } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { useBrowserBackLayer } from "@/lib/app-hooks";
import {
  EditableTextError,
  MAX_EDITABLE_TEXT_BYTES,
  decodeEditableText,
  encodeEditableText,
  normalizeEditableTextNewlines,
  sha256Hex,
  type DecodedEditableText,
} from "@/lib/editable-text-resource";
import { formatBytes } from "@/lib/format-bytes";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";
import { assetTextEditorTheme } from "./asset-text-editor-theme";
import { CODE_MIRROR_THEME_MAP } from "./editor/MarkdownSourceEditor";
import { useMarkdownTheme } from "./ThemeProvider";

export type AssetTextMode = "preview" | "edit";

type AssetTextEditorProps = {
  resource: ResourceListItem;
  repository: EdgeEverRepository;
  initialMode?: AssetTextMode;
  onClose: () => void;
  onSaved: (resource: Resource) => void;
};

type LoadedDocument = DecodedEditableText & {
  sourceHash: string;
};

const languageExtensionCache = new Map<string, Promise<Extension>>();

const loadLanguageExtension = (language: string | undefined): Promise<Extension> => {
  const normalized = language?.trim().toLowerCase() ?? "";
  const loader = normalized === "markdown"
    ? async () => (await import("@codemirror/lang-markdown")).markdown()
    : ["css", "scss", "sass", "less"].includes(normalized)
      ? async () => (await import("@codemirror/lang-css")).css()
      : null;
  if (!loader) return Promise.resolve([]);
  const cached = languageExtensionCache.get(normalized);
  if (cached) return cached;
  const extension = loader();
  languageExtensionCache.set(normalized, extension);
  void extension.catch(() => languageExtensionCache.delete(normalized));
  return extension;
};

const editorContentAttributes = EditorView.contentAttributes.of({
  spellcheck: "false",
  autocapitalize: "off",
  autocorrect: "off",
});

const previewBasicSetup = {
  lineNumbers: true,
  foldGutter: true,
  highlightActiveLine: false,
  highlightActiveLineGutter: false,
  allowMultipleSelections: false,
  autocompletion: false,
  rectangularSelection: false,
  crosshairCursor: false,
  highlightSelectionMatches: false,
  searchKeymap: true,
} as const;

const editBasicSetup = {
  ...previewBasicSetup,
  highlightActiveLine: true,
  highlightActiveLineGutter: true,
} as const;

const modeButtonClassName = "flex h-7 min-w-0 cursor-pointer items-center justify-center gap-1 rounded px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 sm:gap-1.5 sm:px-2.5 sm:text-xs";

export const AssetTextEditor = ({
  resource,
  repository,
  initialMode = "preview",
  onClose,
  onSaved,
}: AssetTextEditorProps) => {
  const { t } = useTranslation();
  const { markdownTheme } = useMarkdownTheme();
  const editorRef = useRef<ReactCodeMirrorRef | null>(null);
  const onCloseRef = useRef(onClose);
  const onSavedRef = useRef(onSaved);
  const loadVersionRef = useRef(0);
  const savingRef = useRef(false);
  const mountedRef = useRef(false);
  const savedTimerRef = useRef<number | null>(null);
  const [document, setDocument] = useState<LoadedDocument | null>(null);
  const [value, setValue] = useState("");
  const [savedValue, setSavedValue] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [mode, setMode] = useState<AssetTextMode>(initialMode);
  const [languageExtension, setLanguageExtension] = useState<Extension>([]);
  const [confirmClose, setConfirmClose] = useState(false);

  onCloseRef.current = onClose;
  onSavedRef.current = onSaved;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const dirty = document !== null && value !== savedValue;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const filename = resource.filename || resource.id;
  const byteSize = document?.byteSize ?? resource.byteSize;
  const hasDocument = document !== null;
  const editorExtensions = useMemo(
    () => [
      assetTextEditorTheme,
      EditorView.lineWrapping,
      editorContentAttributes,
      languageExtension,
    ],
    [languageExtension],
  );

  const load = useCallback(async () => {
    const version = loadVersionRef.current + 1;
    loadVersionRef.current = version;
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    setSaved(false);
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);

    try {
      if (resource.byteSize > MAX_EDITABLE_TEXT_BYTES) throw new EditableTextError("too_large");
      const blob = await repository.readResource(resource.id);
      if (version !== loadVersionRef.current) return;
      if (blob.size > MAX_EDITABLE_TEXT_BYTES) throw new EditableTextError("too_large");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (version !== loadVersionRef.current) return;
      const decoded = decodeEditableText(bytes, resource.filename, resource.mimeType);
      const normalizedValue = normalizeEditableTextNewlines(decoded.text);
      const sourceHash = await sha256Hex(bytes);
      if (version !== loadVersionRef.current) return;
      setDocument({ ...decoded, text: normalizedValue, sourceHash });
      setValue(normalizedValue);
      setSavedValue(normalizedValue);
    } catch (error) {
      if (version !== loadVersionRef.current) return;
      setDocument(null);
      setLoadError(
        error instanceof EditableTextError
          ? t(`assets.editor.${error.code}`)
          : error instanceof Error
            ? error.message
            : t("assets.editor.loadFailed"),
      );
    } finally {
      if (version === loadVersionRef.current) setLoading(false);
    }
  }, [repository, resource.byteSize, resource.filename, resource.id, resource.mimeType, t]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      loadVersionRef.current += 1;
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    setLanguageExtension([]);
    const language = document?.language;
    if (!language) return;
    void loadLanguageExtension(language)
      .then((extension) => {
        if (!cancelled) setLanguageExtension(extension);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [document?.language]);

  useEffect(() => {
    if (!hasDocument || loading || mode !== "edit") return;
    const frame = window.requestAnimationFrame(() => editorRef.current?.view?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [hasDocument, loading, mode]);

  useEffect(() => {
    if (!dirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [dirty]);

  const save = useCallback(async () => {
    if (!document || modeRef.current !== "edit" || savingRef.current || value === savedValue) return;
    const bytes = encodeEditableText(value, document);
    if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
      setSaveError(t("assets.editor.tooLarge"));
      return;
    }
    try {
      const decodedValue = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (decodedValue !== normalizeEditableTextNewlines(value)) {
        setSaveError(t("assets.editor.invalidValue"));
        return;
      }
    } catch {
      setSaveError(t("assets.editor.invalidValue"));
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const result = await repository.updateResource(
        resource.id,
        new File([bytes], filename, { type: resource.mimeType || "text/plain" }),
        document.sourceHash,
      );
      if (!mountedRef.current) return;
      const sourceHash = await sha256Hex(bytes);
      if (!mountedRef.current) return;
      setDocument((current) => current ? {
        ...current,
        sourceHash,
        byteSize: bytes.byteLength,
      } : current);
      setSavedValue(value);
      onSavedRef.current(result.resource);
      setSaved(true);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setSaved(false);
      }, 2200);
    } catch (error) {
      if (mountedRef.current) {
        setSaveError(error instanceof Error ? error.message : t("assets.editor.saveFailed"));
      }
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }, [document, filename, repository, resource.id, resource.mimeType, savedValue, t, value]);

  const requestClose = useCallback(() => {
    if (dirtyRef.current) {
      setConfirmClose(true);
      return;
    }
    onCloseRef.current();
  }, []);

  useBrowserBackLayer(true, requestClose);

  const changeMode = (nextMode: AssetTextMode) => {
    if (saving) return;
    modeRef.current = nextMode;
    setMode(nextMode);
  };

  const controlsDisabled = loading || saving;
  const saveDisabled = controlsDisabled || !dirty || mode !== "edit";

  return (
    <div
      className="fixed inset-0 z-[90] flex min-h-0 select-text flex-col bg-card outline-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="asset-text-editor-title"
      onKeyDownCapture={(event) => {
        if (confirmClose) return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          if (modeRef.current === "edit") void save();
          return;
        }
        if (event.key !== "Escape") return;
        const activeEditor = event.target instanceof Element ? event.target.closest(".cm-editor") : null;
        if (activeEditor?.querySelector(".cm-search")) return;
        event.preventDefault();
        event.stopPropagation();
        requestClose();
      }}
    >
      <header className="flex min-h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200 px-3 py-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:min-h-14 sm:flex-nowrap sm:px-5 sm:py-0 sm:pt-0">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ButtonTooltip title={t("common.back")}>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={t("common.back")}
              className="h-8 w-8 shrink-0"
              onClick={requestClose}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </ButtonTooltip>
          <div className="min-w-0 flex-1">
            <h2 id="asset-text-editor-title" className="truncate text-sm font-semibold text-slate-950">
              {filename}
            </h2>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11px] text-slate-500">
              <span>{document?.language ?? t("assets.editor.languageUnknown")}</span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(byteSize)}</span>
              <span aria-hidden="true">·</span>
              <span>{t("assets.editor.encoding")}</span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline">{t("assets.editor.limit", { size: formatBytes(MAX_EDITABLE_TEXT_BYTES) })}</span>
            </div>
          </div>
        </div>
        <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <div
            className="grid grid-cols-2 rounded-md bg-slate-100 p-0.5"
            role="group"
            aria-label={t("assets.editor.modeLabel")}
          >
            <button
              type="button"
              aria-pressed={mode === "preview"}
              disabled={controlsDisabled}
              className={cn(
                modeButtonClassName,
                mode === "preview" ? "bg-card text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
              )}
              onClick={() => changeMode("preview")}
            >
              <Eye className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
              <span>{t("assets.editor.preview")}</span>
            </button>
            <button
              type="button"
              aria-pressed={mode === "edit"}
              disabled={controlsDisabled}
              className={cn(
                modeButtonClassName,
                mode === "edit" ? "bg-card text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
              )}
              onClick={() => changeMode("edit")}
            >
              <PencilLine className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
              <span>{t("common.edit")}</span>
            </button>
          </div>
          <span className="hidden min-w-24 text-right text-xs sm:block" role="status" aria-live="polite">
            {saved && !dirty ? (
              <span className="inline-flex items-center gap-1 text-slate-600"><Check className="h-3.5 w-3.5" />{t("assets.editor.saved")}</span>
            ) : dirty ? (
              <span className="text-amber-700">{t("assets.editor.unsaved")}</span>
            ) : null}
          </span>
          <ButtonTooltip title={t("common.save")}>
            <Button
              type="button"
              variant="solid"
              className="h-8 shrink-0 gap-1.5 px-2.5 text-xs"
              disabled={saveDisabled}
              aria-label={t("common.save")}
              onClick={() => void save()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{saving ? t("common.saving") : t("common.save")}</span>
            </Button>
          </ButtonTooltip>
        </div>
      </header>

      <main className="relative min-h-0 flex-1 overflow-hidden bg-card" aria-busy={loading}>
        {document && !loadError ? (
          <CodeMirror
            ref={editorRef}
            value={value}
            theme={CODE_MIRROR_THEME_MAP[markdownTheme]}
            height="100%"
            readOnly={mode !== "edit"}
            editable={mode === "edit"}
            extensions={editorExtensions}
            basicSetup={mode === "edit" ? editBasicSetup : previewBasicSetup}
            aria-label={t("assets.editor.textareaLabel", { filename })}
            className="asset-text-editor h-full w-full"
            onChange={(nextValue) => {
              setValue(nextValue);
              setSaved(false);
              setSaveError(null);
            }}
          />
        ) : null}
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center gap-2 bg-card text-sm text-slate-500" role="status">
            <Loader2 className="h-5 w-5 animate-spin" />{t("assets.editor.loading")}
          </div>
        ) : null}
        {!loading && loadError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-card px-6 text-center">
            <TriangleAlert className="h-6 w-6 text-amber-500" />
            <p className="max-w-lg text-sm text-slate-700">{loadError}</p>
            <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => void load()}>
              <RefreshCcw className="h-4 w-4" />{t("assets.editor.retry")}
            </Button>
          </div>
        ) : null}
      </main>

      {saveError ? (
        <div id="asset-text-editor-save-error" role="alert" className="flex shrink-0 items-start gap-2 border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          <FilePenLine className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {saveError}
        </div>
      ) : null}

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
