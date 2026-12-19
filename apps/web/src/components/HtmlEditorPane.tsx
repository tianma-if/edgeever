import { ArrowLeft, Code2, Copy, CopyPlus, Eye, History, LoaderCircle, Minimize2, Pencil, RotateCcw, Save, Share2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_MEMO_TITLE,
  HTML_DOCUMENT_DEFAULT_HEIGHT,
  HTML_DOCUMENT_MAX_HEIGHT,
  HTML_DOCUMENT_MIN_HEIGHT,
  createHtmlDocument,
  htmlFallbackMarkdown,
  markdownToDoc,
  normalizeTags,
  parseHtmlDocument,
  serializeHtmlDocument,
  type HtmlDocument,
  type MemoDetail,
  type MemoEditSession,
  type Notebook,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ClipboardCopyNotice } from "@/components/ClipboardCopyNotice";
import { RevisionHistoryDialog } from "@/components/dialogs/RevisionHistoryDialog";
import { ShareMemoDialog } from "@/components/dialogs/ShareMemoDialog";
import { useAppearanceTheme } from "@/components/ThemeProvider";
import { api } from "@/lib/api";
import { getNotebookMoveOptions, readEditorHtmlPhonePreviewPreference, writeEditorHtmlPhonePreviewPreference, type MemoDocumentActionRequest } from "@/lib/app-helpers";
import { copyTextToClipboard } from "@/lib/clipboard";
import { formatHtmlRevisionSource } from "@/lib/html-revision-source";
import { downloadHtmlNoteSource } from "@/lib/html-source-export";
import { isLocalMemoId } from "@/lib/local-mirror";
import { advanceStructuredMemoSyncBase, retainNewerStructuredMemoSyncBase } from "@/lib/structured-memo-sync";
import { MEMO_ID_REMAPPED_EVENT, MEMO_SYNC_ACKNOWLEDGED_EVENT } from "@/lib/sync-events";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn, parseTagsText } from "@/lib/utils";
import { createLocalEditSession, requiresLocalEditSession } from "./editor/editor-pane-helpers";
import { IconTooltip } from "./editor/EditorPaneChrome";
import { HtmlDocumentFrame } from "./HtmlDocumentFrame";
import type { HtmlDraft, HtmlDrafts } from "@/hooks/useHtmlDrafts";
import { HtmlSourceEditor } from "./HtmlSourceEditor";
import { MEMO_EDITOR_METADATA_ROW_CLASS_NAME, MEMO_EDITOR_TOP_ROW_CLASS_NAME } from "./MemoEditorChromeDensity";
import { MemoEditorHeaderActions } from "./MemoEditorHeaderActions";
import { MemoEditorMetadataRow } from "./MemoEditorMetadataRow";
import { MemoEditorFocusModeButton, MemoEditorTopRowLeading } from "./MemoEditorTopRowLeading";
import { MemoTitleInput } from "./MemoTitleInput";
import { PhonePreviewGlyph } from "./PhonePreviewGlyph";

type Props = {
  drafts: HtmlDrafts;
  memo: MemoDetail;
  notebooks: Notebook[];
  repository: EdgeEverRepository;
  readOnly: boolean;
  isTrashView?: boolean;
  desktopFocusMode: boolean;
  onBackToList: () => void;
  onOpenExecutionCenter?: () => void;
  onToggleDesktopFocusMode?: () => void;
  onRegisterPendingSave?: (save: (() => Promise<boolean>) | null) => void;
  onSaved: (memo: MemoDetail, options?: { persisted: boolean }) => Promise<void>;
  onDeleted?: (memoId: string) => Promise<void>;
  onRestored?: (memoId: string) => Promise<void>;
  onPermanentDeleted?: (memoId: string) => Promise<void>;
  onSaveAsTemplate?: (memo: MemoDetail, name: string) => Promise<void>;
  onDuplicateMemo?: (memo: { id: string; title: string | null }) => void;
  documentActionRequest?: MemoDocumentActionRequest | null;
  onDocumentActionConsumed?: (requestId: number) => void;
};

