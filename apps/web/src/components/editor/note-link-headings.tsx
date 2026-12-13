import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ArrowLeft, Hash, Link2, Loader2 } from "lucide-react";
import type { DocHeadingAnchor, MemoSummary } from "@edgeever/shared";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { scrollSelectedCommandItemIntoView } from "./command-menu-scroll";

export type TargetMemoHeadingsResult =
  | { ok: true; headings: DocHeadingAnchor[] }
  | { ok: false; error: string };

export type LoadTargetMemoHeadings = (memo: MemoSummary) => Promise<TargetMemoHeadingsResult>;

export type NoteLinkHeadingLabels = {
  chooseSection?: string;
  searchSectionPlaceholder?: string;
  wholeNote?: string;
  wholeNoteHint?: string;
  loadingHeadings?: string;
  noHeadings?: string;
  emptyHeadings?: string;
  backToNotes?: string;
};

export type HeadingOptionItem = {
  id: string;
  kind: "whole" | "heading";
  heading: string | null;
  level: number | null;
};

export const WHOLE_NOTE_OPTION_ID = "__whole__";

export const splitNoteLinkQuery = (rawQuery: string) => {
  const hashIndex = rawQuery.indexOf("#");
  if (hashIndex < 0) {
    return {
      noteQuery: rawQuery,
      headingQuery: "",
      hasHeadingDelimiter: false,
    };
  }
  return {
    noteQuery: rawQuery.slice(0, hashIndex),
    headingQuery: rawQuery.slice(hashIndex + 1),
    hasHeadingDelimiter: true,
  };
};

export const filterNoteHeadings = (
  headings: readonly DocHeadingAnchor[],
  query: string,
): DocHeadingAnchor[] => {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...headings];
  return headings.filter((heading) => heading.text.toLowerCase().includes(normalized));
};

export const formatNoteHeadingLinkText = (noteTitle: string, heading?: string | null): string => {
  const trimmedHeading = heading?.trim();
  return trimmedHeading ? `${noteTitle} · ${trimmedHeading}` : noteTitle;
};

export const buildHeadingOptionItems = (
  headings: readonly DocHeadingAnchor[],
  query: string,
): HeadingOptionItem[] => {
  const filtered = filterNoteHeadings(headings, query);
  const items: HeadingOptionItem[] = [];
  if (!query.trim() || filtered.length === 0) {
    items.push({
      id: WHOLE_NOTE_OPTION_ID,
      kind: "whole",
      heading: null,
      level: null,
    });
  }
  filtered.forEach((heading, index) => {
    items.push({
      id: `heading:${index}:${heading.level}:${heading.text}`,
      kind: "heading",
      heading: heading.text,
      level: heading.level,
    });
  });
  return items;
};

export const useTargetMemoHeadingsLoader = (
  memo: MemoSummary | null,
  loadHeadings?: LoadTargetMemoHeadings,
) => {
  const [state, setState] = useState<{
    memoId: string | null;
    loading: boolean;
    headings: DocHeadingAnchor[];
    error: string | null;
  }>({
    memoId: null,
    loading: false,
    headings: [],
    error: null,
  });

  useEffect(() => {
    if (!memo) {
      setState({ memoId: null, loading: false, headings: [], error: null });
      return;
    }
    if (!loadHeadings) {
      setState({ memoId: memo.id, loading: false, headings: [], error: null });
      return;
    }

    let cancelled = false;
    setState({ memoId: memo.id, loading: true, headings: [], error: null });
    void loadHeadings(memo).then(
      (result) => {
        if (cancelled) return;
        if (result.ok) {
          setState({ memoId: memo.id, loading: false, headings: result.headings, error: null });
        } else {
          setState({ memoId: memo.id, loading: false, headings: [], error: result.error });
        }
      },
      () => {
        if (cancelled) return;
        setState({ memoId: memo.id, loading: false, headings: [], error: null });
      },
    );

    return () => {
      cancelled = true;
    };
  }, [memo, loadHeadings]);

  return state;
};

