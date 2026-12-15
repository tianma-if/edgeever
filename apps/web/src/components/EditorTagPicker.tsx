import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, Check, ChevronDown, Loader2, Tag, TagPlus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { normalizeTags, type TagSummary } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { api, ApiRequestError } from "@/lib/api";
import { formatAiTagLocalAgentError, suggestTagsWithLocalAgent } from "@/lib/ai-tag-local-agent";
import { readAiSidebarAdapter, readAiSidebarSource, type DesktopAcpAdapterId } from "@/lib/desktop-acp";
import {
  resolveEditorTagPickerPopoverLayout,
  type EditorTagPickerPopoverLayout,
} from "@/lib/editor-tag-picker-layout";
import { parseTagsText } from "@/lib/utils";

type EditorTagPickerPresentation = "anchored" | "dialog";

type EditorTagPickerProps = {
  contentMarkdown: string;
  disabled: boolean;
  loadTags: () => Promise<{ tags: TagSummary[] }>;
  presentation?: EditorTagPickerPresentation;
  title: string;
  value: string;
  onChange: (value: string) => void;
};

type EditorTagPickerBodyProps = {
  exactMatch: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  isLoading: boolean;
  normalizedQuery: string;
  query: string;
  selectedTags: string[];
  visibleTags: TagSummary[];
  onCreateTag: () => void;
  onQueryChange: (value: string) => void;
  onToggleTag: (name: string) => void;
};

type EditorTagPickerAnchoredPanelProps = EditorTagPickerBodyProps & {
  layout: EditorTagPickerPopoverLayout;
  panelRef?: RefObject<HTMLDivElement | null>;
  onClose: () => void;
};

type AiGenerationStatus =
  | { kind: "idle" }
  | { kind: "success"; count: number }
  | { kind: "empty" }
  | { kind: "error"; message: string };

