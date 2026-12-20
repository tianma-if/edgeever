import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUp, FileText, Plus } from "lucide-react";
import { buildRevisionDiffRows } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  AttachmentRemove,
  Attachments,
} from "@/components/ai-elements/attachments";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputController,
} from "@/components/ai-elements/prompt-input";
import { AI_ATTACHMENT_ACCEPT, formatAiAttachmentSize } from "@/lib/ai-attachments";
import { copyTextToClipboard } from "@/lib/clipboard";
import {
  SELECTION_AI_LANGUAGES,
  translationReplacement,
  type SelectionAiLanguage,
} from "@/lib/selection-ai";
import { cn } from "@/lib/utils";
import {
  attachmentFileData,
  isAbortError,
  matchSkill,
  SKILLS,
  type PendingAttachment,
  type SkillId,
} from "./ai-sidebar-helpers";

export function AttachmentChips({
  items,
  onRemove,
}: {
  items: Array<{ id: string; filename: string; mediaType: string; byteLength?: number; url?: string }>;
  onRemove?: (id: string) => void;
}) {
  const { t } = useTranslation();
  if (!items.length) return null;
  return (
    <Attachments variant="inline" className="ml-0 w-full">
      {items.map((item) => (
        <Attachment
          key={item.id}
          data={attachmentFileData(item)}
          onRemove={onRemove ? () => onRemove(item.id) : undefined}
        >
          <AttachmentPreview />
          <AttachmentInfo />
          {typeof item.byteLength === "number" ? (
            <span className="shrink-0 text-xs text-slate-400">{formatAiAttachmentSize(item.byteLength)}</span>
          ) : null}
          <AttachmentRemove label={t("aiAssistant.removeAttachment", { name: item.filename })} />
        </Attachment>
      ))}
    </Attachments>
  );
}