const compareMemoTitle = (title: string | null | undefined) => {
  const trimmed = title?.trim() ?? "";
  return trimmed && trimmed !== DEFAULT_MEMO_TITLE ? trimmed : "";
};

const draftBaseMatchesMemo = (base: HtmlDraft["base"], memo: MemoDetail) =>
  base.contentMarkdown === memo.contentMarkdown
  && compareMemoTitle(base.title) === compareMemoTitle(memo.title)
  && JSON.stringify(normalizeTags(base.tags)) === JSON.stringify(normalizeTags(memo.tags));

export default function HtmlEditorPane({
  drafts,
  memo,
  notebooks,
  repository,
  readOnly,
  isTrashView = false,
  desktopFocusMode,
  onBackToList,
  onOpenExecutionCenter,
  onToggleDesktopFocusMode,
  onRegisterPendingSave,
  onSaved,
  onDeleted,
  onRestored,
  onPermanentDeleted,
  onSaveAsTemplate,
  onDuplicateMemo,
  documentActionRequest,
  onDocumentActionConsumed,
}: Props) {
  const { t } = useTranslation();
  const { resolvedTheme } = useAppearanceTheme();
  const initialDocument = useMemo(() => parseHtmlDocument(memo.contentMarkdown), [memo.contentMarkdown]);
  const editable = !readOnly && Boolean(initialDocument);
  const notebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const [initialDraft] = useState(() => editable ? drafts.get(memo.id) : undefined);
  const [fields, setFields] = useState<HtmlDraft>(() => initialDraft ?? {
    base: memo,
    htmlSource: initialDocument?.html ?? "",
    height: initialDocument?.height ?? HTML_DOCUMENT_DEFAULT_HEIGHT,
    title: memo.title ?? "",
    tagsText: memo.tags.join(", "),
  });
  const { htmlSource, height, title, tagsText } = fields;
  const [heightInput, setHeightInput] = useState(String(height));
  const [rendered, setRendered] = useState(() => ({
    html: initialDocument?.html ?? "",
    height: initialDocument?.height ?? HTML_DOCUMENT_DEFAULT_HEIGHT,
  }));
  const [mode, setMode] = useState<"preview" | "source">(initialDraft ? "source" : "preview");
  const [phonePreview, setPhonePreview] = useState(readEditorHtmlPhonePreviewPreference);
  const [saving, setSaving] = useState(() => drafts.isSaving(memo.id));
  const [ready, setReady] = useState(false);
  const [sessionFailed, setSessionFailed] = useState(false);
  const [dirty, setDirty] = useState(Boolean(initialDraft));
  const [error, setError] = useState<string | null>(null);
  const [mobileNotebookPickerOpen, setMobileNotebookPickerOpen] = useState(false);
  const [notebookUpdatePending, setNotebookUpdatePending] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [memoIdCopyNotice, setMemoIdCopyNotice] = useState<"copied" | "error" | null>(null);
  const memoIdCopyTimerRef = useRef<number | null>(null);
  const memoRef = useRef(memo);
  const sessionRef = useRef<MemoEditSession | null>(null);
  const sessionRequestRef = useRef<{
    key: string;
    requestId: number;
    promise: Promise<MemoEditSession | null>;
  } | null>(null);
  const sessionRequestIdRef = useRef(0);
  const savingRef = useRef(saving);
  const incomingMemoRef = useRef(memo);
  const dirtyRef = useRef(dirty);
  const mountedRef = useRef(true);
  const handledDocumentActionRef = useRef<number | null>(null);
  const saveRef = useRef<() => Promise<boolean>>(async () => false);

  useLayoutEffect(() => { incomingMemoRef.current = memo; }, [memo]);
  useLayoutEffect(() => drafts.subscribe((event) => {
    const current = memoRef.current;
    if (event.type === "move") {
      if (event.memoIds ? !event.memoIds.has(current.id) : current.notebookId !== event.from) return;
      memoRef.current = { ...current, notebookId: event.notebookId };
      setFields(previous => ({ ...previous, base: { ...previous.base, notebookId: event.notebookId } }));
      return;
    }
    if (event.type === "saving") {
      if (current.id !== event.id) return;
      savingRef.current = event.saving;
      setSaving(event.saving);
      return;
    }
    if (current.id !== event.memo.id || readOnly) return;
    const saved = retainNewerStructuredMemoSyncBase(event.memo, current);
    memoRef.current = saved;
    const next = parseHtmlDocument(saved.contentMarkdown);
    if (!next) return;
    setRendered({ html: next.html, height: next.height });
    if (!event.clean) return;
    dirtyRef.current = false;
    setDirty(false);
    setHeightInput(String(next.height));
    setFields({ base: saved, htmlSource: next.html, height: next.height, title: saved.title ?? "", tagsText: saved.tags.join(", ") });
    if (event.preview) setMode("preview");
  }), [drafts, readOnly]);

  useEffect(() => {
    mountedRef.current = true;
    const handleMemoIdRemapped = (event: Event) => {
      const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      if (!(mappings instanceof Map)) return;
      const nextId = mappings.get(memoRef.current.id);
      if (!nextId) return;
      memoRef.current = { ...memoRef.current, id: nextId };
      if (sessionRef.current) {
        sessionRef.current = { ...sessionRef.current, id: `local-edit:${nextId}`, memoId: nextId };
      }
    };
    const handleMemoSyncAcknowledged = (event: Event) => {
      const receipt = (event as CustomEvent<MemoDetail>).detail;
      if (!receipt) return;
      memoRef.current = advanceStructuredMemoSyncBase(memoRef.current, receipt);
    };
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, handleMemoIdRemapped);
    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, handleMemoSyncAcknowledged);
    return () => {
      mountedRef.current = false;
      sessionRequestIdRef.current += 1;
      sessionRequestRef.current = null;
      window.removeEventListener(MEMO_ID_REMAPPED_EVENT, handleMemoIdRemapped);
      window.removeEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, handleMemoSyncAcknowledged);
      if (memoIdCopyTimerRef.current !== null) {
        window.clearTimeout(memoIdCopyTimerRef.current);
        memoIdCopyTimerRef.current = null;
      }
    };
  }, []);

  const edit = (change: Partial<HtmlDraft>) => {
    const draftId = memoRef.current.id;
    const draft = { ...(drafts.get(draftId) ?? fields), ...change };
    drafts.set(draftId, draft);
    setFields(draft);
    dirtyRef.current = true;
    setDirty(true);
    setError(null);
  };

  // Keep the pane in sync with external saves only while there are no local edits.
  useEffect(() => {
    if (savingRef.current || dirtyRef.current) return;
    const next = parseHtmlDocument(memo.contentMarkdown);
    if (!next) return;
    memoRef.current = memo;
    setFields({ base: memo, htmlSource: next.html, height: next.height, title: memo.title ?? "", tagsText: memo.tags.join(", ") });
    setHeightInput(String(next.height));
    setRendered({ html: next.html, height: next.height });
  }, [memo.id, memo.notebookId, memo.revision, memo.contentHash, memo.contentMarkdown, memo.title, memo.tags]);

  const requestEditSession = useCallback((): Promise<MemoEditSession | null> => {
    if (readOnly) return Promise.resolve(null);
    const currentMemo = memoRef.current;
    if (requiresLocalEditSession(currentMemo)) {
      const local = createLocalEditSession(currentMemo);
      sessionRef.current = local;
      setReady(true);
      setSessionFailed(false);
      return Promise.resolve(local);
    }
    const key = `${currentMemo.id}:${currentMemo.revision}:${currentMemo.contentHash}`;
    const pending = sessionRequestRef.current;
    if (pending && pending.key === key) return pending.promise;
    const requestId = ++sessionRequestIdRef.current;
    setSessionFailed(false);
    const promise = api.createMemoEditSession(currentMemo.id).then(({ editSession }) => {
      if (!mountedRef.current || sessionRequestIdRef.current !== requestId) return null;
      sessionRef.current = editSession;
      setReady(true);
      setError(null);
      return editSession;
    }).catch(() => {
      if (mountedRef.current && sessionRequestIdRef.current === requestId) {
        sessionRef.current = null;
        setReady(false);
        setSessionFailed(true);
        setError(t("html.sessionError"));
      }
      return null;
    }).finally(() => {
      if (sessionRequestRef.current?.requestId === requestId) sessionRequestRef.current = null;
    });
    sessionRequestRef.current = { key, requestId, promise };
    return promise;
  }, [readOnly, t]);

  useEffect(() => {
    if (readOnly) {
      sessionRef.current = null;
      setReady(false);
      setSessionFailed(false);
      return;
    }
    const currentMemo = memoRef.current;
    if (requiresLocalEditSession(currentMemo)) {
      void requestEditSession();
      return () => { sessionRef.current = null; };
    }
    setReady(false);
    void requestEditSession();
    return () => {
      sessionRequestIdRef.current += 1;
      sessionRequestRef.current = null;
      sessionRef.current = null;
    };
  }, [memo.id, memo.revision, memo.contentHash, readOnly, t, requestEditSession]);

  const save = async (options?: { switchToPreview?: boolean }): Promise<boolean> => {
    if (readOnly || savingRef.current) return false;
    if (!dirtyRef.current) {
      if (!sessionRef.current) return false;
      if (options?.switchToPreview !== false) setMode("preview");
      return true;
    }
    const pending = drafts.get(memoRef.current.id);
    if (!pending) return false;
    let session = sessionRef.current;
    if (!session) {
      const before = memoRef.current;
      session = await requestEditSession();
      if (!session || savingRef.current) return false;
      // History restore can keep the same revision/hash. The exact draft
      // and the editor's base must both still belong to this request.
      const incoming = incomingMemoRef.current;
      if (!mountedRef.current || sessionRef.current !== session || memoRef.current !== before
        || drafts.get(before.id) !== pending || incoming.revision !== memo.revision
        || incoming.contentHash !== memo.contentHash || !draftBaseMatchesMemo(memo, incoming)) return false;
    }
    const editSessionId = session.id;
    const { htmlSource, height, title, tagsText } = pending;
    let document: HtmlDocument;
    try {
      document = createHtmlDocument(htmlSource, height);
    } catch {
      setError(t("html.invalidHtml"));
      return false;
    }
    // A draft restored after navigation can predate a sync from another client.
    // Compare in the server's normalized form: an empty or default title and
    // duplicate/blank tags are the same memo after a round trip.
    const changedElsewhere = !draftBaseMatchesMemo(pending.base, memo);
    if (changedElsewhere && !window.confirm(t("aiAssistant.sidebar.draft.noteChanged"))) return false;
    const currentMemo = changedElsewhere
      ? { ...memo, id: memoRef.current.id, notebookId: memoRef.current.notebookId }
      : memoRef.current;
    const write = drafts.beginSave(currentMemo, pending);
    if (!write) return false;
    setError(null);
    try {
      const result = await repository.updateMemo(currentMemo, {
        expectedRevision: currentMemo.revision,
        expectedContentHash: currentMemo.contentHash,
        editSessionId,
        title,
        contentJson: markdownToDoc(htmlFallbackMarkdown(document)),
        contentMarkdown: serializeHtmlDocument(document),
        tags: parseTagsText(tagsText),
        allowDestructiveOverwrite: true,
      });
      const savedMemo = drafts.acceptResult(write, result.memo);
      if (!savedMemo) return false;
      await onSaved(savedMemo, { persisted: true });
      const clean = drafts.finishSave(write, options?.switchToPreview !== false);
      return mountedRef.current && clean;
    } catch (caught) {
      if (mountedRef.current) setError(caught instanceof Error ? caught.message : t("html.saveError"));
      return false;
    } finally {
      drafts.endSave(write);
    }
  };
  saveRef.current = () => save();

  useEffect(() => {
    if (!onRegisterPendingSave) return;
    onRegisterPendingSave(() => saveRef.current());
    return () => onRegisterPendingSave(null);
  }, [onRegisterPendingSave]);

  useEffect(() => {
    if (desktopFocusMode) setMode("preview");
  }, [desktopFocusMode]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleNotebookChange = (notebookId: string) => {
    if (!editable || notebookUpdatePending || notebookId === memoRef.current.notebookId) {
      setMobileNotebookPickerOpen(false);
      return;
    }
    setNotebookUpdatePending(true);
    setError(null);
    void (async () => {
      if (dirtyRef.current && !(await save({ switchToPreview: false }))) return;
      const currentMemo = memoRef.current;
      const { moved } = await repository.moveMemos({ memoIds: [currentMemo.id], notebookId });
      if (!moved) return;
      const { memo: movedMemo } = await repository.getMemo(memoRef.current.id);
      const current = memoRef.current;
      if (current.id !== movedMemo.id || current.notebookId !== notebookId) return;
      memoRef.current = retainNewerStructuredMemoSyncBase({ ...movedMemo, notebookId }, current);
      await onSaved(memoRef.current, { persisted: true });
    })().catch((caught) => {
      if (mountedRef.current) setError(caught instanceof Error ? caught.message : t("html.saveError"));
    }).finally(() => {
      if (!mountedRef.current) return;
      setNotebookUpdatePending(false);
      setMobileNotebookPickerOpen(false);
    });
  };

  const handleCopyMemoId = async () => {
    if (isLocalMemoId(memo.id)) return;
    const copied = await copyTextToClipboard(memo.id);
    if (!mountedRef.current) return;
    setMemoIdCopyNotice(copied ? "copied" : "error");
    if (memoIdCopyTimerRef.current !== null) window.clearTimeout(memoIdCopyTimerRef.current);
    memoIdCopyTimerRef.current = window.setTimeout(() => {
      setMemoIdCopyNotice(null);
      memoIdCopyTimerRef.current = null;
    }, copied ? 2200 : 3000);
  };

  const handleSaveAsTemplate = () => {
    if (!editable || !onSaveAsTemplate) return;
    const name = window.prompt(t("templates.templateNamePrompt"), title);
    const trimmed = name?.trim();
    if (!trimmed) return;
    void (async () => {
      if (dirtyRef.current && !(await save({ switchToPreview: false }))) return;
      await onSaveAsTemplate(memoRef.current, trimmed);
    })();
  };

  const handleExportHtmlSource = async () => {
    try {
      await downloadHtmlNoteSource(htmlSource, {
        height,
        title: title.trim() || t("common.untitledMemo"),
        fallbackTitle: t("common.untitledMemo"),
      });
    } catch {
      if (mountedRef.current) setError(t("html.exportError"));
    }
  };

  const handlePhonePreviewChange = (enabled: boolean) => {
    setPhonePreview(enabled);
    writeEditorHtmlPhonePreviewPreference(enabled);
  };

  useEffect(() => {
    if (!documentActionRequest || documentActionRequest.memoId !== memo.id) return;
    if (handledDocumentActionRef.current === documentActionRequest.id) return;
    handledDocumentActionRef.current = documentActionRequest.id;
    onDocumentActionConsumed?.(documentActionRequest.id);
    switch (documentActionRequest.action) {
      case "export-html":
        void handleExportHtmlSource();
        break;
      case "save-as-template":
        handleSaveAsTemplate();
        break;
      case "share":
        if (!readOnly) setShareOpen(true);
        break;
      default:
        break;
    }
  }, [documentActionRequest, memo.id, onDocumentActionConsumed, readOnly, htmlSource, height, title, editable, onSaveAsTemplate]);

  const isTrash = Boolean(isTrashView || memo.isDeleted);
  const isLocalMemo = isLocalMemoId(memo.id);
  const hasLifecycleMenuItems = isTrash ? Boolean(onRestored || onPermanentDeleted) : Boolean(!readOnly && onDeleted);
  const moreMenuItems = (
    <>
      <DropdownMenuItem disabled={isLocalMemo} onClick={() => void handleCopyMemoId()}>
        <Copy className="h-4 w-4 text-slate-500" />
        {t(isLocalMemo ? "editor.copyNoteIdAfterSync" : "editor.copyNoteId")}
      </DropdownMenuItem>
      {!readOnly && (
        <DropdownMenuItem disabled={saving} onClick={() => setHistoryOpen(true)}>
          <History className="h-4 w-4 text-slate-500" />
          {t("editor.versionHistory")}
        </DropdownMenuItem>
      )}
      {!readOnly && (
        <DropdownMenuItem disabled={isLocalMemo} onClick={() => setShareOpen(true)}>
          <Share2 className="h-4 w-4 text-slate-500" />
          {t(isLocalMemo ? "sharing.afterSync" : "sharing.action")}
        </DropdownMenuItem>
      )}
      {!readOnly && onDuplicateMemo && (
        <DropdownMenuItem disabled={isLocalMemo || dirty || saving} onClick={() => onDuplicateMemo(memo)}>
          <CopyPlus className="h-4 w-4 text-slate-500" />
          {t("editor.duplicate")}
        </DropdownMenuItem>
      )}
      {!readOnly && editable && onSaveAsTemplate && (
        <DropdownMenuItem disabled={saving} onClick={handleSaveAsTemplate}>
          <Pencil className="h-4 w-4 text-slate-500" />
          {t("templates.saveAsTemplate")}
        </DropdownMenuItem>
      )}
      {hasLifecycleMenuItems && <DropdownMenuSeparator />}
      {isTrash ? (
        <>
          {onRestored && (
            <DropdownMenuItem onClick={() => void onRestored(memo.id)}>
              <RotateCcw className="h-4 w-4 text-slate-500" />
              {t("editor.restoreMemo")}
            </DropdownMenuItem>
          )}
          {onPermanentDeleted && (
            <DropdownMenuItem className="text-rose-700 focus:text-rose-700" onClick={() => void onPermanentDeleted(memo.id)}>
              <Trash2 className="h-4 w-4" />
              {t("editor.deleteForever")}
            </DropdownMenuItem>
          )}
        </>
      ) : !readOnly && onDeleted ? (
        <DropdownMenuItem className="text-rose-700 focus:text-rose-700" onClick={() => void onDeleted(memo.id)}>
          <Trash2 className="h-4 w-4" />
          {t("editor.deleteMemo")}
        </DropdownMenuItem>
      ) : null}
    </>
  );

  const status = readOnly
    ? t("html.readOnly")
    : saving
      ? t("html.saving")
      : dirty
        ? t("html.unsaved")
        : t("html.saved");

  const sourceMode = !desktopFocusMode && mode === "source";

  return (
    <div
      className={cn("relative flex h-full min-h-0 min-w-0 flex-1 flex-col", desktopFocusMode ? "bg-white" : "bg-card")}
      data-html-workbench
      data-html-focus-mode={desktopFocusMode ? "true" : undefined}
    >
      {desktopFocusMode ? (
        <div className="relative h-full min-h-0 w-full flex-1 overflow-hidden" data-html-focus-preview>
          {rendered.html ? (
            <HtmlDocumentFrame
              html={rendered.html}
              height={height}
              title={t("html.previewLabel")}
              fit="fill"
              className="h-full w-full rounded-none ring-0"
            />
          ) : (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-slate-500">
              {t("html.loadError")}
            </div>
          )}
          <div className="pointer-events-none absolute right-5 top-3 z-20 flex items-center gap-2">
            {error && (
              <span
                role="alert"
                className="max-w-xs truncate rounded-full bg-amber-900/90 px-2.5 py-1 text-xs font-medium text-amber-50 shadow-sm"
              >
                {error}
              </span>
            )}
            {(dirty || saving) && (
              <span
                role="status"
                className="rounded-full bg-slate-900/85 px-2.5 py-1 text-xs font-medium text-white shadow-sm"
              >
                {status}
              </span>
            )}
            <IconTooltip label={t("editor.exitFocusMode")}>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="pointer-events-auto h-9 w-9 rounded-full bg-slate-900/85 text-white shadow-md ring-1 ring-white/30 backdrop-blur-sm hover:bg-slate-900 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                aria-label={t("editor.exitFocusMode")}
                onClick={onToggleDesktopFocusMode}
              >
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </IconTooltip>
          </div>
        </div>
      ) : (
        <>
      <header className="shrink-0 border-b border-slate-200 bg-card">
        <div className={MEMO_EDITOR_TOP_ROW_CLASS_NAME}>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 px-4 sm:flex-nowrap">
            <MemoEditorTopRowLeading
              mobileBackButton={
                <IconTooltip label={t("html.back")}>
                  <Button
                    className="lg:hidden"
                    variant="ghost"
                    size="icon"
                    aria-label={t("html.back")}
                    onClick={() => {
                      void (async () => {
                        if ((!dirtyRef.current || (await saveRef.current())) && mountedRef.current) onBackToList();
                      })();
                    }}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                </IconTooltip>
              }
              titleInput={
                <MemoTitleInput
                  value={title}
                  onValueChange={(title) => edit({ title })}
                  readOnly={!editable}
                  placeholder={t("html.name")}
                  ariaLabel={t("html.title")}
                />
              }
            />
            <MemoEditorMetadataRow
              rowClassName={MEMO_EDITOR_METADATA_ROW_CLASS_NAME}
              contentMarkdown={memo.contentMarkdown}
              disabled={!editable}
              mobileNotebookPickerOpen={mobileNotebookPickerOpen}
              notebookOptions={notebookOptions}
              notebookUpdatePending={notebookUpdatePending || saving}
              repository={repository}
              selectedNotebookId={memoRef.current.notebookId}
              tagsText={tagsText}
              title={title}
              onMobileNotebookPickerOpenChange={setMobileNotebookPickerOpen}
              onTagsChange={(tagsText) => edit({ tagsText })}
              onNotebookChange={handleNotebookChange}
            />
          </div>
          <div className="flex shrink-0 items-center gap-1 pr-2">
            <span role="status" className="hidden text-xs text-slate-500 sm:inline-flex">{status}</span>
            <IconTooltip label={t("html.save")}>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={t("html.save")}
                disabled={!editable || saving || !dirty || (!ready && !sessionFailed)}
                onClick={() => { void saveRef.current(); }}
              >
                {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              </Button>
            </IconTooltip>
            {onToggleDesktopFocusMode && (
              <MemoEditorFocusModeButton
                desktopFocusMode={desktopFocusMode}
                onToggleDesktopFocusMode={onToggleDesktopFocusMode}
              />
            )}
            {onOpenExecutionCenter && (
              <MemoEditorHeaderActions
                moreMenuClassName="w-48"
                onOpenExecutionCenter={onOpenExecutionCenter}
                moreMenuItems={moreMenuItems}
              />
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-4 py-2">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={mode === "preview" ? "solid" : "outline"}
              className="h-8 gap-1.5 text-xs"
              aria-pressed={mode === "preview"}
              onClick={() => setMode("preview")}
            >
              <Eye className="h-3.5 w-3.5" />
              {t("html.preview")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === "source" ? "solid" : "outline"}
              className="h-8 gap-1.5 text-xs"
              aria-pressed={mode === "source"}
              onClick={() => setMode("source")}
            >
              <Code2 className="h-3.5 w-3.5" />
              {t("html.editSource")}
            </Button>
            {mode === "preview" && (
              <Button
                type="button"
                size="sm"
                variant={phonePreview ? "solid" : "outline"}
                className="h-8 gap-1.5 text-xs"
                aria-label={t("editor.phonePreview")}
                aria-pressed={phonePreview}
                data-html-phone-preview-toggle="true"
                onClick={() => handlePhonePreviewChange(!phonePreview)}
              >
                <PhonePreviewGlyph className="h-3.5 w-3.5" />
                {t("editor.phonePreview")}
              </Button>
            )}
          </div>
          <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-500">
            <span>{t("html.height")}</span>
            <Input
              type="number"
              min={HTML_DOCUMENT_MIN_HEIGHT}
              max={HTML_DOCUMENT_MAX_HEIGHT}
              step={40}
              value={heightInput}
              disabled={!editable || saving}
              aria-label={t("html.height")}
              className="h-8 w-24 text-xs"
              onChange={(event) => {
                const raw = event.target.value;
                setHeightInput(raw);
                const next = Number(raw);
                if (raw.trim() === "" || !Number.isInteger(next) || next < HTML_DOCUMENT_MIN_HEIGHT || next > HTML_DOCUMENT_MAX_HEIGHT) return;
                if (next !== height) edit({ height: next });
              }}
              onBlur={() => {
                const next = Number(heightInput);
                if (heightInput.trim() === "" || !Number.isInteger(next) || next < HTML_DOCUMENT_MIN_HEIGHT || next > HTML_DOCUMENT_MAX_HEIGHT) {
                  setHeightInput(String(height));
                  return;
                }
                setHeightInput(String(next));
                if (next !== height) edit({ height: next });
              }}
            />
            <span aria-hidden="true">px</span>
          </label>
        </div>
        {(error || !initialDocument) && (
          <div role="alert" className="border-t border-slate-200 bg-amber-50/70 px-4 py-1.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            {error ?? t("html.loadError")}
          </div>
        )}
      </header>
      <div className={cn("min-h-0 flex-1", sourceMode ? "overflow-hidden p-3" : "overflow-auto bg-slate-100/60 p-3 dark:bg-slate-950/40 sm:p-5")}>
        {sourceMode ? (
          <div className="mx-auto h-full min-h-[360px] w-full max-w-6xl">
            <HtmlSourceEditor
              value={htmlSource}
              onChange={(htmlSource) => edit({ htmlSource })}
              readOnly={!editable}
              dark={resolvedTheme === "dark"}
              ariaLabel={t("html.sourceLabel")}
            />
          </div>
        ) : rendered.html ? (
          <div
            className={cn(
              phonePreview
                ? "edgeever-html-phone-preview"
                : "mx-auto w-full max-w-6xl rounded-lg bg-white p-1 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800",
            )}
            data-html-phone-preview={phonePreview ? "true" : undefined}
          >
            <HtmlDocumentFrame
              html={rendered.html}
              height={height}
              title={t("html.previewLabel")}
              fit="content"
              className={cn(phonePreview ? "rounded-[30px] ring-0" : "rounded-md ring-0")}
              measurementKey={phonePreview ? "phone" : "desktop"}
            />
          </div>
        ) : (
          <div className="mx-auto flex min-h-[240px] max-w-xl items-center justify-center rounded-xl border border-dashed border-slate-300 bg-card px-6 text-center text-sm text-slate-500">
            {t("html.loadError")}
          </div>
        )}
      </div>
        </>
      )}
      {historyOpen ? (
        <RevisionHistoryDialog
          memo={memo}
          repository={repository}
          currentMarkdown={memoRef.current.contentMarkdown}
          formatContent={formatHtmlRevisionSource}
          onClose={() => setHistoryOpen(false)}
          onRestored={async (restoredMemo) => {
            setHistoryOpen(false);
            const next = parseHtmlDocument(restoredMemo.contentMarkdown);
            memoRef.current = restoredMemo;
            drafts.delete(restoredMemo.id);
            dirtyRef.current = false;
            if (mountedRef.current) {
              setDirty(false);
              setError(null);
              if (next) {
                setFields({ base: restoredMemo, htmlSource: next.html, height: next.height, title: restoredMemo.title ?? "", tagsText: restoredMemo.tags.join(", ") });
                setHeightInput(String(next.height));
                setRendered({ html: next.html, height: next.height });
              }
            }
            await onSaved(restoredMemo);
          }}
        />
      ) : null}
      <ShareMemoDialog memoId={memo.id} open={shareOpen} onOpenChange={setShareOpen} />
      {memoIdCopyNotice ? (
        <ClipboardCopyNotice status={memoIdCopyNotice}>
          {t(memoIdCopyNotice === "copied" ? "editor.noteIdCopied" : "editor.noteIdCopyFailed", { id: memo.id })}
        </ClipboardCopyNotice>
      ) : null}
    </div>
  );
}