const EditorTagPickerBody = ({
  exactMatch,
  inputRef,
  isLoading,
  normalizedQuery,
  query,
  selectedTags,
  visibleTags,
  onCreateTag,
  onQueryChange,
  onToggleTag,
}: EditorTagPickerBodyProps) => {
  const { t } = useTranslation();

  return (
    <>
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); onCreateTag(); }}>
        <Input
          ref={inputRef}
          autoFocus
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={t("editor.tagPicker.searchPlaceholder")}
          aria-label={t("editor.tagPicker.searchPlaceholder")}
          className="h-9 text-xs focus-visible:border-slate-400 focus-visible:ring-slate-400/25"
        />
        <Button type="submit" variant="outline" size="sm" className="h-9 px-3 text-xs" disabled={!normalizedQuery || exactMatch || selectedTags.length >= 24}>
          {t("editor.tagPicker.create")}
        </Button>
      </form>

      {selectedTags.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label={t("editor.tagPicker.selected")}>
          {selectedTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-slate-100 px-2.5 text-xs font-medium text-slate-800 outline-none hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-slate-400/40"
              onClick={() => onToggleTag(tag)}
              aria-label={t("editor.tagPicker.remove", { name: tag })}
            >
              #{tag}<X className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-slate-200">
        {isLoading ? (
          <p className="px-4 py-8 text-center text-xs text-slate-500">{t("editor.tagPicker.loading")}</p>
        ) : visibleTags.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-slate-500">{t("editor.tagPicker.empty")}</p>
        ) : (
          visibleTags.map((tag) => {
            const selected = selectedTags.includes(tag.name);
            return (
              <button
                key={tag.name}
                type="button"
                className="flex min-h-11 w-full items-center gap-3 border-b border-slate-100 px-3 text-left text-xs outline-none last:border-b-0 hover:bg-slate-50 focus-visible:bg-slate-100"
                onClick={() => onToggleTag(tag.name)}
                aria-pressed={selected}
              >
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${selected ? "border-[var(--checkbox-on)] bg-[var(--checkbox-on)] text-[var(--checkbox-mark)]" : "border-slate-300 bg-card text-transparent"}`}>
                  {selected && <Check className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium">#{tag.name}</span>
                <span className="text-xs text-slate-400">{t("editor.tagPicker.memoCount", { count: tag.memoCount })}</span>
              </button>
            );
          })
        )}
      </div>
    </>
  );
};

export const EditorTagPickerAnchoredPanel = ({
  exactMatch,
  inputRef,
  isLoading,
  layout,
  normalizedQuery,
  panelRef,
  query,
  selectedTags,
  visibleTags,
  onClose,
  onCreateTag,
  onQueryChange,
  onToggleTag,
}: EditorTagPickerAnchoredPanelProps) => {
  const { t } = useTranslation();

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t("editor.tagPicker.title")}
      data-editor-tag-picker-panel="anchored"
      style={{
        position: "fixed",
        left: `${layout.left}px`,
        top: layout.top !== undefined ? `${layout.top}px` : undefined,
        bottom: layout.bottom !== undefined ? `${layout.bottom}px` : undefined,
        width: `${layout.width}px`,
        maxHeight: `${layout.maxHeight}px`,
      }}
      className="z-50 flex flex-col gap-3 overflow-hidden rounded-lg border border-slate-200 bg-card p-3.5 text-slate-900 shadow-lg"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold leading-5 text-slate-950">{t("editor.tagPicker.title")}</p>
          <p className="text-xs leading-5 text-slate-500">{t("editor.tagPicker.description")}</p>
        </div>
        <button
          type="button"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 outline-none hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-slate-400/40"
          aria-label={t("common.close")}
          onClick={onClose}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <EditorTagPickerBody
        exactMatch={exactMatch}
        inputRef={inputRef}
        isLoading={isLoading}
        normalizedQuery={normalizedQuery}
        query={query}
        selectedTags={selectedTags}
        visibleTags={visibleTags}
        onCreateTag={onCreateTag}
        onQueryChange={onQueryChange}
        onToggleTag={onToggleTag}
      />
    </div>
  );
};

export const EditorTagPicker = ({
  contentMarkdown,
  disabled,
  loadTags,
  presentation = "anchored",
  title,
  value,
  onChange,
}: EditorTagPickerProps) => {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [triggerTooltipOpen, setTriggerTooltipOpen] = useState(false);
  const [anchorLayout, setAnchorLayout] = useState<EditorTagPickerPopoverLayout | null>(null);
  const [query, setQuery] = useState("");
  const [aiStatus, setAiStatus] = useState<AiGenerationStatus>({ kind: "idle" });
  const [suggesting, setSuggesting] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const suggestionControllerRef = useRef<AbortController | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedTags = useMemo(() => normalizeTags(parseTagsText(value)), [value]);
  const selectedTagKeys = useMemo(
    () => new Set(selectedTags.map((tag) => tag.toLocaleLowerCase())),
    [selectedTags],
  );
  const tagsQuery = useQuery({
    queryKey: ["tags"],
    queryFn: loadTags,
    enabled: open,
  });
  const normalizedQuery = query.trim().replace(/^#/, "");
  const visibleTags = (tagsQuery.data?.tags ?? []).filter((tag) =>
    tag.name.toLocaleLowerCase().includes(normalizedQuery.toLocaleLowerCase())
  );
  const exactMatch = (tagsQuery.data?.tags ?? []).some(
    (tag) => tag.name.toLocaleLowerCase() === normalizedQuery.toLocaleLowerCase()
  );

  const measureAnchorLayout = useCallback((): EditorTagPickerPopoverLayout | null => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === "undefined") return null;
    const rect = trigger.getBoundingClientRect();
    return resolveEditorTagPickerPopoverLayout(
      { bottom: rect.bottom, left: rect.left, right: rect.right, top: rect.top },
      { height: window.innerHeight, width: window.innerWidth },
    );
  }, []);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (nextOpen && presentation === "anchored") {
      setAnchorLayout(measureAnchorLayout());
      setTriggerTooltipOpen(false);
    }
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery("");
    }
  }, [measureAnchorLayout, presentation]);

  useEffect(() => () => {
    suggestionControllerRef.current?.abort();
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
  }, []);

  useEffect(() => {
    if (disabled && open) {
      handleOpenChange(false);
    }
  }, [disabled, handleOpenChange, open]);

  useEffect(() => {
    if (!open || presentation !== "anchored") return;

    const updateLayout = (event?: Event) => {
      if (event?.type === "scroll" && event.target instanceof Node && panelRef.current?.contains(event.target)) {
        return;
      }
      const next = measureAnchorLayout();
      if (!next) return;
      setAnchorLayout((current) =>
        current &&
        current.left === next.left &&
        current.top === next.top &&
        current.bottom === next.bottom &&
        current.width === next.width &&
        current.maxHeight === next.maxHeight &&
        current.placement === next.placement
          ? current
          : next,
      );
    };
    updateLayout();
    inputRef.current?.focus();

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      handleOpenChange(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        handleOpenChange(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updateLayout);
    window.addEventListener("scroll", updateLayout, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updateLayout);
      window.removeEventListener("scroll", updateLayout, true);
    };
  }, [handleOpenChange, measureAnchorLayout, open, presentation]);

  const commit = (tags: string[]) => onChange(normalizeTags(tags).join(", "));
  const toggleTag = (name: string) => {
    commit(selectedTags.includes(name)
      ? selectedTags.filter((tag) => tag !== name)
      : [...selectedTags, name]);
  };
  const createTag = () => {
    const additions = parseTagsText(normalizedQuery);
    if (additions.length === 0) return;
    commit([...selectedTags, ...additions]);
    setQuery("");
    inputRef.current?.focus();
  };
  const resetAiStatusLater = () => {
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      setAiStatus({ kind: "idle" });
      feedbackTimerRef.current = null;
    }, 4000);
  };
  const generateAndApplyTags = async () => {
    if (!title.trim() && !contentMarkdown.trim()) return;
    suggestionControllerRef.current?.abort();
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    const controller = new AbortController();
    suggestionControllerRef.current = controller;
    const localAgentSelected = readAiSidebarSource() === "local";
    const localAdapter = localAgentSelected ? readAiSidebarAdapter() : null;
    const localAdapterId: DesktopAcpAdapterId | null = localAdapter?.id ?? null;
    setSuggesting(true);
    setAiStatus({ kind: "idle" });
    try {
      let result;
      if (localAgentSelected) {
        if (!localAdapter) throw new Error("not_installed");
        let tags: TagSummary[] = tagsQuery.data?.tags ?? [];
        if (!tagsQuery.data) {
          try {
            tags = (await loadTags()).tags;
          } catch {
            // Local tag suggestions still work without existing-tag hints.
          }
        }
        result = await suggestTagsWithLocalAgent(
          {
            title,
            contentMarkdown,
            currentTags: selectedTags,
            locale: i18n.resolvedLanguage,
            tags,
          },
          { signal: controller.signal, readAdapter: () => localAdapter },
        );
      } else {
        result = await api.suggestAiTags(
          {
            title,
            contentMarkdown,
            currentTags: selectedTags,
            locale: i18n.resolvedLanguage,
          },
          controller.signal,
        );
      }
      const availableSlots = Math.max(0, 24 - selectedTags.length);
      const additions = result.suggestions
        .filter((suggestion) => !selectedTagKeys.has(suggestion.name.toLocaleLowerCase()))
        .slice(0, availableSlots)
        .map((suggestion) => suggestion.name);
      if (additions.length > 0) {
        commit([...selectedTags, ...additions]);
        setAiStatus({ kind: "success", count: additions.length });
      } else {
        setAiStatus({ kind: "empty" });
      }
      resetAiStatusLater();
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = localAgentSelected
        ? formatAiTagLocalAgentError(error instanceof Error ? error.message : String(error), localAdapterId, key => t(key))
        : error instanceof ApiRequestError && error.code === "ai_not_configured"
          ? t("editor.tagPicker.aiConfigure")
          : error instanceof Error
            ? error.message
            : t("editor.tagPicker.aiFailed");
      setAiStatus({ kind: "error", message });
    } finally {
      if (suggestionControllerRef.current === controller) {
        suggestionControllerRef.current = null;
        setSuggesting(false);
      }
    }
  };
  const aiLabel = suggesting
    ? t("editor.tagPicker.aiGenerating")
    : aiStatus.kind === "success"
      ? t("editor.tagPicker.aiAdded", { count: aiStatus.count })
      : aiStatus.kind === "empty"
        ? t("editor.tagPicker.aiEmptyShort")
        : aiStatus.kind === "error"
          ? t("editor.tagPicker.aiRetry")
          : t("editor.tagPicker.aiGenerateDirect");
  const aiDescription = aiStatus.kind === "error" ? aiStatus.message : aiLabel;

  return (
    <>
      <div className="edgeever-editor-tag-picker flex min-w-7 max-w-full flex-1 items-center gap-1 overflow-hidden">
        <TooltipProvider delayDuration={0} skipDelayDuration={0}>
          <Tooltip open={!open && triggerTooltipOpen} onOpenChange={setTriggerTooltipOpen}>
            <TooltipTrigger asChild>
              <button
                ref={triggerRef}
                type="button"
                disabled={disabled}
                className="edgeever-editor-tag-trigger flex h-7 min-w-7 flex-1 overflow-hidden max-w-[32rem] items-center gap-1 rounded-md border border-transparent px-1.5 text-left text-xs text-slate-500 outline-none transition hover:border-slate-200 hover:bg-slate-50 focus-visible:border-slate-300 focus-visible:ring-2 focus-visible:ring-slate-400/25 disabled:opacity-50 sm:gap-1.5 sm:px-2"
                aria-label={t("editor.tagPicker.open")}
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => handleOpenChange(!open)}
              >
                <Tag className="edgeever-editor-metadata-icon h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="edgeever-editor-tag-content flex min-w-0 items-center gap-1 overflow-hidden">
                  {selectedTags.length > 0 ? (
                    <>
                      {selectedTags.slice(0, 1).map((tag) => (
                        <span
                          key={tag}
                          className="shrink-0 whitespace-nowrap rounded-sm bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600"
                        >
                          #{tag}
                        </span>
                      ))}
                      {selectedTags.length > 1 && (
                        <span className="shrink-0 text-xs font-medium text-slate-400">+{selectedTags.length - 1}</span>
                      )}
                    </>
                  ) : (
                    <span className="min-w-0 truncate text-slate-500">{t("editor.tagPlaceholder")}</span>
                  )}
                </span>
                <ChevronDown className="edgeever-editor-tag-chevron h-3.5 w-3.5 shrink-0 text-slate-400" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-[min(24rem,calc(100vw-2rem))] break-words">
              {selectedTags.length > 0
                ? selectedTags.map((tag) => `#${tag}`).join(" · ")
                : t("editor.tagPlaceholder")}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <TooltipProvider delayDuration={0} skipDelayDuration={0}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={disabled || suggesting || selectedTags.length >= 24 || (!title.trim() && !contentMarkdown.trim())}
                className={aiStatus.kind === "error"
                  ? "edgeever-editor-tag-ai inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-rose-700 outline-none transition hover:bg-rose-50 focus-visible:ring-2 focus-visible:ring-rose-500/20 disabled:opacity-50"
                  : aiStatus.kind === "success"
                    ? "edgeever-editor-tag-ai inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-900 outline-none transition focus-visible:ring-2 focus-visible:ring-slate-400/30 disabled:opacity-50"
                    : "edgeever-editor-tag-ai inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-600 outline-none transition hover:bg-slate-100 hover:text-slate-950 focus-visible:ring-2 focus-visible:ring-slate-400/30 disabled:opacity-50"}
                aria-label={aiDescription}
                onClick={() => void generateAndApplyTags()}
              >
                {suggesting
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  : aiStatus.kind === "success"
                    ? <Check className="h-3.5 w-3.5" />
                    : aiStatus.kind === "error"
                    ? <CircleAlert className="h-3.5 w-3.5" />
                    : <TagPlus className="h-3.5 w-3.5" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{aiDescription}</TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <span className="sr-only" aria-live="polite">{suggesting || aiStatus.kind !== "idle" ? aiDescription : ""}</span>
      </div>

      {presentation === "anchored" ? (
        open && anchorLayout && typeof document !== "undefined"
          ? createPortal(
              <EditorTagPickerAnchoredPanel
                exactMatch={exactMatch}
                inputRef={inputRef}
                isLoading={tagsQuery.isLoading}
                layout={anchorLayout}
                normalizedQuery={normalizedQuery}
                panelRef={panelRef}
                query={query}
                selectedTags={selectedTags}
                visibleTags={visibleTags}
                onClose={() => handleOpenChange(false)}
                onCreateTag={createTag}
                onQueryChange={setQuery}
                onToggleTag={toggleTag}
              />,
              document.body,
            )
          : null
      ) : (
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogContent className="flex max-h-[min(42rem,calc(100dvh-2rem))] max-w-lg flex-col overflow-hidden">
            <DialogHeader>
              <DialogTitle className="text-xs font-semibold leading-5">{t("editor.tagPicker.title")}</DialogTitle>
              <DialogDescription className="text-xs leading-5">{t("editor.tagPicker.description")}</DialogDescription>
            </DialogHeader>

            <EditorTagPickerBody
              exactMatch={exactMatch}
              inputRef={inputRef}
              isLoading={tagsQuery.isLoading}
              normalizedQuery={normalizedQuery}
              query={query}
              selectedTags={selectedTags}
              visibleTags={visibleTags}
              onCreateTag={createTag}
              onQueryChange={setQuery}
              onToggleTag={toggleTag}
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
};