export function NoteEditDiff({ before, after }: { before: string; after: string }) {
  const rows = useMemo(() => buildRevisionDiffRows(before, after), [before, after]);
  return (
    <div className="max-h-52 overflow-auto rounded-md border border-slate-200 bg-card">
      {rows.leftRows.map((left, index) => {
        const right = rows.rightRows[index];
        return (
          <div
            key={`${left.lineNumber ?? "l"}-${index}`}
            className="grid grid-cols-2 divide-x divide-slate-200 font-mono text-[11px] leading-4"
          >
            <div
              className={cn(
                "whitespace-pre-wrap break-words px-1.5 py-0.5",
                left.state === "changed" && "bg-rose-50 text-rose-950",
                left.state === "empty" && "bg-slate-50 text-transparent",
                left.state === "same" && "text-slate-600",
              )}
            >
              {left.text || " "}
            </div>
            <div
              className={cn(
                "whitespace-pre-wrap break-words px-1.5 py-0.5",
                right?.state === "changed" && "bg-slate-100 text-slate-950",
                right?.state === "empty" && "bg-slate-50 text-transparent",
                right?.state === "same" && "text-slate-600",
              )}
            >
              {right?.text || " "}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SelectionReplyActions({
  kind,
  response,
  pinned,
  busy,
  onReplace,
  onRetranslate,
}: {
  kind: "explain" | "translate";
  response: string;
  pinned: boolean;
  busy: boolean;
  onReplace: (replacement: string) => boolean;
  onRetranslate: (language: SelectionAiLanguage) => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const [stale, setStale] = useState(false);
  const copyText = kind === "translate" ? translationReplacement(response) : response.trim();
  if (!copyText) return null;
  return (
    <div className="space-y-1.5" data-selection-reply-actions={kind}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            void copyTextToClipboard(copyText).then((ok) => {
              if (!ok) return;
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            });
          }}
        >
          {copied ? t("aiAssistant.sidebar.selection.copied") : t("aiAssistant.sidebar.selection.copy")}
        </Button>
        {kind === "translate" && pinned ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (onReplace(response)) {
                setStale(false);
                return;
              }
              setStale(true);
            }}
          >
            {t("aiAssistant.sidebar.selection.replace")}
          </Button>
        ) : null}
        {kind === "translate" && pinned
          ? SELECTION_AI_LANGUAGES.map((language) => (
            <Button
              key={language}
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => onRetranslate(language)}
            >
              {t(`aiAssistant.sidebar.selection.chips.${language}`)}
            </Button>
          ))
          : null}
      </div>
      {stale ? (
        <p role="alert" className="text-xs text-rose-700">{t("aiAssistant.sidebar.selection.stale")}</p>
      ) : null}
    </div>
  );
}

export function SidebarComposer({
  attachments,
  attachmentError,
  busy,
  locked,
  placeholder,
  onAddFiles,
  onRemoveAttachment,
  onLaunch,
  includeCurrentNote,
  currentNoteAvailable,
  onIncludeCurrentNoteChange,
  onStop,
  skillPrompt,
  onBodySkill,
  focusToken,
  aiSelector,
}: {
  attachments: PendingAttachment[];
  attachmentError: string | null;
  busy: boolean;
  locked: boolean;
  placeholder: string;
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  onLaunch: (message: string, options?: { includeCurrentNote?: boolean }) => Promise<string>;
  includeCurrentNote: boolean;
  currentNoteAvailable: boolean;
  onIncludeCurrentNoteChange: (include: boolean) => void;
  onStop: () => void;
  skillPrompt: (id: SkillId, rest?: string) => string;
  /** Runs `/translate` and `/improve` as body drafts (#652 PR B); `false` leaves them to the Agent. */
  onBodySkill?: (id: SkillId, rest: string, message: string) => boolean;
  focusToken: number;
  aiSelector: ReactNode;
}) {
  const { t } = useTranslation();
  const { textInput } = usePromptInputController();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const focusedToken = useRef(0);
  useEffect(() => {
    if (!focusToken || busy || focusedToken.current === focusToken) return;
    const field = composerRef.current?.querySelector("textarea");
    if (!(field instanceof HTMLTextAreaElement)) return;
    field.focus();
    focusedToken.current = focusToken;
  }, [busy, focusToken]);
  const draft = textInput.value;
  const token = draft.trimStart().split(/\s/, 1)[0]?.toLowerCase() ?? "";
  const slashOpen = token.startsWith("/") && !draft.trimStart().includes("\n");
  const slashMatches = slashOpen ? SKILLS.filter((skill) => skill.command.startsWith(token)) : [];

  const launch = async (message: string, restoreDraft?: string, forceCurrentNote = false) => {
    try {
      await onLaunch(message, forceCurrentNote ? { includeCurrentNote: true } : undefined);
      if (restoreDraft !== undefined) textInput.clear();
    } catch (cause) {
      if (restoreDraft !== undefined && !isAbortError(cause)) textInput.setInput(restoreDraft);
      throw cause;
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (!files.length) return;
    event.preventDefault();
    onAddFiles(files);
  };

  return (
    <div ref={composerRef} className="space-y-2">
      {slashMatches.length ? (
        <ul className="overflow-hidden rounded-md border border-slate-200 bg-card text-sm">
          {slashMatches.map((skill) => (
            <li key={skill.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50"
                onClick={() => {
                  if (onBodySkill?.(skill.id, draft.trim().slice(skill.command.length).trim(), draft.trim() || skill.command)) {
                    textInput.clear();
                    return;
                  }
                  void launch(skillPrompt(skill.id), draft, true).catch(() => undefined);
                }}
              >
                <span className="font-medium text-slate-800">{t(`aiAssistant.sidebar.skills.${skill.id}`)}</span>
                <span className="truncate text-xs text-slate-400">{skill.command}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <PromptInput
        accept={AI_ATTACHMENT_ACCEPT}
        inputGroupClassName="rounded-[22px] border-slate-200 bg-card shadow-sm has-[[data-slot=input-group-control]:focus-visible]:ring-0"
        multiple
        onSubmit={async ({ text }) => {
          const raw = text.trim();
          if (!raw) throw new Error("empty");
          const skill = matchSkill(raw);
          if (skill && onBodySkill?.(skill.id, skill.rest, raw)) return;
          await launch(skill ? skillPrompt(skill.id, skill.rest) : raw, undefined, Boolean(skill));
        }}
      >
        {attachments.length ? (
          <PromptInputHeader>
            <AttachmentChips
              items={attachments.map((item) => ({
                id: item.localId,
                filename: item.filename,
                mediaType: item.mediaType,
                byteLength: item.byteLength,
                url: item.previewUrl ?? undefined,
              }))}
              onRemove={onRemoveAttachment}
            />
          </PromptInputHeader>
        ) : null}
        <PromptInputTextarea
          className="min-h-20 px-4 pb-2 pt-4 text-[13px] leading-5 placeholder:text-zinc-400/80 dark:placeholder:text-zinc-500 md:text-[13px]"
          disabled={busy || locked}
          placeholder={placeholder}
          onPaste={onPaste}
        />
        <PromptInputFooter className="px-2.5 pb-2.5 pt-0">
          <PromptInputTools className="shrink-0">
            <TooltipProvider delayDuration={300}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className="rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    aria-label={t("aiAssistant.addAttachment")}
                    disabled={busy || locked}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("aiAssistant.addAttachment")}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
            {currentNoteAvailable ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={includeCurrentNote}
                className={includeCurrentNote ? "border-slate-600 bg-slate-100 text-slate-900 hover:bg-slate-200" : undefined}
                disabled={busy || locked}
                onClick={() => onIncludeCurrentNoteChange(!includeCurrentNote)}
              >
                <FileText className="size-3.5" aria-hidden="true" />
                {t("aiAssistant.sidebar.includeCurrentNote")}
              </Button>
            ) : null}
          </PromptInputTools>
          <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-1">
            {aiSelector}
            {busy ? (
              <Button type="button" size="sm" variant="outline" onClick={onStop}>
                {t("aiAssistant.sidebar.stop")}
              </Button>
            ) : (
              <PromptInputSubmit
                aria-label={t("companion.send")}
                className="rounded-full border-slate-900 bg-slate-900 text-slate-50 hover:border-slate-800 hover:bg-slate-800 disabled:border-slate-100 disabled:bg-slate-100 disabled:text-slate-300"
                disabled={locked || !draft.trim()}
                variant="solid"
              >
                <ArrowUp className="size-4" />
              </PromptInputSubmit>
            )}
          </div>
        </PromptInputFooter>
      </PromptInput>
      <input
        ref={fileInputRef}
        className="hidden"
        type="file"
        multiple
        accept={AI_ATTACHMENT_ACCEPT}
        aria-label={t("aiAssistant.addAttachment")}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onAddFiles(files);
        }}
      />
      {attachmentError ? <p role="alert" className="text-xs font-medium text-rose-700">{attachmentError}</p> : null}
    </div>
  );
}
