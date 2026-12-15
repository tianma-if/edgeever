import { useCallback, useMemo, useRef, useState } from "react";
import { AlertCircle, ChevronRight, Link2, Loader2, X } from "lucide-react";
import { getMemoDisplayTitleWithCreatedAt } from "@edgeever/shared";
import { useTranslation } from "react-i18next";
import type { MemoSummary } from "@edgeever/shared";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  NoteLinkHeadingList,
  useHeadingOptionMenu,
  useTargetMemoHeadingsLoader,
  type HeadingOptionItem,
  type LoadTargetMemoHeadings,
} from "./note-link-headings";

export const EditorNoteLinkPicker = ({
  query,
  isLoading,
  memos,
  currentMemoId,
  validatingMemoId = null,
  errorMessage = null,
  onQueryChange,
  onClose,
  onInsert,
  onLoadHeadings,
}: {
  query: string;
  isLoading: boolean;
  memos: MemoSummary[];
  currentMemoId: string;
  validatingMemoId?: string | null;
  errorMessage?: string | null;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  onInsert: (memo: MemoSummary, heading?: string | null) => void;
  onLoadHeadings?: LoadTargetMemoHeadings;
}) => {
  const { t, i18n } = useTranslation();
  const candidates = useMemo(
    () => memos.filter((candidate) => candidate.id !== currentMemoId && !candidate.isDeleted),
    [currentMemoId, memos],
  );
  const [selectedMemoValue, setSelectedMemoValue] = useState<string>("");
  const [headingMemo, setHeadingMemo] = useState<MemoSummary | null>(null);
  const [headingFilter, setHeadingFilter] = useState("");
  const suppressRowSelectRef = useRef(false);

  const activeSelectedMemo = useMemo(
    () => candidates.find((candidate) => candidate.id === selectedMemoValue) ?? candidates[0] ?? null,
    [candidates, selectedMemoValue],
  );

  const headingsState = useTargetMemoHeadingsLoader(headingMemo, onLoadHeadings);

  const enterHeadingStep = useCallback((candidate: MemoSummary) => {
    setHeadingMemo(candidate);
    setHeadingFilter("");
  }, []);

  const selectHeadingOption = useCallback((option: HeadingOptionItem) => {
    if (!headingMemo || validatingMemoId) return;
    onInsert(headingMemo, option.heading);
  }, [headingMemo, onInsert, validatingMemoId]);

  const headingMenu = useHeadingOptionMenu({
    memo: headingMemo,
    headings: headingsState.headings,
    filterQuery: headingFilter,
    loading: headingsState.loading,
    onSelect: selectHeadingOption,
  });

  const headingLabels = useMemo(() => ({
    chooseSection: t("noteLinkPicker.chooseSection"),
    searchSectionPlaceholder: t("noteLinkPicker.searchSectionPlaceholder"),
    wholeNote: t("noteLinkPicker.wholeNote"),
    wholeNoteHint: t("noteLinkPicker.wholeNoteHint"),
    loadingHeadings: t("noteLinkPicker.loadingHeadings"),
    noHeadings: t("noteLinkPicker.noHeadings"),
    emptyHeadings: t("noteLinkPicker.emptyHeadings"),
    backToNotes: t("noteLinkPicker.backToNotes"),
  }), [t]);

  if (headingMemo) {
    const memoTitle = getMemoDisplayTitleWithCreatedAt(
      headingMemo.title,
      headingMemo.createdAt,
      t("common.untitledMemo"),
      i18n.resolvedLanguage ?? i18n.language,
    );
    return (
      <div
        className="absolute left-3 right-3 top-14 z-30 h-[min(22rem,calc(100%-4rem))] max-w-xl rounded-lg border border-slate-200 bg-card shadow-xl sm:left-5 sm:right-auto sm:w-[28rem]"
        role="dialog"
        aria-label={t("noteLinkPicker.title")}
      >
        <NoteLinkHeadingList
          memoTitle={memoTitle}
          options={headingMenu.options}
          selectedId={headingMenu.selectedOption?.id}
          disablePointerSelection={headingMenu.pointerSelectionDisabled}
          loading={headingsState.loading}
          error={headingsState.error ?? errorMessage}
          hasAnyHeadings={headingsState.headings.length > 0}
          filterValue={headingFilter}
          showFilterInput
          labels={headingLabels}
          listRef={headingMenu.listRef}
          onFilterChange={setHeadingFilter}
          onFilterKeyDown={(event) => {
            if (headingMenu.handleNavigationKey(event)) {
              event.preventDefault();
            }
          }}
          onPointerMove={headingMenu.handlePointerMove}
          onValueChange={headingMenu.handleValueChange}
          onBack={() => setHeadingMemo(null)}
          onSelect={selectHeadingOption}
          trailingHeaderAction={(
            <button
              type="button"
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label={t("noteLinkPicker.close")}
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        />
      </div>
    );
  }

  return (
    <div
      className="absolute left-3 right-3 top-14 z-30 h-[min(22rem,calc(100%-4rem))] max-w-xl rounded-lg border border-slate-200 bg-card shadow-xl sm:left-5 sm:right-auto sm:w-[28rem]"
      role="dialog"
      aria-label={t("noteLinkPicker.title")}
    >
      <Command shouldFilter={false} value={selectedMemoValue} onValueChange={setSelectedMemoValue}>
        <div className="flex items-center justify-between border-b border-slate-100 pr-2">
          <CommandInput
            autoFocus
            value={query}
            placeholder={t("noteLinkPicker.searchPlaceholder")}
            onValueChange={onQueryChange}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                onClose();
                return;
              }
              if (
                onLoadHeadings
                && activeSelectedMemo
                && !validatingMemoId
                && (event.key === "Tab" || (
                  event.key === "ArrowRight"
                  && event.currentTarget.selectionStart === event.currentTarget.value.length
                ))
              ) {
                event.preventDefault();
                enterHeadingStep(activeSelectedMemo);
              }
            }}
          />
          <button
            type="button"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label={t("noteLinkPicker.close")}
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2 border-b border-amber-200/80 bg-amber-50/90 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 leading-snug">{errorMessage}</span>
          </div>
        ) : null}
        <CommandList>
          {isLoading ? (
            <div className="p-6 text-center text-sm text-slate-500">{t("noteLinkPicker.loading")}</div>
          ) : (
            <>
              <CommandEmpty>{t("noteLinkPicker.empty")}</CommandEmpty>
              <CommandGroup>
                {candidates.map((candidate) => {
                  const isValidating = validatingMemoId === candidate.id;
                  return (
                    <CommandItem
                      key={candidate.id}
                      value={candidate.id}
                      disabled={Boolean(validatingMemoId)}
                      onSelect={() => {
                        if (suppressRowSelectRef.current) {
                          suppressRowSelectRef.current = false;
                          return;
                        }
                        if (!validatingMemoId) onInsert(candidate);
                      }}
                    >
                      {isValidating ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-slate-500" aria-hidden="true" />
                      ) : (
                        <Link2 className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{getMemoDisplayTitleWithCreatedAt(candidate.title, candidate.createdAt, t("common.untitledMemo"), i18n.resolvedLanguage ?? i18n.language)}</span>
                      <span className="max-w-36 truncate text-xs text-slate-400">
                        {isValidating ? t("noteLinkPicker.validating") : candidate.excerpt}
                      </span>
                      {onLoadHeadings && !isValidating ? (
                        <button
                          type="button"
                          aria-label={t("noteLinkPicker.chooseSection")}
                          className="ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700"
                          onMouseDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            suppressRowSelectRef.current = true;
                          }}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            suppressRowSelectRef.current = false;
                            enterHeadingStep(candidate);
                          }}
                        >
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </div>
  );
};
