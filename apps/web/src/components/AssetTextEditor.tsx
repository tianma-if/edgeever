import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Loader2, RefreshCcw, Save, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import hljs from "highlight.js";
import { MAX_EDITABLE_TEXT_BYTES, type ResourceContent, type ResourceListItem } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import type { EdgeEverRepository } from "@/lib/repository";
import { formatBytes } from "@/lib/format-bytes";
import { cn } from "@/lib/utils";

type AssetTextEditorProps = {
  resource: ResourceListItem;
  repository: EdgeEverRepository;
  onClose: () => void;
  onSaved: (content: ResourceContent["resource"]) => void;
};

const HIGHLIGHT_LIMIT_BYTES = 512 * 1024;
const HIGHLIGHT_DELAY_MS = 120;

const highlightLanguage = (language: string) => {
  const normalized = language.trim().toLowerCase();
  const aliases: Record<string, string> = {
    shell: "bash",
    csharp: "cs",
    powershell: "ps1",
    text: "plaintext",
  };
  return aliases[normalized] ?? normalized;
};

const escapeHtml = (value: string) => value
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;");

const renderHighlightedText = (value: string, language: string, enabled: boolean) => {
  if (!enabled) return escapeHtml(value);
  const normalized = highlightLanguage(language);
  if (normalized === "plaintext" || !hljs.getLanguage(normalized)) return escapeHtml(value);
  try {
    return hljs.highlight(value, { language: normalized, ignoreIllegals: true }).value;
  } catch {
    return escapeHtml(value);
  }
};