export const useHeadingOptionMenu = ({
  memo,
  headings,
  filterQuery,
  loading,
  onSelect,
}: {
  memo: MemoSummary | null;
  headings: readonly DocHeadingAnchor[];
  filterQuery: string;
  loading: boolean;
  onSelect: (option: HeadingOptionItem) => void;
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const options = useMemo(
    () => (memo ? buildHeadingOptionItems(headings, filterQuery) : []),
    [filterQuery, headings, memo],
  );
  const [selection, setSelection] = useState({ index: 0, scrollOnCommit: false });
  const prevOptionsRef = useRef(options);
  if (prevOptionsRef.current !== options) {
    prevOptionsRef.current = options;
    setSelection({ index: 0, scrollOnCommit: true });
  }
  const clampedIndex = Math.min(selection.index, Math.max(0, options.length - 1));
  const selectedOption = options[clampedIndex];

  useEffect(() => {
    if (!memo || !selection.scrollOnCommit) return;
    const frame = requestAnimationFrame(() => {
      scrollSelectedCommandItemIntoView(listRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [memo, selectedOption?.id, selection]);

  const handleNavigationKey = useCallback((event: Pick<KeyboardEvent, "key">): boolean => {
    if (!memo || !options.length || loading) return false;
    if (event.key === "ArrowUp") {
      setSelection((current) => ({
        index: (Math.min(current.index, options.length - 1) + options.length - 1) % options.length,
        scrollOnCommit: true,
      }));
      return true;
    }
    if (event.key === "ArrowDown") {
      setSelection((current) => ({
        index: (Math.min(current.index, options.length - 1) + 1) % options.length,
        scrollOnCommit: true,
      }));
      return true;
    }
    if (event.key === "Enter") {
      if (selectedOption) onSelect(selectedOption);
      return true;
    }
    return false;
  }, [loading, memo, onSelect, options.length, selectedOption]);

  const handleValueChange = useCallback((value: string) => {
    const index = options.findIndex((option) => option.id === value);
    if (index >= 0) setSelection({ index, scrollOnCommit: false });
  }, [options]);

  return {
    listRef,
    options,
    selectedOption,
    handleNavigationKey,
    handleValueChange,
  };
};

export const NoteLinkHeadingList = ({
  memoTitle,
  options,
  selectedId,
  loading,
  error,
  hasAnyHeadings,
  filterValue,
  showFilterInput,
  autoFocusInput = true,
  labels,
  listRef,
  onFilterChange,
  onFilterKeyDown,
  onValueChange,
  onBack,
  onSelect,
  leadingHeaderAction,
  trailingHeaderAction,
}: {
  memoTitle: string;
  options: readonly HeadingOptionItem[];
  selectedId?: string;
  loading: boolean;
  error: string | null;
  hasAnyHeadings: boolean;
  filterValue: string;
  showFilterInput: boolean;
  autoFocusInput?: boolean;
  labels: NoteLinkHeadingLabels;
  listRef?: React.RefObject<HTMLDivElement | null>;
  onFilterChange?: (value: string) => void;
  onFilterKeyDown?: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  onValueChange: (value: string) => void;
  onBack: () => void;
  onSelect: (option: HeadingOptionItem) => void;
  leadingHeaderAction?: React.ReactNode;
  trailingHeaderAction?: React.ReactNode;
}) => {
  const backLabel = labels.backToNotes ?? "Back to notes";
  const placeholder = labels.searchSectionPlaceholder ?? "Filter headings in this note";
  const wholeNoteLabel = labels.wholeNote ?? "Whole note (top)";
  const wholeNoteHint = labels.wholeNoteHint ?? "Open from the beginning";
  const loadingLabel = labels.loadingHeadings ?? "Loading headings...";
  const noHeadingsLabel = labels.noHeadings ?? "No headings in this note yet";
  const emptyHeadingsLabel = labels.emptyHeadings ?? "No matching headings";

  return (
    <Command
      aria-label={labels.chooseSection ?? "Choose section"}
      className="w-full"
      shouldFilter={false}
      value={selectedId}
      onValueChange={onValueChange}
    >
      <div className="flex items-center gap-1.5 border-b border-slate-100 px-2 py-1.5">
        {leadingHeaderAction}
        <button
          type="button"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          aria-label={backLabel}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onBack}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        {showFilterInput ? (
          <input
            type="text"
            autoFocus={autoFocusInput}
            value={filterValue}
            placeholder={`${memoTitle} · ${placeholder}`}
            aria-label={placeholder}
            className="min-w-0 flex-1 bg-transparent py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
            onChange={(event) => onFilterChange?.(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" || (event.key === "ArrowLeft" && !filterValue)) {
                event.preventDefault();
                event.stopPropagation();
                onBack();
                return;
              }
              onFilterKeyDown?.(event);
            }}
          />
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span className="truncate">{memoTitle}</span>
            {filterValue ? (
              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                #{filterValue}
              </span>
            ) : null}
          </div>
        )}
        {trailingHeaderAction}
      </div>

      {error ? (
        <div
          role="alert"
          className="border-b border-amber-200/80 bg-amber-50/90 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
        >
          {error}
        </div>
      ) : null}

      <CommandList ref={listRef} className="max-h-[min(22rem,55dvh)] p-1.5">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>{loadingLabel}</span>
          </div>
        ) : (
          <>
            <CommandEmpty>{hasAnyHeadings ? emptyHeadingsLabel : noHeadingsLabel}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.id}
                  value={option.id}
                  className={cn(COMMAND_ITEM_STRONG_SELECTED_CLASS_NAME, "gap-2")}
                  onMouseDown={(event) => event.preventDefault()}
                  onSelect={() => onSelect(option)}
                >
                  {option.kind === "whole" ? (
                    <>
                      <Link2 className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{wholeNoteLabel}</span>
                      <span className="max-w-40 truncate text-xs text-slate-400">{wholeNoteHint}</span>
                    </>
                  ) : (
                    <>
                      <Hash className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-300">
                        H{option.level ?? 1}
                      </span>
                      <span
                        className="min-w-0 flex-1 truncate"
                        style={{ paddingLeft: `${Math.max(0, (option.level ?? 1) - 1) * 8}px` }}
                      >
                        {option.heading}
                      </span>
                    </>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
            {!hasAnyHeadings && !error ? (
              <div className="px-3 py-1.5 text-xs text-slate-400">{noHeadingsLabel}</div>
            ) : null}
          </>
        )}
      </CommandList>
    </Command>
  );
};
