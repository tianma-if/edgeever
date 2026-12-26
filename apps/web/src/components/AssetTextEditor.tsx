import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, FilePenLine, Loader2, RefreshCcw, Save, TriangleAlert } from "lucide-react";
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
  sha256Hex,
  type DecodedEditableText,
} from "@/lib/editable-text-resource";
import { formatBytes } from "@/lib/format-bytes";
import type { EdgeEverRepository } from "@/lib/repository";

type AssetTextEditorProps = {
  resource: ResourceListItem;
  repository: EdgeEverRepository;
  onClose: () => void;
  onSaved: (resource: Resource) => void;
};

type LoadedDocument = DecodedEditableText & {
  sourceHash: string;
};

export const AssetTextEditor = ({ resource, repository, onClose, onSaved }: AssetTextEditorProps) => {
  const { t } = useTranslation();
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
  const [confirmClose, setConfirmClose] = useState(false);

  onCloseRef.current = onClose;
  onSavedRef.current = onSaved;

  const dirty = document !== null && value !== savedValue;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const filename = resource.filename || resource.id;
  const byteSize = document ? new TextEncoder().encode(value).byteLength : resource.byteSize;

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
      const sourceHash = await sha256Hex(bytes);
      if (version !== loadVersionRef.current) return;
      setDocument({ ...decoded, sourceHash });
      setValue(decoded.text);
      setSavedValue(decoded.text);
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
    if (!dirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [dirty]);

  const save = useCallback(async () => {
    if (!document || savingRef.current || value === savedValue) return;
    const bytes = new TextEncoder().encode(value);
    if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
      setSaveError(t("assets.editor.tooLarge"));
      return;
    }
    let decodedValue: string;
    try {
      decodedValue = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      setSaveError(t("assets.editor.invalidValue"));
      return;
    }
    if (decodedValue !== value) {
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
      setDocument((current) => current ? { ...current, sourceHash } : current);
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

  return (
    <div
      className="fixed inset-0 z-[90] flex min-h-0 flex-col bg-card outline-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="asset-text-editor-title"
      onKeyDownCapture={(event) => {
        if (confirmClose) return;
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
          event.preventDefault();
          void save();
          return;
        }
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        requestClose();
      }}
    >
      <header className="flex h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center gap-3 border-b border-slate-200 px-3 pt-[env(safe-area-inset-top)] sm:h-14 sm:px-5 sm:pt-0">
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
        <div className="flex shrink-0 items-center gap-2">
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
              className="h-8 gap-1.5 px-2.5 text-xs"
              disabled={loading || saving || !dirty}
              aria-label={t("common.save")}
              onClick={() => void save()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{saving ? t("common.saving") : t("common.save")}</span>
            </Button>
          </ButtonTooltip>
        </div>
      </header>

      <main className="relative min-h-0 flex-1 overflow-hidden bg-slate-50" aria-busy={loading}>
        {document && !loadError ? (
          <textarea
            aria-label={t("assets.editor.textareaLabel", { filename })}
            aria-describedby={saveError ? "asset-text-editor-save-error" : undefined}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setSaved(false);
              setSaveError(null);
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            className="h-full w-full resize-none border-0 bg-card px-4 py-4 font-mono text-[13px] leading-6 text-slate-800 outline-none focus:ring-0 sm:px-6 sm:py-5"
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