export const AssetTextEditor = ({ resource, repository, onClose, onSaved }: AssetTextEditorProps) => {
  const { t } = useTranslation();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLPreElement | null>(null);
  const draftRef = useRef("");
  const highlightTimerRef = useRef<number | null>(null);
  const [content, setContent] = useState<ResourceContent | null>(null);
  const [etag, setEtag] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [highlightedHtml, setHighlightedHtml] = useState("");
  const [highlightEnabled, setHighlightEnabled] = useState(false);

  const scheduleHighlight = useCallback((value: string, language: string, enabled: boolean) => {
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    setHighlightEnabled(enabled);
    if (!enabled) {
      setHighlightedHtml("");
      highlightTimerRef.current = null;
      return;
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedHtml(renderHighlightedText(value, language, true));
      highlightTimerRef.current = null;
    }, HIGHLIGHT_DELAY_MS);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    try {
      const result = await repository.getEditableResourceContent(resource.id);
      if (result.resource.byteSize > MAX_EDITABLE_TEXT_BYTES || new Blob([result.text]).size > MAX_EDITABLE_TEXT_BYTES) {
        throw new Error(t("assets.editor.tooLarge"));
      }
      draftRef.current = result.text;
      setContent(result);
      setEtag(result.etag);
      setDirty(false);
      setSaved(false);
      if (textareaRef.current) textareaRef.current.value = result.text;
      scheduleHighlight(result.text, result.language, result.byteSize <= HIGHLIGHT_LIMIT_BYTES);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : t("assets.editor.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [repository, resource.id, scheduleHighlight, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => () => {
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const requestClose = () => {
    if (dirty) setConfirmClose(true);
    else onClose();
  };

  const save = useCallback(async () => {
    if (!content || saving) return;
    const value = textareaRef.current?.value ?? draftRef.current;
    if (!value.trim()) {
      setSaveError(t("assets.editor.empty"));
      return;
    }
    const bytes = new TextEncoder().encode(value);
    if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
      setSaveError(t("assets.editor.tooLarge"));
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      const result = await repository.saveEditableResourceContent(resource.id, bytes, etag);
      setContent((current) => current ? { ...current, resource: result.resource, text: value, byteSize: bytes.byteLength } : current);
      setEtag(result.etag);
      draftRef.current = value;
      setDirty(false);
      setSaved(true);
      onSaved(result.resource);
      window.setTimeout(() => setSaved(false), 2200);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : t("assets.editor.saveFailed"));
    } finally {
      setSaving(false);
    }
  }, [content, etag, onSaved, repository, resource.id, saving, t]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "s" || (!event.metaKey && !event.ctrlKey)) return;
      event.preventDefault();
      void save();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [save]);

  const languageLabel = useMemo(() => content?.language || "text", [content?.language]);
  const byteSize = content?.byteSize ?? resource.byteSize;

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-card" role="dialog" aria-modal="true" aria-label={t("assets.editor.title", { filename: resource.filename || resource.id })}>
      <header className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <ButtonTooltip title={t("common.back")}>
            <Button size="icon" variant="ghost" className="h-9 w-9" aria-label={t("common.back")} onClick={requestClose}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </ButtonTooltip>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-950">{resource.filename || resource.id}</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span>{languageLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(byteSize)}</span>
              <span aria-hidden="true">·</span>
              <span>UTF-8</span>
              <span aria-hidden="true">·</span>
              <span>{t("assets.editor.limit", { size: formatBytes(MAX_EDITABLE_TEXT_BYTES) })}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {saveError ? (
            <span className="hidden max-w-72 truncate text-xs text-rose-600 sm:block" role="alert">{saveError}</span>
          ) : saved ? (
            <span className="hidden items-center gap-1 text-xs text-emerald-700 sm:flex" role="status">
              <Check className="h-3.5 w-3.5" />{t("assets.editor.saved")}
            </span>
          ) : dirty ? (
            <span className="hidden text-xs text-amber-700 sm:block">{t("assets.editor.unsaved")}</span>
          ) : null}
          <Button variant="outline" size="sm" className="h-9 gap-1.5" disabled={saving || loading} onClick={() => void save()}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? t("common.saving") : t("common.save")}
          </Button>
        </div>
      </header>

      {saveError ? (
        <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700 sm:hidden" role="alert">{saveError}</div>
      ) : null}

      <div className="relative min-h-0 flex-1 overflow-hidden bg-slate-950">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-300" role="status">
            <Loader2 className="h-5 w-5 animate-spin" />{t("assets.editor.loading")}
          </div>
        ) : loadError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <TriangleAlert className="h-6 w-6 text-amber-400" />
            <p className="max-w-lg text-sm text-slate-200">{loadError}</p>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void load()}>
              <RefreshCcw className="h-4 w-4" />{t("assets.editor.retry")}
            </Button>
          </div>
        ) : (
          <div className="absolute inset-0 flex">
            {highlightEnabled ? (
              <pre
                ref={highlightRef}
                aria-hidden="true"
                className="pointer-events-none m-0 min-h-full min-w-full flex-1 overflow-hidden whitespace-pre px-5 py-4 font-mono text-[13px] leading-6 text-slate-100"
                dangerouslySetInnerHTML={{ __html: `${highlightedHtml}\n` }}
              />
            ) : null}
            <textarea
              ref={textareaRef}
              aria-label={t("assets.editor.textareaLabel", { filename: resource.filename || resource.id })}
              className={cn(
                "absolute inset-0 min-h-full min-w-full resize-none overflow-auto whitespace-pre bg-transparent px-5 py-4 font-mono text-[13px] leading-6 outline-none selection:bg-sky-500/35",
                highlightEnabled ? "text-transparent caret-white" : "text-slate-100 caret-sky-300",
              )}
              defaultValue=""
              spellCheck={false}
              wrap="off"
              onInput={(event) => {
                const value = event.currentTarget.value;
                draftRef.current = value;
                setDirty(value !== content?.text);
                setSaved(false);
                setSaveError(null);
                scheduleHighlight(value, content?.language || "text", value.length <= HIGHLIGHT_LIMIT_BYTES);
              }}
              onScroll={(event) => {
                if (!highlightRef.current) return;
                highlightRef.current.scrollTop = event.currentTarget.scrollTop;
                highlightRef.current.scrollLeft = event.currentTarget.scrollLeft;
              }}
            />
          </div>
        )}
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
            onClose();
          }}
        />
      ) : null}
    </div>
  );
};
